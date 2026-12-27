// What a range of a Fables pool earns without staking: the swap fees, for every active pool of the registry. DefiLlama
// lists 22 of the 88 pools (22.12.2026) and only the FABLES of staked ranges, yet the fees were more than the FABLES in
// several large pools (ETH/USDG at ±1.5 %: 589 % fees against 199 % FABLES that day). The volume of the last day comes
// from DexScreener, the fee (the hook sets it anew for every swap) from the pool's swaps of the last hours, price and
// liquidity from Uniswap V4's StateView.
import { Contract, type Provider, id as topicOf } from 'ethers';
import { ERC20_ABI, V4_STATE_VIEW_ABI } from './abis.ts';
import { FABLES_CHAIN_ID, FABLES_HOOKS, fablesPoolUrl, type FablesPool } from './fables.ts';
import { type PoolDepth, poolDepthGauge } from './gauge-pools.ts';
import { DEXSCREENER_API, sourceEntry } from './pool-sources.ts';
import { type FinderPool, type GaugeAprs, samePair } from './pools.ts';
import { isNativeCurrency } from './uniswap-v4.ts';

const SWAP_TOPIC = topicOf('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
/** Blocks one eth_getLogs of Robinhood Chain's RPC covers for a list of pools (its limit is 30,000), and how many: 2.6 hours. */
const LOG_SPAN = 29_999;
const LOG_CALLS = 3;
/**
 * An unstaked range gives 10 % of its fees to the voters when they are claimed (effectiveClaimFee of its hook, 1,000 bps at
 * the older hooks, 0 at most ranges of the newer ones, read 22.12.2026): counted for all.
 */
export const FABLES_LP_SHARE = 0.9;
/** Pools with less are not worth a position (and DexScreener's numbers of them are rough). */
const MIN_TVL_USD = 1_000;

/** A Fables pool with the fees of the last day. */
export interface FablesFees {
  poolId: string;
  /** As in the pool key (the native coin is address 0), with DexScreener's symbols. */
  tokens: [string, string];
  symbols: [string, string];
  tvlUsd: number;
  volumeUsd1d: number;
  /** What the unstaked liquidity keeps, in dollars. */
  feesUsd1d: number;
  gauge: GaugeAprs;
}

/** Mean fee of each pool's swaps in millionths, weighted by their size, less the part of Uniswap's protocol fee. */
export function meanSwapFees(logs: readonly { topics: readonly string[]; data: string }[]): Map<string, number> {
  const sums = new Map<string, { size: number; paid: number }>();
  for (const log of logs) {
    const pool = log.topics[1]?.toLowerCase();
    // amount0, amount1, sqrtPriceX96, liquidity, tick, fee
    if (log.topics[0] !== SWAP_TOPIC || !pool || log.data.length !== 2 + 6 * 64) continue;
    const word = (index: number) => BigInt(`0x${log.data.slice(2 + index * 64, 2 + (index + 1) * 64)}`);
    const size = Math.abs(Number(BigInt.asIntN(128, word(0))));
    const sum = sums.get(pool) ?? { size: 0, paid: 0 };
    sum.size += size;
    sum.paid += size * Number(word(5));
    sums.set(pool, sum);
  }
  const fees = new Map<string, number>();
  for (const [pool, { size, paid }] of sums) if (size > 0) fees.set(pool, paid / size);
  return fees;
}

/** DexScreener's numbers of a pool: dollars and symbols by token address. */
export interface ScreenedPool {
  tvlUsd: number;
  volumeUsd1d: number;
  usd: Map<string, number>;
  symbols: Map<string, string>;
}

/** DexScreener's answer for pools by their id (it names the native coin by address 0 or as WETH). */
export function parseScreenedPools(raw: unknown): Map<string, ScreenedPool> {
  const pairs = (raw as { pairs?: unknown } | undefined)?.pairs;
  const pools = new Map<string, ScreenedPool>();
  if (pairs === null) return pools;
  if (!Array.isArray(pairs)) throw new Error('unerwartete Antwort');
  type Pair = {
    pairAddress?: unknown;
    baseToken?: { address?: unknown; symbol?: unknown };
    quoteToken?: { address?: unknown; symbol?: unknown };
    priceUsd?: unknown;
    priceNative?: unknown;
    liquidity?: { usd?: unknown };
    volume?: { h24?: unknown };
  };
  for (const pair of pairs as Pair[]) {
    const tvlUsd = Number(pair?.liquidity?.usd);
    const volumeUsd1d = Number(pair?.volume?.h24);
    const usdBase = Number(pair?.priceUsd);
    const inQuote = Number(pair?.priceNative);
    const [base, quote] = [pair?.baseToken, pair?.quoteToken];
    if (typeof pair?.pairAddress !== 'string' || typeof base?.address !== 'string' || typeof quote?.address !== 'string') continue;
    if (!(tvlUsd > 0) || !(volumeUsd1d >= 0) || !(usdBase > 0) || !(inQuote > 0)) continue;
    pools.set(pair.pairAddress.toLowerCase(), {
      tvlUsd,
      volumeUsd1d,
      usd: new Map([
        [base.address.toLowerCase(), usdBase],
        [quote.address.toLowerCase(), usdBase / inQuote],
      ]),
      symbols: new Map([
        [base.address.toLowerCase(), String(base.symbol ?? '')],
        [quote.address.toLowerCase(), String(quote.symbol ?? '')],
      ]),
    });
  }
  return pools;
}

/** A pool's fees of the last day and its APR by range; undefined without trading, price or liquidity at the price. */
export function fablesFees(
  pool: FablesPool,
  state: { tick: number; sqrtPriceX96: bigint; liquidity: bigint; decimals0: number; decimals1: number },
  screened: ScreenedPool | undefined,
  feePips: number | undefined,
  weth?: string,
): FablesFees | undefined {
  if (!screened || feePips === undefined || !(screened.volumeUsd1d > 0) || screened.tvlUsd < MIN_TVL_USD || state.liquidity === 0n) return undefined;
  const tokens: [string, string] = [pool.key.currency0.toLowerCase(), pool.key.currency1.toLowerCase()];
  // DexScreener may name the native coin's wrapped form
  const of = <T>(map: Map<string, T>, token: string) => map.get(token) ?? (isNativeCurrency(token) && weth ? map.get(weth.toLowerCase()) : undefined);
  const symbols = tokens.map((token) => (isNativeCurrency(token) ? 'ETH' : of(screened.symbols, token))) as [string, string];
  if (!symbols[0] || !symbols[1]) return undefined;
  const feesUsd1d = ((screened.volumeUsd1d * feePips) / 1_000_000) * FABLES_LP_SHARE;
  const depth: PoolDepth = { ...state, tickSpacing: pool.key.tickSpacing, usd0: of(screened.usd, tokens[0]), usd1: of(screened.usd, tokens[1]) };
  const apy = (feesUsd1d / screened.tvlUsd) * 36_500;
  const read = poolDepthGauge(depth, { feesUsd1d, apy, tvlUsd: screened.tvlUsd }, { farm: false });
  if (!read || !(feesUsd1d > 0)) return undefined;
  return {
    poolId: pool.poolId,
    tokens,
    symbols,
    tvlUsd: screened.tvlUsd,
    volumeUsd1d: screened.volumeUsd1d,
    feesUsd1d,
    gauge: { feesUsdYear: read.feesUsdYear, ranges: read.ranges, stakedShare: 1, reward: 'FABLES', farm: 'fables', lpFeeShare: FABLES_LP_SHARE },
  };
}

/** Reads the fees of all pools of the registry (about 15 requests, 3 of them to DexScreener). */
export async function readFablesFees(
  provider: Provider,
  pools: readonly FablesPool[],
  contracts: { poolManager: string; stateView: string; weth?: string },
  getJson: (url: string) => Promise<unknown>,
): Promise<FablesFees[]> {
  if (!pools.length) return [];
  const ids = pools.map((pool) => pool.poolId);
  const urls: string[] = [];
  for (let start = 0; start < ids.length; start += 30) urls.push(`${DEXSCREENER_API}/latest/dex/pairs/robinhood/${ids.slice(start, start + 30).join(',')}`);
  const screened = new Map((await Promise.all(urls.map(async (url) => [...parseScreenedPools(await getJson(url))]))).flat());
  const traded = pools.filter((pool) => (screened.get(pool.poolId)?.volumeUsd1d ?? 0) > 0);
  if (!traded.length) return [];
  const latest = await provider.getBlockNumber();
  const logs = await Promise.all(
    Array.from({ length: LOG_CALLS }, (_, index) => {
      const toBlock = latest - index * LOG_SPAN;
      return provider.getLogs({ address: contracts.poolManager, topics: [SWAP_TOPIC, traded.map((pool) => pool.poolId)], fromBlock: Math.max(0, toBlock - LOG_SPAN + 1), toBlock });
    }),
  );
  const fees = meanSwapFees(logs.flat());
  const view = new Contract(contracts.stateView, V4_STATE_VIEW_ABI, provider);
  const decimals = new Map<string, Promise<number>>();
  const decimalsOf = (token: string) => {
    if (isNativeCurrency(token)) return Promise.resolve(18);
    let read = decimals.get(token);
    if (!read) decimals.set(token, (read = (new Contract(token, ERC20_ABI, provider).decimals() as Promise<bigint>).then(Number)));
    return read;
  };
  const read = await Promise.all(
    traded
      .filter((pool) => fees.has(pool.poolId))
      .map(async (pool) => {
        try {
          const [slot0, liquidity, decimals0, decimals1] = await Promise.all([
            view.getSlot0(pool.poolId) as Promise<{ sqrtPriceX96: bigint; tick: bigint; protocolFee: bigint }>,
            view.getLiquidity(pool.poolId) as Promise<bigint>,
            decimalsOf(pool.key.currency0),
            decimalsOf(pool.key.currency1),
          ]);
          // Uniswap's protocol fee (12 bits for each direction) is part of a swap's fee and not the liquidity's
          const protocol = Math.max(Number(slot0.protocolFee) & 0xfff, Number(slot0.protocolFee) >> 12);
          const state = { tick: Number(slot0.tick), sqrtPriceX96: slot0.sqrtPriceX96, liquidity, decimals0, decimals1 };
          return fablesFees(pool, state, screened.get(pool.poolId), Math.max(fees.get(pool.poolId)! - protocol, 0), contracts.weth);
        } catch {
          return undefined;
        }
      }),
  );
  return read.filter((entry): entry is FablesFees => entry !== undefined);
}

/**
 * The finder's list with the fees: DefiLlama's entry of a pair (its FABLES) also gets the row "Ohne Staken", volume and
 * page; a pool DefiLlama does not list comes in with its fees alone. Fables' pools are Uniswap V4 pools with a hook of
 * its own, and other sources name them as such: that second entry of the same pool goes.
 */
export function withFablesFees(pools: readonly FinderPool[], fees: readonly FablesFees[]): FinderPool[] {
  if (!fees.length) return withoutTwins(pools);
  const left = new Set(fees);
  const out = pools.map((pool) => {
    if (pool.bot !== 'fables') return pool;
    const own = fees.find((entry) => (pool.address ? pool.address.toLowerCase() === entry.poolId : samePair(pool, FABLES_CHAIN_ID, entry.tokens)));
    if (!own) return pool;
    left.delete(own);
    return {
      ...pool,
      address: own.poolId,
      volumeUsd1d: own.volumeUsd1d,
      feesUsd1d: own.feesUsd1d,
      gauge: { ...own.gauge, flatApr: pool.gauge?.flatApr },
    };
  });
  for (const own of left) {
    const apy = (own.feesUsd1d / own.tvlUsd) * 36_500;
    const entered = sourceEntry({
      source: 'chain',
      chainId: FABLES_CHAIN_ID,
      dex: 'fables',
      project: 'fables',
      address: own.poolId,
      symbols: [...own.symbols],
      tokens: [...own.tokens],
      tvlUsd: own.tvlUsd,
      apy,
      apyBase: apy,
      volumeUsd1d: own.volumeUsd1d,
      feesUsd1d: own.feesUsd1d,
      url: fablesPoolUrl(own.poolId),
    });
    if (entered) out.push({ ...entered, gauge: own.gauge });
  }
  return withoutTwins(out);
}

const HOOKS: ReadonlySet<string> = new Set(FABLES_HOOKS.map((hook) => hook.toLowerCase()));
/** (without the chain's answer DefiLlama's entries have no address: then the pair and Fables' hook tell) */
function withoutTwins(pools: readonly FinderPool[]): FinderPool[] {
  const own = pools.filter((pool) => pool.bot === 'fables');
  const ids = new Set(own.flatMap(({ address }) => address?.toLowerCase() ?? []));
  const unnamed = own.filter(({ address }) => !address);
  return pools.filter(
    (pool) =>
      pool.bot !== 'uniswap-v4' ||
      pool.chainId !== FABLES_CHAIN_ID ||
      !(ids.has(pool.address?.toLowerCase() ?? '') || (HOOKS.has(pool.hook?.hook.toLowerCase() ?? '') && unnamed.some((entry) => samePair(entry, FABLES_CHAIN_ID, pool.tokens ?? [])))),
  );
}
