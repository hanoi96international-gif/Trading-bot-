// Every pool with a gauge of Aero (Metadex Slipstream, on all of its chains) and of up. (Robinhood Chain), read from
// the chain itself: a source of the pool finder that the yields lists cannot replace. DefiLlama lists pools from
// 10,000 $ only (of about 1,300 Aero pools 287) and divides the rewards by the whole TVL; aero.xyz shows the APR of
// the narrowest range: the rewards of a year for the value of the staked liquidity in the tick spacing around the
// price (Sugar's LpSugar._cl_lp: staked0/staked1 of the active tick spacing, emissions of the gauge). Both numbers
// come from here, and the APR of a range in between: the rewards a new position of that width would get, staked
// (its share of the staked liquidity at the price), or the fees unstaked (its share of the active liquidity, less
// the share of the voters). All values are for the price as it is now and a position inside its range.
//
// Reads go through Multicall3 in a few large batches per chain (about 30 requests for all chains); prices come from
// the pools themselves, starting at the dollar stablecoins of the chain and going from pool to pool (the one with the
// most money on the priced side wins). The rewards of a Metadex gauge are its emissions of the last day (gauge tape),
// the fees of a pool those of the last day (pool tape); up.'s gauges are the first Slipstream: their reward rate until
// the end of the week, fees are not measured there. PancakeSwap's CAKE farms (MasterChef V3, BNB Chain) come the same
// way: the pools of the MasterChef with allocation points, CAKE per second of each pool's current period and the farmed
// liquidity at the price (the pool's liquidity mining pool); a farmed position keeps its fees, which are not measured
// here (DexScreener's volume of the last day and the other sources of the finder bring them; the protocol's share of
// the fee, read from slot0, is taken off). The eternal farms of Algebra Integral (Supernova, Blackhole, Thena,
// KittenSwap) come from the pool list of their gauge manager or voter: every listed pool of the DEX's factory whose plugin
// has an active farm (virtual pool), its reward rates and the farmed liquidity at the price (currentLiquidity of the
// virtual pool); the share of the fee the community vault takes (globalState's communityFee, at most pools all of it)
// is taken off the fees, which DexScreener brings like those of the CAKE farms.
import { Interface, ZeroAddress, getAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import type { DexId } from './dexes.ts';
import type { LiveTrading } from './pool-check.ts';
import { FINDER_RANGES, type FinderPool, type GaugeAprs, MAX_APY, classify, dexName, feesPerDay } from './pools.ts';
import { breathe } from './breathe.ts';
import { addressIn, uintIn } from './checksum.ts';
import { type BatchCall, aggregate3Data, decodeAggregate3 } from './multicall.ts';
import type { BookGrowth } from './pool-books.ts';
import { rangeFromPercent, sqrtPriceAtTick, sqrtPriceX96ToNumber } from './math.ts';
import { isStableSymbol } from './prices.ts';
import { binsForPercent } from './solana/meteora-dlmm.ts';
import type { HookFee } from './uniswap-v4.ts';

const YEAR_SECONDS = 365 * 24 * 3600;
const DAY_SECONDS = 86_400;
const HOUR_SECONDS = 3_600;
/** Calls per aggregate3; a batch the node refuses (too much gas, too large an answer) is split. */
const BATCH = 400;
const MIN_SPLIT = 25;
/** A token gets its price from a pool only with at least this much money on the priced side of that pool. */
const MIN_PRICE_DEPTH_USD = 500;
/** Rounds of going from pool to pool for prices (stablecoin → WETH → token → …). */
const PRICE_ROUNDS = 6;

const NPM_ABI = lazyInterface(['function factory() view returns (address)']);
const FACTORY_ABI = lazyInterface([
  'function allPoolsLength() view returns (uint256)',
  'function allPools(uint256) view returns (address)',
  'function clPoolTape() view returns (address)',
  'function getPool(address, address, int24) view returns (address)',
]);
const POOL_ABI = lazyInterface([
  'function gauge() view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick)',
  'function liquidity() view returns (uint128)',
  'function stakedLiquidity() view returns (uint128)',
  'function fee() view returns (uint24)',
  'function unstakedFee() view returns (uint24)',
]);
const CHEF_ABI = lazyInterface([
  'function poolLength() view returns (uint256)',
  'function poolInfo(uint256 pid) view returns (uint256 allocPoint, address v3Pool, address token0, address token1, uint24 fee, uint256 totalLiquidity, uint256 totalBoostLiquidity)',
  'function getLatestPeriodInfo(address pool) view returns (uint256 cakePerSecond, uint256 endTime)',
]);
const LM_ABI = lazyInterface(['function lmPool() view returns (address)', 'function lmLiquidity() view returns (uint128)']);
/** slot0 of a PancakeSwap V3 or Ramses V3 pool: the protocol's share of the swap fee in its sixth word. */
const PANCAKE_POOL_ABI = lazyInterface([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)',
]);
/**
 * PancakeV3Pool: feeProtocol holds the protocol's share of a swap's fee for each direction in 16 bits (token0 low,
 * token1 high), in ten-thousandths ("feeAmount * feeProtocol / PROTOCOL_FEE_DENOMINATOR" in swap).
 */
const PROTOCOL_FEE_DENOMINATOR = 10_000;
/**
 * Ramses V3 (Pharaoh, Ramses): slot0.feeProtocol is the share of the swap fee the positions do not get, in millionths:
 * all of it in the pools the voters pay much for, a half or a quarter in the others (read on 23.12.2026).
 */
const RAMSES_FEE_DENOMINATOR = 1_000_000;
/** Algebra Integral: the pool, its plugin's farm (virtual pool) and the factory's pool of a pair. */
const ALGEBRA_POOL_ABI = lazyInterface([
  'function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)',
  'function plugin() view returns (address)',
  'function fee() view returns (uint16)',
]);
const ALGEBRA_PLUGIN_ABI = lazyInterface(['function incentive() view returns (address)']);
const VIRTUAL_POOL_ABI = lazyInterface([
  'function rewardRates() view returns (uint128 rate0, uint128 rate1)',
  'function rewardReserves() view returns (uint128 reserve0, uint128 reserve1)',
  'function currentLiquidity() view returns (uint128)',
  'function deactivated() view returns (bool)',
]);
const ALGEBRA_FACTORY_ABI = lazyInterface([
  'function poolByPair(address, address) view returns (address)',
  'function customPoolByPair(address deployer, address, address) view returns (address)',
]);
const LIST_ABI = lazyInterface(['function pools(uint256) view returns (address)', 'function list() view returns (address[])']);
const VOTER_ABI = lazyInterface(['function getAllPools() view returns (address[])', 'function gaugeForPool(address) view returns (address)']);
const RAMSES_GAUGE_ABI = lazyInterface(['function rewardRate(address token) view returns (uint256)']);
/** communityFee of an Algebra pool is in thousandths of the swap fee. */
const COMMUNITY_FEE_DENOMINATOR = 1000;
/** The usual liquidity is at least this part of the moment's (see tapeLiquidity). */
const MOMENT_PART = 1 / 8;
/** Pools read from an indexed list at a time (pools(i) until it reverts). */
const LIST_STEP = 100;
/** cakePerSecond of the MasterChef carries 12 more decimals. */
const CHEF_RATE_PRECISION = 1e12;
const ERC20 = lazyInterface([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const ERC20_BYTES32 = lazyInterface(['function symbol() view returns (bytes32)']);
const GAUGE_ABI = lazyInterface([
  'function gaugeFactory() view returns (address)',
  'function rewardRate() view returns (uint256)',
  'function periodFinish() view returns (uint256)',
]);
const GAUGE_FACTORY_ABI = lazyInterface(['function clGaugeTape() view returns (address)']);
const GAUGE_TAPE_ABI = lazyInterface([
  'function observe(address gauge, uint48[] secondsAgo) view returns (tuple(uint112 cumulativeEffective, uint112 cumulativeCredited, uint32 blockTimestamp)[])',
]);
const POOL_TAPE_ABI = lazyInterface([
  'function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 secondsPerStakedLiquidityCumulativeX128, uint40 blockTimestamp, uint32 swapCount, int24 closeTick, uint160 secondsPerLiquidityCumulativeX128, uint48 volatilityCorrob, uint120 cumulativeVolume0, uint120 cumulativeVolume1, uint120 cumulativeFee0, uint120 cumulativeFee1, uint120 cumulativeMevVolume0, uint120 cumulativeMevVolume1, uint120 cumulativeMevFee0, uint120 cumulativeMevFee1)[])',
]);

/** One eth_call of Multicall3 (calldata of aggregate3) and its raw answer. */
export type MulticallFn = (data: string) => Promise<string>;

/** Where to look: the position manager of the DEX on a chain (its factory knows the pools). */
export interface GaugeDexTarget {
  chainId: string;
  dex: Extract<DexId, 'aero' | 'up' | 'pancake-v3' | 'supernova-cl' | 'blackhole-clmm' | 'thena-integral' | 'kittenswap' | 'hybra' | 'pharaoh-v3' | 'ramses-v3'>;
  positionManager: string;
  /**
   * Algebra Integral with eternal farming: where the DEX lists the pools of its farms, and which pools of its factory
   * the bot can use (the default pool of a pair, or the pool of the custom deployer of a tick spacing). A farmed
   * position keeps its fees, less the community fee.
   */
  algebraFarms?: AlgebraFarmList;
  /**
   * PancakeSwap V3: the MasterChef V3 whose farms pay CAKE (the pools come from it, not from the factory). A farmed
   * position keeps its fees.
   */
  masterChef?: string;
  /** The token the gauges pay; its price comes from the pools of the chain or `rewardUsd`. */
  rewardToken: string;
  /** Dollar price of the reward token where no pool of the chain prices it (Aero's receipt tokens off Base). */
  rewardUsd?: number;
  /** The first Slipstream (up.): reward rate and period at the gauge, no tapes. */
  classic?: boolean;
  /** Hybra: the reward rate and period are kept at the pool (not at its gauge). */
  rewardAtPool?: boolean;
  /** Share of the reward token's price a reward is worth (Hybra: rHYBR redeemed for 80 % in HYBR). */
  rewardShare?: number;
  /**
   * Pharaoh, Ramses (Ramses V3): the pools come from the voter (getAllPools, gaugeForPool), the gauge pays its reward
   * (rewardRate(token) of the current week) to every position in range, staked or not.
   */
  voter?: string;
  /** Dollar stablecoins of the chain (the starting points of the prices). */
  stables: readonly string[];
  /** A local test chain: its stablecoins are the tokens with the symbol of one (anyone can name a token USDC). */
  stablesBySymbol?: boolean;
}

/** The pool list of an Algebra DEX's gauge manager or voter. */
export interface AlgebraFarmList {
  /** The contract that lists the pools. */
  address: string;
  /** "indexed": pools(i) from 0 until it reverts (only grows); "array": one call that gives all of them (`selector`). */
  kind: 'indexed' | 'array';
  /** Calldata of the call that gives an address[] (KittenSwap's voter has its own names). */
  selector?: string;
  /** Custom deployers by tick spacing (Supernova, Blackhole); none: the default pools (one per pair). */
  deployers?: Readonly<Record<number, string>>;
  /** Second reward of the farms (Thena: WBNB, KittenSwap: WHYPE), if it is not the reward token itself. */
  bonusToken?: string;
}

export interface TokenMeta {
  symbol: string;
  decimals: number;
}

/** A pool with a gauge as read from the chain (raw numbers). */
export interface GaugePoolRead {
  address: string;
  gauge: string;
  token0: string;
  token1: string;
  tickSpacing: number;
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
  stakedLiquidity: bigint;
  /** The liquidity at the price as it was over the last day (tapeLiquidity); undefined: only the moment's is known. */
  usualLiquidity?: number;
  usualStaked?: number;
  /** What a unit of (unstaked) liquidity in range earned in fees over the last day, by the pool's books (src/pool-books.ts). */
  growth?: BookGrowth;
  /** Swap fee now, in millionths. */
  fee: number;
  /** Share of the fees of unstaked liquidity the voters get (0 … 1). */
  unstakedFee: number;
  balance0: bigint;
  balance1: bigint;
  /** Reward token (smallest unit) per second; undefined: not known. */
  emissionsPerSecond?: number;
  /** Algebra farms: the bonus reward (`target.algebraFarms.bonusToken`, smallest unit) per second. */
  bonusPerSecond?: number;
  /** Fees (smallest units) and volume of the last day, from the pool tape (Metadex). */
  fees0PerDay?: number;
  fees1PerDay?: number;
  volume0PerDay?: number;
  volume1PerDay?: number;
  /**
   * PancakeSwap (the mean of both directions), Pharaoh, Ramses: the share of the swap fee the liquidity keeps (0 … 1),
   * the rest goes to the protocol or the voters; undefined: all of it (or not read).
   */
  lpFeeShare?: number;
}

/** What one chain and DEX gave. */
export interface GaugeScan {
  target: GaugeDexTarget;
  /** Pools of the factory, with and without gauge. */
  poolCount: number;
  pools: GaugePoolRead[];
  tokens: Map<string, TokenMeta>;
  /** Dollar prices by lower-case token address. */
  prices: Map<string, number>;
  rewardDecimals: number;
  /** Aero, up.: the contract that keeps the pools' tapes. */
  poolTape?: string;
}

/** Remembered between readings: what never changes (tokens and tick spacing of a pool, a token's symbol). */
export interface ScanMemory {
  pools: Map<string, string[]>;
  static: Map<string, { token0: string; token1: string; tickSpacing: number }>;
  tokens: Map<string, TokenMeta>;
  factories: Map<string, string>;
  /** PancakeSwap: the liquidity mining pool of each farmed pool. */
  lmPools?: Map<string, string>;
  /** Algebra farms: listed pools the bot cannot use (not a concentrated pool of the DEX's factory). */
  skip?: Set<string>;
}

export function newScanMemory(): ScanMemory {
  return { pools: new Map(), static: new Map(), tokens: new Map(), factories: new Map(), lmPools: new Map(), skip: new Set() };
}

/** Results of many calls in batches; undefined where a call failed. */
export async function readMany(call: MulticallFn, calls: readonly BatchCall[], size = BATCH): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = [];
  for (let start = 0; start < calls.length; start += size) out.push(...(await readBatch(call, calls.slice(start, start + size))));
  return out;
}

async function readBatch(call: MulticallFn, calls: readonly BatchCall[]): Promise<(string | undefined)[]> {
  if (!calls.length) return [];
  let answer: string;
  try {
    answer = await call(aggregate3Data(calls));
  } catch (error) {
    // too much gas or too large an answer for this node: halves
    if (calls.length <= MIN_SPLIT) throw error;
    const half = Math.ceil(calls.length / 2);
    return [...(await readBatch(call, calls.slice(0, half))), ...(await readBatch(call, calls.slice(half)))];
  }
  const results = decodeAggregate3(answer, calls.length);
  if (!results) throw new Error('Multicall3 antwortet nicht');
  return results.map((result) => (result.success && result.returnData !== '0x' ? result.returnData : undefined));
}

function decode(iface: Interface, name: string, data: string | undefined): readonly unknown[] | undefined {
  if (data === undefined) return undefined;
  try {
    return iface.decodeFunctionResult(name, data);
  } catch {
    return undefined;
  }
}

/**
 * The rows of an answer of the tapes, each `size` words long, read by hand: 25 rows of 14 numbers for each of a few hundred
 * pools, of which the app needs four or five columns (ethers made all of them, a third of what the whole scan cost a phone).
 */
type TapeRow = (column: number, bits: number) => bigint;
export function tapeRows(data: string | undefined, size: number): TapeRow[] | undefined {
  const WORD = 64;
  // (one list: where it begins, how many rows it has, the rows)
  if (data === undefined || data.length < 2 + 2 * WORD || BigInt(data.slice(0, 2 + WORD)) !== 32n) return undefined;
  const count = BigInt(`0x${data.slice(2 + WORD, 2 + 2 * WORD)}`);
  if (BigInt(data.length - 2 - 2 * WORD) < count * BigInt(size * WORD)) return undefined;
  return Array.from({ length: Number(count) }, (_, row) => (column, bits) => {
    const at = 2 + (2 + row * size + column) * WORD;
    return BigInt.asUintN(bits, BigInt(`0x${data.slice(at, at + WORD)}`));
  });
}
/** Columns of GAUGE_TAPE_ABI's and POOL_TAPE_ABI's observe, and how many there are. */
const GAUGE_TAPE = { size: 3, effective: 0, time: 2 } as const;
const POOL_TAPE = { size: 14, perStaked: 0, time: 1, perLiquidity: 4, volume0: 6, volume1: 7, fee0: 8, fee1: 9 } as const;

/** Price and tick of a pool: the first two words of slot0, whatever the DEX has after them. */
function slotOf(data: string | undefined): readonly [price: bigint, tick: bigint] | undefined {
  return data !== undefined && /^0x[0-9a-fA-F]{128}/.test(data) ? [BigInt.asUintN(160, BigInt(data.slice(0, 66))), BigInt.asIntN(24, BigInt(`0x${data.slice(66, 130)}`))] : undefined;
}

function symbolOf(data: string | undefined): string | undefined {
  const text = decode(ERC20, 'symbol', data)?.[0];
  if (typeof text === 'string' && text.trim()) return clean(text);
  const raw = decode(ERC20_BYTES32, 'symbol', data)?.[0];
  if (typeof raw !== 'string') return undefined;
  const bytes = raw.slice(2).match(/../g) ?? [];
  const decoded = bytes
    .map((byte) => parseInt(byte, 16))
    .filter((code) => code >= 32 && code < 127)
    .map((code) => String.fromCharCode(code))
    .join('');
  return decoded.trim() ? clean(decoded) : undefined;
}

/** Symbols are written by anyone: no control characters, no markup, at most 24 characters. */
function clean(text: string): string {
  return text.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
}

/**
 * Reads one DEX on one chain: all pools of its factory, the gauge of each, the numbers of the pools with a gauge, their
 * tokens and the rewards of the gauges. `memory` keeps what does not change for the next reading. `only`: of these pools
 * alone, where the DEX can be asked about single ones (canScanFew); they must be the factory's own.
 */
export async function scanGaugePools(call: MulticallFn, target: GaugeDexTarget, memory: ScanMemory, now = Date.now(), only?: readonly string[]): Promise<GaugeScan> {
  if (only && !canScanFew(target)) throw new Error('einzelne Pools sind hier nicht zu lesen');
  if (target.masterChef) return scanChefPools(call, target, target.masterChef, memory, now);
  const key = `${target.chainId}:${target.dex}`;
  // Ramses V3 has no factory() at its position manager: its pools come from the voter
  const factory = target.voter ? ZeroAddress : await factoryOf(call, target, memory);
  if (target.algebraFarms) return scanAlgebraFarms(call, target, target.algebraFarms, factory, memory);
  if (target.voter) {
    // Ramses V3: the voter lists its pools (one call)
    const [answer] = await readMany(call, [{ to: target.voter, data: VOTER_ABI.encodeFunctionData('getAllPools') }]);
    const listed = decode(VOTER_ABI, 'getAllPools', answer)?.[0];
    if (!Array.isArray(listed)) throw new Error('Pools des Voters nicht lesbar');
    memory.pools.set(key, listed.map((each) => getAddress(String(each))));
  }
  const [lengthAnswer, poolTapeAnswer] = target.voter
    ? [undefined, undefined]
    : await readMany(call, [
        { to: factory, data: FACTORY_ABI.encodeFunctionData('allPoolsLength') },
        ...(target.classic ? [] : [{ to: factory, data: FACTORY_ABI.encodeFunctionData('clPoolTape') }]),
      ]);
  const length = target.voter ? memory.pools.get(key)!.length : Number(uintIn(lengthAnswer) ?? -1n);
  if (length < 0) throw new Error('Pools der Factory nicht lesbar');
  // the factory only ever adds pools: read the new ones
  const known = memory.pools.get(key) ?? [];
  if (!only && known.length < length) {
    const indexes = Array.from({ length: length - known.length }, (_, index) => known.length + index);
    const answers = await readMany(
      call,
      indexes.map((index) => ({ to: factory!, data: FACTORY_ABI.encodeFunctionData('allPools', [index]) })),
    );
    const added = answers.map(addressIn);
    if (added.some((each) => each === undefined)) throw new Error('Pools der Factory nicht lesbar');
    memory.pools.set(key, [...known, ...(added as string[])]);
  }
  const all = only ? [...new Set(only.map((pool) => getAddress(pool)))] : memory.pools.get(key)!;
  // a gauge can come later (or go): asked every time
  const gauges = (
    await readMany(
      call,
      all.map((pool) =>
        target.voter
          ? { to: target.voter, data: VOTER_ABI.encodeFunctionData('gaugeForPool', [pool]) }
          : { to: pool, data: POOL_ABI.encodeFunctionData('gauge') },
      ),
    )
  ).map(addressIn);
  const withGauge = all
    .map((pool, index) => ({ pool, gauge: gauges[index] }))
    .filter((entry): entry is { pool: string; gauge: string } => entry.gauge !== undefined && entry.gauge !== ZeroAddress);
  // tokens and tick spacing once per pool
  const fresh = withGauge.filter((entry) => !memory.static.has(entry.pool));
  if (fresh.length) {
    const answers = await readMany(
      call,
      fresh.flatMap(({ pool }) => [
        { to: pool, data: POOL_ABI.encodeFunctionData('token0') },
        { to: pool, data: POOL_ABI.encodeFunctionData('token1') },
        { to: pool, data: POOL_ABI.encodeFunctionData('tickSpacing') },
      ]),
    );
    fresh.forEach(({ pool }, index) => {
      const token0 = addressIn(answers[index * 3]);
      const token1 = addressIn(answers[index * 3 + 1]);
      const spacing = decode(POOL_ABI, 'tickSpacing', answers[index * 3 + 2])?.[0];
      if (token0 && token1 && typeof spacing === 'bigint' && spacing > 0n) {
        memory.static.set(pool, { token0, token1, tickSpacing: Number(spacing) });
      }
    });
  }
  const listed = withGauge.filter((entry) => memory.static.has(entry.pool));
  // symbols and decimals once per token
  const tokenSet = new Set<string>([getAddress(target.rewardToken)]);
  for (const { pool } of listed) {
    const known = memory.static.get(pool)!;
    tokenSet.add(known.token0);
    tokenSet.add(known.token1);
  }
  await readTokens(call, memory, tokenSet);
  const pools = listed.filter(({ pool }) => {
    const known = memory.static.get(pool)!;
    return memory.tokens.has(known.token0) && memory.tokens.has(known.token1);
  });
  // the gauge tapes of Metadex: one per gauge factory (all gauges of a chain have the same today)
  let gaugeTapes = new Map<string, string>();
  if (!target.classic && !target.voter && pools.length) {
    const factories = (await readMany(call, pools.map(({ gauge }) => ({ to: gauge, data: GAUGE_ABI.encodeFunctionData('gaugeFactory') })))).map(addressIn);
    const distinct = [...new Set(factories.filter((each): each is string => each !== undefined))];
    const tapes = (await readMany(call, distinct.map((each) => ({ to: each, data: GAUGE_FACTORY_ABI.encodeFunctionData('clGaugeTape') })))).map(addressIn);
    const tapeOf = new Map(distinct.map((each, index) => [each, tapes[index]]));
    gaugeTapes = new Map(
      pools
        .map(({ gauge }, index) => [gauge, factories[index] ? tapeOf.get(factories[index]!) : undefined] as const)
        .filter((entry): entry is readonly [string, string] => entry[1] !== undefined && entry[1] !== ZeroAddress),
    );
  }
  const poolTape = addressIn(poolTapeAnswer);
  // the numbers of each pool, in one go
  const PER_POOL = 12;
  const calls: BatchCall[] = [];
  for (const { pool, gauge } of pools) {
    await breathe();
    const known = memory.static.get(pool)!;
    const gaugeTape = gaugeTapes.get(gauge);
    calls.push(
      { to: pool, data: POOL_ABI.encodeFunctionData('slot0') },
      { to: pool, data: POOL_ABI.encodeFunctionData('liquidity') },
      { to: pool, data: POOL_ABI.encodeFunctionData('stakedLiquidity') },
      { to: pool, data: POOL_ABI.encodeFunctionData('fee') },
      { to: pool, data: POOL_ABI.encodeFunctionData('unstakedFee') },
      { to: known.token0, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
      { to: known.token1, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
      target.voter
        ? { to: gauge, data: RAMSES_GAUGE_ABI.encodeFunctionData('rewardRate', [target.rewardToken]) }
        : target.classic
        ? { to: target.rewardAtPool ? pool : gauge, data: GAUGE_ABI.encodeFunctionData('rewardRate') }
        : gaugeTape
          ? { to: gaugeTape, data: GAUGE_TAPE_ABI.encodeFunctionData('observe', [gauge, [0, DAY_SECONDS]]) }
          : { to: gauge, data: GAUGE_ABI.encodeFunctionData('gaugeFactory') },
      target.classic
        ? { to: target.rewardAtPool ? pool : gauge, data: GAUGE_ABI.encodeFunctionData('periodFinish') }
        : gaugeTape
          ? { to: gaugeTape, data: GAUGE_TAPE_ABI.encodeFunctionData('observe', [gauge, [0, DAY_SECONDS / 4]]) }
          : { to: gauge, data: GAUGE_ABI.encodeFunctionData('gaugeFactory') },
      poolTape
        ? { to: poolTape, data: POOL_TAPE_ABI.encodeFunctionData('observe', [pool, [0, DAY_SECONDS]]) }
        : { to: pool, data: POOL_ABI.encodeFunctionData('fee') },
      poolTape
        ? { to: poolTape, data: POOL_TAPE_ABI.encodeFunctionData('observe', [pool, [0, HOUR_SECONDS, DAY_SECONDS / 4]]) }
        : { to: pool, data: POOL_ABI.encodeFunctionData('fee') },
      only
        ? { to: factory, data: FACTORY_ABI.encodeFunctionData('getPool', [known.token0, known.token1, known.tickSpacing]) }
        : { to: pool, data: POOL_ABI.encodeFunctionData('fee') },
    );
  }
  const answers = await readMany(call, calls);
  const reads: GaugePoolRead[] = [];
  for (const [index, { pool, gauge }] of pools.entries()) {
    await breathe();
    const at = (offset: number) => answers[index * PER_POOL + offset];
    const known = memory.static.get(pool)!;
    const slot = slotOf(at(0));
    const liquidity = uintIn(at(1));
    if (!slot || liquidity === undefined || (only && addressIn(at(11)) !== pool)) continue;
    const read: GaugePoolRead = {
      address: pool,
      gauge,
      ...known,
      sqrtPriceX96: slot[0],
      tick: Number(slot[1]),
      liquidity,
      stakedLiquidity: uintIn(at(2)) ?? 0n,
      fee: Number(uintIn(at(3)) ?? 0n),
      unstakedFee: Number(uintIn(at(4)) ?? 0n) / 1_000_000,
      balance0: uintIn(at(5)) ?? 0n,
      balance1: uintIn(at(6)) ?? 0n,
    };
    if (target.voter) {
      // every position in range earns (no staking): all the liquidity at the price shares the reward
      const rate = uintIn(at(7));
      if (rate !== undefined) read.emissionsPerSecond = Number(rate);
      read.stakedLiquidity = liquidity;
      const share = ramsesFeeShare(at(0));
      if (share !== undefined) read.lpFeeShare = share;
    } else if (target.classic) {
      const rate = uintIn(at(7));
      const finish = uintIn(at(8));
      if (rate !== undefined && finish !== undefined) read.emissionsPerSecond = Number(finish) * 1000 > now ? Number(rate) : 0;
    } else if (gaugeTapes.has(gauge)) {
      read.emissionsPerSecond = tapeEmissions(at(7)) ?? tapeEmissions(at(8));
    }
    if (read.emissionsPerSecond !== undefined && target.rewardShare !== undefined) read.emissionsPerSecond *= target.rewardShare;
    if (poolTape) Object.assign(read, tapeFees(at(9)) ?? tapeFees(at(10)) ?? {}, tapeLiquidity(at(10), at(9), read));
    reads.push(read);
  }
  return { ...finishScan(target, memory, tokenSet, reads, all.length), ...(poolTape ? { poolTape } : {}) };
}

/** The pools of this DEX know their gauge themselves (the farms of the others are found over a list of all of them). */
export const canScanFew = (target: GaugeDexTarget): boolean => !target.masterChef && !target.voter && !target.algebraFarms;

/** The factory of the DEX's position manager (once). */
async function factoryOf(call: MulticallFn, target: GaugeDexTarget, memory: ScanMemory): Promise<string> {
  const key = `${target.chainId}:${target.dex}`;
  let factory = memory.factories.get(key);
  if (!factory) {
    const [answer] = await readMany(call, [{ to: target.positionManager, data: NPM_ABI.encodeFunctionData('factory') }]);
    factory = addressIn(answer);
    if (!factory || factory === ZeroAddress) throw new Error('Factory nicht gefunden');
    memory.factories.set(key, factory);
  }
  return factory;
}

/** The pools an Algebra DEX lists for its farms (an indexed list only grows: the new ones). */
async function farmListPools(call: MulticallFn, key: string, list: AlgebraFarmList, memory: ScanMemory): Promise<string[]> {
  if (list.kind === 'array') {
    const [answer] = await readMany(call, [{ to: list.address, data: list.selector ?? LIST_ABI.encodeFunctionData('list') }]);
    const value = decode(LIST_ABI, 'list', answer)?.[0];
    if (!Array.isArray(value)) throw new Error('Pools der Farmen nicht lesbar');
    return value.map((each) => getAddress(String(each)));
  }
  const known = [...(memory.pools.get(key) ?? [])];
  for (;;) {
    const answers = await readMany(
      call,
      Array.from({ length: LIST_STEP }, (_, index) => ({ to: list.address, data: LIST_ABI.encodeFunctionData('pools', [known.length + index]) })),
    );
    let added = 0;
    for (const answer of answers) {
      const pool = addressIn(answer);
      if (!pool) break;
      known.push(pool);
      added++;
    }
    if (added < LIST_STEP) break;
  }
  memory.pools.set(key, known);
  return known;
}

/**
 * Algebra Integral's eternal farms: the listed pools of the DEX's factory whose plugin runs a farm. A farm pays its
 * reward rates (reward and bonus token per second, while its reserves last) to the farmed liquidity at the price
 * (currentLiquidity of the virtual pool). A position in the farm keeps its fees less the community fee
 * (`unstakedFee` here: the share any position loses, farmed or not).
 */
async function scanAlgebraFarms(call: MulticallFn, target: GaugeDexTarget, farms: AlgebraFarmList, factory: string, memory: ScanMemory): Promise<GaugeScan> {
  const key = `${target.chainId}:${target.dex}`;
  const listed = await farmListPools(call, key, farms, memory);
  const skip = (memory.skip ??= new Set());
  // tokens and tick spacing once per pool, then whether the factory knows it as the pool the bot would use
  const fresh = [...new Set(listed)].filter((pool) => !memory.static.has(pool) && !skip.has(pool));
  if (fresh.length) {
    const answers = await readMany(
      call,
      fresh.flatMap((pool) => [
        { to: pool, data: POOL_ABI.encodeFunctionData('token0') },
        { to: pool, data: POOL_ABI.encodeFunctionData('token1') },
        { to: pool, data: POOL_ABI.encodeFunctionData('tickSpacing') },
      ]),
    );
    const candidates: { pool: string; token0: string; token1: string; tickSpacing: number; deployer?: string }[] = [];
    fresh.forEach((pool, index) => {
      const token0 = addressIn(answers[index * 3]);
      const token1 = addressIn(answers[index * 3 + 1]);
      const spacing = decode(POOL_ABI, 'tickSpacing', answers[index * 3 + 2])?.[0];
      // a classic pair of the same voter has no tick spacing
      if (!token0 || !token1 || typeof spacing !== 'bigint' || !(spacing > 0n)) {
        if (token0 && token1) skip.add(pool);
        return;
      }
      const deployer = farms.deployers ? farms.deployers[Number(spacing)] : undefined;
      if (farms.deployers && !deployer) {
        skip.add(pool);
        return;
      }
      candidates.push({ pool, token0, token1, tickSpacing: Number(spacing), ...(deployer ? { deployer } : {}) });
    });
    const checks = await readMany(
      call,
      candidates.map(({ token0, token1, deployer }) => ({
        to: factory,
        data: deployer
          ? ALGEBRA_FACTORY_ABI.encodeFunctionData('customPoolByPair', [deployer, token0, token1])
          : ALGEBRA_FACTORY_ABI.encodeFunctionData('poolByPair', [token0, token1]),
      })),
    );
    candidates.forEach(({ pool, token0, token1, tickSpacing }, index) => {
      const known = addressIn(checks[index]);
      if (known === undefined) return;
      if (known !== pool) skip.add(pool);
      else memory.static.set(pool, { token0, token1, tickSpacing });
    });
  }
  const pools = [...new Set(listed)].filter((pool) => memory.static.has(pool));
  // the farm can end or start: plugin and its incentive every time
  const plugins = (await readMany(call, pools.map((pool) => ({ to: pool, data: ALGEBRA_POOL_ABI.encodeFunctionData('plugin') })))).map(addressIn);
  const withPlugin = pools.map((pool, index) => ({ pool, plugin: plugins[index] })).filter((entry): entry is { pool: string; plugin: string } => !!entry.plugin && entry.plugin !== ZeroAddress);
  const incentives = (await readMany(call, withPlugin.map(({ plugin }) => ({ to: plugin, data: ALGEBRA_PLUGIN_ABI.encodeFunctionData('incentive') })))).map(addressIn);
  const farmed = withPlugin
    .map(({ pool }, index) => ({ pool, farm: incentives[index] }))
    .filter((entry): entry is { pool: string; farm: string } => !!entry.farm && entry.farm !== ZeroAddress);
  const tokenSet = new Set<string>([getAddress(target.rewardToken)]);
  if (farms.bonusToken) tokenSet.add(getAddress(farms.bonusToken));
  for (const { pool } of farmed) {
    await breathe();
    const known = memory.static.get(pool)!;
    tokenSet.add(known.token0);
    tokenSet.add(known.token1);
  }
  await readTokens(call, memory, tokenSet);
  const readable = farmed.filter(({ pool }) => {
    const known = memory.static.get(pool)!;
    return memory.tokens.has(known.token0) && memory.tokens.has(known.token1);
  });
  const PER_POOL = 9;
  const answers = await readMany(
    call,
    readable.flatMap(({ pool, farm }) => {
      const known = memory.static.get(pool)!;
      return [
        { to: pool, data: ALGEBRA_POOL_ABI.encodeFunctionData('globalState') },
        { to: pool, data: POOL_ABI.encodeFunctionData('liquidity') },
        { to: pool, data: ALGEBRA_POOL_ABI.encodeFunctionData('fee') },
        { to: known.token0, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
        { to: known.token1, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
        { to: farm, data: VIRTUAL_POOL_ABI.encodeFunctionData('rewardRates') },
        { to: farm, data: VIRTUAL_POOL_ABI.encodeFunctionData('rewardReserves') },
        { to: farm, data: VIRTUAL_POOL_ABI.encodeFunctionData('currentLiquidity') },
        { to: farm, data: VIRTUAL_POOL_ABI.encodeFunctionData('deactivated') },
      ];
    }),
  );
  const sameReward = farms.bonusToken !== undefined && getAddress(farms.bonusToken) === getAddress(target.rewardToken);
  const reads: GaugePoolRead[] = [];
  for (const [index, { pool, farm }] of readable.entries()) {
    await breathe();
    const at = (offset: number) => answers[index * PER_POOL + offset];
    const state = decode(ALGEBRA_POOL_ABI, 'globalState', at(0));
    const liquidity = uintIn(at(1));
    if (!state || liquidity === undefined) continue;
    const rates = decode(VIRTUAL_POOL_ABI, 'rewardRates', at(5));
    const reserves = decode(VIRTUAL_POOL_ABI, 'rewardReserves', at(6));
    const off = decode(VIRTUAL_POOL_ABI, 'deactivated', at(8))?.[0] === true;
    // a farm pays while it runs and its reserve lasts
    const rate = (which: 0 | 1) =>
      !rates ? undefined : off || (reserves !== undefined && (reserves[which] as bigint) === 0n) ? 0 : Number(rates[which] as bigint);
    const community = Math.min(Number(state[4] as bigint), COMMUNITY_FEE_DENOMINATOR) / COMMUNITY_FEE_DENOMINATOR;
    const main = rate(0);
    const bonus = rate(1);
    reads.push({
      address: pool,
      gauge: getAddress(farm),
      ...memory.static.get(pool)!,
      sqrtPriceX96: state[0] as bigint,
      tick: Number(state[1] as bigint),
      liquidity,
      stakedLiquidity: uintIn(at(7)) ?? 0n,
      fee: Number(uintIn(at(2)) ?? (state[2] as bigint)),
      unstakedFee: community,
      balance0: uintIn(at(3)) ?? 0n,
      balance1: uintIn(at(4)) ?? 0n,
      // Blackhole and Supernova pay their own token twice (reward and bonus): both count as the reward
      emissionsPerSecond: main === undefined ? undefined : main + (sameReward ? (bonus ?? 0) : 0),
      ...(!sameReward && farms.bonusToken && bonus !== undefined ? { bonusPerSecond: bonus } : {}),
      lpFeeShare: 1 - community,
    });
  }
  return finishScan(target, memory, tokenSet, reads, listed.length);
}

/** Symbols and decimals of the tokens not known yet (once per token). */
async function readTokens(call: MulticallFn, memory: ScanMemory, tokenSet: ReadonlySet<string>): Promise<void> {
  const newTokens = [...tokenSet].filter((token) => !memory.tokens.has(token));
  if (!newTokens.length) return;
  const answers = await readMany(
    call,
    newTokens.flatMap((token) => [
      { to: token, data: ERC20.encodeFunctionData('symbol') },
      { to: token, data: ERC20.encodeFunctionData('decimals') },
    ]),
  );
  for (const [index, token] of newTokens.entries()) {
    await breathe();
    const symbol = symbolOf(answers[index * 2]);
    const decimals = uintIn(answers[index * 2 + 1]);
    if (symbol && decimals !== undefined && decimals <= 36n) memory.tokens.set(token, { symbol, decimals: Number(decimals) });
  }
}

/** Prices from the pools read, the reward's decimals and the tokens of a scan. */
function finishScan(target: GaugeDexTarget, memory: ScanMemory, tokenSet: ReadonlySet<string>, reads: GaugePoolRead[], poolCount: number): GaugeScan {
  const rewardDecimals = memory.tokens.get(getAddress(target.rewardToken))?.decimals ?? 18;
  const stables = target.stablesBySymbol
    ? [...tokenSet].filter((token) => isStableSymbol(memory.tokens.get(token)?.symbol ?? ''))
    : target.stables;
  const prices = priceTokens(reads, memory.tokens, stables);
  const reward = getAddress(target.rewardToken).toLowerCase();
  if (!prices.has(reward) && target.rewardUsd !== undefined) prices.set(reward, target.rewardUsd);
  const tokens = new Map([...tokenSet].filter((token) => memory.tokens.has(token)).map((token) => [token, memory.tokens.get(token)!]));
  return { target, poolCount, pools: reads, tokens, prices, rewardDecimals };
}

/**
 * PancakeSwap's CAKE farms: every pool of the MasterChef (pid 1 … poolLength) is read, the farms with allocation
 * points are kept. A farm pays CAKE per second of its current period (renewed every day; 0 after its end) to the
 * farmed liquidity at the price (lmLiquidity of the pool's liquidity mining pool, with the veCAKE boosts of others: a
 * position without a boost gets the share shown). Farmed positions keep their swap fees (unstakedFee 0).
 */
async function scanChefPools(call: MulticallFn, target: GaugeDexTarget, chef: string, memory: ScanMemory, now: number): Promise<GaugeScan> {
  const [lengthAnswer] = await readMany(call, [{ to: chef, data: CHEF_ABI.encodeFunctionData('poolLength') }]);
  const length = Number(uintIn(lengthAnswer) ?? -1n);
  if (length < 0) throw new Error('Farmen des MasterChefs nicht lesbar');
  // allocation points change: every pid, every time
  const infos = await readMany(
    call,
    Array.from({ length }, (_, index) => ({ to: chef, data: CHEF_ABI.encodeFunctionData('poolInfo', [index + 1]) })),
  );
  const farms: { pool: string; token0: string; token1: string; fee: number }[] = [];
  for (const answer of infos) {
    const info = decode(CHEF_ABI, 'poolInfo', answer);
    if (!info || !((info[0] as bigint) > 0n)) continue;
    const pool = getAddress(info[1] as string);
    if (pool === ZeroAddress) continue;
    farms.push({ pool, token0: getAddress(info[2] as string), token1: getAddress(info[3] as string), fee: Number(info[4] as bigint) });
  }
  const lmPools = (memory.lmPools ??= new Map());
  // tick spacing and the liquidity mining pool once per pool (the tokens come with the farm)
  const fresh = farms.filter(({ pool }) => !memory.static.has(pool) || !lmPools.has(pool));
  if (fresh.length) {
    const answers = await readMany(
      call,
      fresh.flatMap(({ pool }) => [
        { to: pool, data: POOL_ABI.encodeFunctionData('tickSpacing') },
        { to: pool, data: LM_ABI.encodeFunctionData('lmPool') },
      ]),
    );
    fresh.forEach(({ pool, token0, token1 }, index) => {
      const spacing = decode(POOL_ABI, 'tickSpacing', answers[index * 2])?.[0];
      const lmPool = addressIn(answers[index * 2 + 1]);
      if (typeof spacing === 'bigint' && spacing > 0n) memory.static.set(pool, { token0, token1, tickSpacing: Number(spacing) });
      if (lmPool && lmPool !== ZeroAddress) lmPools.set(pool, lmPool);
    });
  }
  const tokenSet = new Set<string>([getAddress(target.rewardToken)]);
  const listed = farms.filter(({ pool }) => memory.static.has(pool) && lmPools.has(pool));
  for (const { token0, token1 } of listed) {
    await breathe();
    tokenSet.add(token0);
    tokenSet.add(token1);
  }
  await readTokens(call, memory, tokenSet);
  const pools = listed.filter(({ token0, token1 }) => memory.tokens.has(token0) && memory.tokens.has(token1));
  const PER_POOL = 6;
  const answers = await readMany(
    call,
    pools.flatMap(({ pool, token0, token1 }) => [
      { to: pool, data: POOL_ABI.encodeFunctionData('slot0') },
      { to: pool, data: POOL_ABI.encodeFunctionData('liquidity') },
      { to: token0, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
      { to: token1, data: ERC20.encodeFunctionData('balanceOf', [pool]) },
      { to: chef, data: CHEF_ABI.encodeFunctionData('getLatestPeriodInfo', [pool]) },
      { to: lmPools.get(pool)!, data: LM_ABI.encodeFunctionData('lmLiquidity') },
    ]),
  );
  const reads: GaugePoolRead[] = [];
  for (const [index, { pool, fee }] of pools.entries()) {
    await breathe();
    const at = (offset: number) => answers[index * PER_POOL + offset];
    const full = decode(PANCAKE_POOL_ABI, 'slot0', at(0));
    const slot = slotOf(at(0));
    const liquidity = uintIn(at(1));
    if (!slot || liquidity === undefined) continue;
    const period = decode(CHEF_ABI, 'getLatestPeriodInfo', at(4));
    const lpFeeShare = full ? feeShareOf(Number(full[5] as bigint)) : undefined;
    const running = period !== undefined && Number(period[1] as bigint) * 1000 > now;
    reads.push({
      address: pool,
      gauge: getAddress(chef),
      ...memory.static.get(pool)!,
      sqrtPriceX96: slot[0],
      tick: Number(slot[1]),
      liquidity,
      stakedLiquidity: uintIn(at(5)) ?? 0n,
      fee,
      unstakedFee: 0,
      balance0: uintIn(at(2)) ?? 0n,
      balance1: uintIn(at(3)) ?? 0n,
      emissionsPerSecond: period === undefined ? undefined : running ? Number(period[0] as bigint) / CHEF_RATE_PRECISION : 0,
      ...(lpFeeShare !== undefined ? { lpFeeShare } : {}),
    });
  }
  return finishScan(target, memory, tokenSet, reads, length);
}

/** The share of the swap fee the positions of a Ramses V3 pool get, from the answer of its slot0(). */
export function ramsesFeeShare(slot0: string | undefined): number | undefined {
  const slot = decode(PANCAKE_POOL_ABI, 'slot0', slot0);
  return slot ? 1 - Math.min(Number(slot[5] as bigint) / RAMSES_FEE_DENOMINATOR, 1) : undefined;
}

/**
 * The share of a swap's fee the liquidity of a pool of QuickSwap or Camelot keeps (mean of both directions), from its
 * globalState: the community fees, in thousandths, are the last two words before the lock. Algebra Integral (Blackhole,
 * Thena, Nest, KittenSwap, Alandale) has one for both directions, and six words in all.
 */
export function algebraFeeShare(globalState: string | undefined): number | undefined {
  const words = globalState?.slice(2).match(/.{64}/g)?.map((word) => Number(BigInt(`0x${word}`))) ?? [];
  if (words.length === 6) return words[4]! <= 1000 ? 1 - words[4]! / 1000 : undefined;
  if (words.length !== 7 && words.length !== 8) return undefined;
  const [community0, community1] = words.slice(-3) as [number, number];
  return community0 <= 1000 && community1 <= 1000 ? 1 - (community0 + community1) / 2000 : undefined;
}

/** The share of a swap's fee the liquidity keeps from PancakeSwap's feeProtocol (both directions, mean). */
export function feeShareOf(feeProtocol: number): number | undefined {
  const share0 = (feeProtocol % 65_536) / PROTOCOL_FEE_DENOMINATOR;
  const share1 = Math.floor(feeProtocol / 65_536) / PROTOCOL_FEE_DENOMINATOR;
  if (!(share0 >= 0 && share0 <= 1 && share1 >= 0 && share1 <= 1)) return undefined;
  // in ten-thousandths, as the pool counts it
  return Math.round((1 - (share0 + share1) / 2) * PROTOCOL_FEE_DENOMINATOR * 2) / (PROTOCOL_FEE_DENOMINATOR * 2);
}

/**
 * The share of a swap's fee the liquidity of a V3 pool keeps, from its slot0 (mean of both directions): Uniswap's
 * feeProtocol has a fraction 1/n for each direction in 4 bits (0: nothing off), PancakeSwap's (and Fluxion's, a fork
 * of it) ten-thousandths in 16. Undefined for an answer that is neither.
 */
export function slotFeeShare(slot0: string | undefined): number | undefined {
  const slot = decode(PANCAKE_POOL_ABI, 'slot0', slot0);
  if (!slot) return undefined;
  const feeProtocol = Number(slot[5] as bigint);
  if (feeProtocol >= 256) return feeShareOf(feeProtocol);
  const parts = [feeProtocol % 16, Math.floor(feeProtocol / 16)].map((n) => (n > 0 ? 1 / n : 0));
  return 1 - (parts[0]! + parts[1]!) / 2;
}

/** Emissions per second over the window of an answer of the gauge tape (at least 10 minutes of it). */
function tapeEmissions(data: string | undefined): number | undefined {
  const [now, then] = (tapeRows(data, GAUGE_TAPE.size) ?? []).map((row) => ({ time: Number(row(GAUGE_TAPE.time, 32)), effective: row(GAUGE_TAPE.effective, 112) }));
  if (!now || !then || then.time === 0) return undefined;
  const seconds = now.time - then.time;
  if (seconds < 600) return undefined;
  const delta = now.effective - then.effective;
  return delta > 0n ? Number(delta) / seconds : 0;
}

/** Parts of the day tapeGrowth reckons in. */
const TAPE_PARTS = 24;

/**
 * What a unit of unstaked liquidity earned in the last day, reckoned from the pool tape hour by hour (the fees of the
 * hour over the liquidity that lay at the price in it): where no node knows the pools' own books of yesterday
 * (src/pool-books.ts). 0.94 of those in the middle of 151 pools of Base, OP Mainnet and Ink; the day in one piece gives
 * 0.85: when little lies at the price, a swap crosses more of it (notes/apr-pruefung/ungestakt-probe.ts).
 */
export async function tapeGrowth(call: MulticallFn, scan: Pick<GaugeScan, 'pools' | 'poolTape'>): Promise<(BookGrowth | undefined)[]> {
  const { poolTape, pools } = scan;
  const traded = pools.filter((pool) => poolTape && ((pool.fees0PerDay ?? 0) > 0 || (pool.fees1PerDay ?? 0) > 0));
  if (!poolTape || !traded.length) return pools.map(() => undefined);
  const spans = Array.from({ length: TAPE_PARTS + 1 }, (_, part) => (DAY_SECONDS / TAPE_PARTS) * part);
  const answers = await readMany(call, traded.map((pool) => ({ to: poolTape, data: POOL_TAPE_ABI.encodeFunctionData('observe', [pool.address, spans]) })), TAPE_BATCH);
  const found = new Map(traded.map((pool, index) => [pool, growthOf(answers[index], 1 - pool.unstakedFee)]));
  return pools.map((pool) => found.get(pool));
}
/** Pools per call (25 rows of 14 words each). */
const TAPE_BATCH = 12;

function growthOf(data: string | undefined, keep: number): BookGrowth | undefined {
  const rows = tapeRows(data, POOL_TAPE.size)?.map((row) => ({
    time: Number(row(POOL_TAPE.time, 40)),
    perLiquidity: row(POOL_TAPE.perLiquidity, 160),
    fee0: row(POOL_TAPE.fee0, 120),
    fee1: row(POOL_TAPE.fee1, 120),
  }));
  if (!rows || rows.length < 2 || rows[rows.length - 1]!.time === 0) return undefined;
  const sum = { growth0: 0, growth1: 0 };
  for (let part = 1; part < rows.length; part++) {
    const [late, early] = [rows[part - 1]!, rows[part]!];
    const seconds = late.time - early.time;
    const inverse = Number(late.perLiquidity - early.perLiquidity) / 2 ** 128 / seconds;
    if (!(seconds > 0) || !(inverse > 0) || !Number.isFinite(inverse)) continue;
    sum.growth0 += Number(late.fee0 - early.fee0) * inverse * keep;
    sum.growth1 += Number(late.fee1 - early.fee1) * inverse * keep;
  }
  const days = (rows[0]!.time - rows[rows.length - 1]!.time) / DAY_SECONDS;
  return days > 0.5 ? { growth0: sum.growth0 / days, growth1: sum.growth1 / days } : undefined;
}

/** Fees and volume of a day from an answer of the pool tape (scaled up from a shorter window). */
function tapeFees(data: string | undefined): Pick<GaugePoolRead, 'fees0PerDay' | 'fees1PerDay' | 'volume0PerDay' | 'volume1PerDay'> | undefined {
  const rows = tapeRows(data, POOL_TAPE.size);
  const [now, then] = [rows?.[0], rows?.[rows.length - 1]];
  if (!now || !then || now(POOL_TAPE.time, 40) === 0n || then(POOL_TAPE.time, 40) === 0n) return undefined;
  const seconds = Number(now(POOL_TAPE.time, 40) - then(POOL_TAPE.time, 40));
  if (seconds < 600) return undefined;
  const perDay = (column: number) => {
    const [a, b] = [now(column, 120), then(column, 120)];
    return (Number(a > b ? a - b : 0n) / seconds) * DAY_SECONDS;
  };
  return { fees0PerDay: perDay(POOL_TAPE.fee0), fees1PerDay: perDay(POOL_TAPE.fee1), volume0PerDay: perDay(POOL_TAPE.volume0), volume1PerDay: perDay(POOL_TAPE.volume1) };
}

/**
 * The liquidity at the price as a new position will meet it, from the pool tape: the mean over the last hour, 6 hours
 * and 24 hours (each the harmonic one the pool pays by), as the harmonic mean of the three. The managers of large
 * positions on Aero move them all day long, so what lies at the price in one moment tells little of the next day:
 * tried on 1,415 readings (notes/apr-pruefung/gestakt-probe.ts) the moment's was off by more than 4.7 times for every
 * tenth pool, this mean by 2.4 times. Never less than MOMENT_PART of the moment's, for a pool that just got its money.
 */
function tapeLiquidity(hours: string | undefined, day: string | undefined, moment: Pick<GaugePoolRead, 'liquidity' | 'stakedLiquidity'>): Pick<GaugePoolRead, 'usualLiquidity' | 'usualStaked'> {
  const windows = [hours, day].flatMap((data) => {
    const rows = tapeRows(data, POOL_TAPE.size);
    const now = rows?.[0];
    return now ? rows.slice(1).map((then) => ({ now, then })) : [];
  });
  const usual = (column: number, at: bigint): number | undefined => {
    const inverse = windows.flatMap(({ now, then }) => {
      const seconds = Number(now(POOL_TAPE.time, 40) - then(POOL_TAPE.time, 40));
      const grown = Number(now(column, 160) - then(column, 160)) / 2 ** 128;
      return then(POOL_TAPE.time, 40) > 0n && seconds >= 600 && grown > 0 ? [grown / seconds] : [];
    });
    if (!inverse.length || at === 0n) return undefined;
    return Math.max(inverse.length / inverse.reduce((sum, each) => sum + each, 0), Number(at) * MOMENT_PART);
  };
  const usualLiquidity = usual(POOL_TAPE.perLiquidity, moment.liquidity);
  const usualStaked = usual(POOL_TAPE.perStaked, moment.stakedLiquidity);
  return { ...(usualLiquidity !== undefined ? { usualLiquidity } : {}), ...(usualStaked !== undefined ? { usualStaked } : {}) };
}

/**
 * Dollar prices of the tokens of the pools: the stablecoins are 1 $, then round by round every token without a price
 * gets it from the pool where its partner has a price and the most money (at least MIN_PRICE_DEPTH_USD on that side).
 */
export function priceTokens(pools: readonly GaugePoolRead[], tokens: ReadonlyMap<string, TokenMeta>, stables: readonly string[]): Map<string, number> {
  const prices = new Map<string, number>(stables.map((stable) => [stable.toLowerCase(), 1]));
  for (let round = 0; round < PRICE_ROUNDS; round++) {
    const found = new Map<string, { usd: number; depth: number }>();
    for (const pool of pools) {
      const meta0 = tokens.get(pool.token0);
      const meta1 = tokens.get(pool.token1);
      if (!meta0 || !meta1 || pool.sqrtPriceX96 === 0n) continue;
      const sqrtP = sqrtPriceX96ToNumber(pool.sqrtPriceX96);
      // token1 per token0, in whole tokens
      const price = sqrtP * sqrtP * 10 ** (meta0.decimals - meta1.decimals);
      if (!Number.isFinite(price) || price <= 0) continue;
      const key0 = pool.token0.toLowerCase();
      const key1 = pool.token1.toLowerCase();
      const usd0 = prices.get(key0);
      const usd1 = prices.get(key1);
      const offer = (token: string, usd: number, depth: number) => {
        if (!Number.isFinite(usd) || usd <= 0 || depth < MIN_PRICE_DEPTH_USD) return;
        const best = found.get(token);
        if (!best || depth > best.depth) found.set(token, { usd, depth });
      };
      if (usd0 !== undefined && usd1 === undefined) offer(key1, usd0 / price, (Number(pool.balance0) / 10 ** meta0.decimals) * usd0);
      if (usd1 !== undefined && usd0 === undefined) offer(key0, usd1 * price, (Number(pool.balance1) / 10 ** meta1.decimals) * usd1);
    }
    if (!found.size) break;
    for (const [token, { usd }] of found) prices.set(token, usd);
  }
  return prices;
}

/** Dollar value of one unit of liquidity between two ticks at the price sqrtP (raw). */
export function unitValue(sqrtP: number, tickLower: number, tickUpper: number, usd0: number, usd1: number, decimals0: number, decimals1: number): number {
  const sqrtA = sqrtPriceAtTick(tickLower);
  const sqrtB = sqrtPriceAtTick(tickUpper);
  const s = Math.min(Math.max(sqrtP, sqrtA), sqrtB);
  const amount0 = (sqrtB - s) / (s * sqrtB);
  const amount1 = s - sqrtA;
  return (amount0 / 10 ** decimals0) * usd0 + (amount1 / 10 ** decimals1) * usd1;
}


/** The numbers of a pool for the finder, in dollars and percent per year. */
export interface GaugePoolNumbers {
  tvlUsd: number;
  /** Rewards of a year in dollars (the whole gauge). */
  rewardsUsdYear?: number;
  /** Fees of a year in dollars that unstaked liquidity keeps (after the share of the voters). */
  lpFeesUsdYear?: number;
  volumeUsdDay?: number;
  /** APR as aero.xyz shows it: rewards for the staked liquidity in the tick spacing around the price. */
  tickApr?: number;
  /**
   * Dollar value of the staked and of all the liquidity at the price over ±percent (the range as the bot opens it), and
   * the fee APR of a small unstaked position there by the pool's books of the last day.
   */
  liquidityUsd: (percent: number) => { staked: number; active: number; bookedApr?: number };
}

/** Dollar numbers and APRs of a pool read from the chain; undefined without prices for both tokens. */
export function gaugePoolNumbers(read: GaugePoolRead, scan: Pick<GaugeScan, 'tokens' | 'prices' | 'rewardDecimals' | 'target'>): GaugePoolNumbers | undefined {
  const meta0 = scan.tokens.get(read.token0);
  const meta1 = scan.tokens.get(read.token1);
  const usd0 = scan.prices.get(read.token0.toLowerCase());
  const usd1 = scan.prices.get(read.token1.toLowerCase());
  if (!meta0 || !meta1 || usd0 === undefined || usd1 === undefined) return undefined;
  const sqrtP = sqrtPriceX96ToNumber(read.sqrtPriceX96);
  const tvlUsd = (Number(read.balance0) / 10 ** meta0.decimals) * usd0 + (Number(read.balance1) / 10 ** meta1.decimals) * usd1;
  const rewardUsd = scan.prices.get(scan.target.rewardToken.toLowerCase());
  const mainUsdYear =
    read.emissionsPerSecond !== undefined && rewardUsd !== undefined
      ? (read.emissionsPerSecond / 10 ** scan.rewardDecimals) * rewardUsd * YEAR_SECONDS
      : undefined;
  // an Algebra farm's second reward (WBNB, WHYPE), where it has a price
  const bonus = scan.target.algebraFarms?.bonusToken;
  const bonusMeta = bonus ? scan.tokens.get(getAddress(bonus)) : undefined;
  const bonusUsd = bonus ? scan.prices.get(bonus.toLowerCase()) : undefined;
  const bonusUsdYear =
    read.bonusPerSecond && bonusMeta && bonusUsd !== undefined ? (read.bonusPerSecond / 10 ** bonusMeta.decimals) * bonusUsd * YEAR_SECONDS : 0;
  const rewardsUsdYear = mainUsdYear === undefined ? undefined : mainUsdYear + bonusUsdYear;
  const feesUsdDay =
    read.fees0PerDay !== undefined && read.fees1PerDay !== undefined
      ? (read.fees0PerDay / 10 ** meta0.decimals) * usd0 + (read.fees1PerDay / 10 ** meta1.decimals) * usd1
      : undefined;
  const lpFeesUsdYear = feesUsdDay === undefined ? undefined : feesUsdDay * 365 * (1 - read.unstakedFee);
  // the tape adds up both sides of every swap (what went in and what came out): half of it is the volume
  const volumeUsdDay =
    read.volume0PerDay !== undefined && read.volume1PerDay !== undefined
      ? ((read.volume0PerDay / 10 ** meta0.decimals) * usd0 + (read.volume1PerDay / 10 ** meta1.decimals) * usd1) / 2
      : undefined;
  const value = (lower: number, upper: number) => unitValue(sqrtP, lower, upper, usd0, usd1, meta0.decimals, meta1.decimals);
  const staked = read.usualStaked ?? Number(read.stakedLiquidity);
  const active = read.usualLiquidity ?? Number(read.liquidity);
  // (where all the liquidity is staked, nothing grows for unstaked positions, though a new one would earn)
  const allStaked = !keepsFees(scan.target) && Number(read.liquidity) > 0 && Number(read.stakedLiquidity) / Number(read.liquidity) > ALL_STAKED;
  const grown = read.growth && !allStaked ? growthUsd(read.growth, usd0, usd1, meta0.decimals, meta1.decimals) * 365 : undefined;
  const byFees = lpFeesUsdYear !== undefined && active > 0 ? lpFeesUsdYear / active : undefined;
  const grownUsdYear = grown !== undefined && believable(read.growth!, grown, byFees) ? grown : undefined;
  const low = Math.floor(read.tick / read.tickSpacing) * read.tickSpacing;
  // the figure of aero.xyz: one tick spacing, the liquidity of this moment
  const tickValue = Number(read.stakedLiquidity) * value(low, low + read.tickSpacing);
  const tickApr = rewardsUsdYear !== undefined && tickValue > 0 ? (rewardsUsdYear / tickValue) * 100 : undefined;
  return {
    tvlUsd,
    rewardsUsdYear,
    // without the fees of the day (no tape, no volume): what the books give for all that lies there
    lpFeesUsdYear: lpFeesUsdYear ?? (grownUsdYear !== undefined ? grownUsdYear * active : undefined),
    volumeUsdDay,
    tickApr,
    // the range as the bot would open it: ±percent rounded to the tick spacing, at least one spacing wide
    liquidityUsd: (percent) => {
      const { tickLower, tickUpper } = rangeFromPercent(read.tick, read.tickSpacing, percent, percent);
      const per = value(tickLower, tickUpper);
      return { staked: staked * per, active: active * per, ...(grownUsdYear !== undefined && per > 0 ? { bookedApr: (grownUsdYear / per) * 100 } : {}) };
    },
  };
}

/** More than this share of the liquidity at the price staked: unstaked liquidity hardly was there to earn fees. */
const ALL_STAKED = 0.999;

/** A MasterChef farm or an Algebra farm leaves every position its fees (an Algebra pool's community fee off, farmed or not). */
const keepsFees = (target: Pick<GaugeDexTarget, 'masterChef' | 'algebraFarms'>): boolean => target.masterChef !== undefined || target.algebraFarms !== undefined;

/** Growth by the books without a look at the ticks (`near`) counts up to so many times what the fees of the day come to. */
const FAR_OFF = 3;

/** Whether a growth says what a position around the price got: known, or at least near the fees of the day (both in the same unit). */
const believable = (growth: BookGrowth, grown: number, byFees: number | undefined): boolean =>
  growth.near === true || byFees === undefined || !(byFees > 0) || grown <= FAR_OFF * byFees;

/** What the fees of the day come to for a unit of liquidity (see BookedPool); undefined where the scan knows no fees. */
export function expectedGrowth(pool: Pick<GaugePoolRead, 'fees0PerDay' | 'fees1PerDay' | 'unstakedFee' | 'usualLiquidity' | 'liquidity'>): BookGrowth | undefined {
  const active = pool.usualLiquidity ?? Number(pool.liquidity);
  if (pool.fees0PerDay === undefined || pool.fees1PerDay === undefined || !(active > 0)) return undefined;
  const part = (1 - pool.unstakedFee) / active;
  return { growth0: pool.fees0PerDay * part, growth1: pool.fees1PerDay * part };
}

/** Dollars a day a raw unit of liquidity earned. */
function growthUsd(growth: BookGrowth, usd0: number, usd1: number, decimals0: number, decimals1: number): number {
  return (growth.growth0 / 10 ** decimals0) * usd0 + (growth.growth1 / 10 ** decimals1) * usd1;
}

/** Widths of a new position (±percent) the finder shows the APR for: the range chips of the app. */
export const GAUGE_RANGES = [0.5, 1.5, 3.5, 10] as const;

/** How to name the pools of a scan in the finder. */
export interface GaugeFinderNames {
  /** The chain as DefiLlama names it ("Base", "OP Mainnet"). */
  chain: string;
  /** DefiLlama's slug of the DEX ("aero-slipstream", "up"): names and logos like DefiLlama's entries. */
  project: string;
  /** Symbol of the reward token ("AERO", "UP"). */
  reward: string;
  /** Page of a pool, if the DEX has one by address. */
  url: (address: string) => string;
}

const round = (value: number | undefined): number | undefined =>
  value === undefined || !Number.isFinite(value) ? undefined : value >= 100 ? Math.round(value) : Math.round(value * 100) / 100;

/**
 * The pools of a scan as entries of the finder, from MIN_TVL_USD on: TVL, volume and fees of the last day, and the APR
 * as DefiLlama counts it (the rewards of a year and the fees unstaked liquidity keeps, over the whole TVL; comparable
 * with the other pools of the finder), with the APR by the width of a new position on top (`gauge`).
 */
export function gaugeFinderPools(scan: GaugeScan, names: GaugeFinderNames, minTvlUsd: number): FinderPool[] {
  const pools: FinderPool[] = [];
  const { chainId, dex } = scan.target;
  for (const read of scan.pools) {
    const numbers = gaugePoolNumbers(read, scan);
    if (!numbers || !(numbers.tvlUsd >= minTvlUsd)) continue;
    const symbol0 = scan.tokens.get(read.token0)!.symbol;
    const symbol1 = scan.tokens.get(read.token1)!.symbol;
    const tokens = [read.token0, read.token1];
    const kind = classify(`${symbol0}-${symbol1}`, chainId, tokens);
    if (!kind) continue;
    const active = Number(read.liquidity);
    const stakedShare = active > 0 ? Math.min(Number(read.stakedLiquidity) / active, 1) : 0;
    const apyReward = numbers.rewardsUsdYear !== undefined ? (numbers.rewardsUsdYear / numbers.tvlUsd) * 100 : undefined;
    // Aero, up.: the fees only unstaked liquidity keeps, staked liquidity's share goes to the voters
    const keeps = keepsFees(scan.target);
    const feesKept = keeps ? 1 : 1 - stakedShare;
    const apyBase = numbers.lpFeesUsdYear !== undefined ? ((numbers.lpFeesUsdYear * feesKept) / numbers.tvlUsd) * 100 : undefined;
    const apy = (apyReward ?? 0) + (apyBase ?? 0);
    if (!Number.isFinite(apy) || apy > MAX_APY) continue;
    const feesUsdDay = numbers.lpFeesUsdYear !== undefined && read.unstakedFee < 1 ? numbers.lpFeesUsdYear / 365 / (1 - read.unstakedFee) : undefined;
    pools.push({
      id: `chain:${chainId}:${read.address.toLowerCase()}`,
      chain: names.chain,
      chainId,
      project: names.project,
      dex: dexName(names.project),
      pair: `${symbol0}/${symbol1}`,
      tokens,
      tickSpacing: read.tickSpacing,
      // PancakeSwap's pools are told apart by their fee tier (the pill shows "0,05 %", not the tick spacing)
      ...(keeps ? { fee: read.fee } : {}),
      categories: kind.categories,
      kind: kind.kind,
      tvlUsd: numbers.tvlUsd,
      apy,
      apyBase: round(apyBase),
      apyReward: round(apyReward),
      volumeUsd1d: numbers.volumeUsdDay,
      feesUsd1d: feesUsdDay,
      networkId: chainId,
      bot: dex,
      url: names.url(read.address),
      address: read.address,
      sources: ['chain'],
      gauge: {
        tick: round(numbers.tickApr),
        rewardsUsdYear: round(numbers.rewardsUsdYear),
        feesUsdYear: round(numbers.lpFeesUsdYear),
        ranges: GAUGE_RANGES.map((percent) => {
          const there = numbers.liquidityUsd(percent);
          const bookedApr = round(there.bookedApr);
          return { percent, stakedUsd: round(there.staked) ?? 0, activeUsd: round(there.active) ?? 0, ...(bookedApr !== undefined ? { bookedApr } : {}) };
        }),
        ...(read.usualLiquidity !== undefined || read.usualStaked !== undefined ? { usual: true } : {}),
        ...(read.usualLiquidity ? { momentShare: round(Number(read.liquidity) / read.usualLiquidity) } : {}),
        ...(read.fee > 0 && read.unstakedFee < 1 ? { feeKept: (read.fee / 1_000_000) * (read.lpFeeShare ?? 1 - read.unstakedFee) } : {}),
        stakedShare: Math.round(stakedShare * 1000) / 1000,
        reward: names.reward,
        ...(scan.target.masterChef ? { farm: 'masterchef' as const } : scan.target.algebraFarms ? { farm: 'algebra' as const } : {}),
        // Ramses V3: the gauge pays every position in range, read from the chain
        ...(scan.target.voter ? { plain: 'position' as const, rewardsFromChain: true, swapFee: read.fee } : {}),
        ...(read.lpFeeShare !== undefined ? { lpFeeShare: read.lpFeeShare } : {}),
      },
    });
  }
  return pools;
}

/** What the APR by range takes of a pool's numbers: its fees a day and its rewards (an APR on its TVL). */
export type EarningPool = Pick<FinderPool, 'feesUsd1d' | 'apyBase' | 'apyReward' | 'apy' | 'tvlUsd' | 'narrowReward'>;

/** A pool's price and the liquidity at the price, read for the finder's APR by range (a pool without a gauge). */
export interface PoolDepth {
  tick: number;
  sqrtPriceX96: bigint;
  tickSpacing: number;
  /** All the liquidity at the price. */
  liquidity: bigint;
  decimals0: number;
  decimals1: number;
  /** Dollar prices where the app knows them (one is enough: the other follows from the pool's price). */
  usd0?: number;
  usd1?: number;
  /** What everybody but this pool says they cost, where that was asked: it is no witness to its own price. */
  elsewhere?: [number | undefined, number | undefined];
  /** What the pool holds now, raw (undefined where its tokens do not lie at the pool: Uniswap V4 with liquidity at the price). */
  held0?: bigint;
  held1?: bigint;
  /** The pool's address (Uniswap V4: its id) and its swap fee now, in millionths. */
  address?: string;
  fee?: number;
  /** Uniswap V4 pool with a hook: what a swap there costs now, and what of it the hook keeps. */
  hook?: HookFee;
  /** The share of the swap fee its positions get, read at the pool. */
  lpFeeShare?: number;
  /** What a unit of liquidity in range earned in fees over the last day, by the pool's books (src/pool-books.ts). */
  growth?: BookGrowth;
  /** What was traded in it in the 24 hours up to now, where that was asked. */
  live?: LiveTrading;
}

/** What the pool holds now in dollars; undefined where that or both prices are not known. */
export function depthDollars(depth: PoolDepth): number | undefined {
  if (depth.held0 === undefined || depth.held1 === undefined) return undefined;
  const root = sqrtPriceX96ToNumber(depth.sqrtPriceX96);
  const price = root * root * 10 ** (depth.decimals0 - depth.decimals1);
  const usd = heldDollars({ amount: depth.held0, decimals: depth.decimals0, usd: depth.usd0 }, { amount: depth.held1, decimals: depth.decimals1, usd: depth.usd1 }, price);
  return usd !== undefined && Number.isFinite(usd) ? usd : undefined;
}

/** Dollars of two balances of a pool; a price that is not known follows from the pool's (whole B per whole A). */
export function heldDollars(
  a: { amount: bigint; decimals: number; usd?: number },
  b: { amount: bigint; decimals: number; usd?: number },
  priceAB: number,
): number | undefined {
  const usdB = b.usd ?? (a.usd !== undefined && priceAB > 0 ? a.usd / priceAB : undefined);
  const usdA = a.usd ?? (usdB !== undefined && priceAB > 0 ? usdB * priceAB : undefined);
  if (usdA === undefined || usdB === undefined) return undefined;
  return (Number(a.amount) / 10 ** a.decimals) * usdA + (Number(b.amount) / 10 ** b.decimals) * usdB;
}

/**
 * Who gets the rewards a source counts for a pool without a gauge read from the chain: positions in a farm, staked
 * positions (`gauge`, Hybra), or every position in range.
 */
export type PlainRewards = { symbol?: string; farm: boolean; gauge?: boolean };

/**
 * Less of a pool's money than this within ±10 % of the price is as good as none (emptyAtPrice): HAVANA/USDT holds 1.3
 * million dollars and 1.12 $ there, and would show 658 % for every width. A position over all prices has 5 % of its
 * money there. Of 2,500 pools (29.12.2026) 36 lie below, 7 of them traded; the next traded one has ten times as much.
 */
const LEAST_AT_PRICE = 0.0001;

/**
 * The APR by the width of a new position in a pool whose rewards the app does not read from the chain (Uniswap,
 * SushiSwap, PancakeSwap without farm, Algebra, Pharaoh …): the fees of the last day (as "Gebühren/Tag" shows them)
 * and the rewards DefiLlama or Merkl count, shared by the liquidity at the price as it grows with the width, like
 * Aero's table. Undefined without a dollar price for either token.
 */
export function poolDepthGauge(depth: PoolDepth, pool: EarningPool, rewards: PlainRewards, widths: readonly number[] = FINDER_RANGES): GaugeAprs | undefined {
  const sqrtP = sqrtPriceX96ToNumber(depth.sqrtPriceX96);
  // price of token0 in token1 (whole tokens)
  const price = sqrtP * sqrtP * 10 ** (depth.decimals0 - depth.decimals1);
  const usd1 = depth.usd1 ?? (depth.usd0 !== undefined && price > 0 ? depth.usd0 / price : undefined);
  const usd0 = depth.usd0 ?? (usd1 !== undefined ? usd1 * price : undefined);
  if (usd0 === undefined || usd1 === undefined || !(usd0 > 0) || !(usd1 > 0) || !(depth.tickSpacing > 0)) return undefined;
  const active = Number(depth.liquidity);
  const fees = feesPerDay(pool) * 365;
  let rewardsYear = pool.apyReward !== undefined && pool.apyReward > 0 ? (pool.apyReward / 100) * pool.tvlUsd : undefined;
  if (pool.narrowReward !== undefined && pool.narrowReward > 0) {
    // Supernova: DefiLlama's APR is over the value of the liquidity in the one tick spacing around the price
    const lower = Math.floor(depth.tick / depth.tickSpacing) * depth.tickSpacing;
    const step = active * unitValue(sqrtP, lower, lower + depth.tickSpacing, usd0, usd1, depth.decimals0, depth.decimals1);
    rewardsYear = step > 0 ? (pool.narrowReward / 100) * step : undefined;
  }
  const perUnit = (percent: number) => {
    const { tickLower, tickUpper } = rangeFromPercent(depth.tick, depth.tickSpacing, percent, percent);
    return unitValue(sqrtP, tickLower, tickUpper, usd0, usd1, depth.decimals0, depth.decimals1);
  };
  const nobody = !(active > 0 && active * perUnit(10) >= pool.tvlUsd * LEAST_AT_PRICE);
  const booked = depth.growth ? growthUsd(depth.growth, usd0, usd1, depth.decimals0, depth.decimals1) * 365 : undefined;
  // (where nobody is at the price there is nothing to hold the books against: only those that looked at the ticks count)
  const grown = booked !== undefined && (nobody ? depth.growth!.near === true : believable(depth.growth!, booked, Number.isFinite(fees) && active > 0 ? fees / active : undefined)) ? booked : undefined;
  const feesYear = Number.isFinite(fees) && (fees > 0 || grown === undefined) ? fees : grown !== undefined ? grown * active : undefined;
  if (feesYear === undefined && rewardsYear === undefined) return undefined;
  return {
    feesUsdYear: round(feesYear),
    rewardsUsdYear: round(rewardsYear),
    ranges: widths.map((percent) => {
      const per = perUnit(percent);
      // (never rounded to nothing: the card would take that for a pool nobody is in)
      const there = nobody || !(active > 0) ? 0 : Math.max(0.01, round(active * per) ?? 0);
      const bookedApr = grown !== undefined && per > 0 ? round((grown / per) * 100) : undefined;
      // the rewards go to the liquidity in range (a farm: the farmed part, here taken as all of it)
      return { percent, stakedUsd: there, activeUsd: there, ...(bookedApr !== undefined ? { bookedApr } : {}) };
    }),
    stakedShare: 1,
    reward: rewards.symbol ?? '',
    plain: rewards.gauge ? 'gauge' : rewards.farm ? 'farm' : 'position',
  };
}

/**
 * A Meteora DLMM pair, read for the finder's APR by range: its bin step and the dollar value of one bin's liquidity at
 * the price (the median of the bins around the active one; one bin can be nearly empty or very full).
 */
export interface BinDepth {
  binStep: number;
  binUsd: number;
  /** What the pair holds now, in dollars (undefined without a price of its own for either token). */
  heldUsd?: number;
  /** The pair's address. */
  address?: string;
  /** What was traded in it in the 24 hours up to now, where that was asked. */
  live?: LiveTrading;
}

/**
 * The APR by width of a new position in a Meteora pair, like poolDepthGauge with bins instead of ticks: the bot puts a
 * position on the bins of ±percent (`binsForPercent`: at least one each side, at most 34), the fees of a bin go to the
 * liquidity in it. A position worth A over n bins next to bins of B each gets A / (n · B + A) of the fees, as long as
 * the price stays inside; the bins above the price hold token X, worth less at the price now than their liquidity.
 */
export function binDepthGauge(depth: BinDepth, pool: EarningPool, rewards: PlainRewards, widths: readonly number[] = FINDER_RANGES): GaugeAprs | undefined {
  if (!(depth.binStep > 0)) return undefined;
  // (no liquidity at the price: nothing to share with, but also nothing to go by; the card says so, emptyAtPrice)
  const fees = feesPerDay(pool) * 365;
  const rewardsYear = pool.apyReward !== undefined && pool.apyReward > 0 ? (pool.apyReward / 100) * pool.tvlUsd : undefined;
  if (!Number.isFinite(fees) && rewardsYear === undefined) return undefined;
  const step = 1 + depth.binStep / 10_000;
  const counts: number[] = [];
  const lying = (percent: number) => {
    const { side } = binsForPercent(percent, depth.binStep);
    // the active bin and the bins below (token Y) are worth their liquidity, a bin k above (token X) 1/step^k of it
    let bins = 1 + side;
    for (let k = 1; k <= side; k++) bins += step ** -k;
    return { count: 2 * side + 1, usd: Math.max(depth.binUsd, 0) * bins };
  };
  const nobody = !(lying(10).usd >= pool.tvlUsd * LEAST_AT_PRICE);
  const ranges = widths.map((percent) => {
    const { count, usd } = lying(percent);
    counts.push(count);
    const there = nobody || !(usd > 0) ? 0 : Math.max(0.01, round(usd) ?? 0);
    return { percent, stakedUsd: there, activeUsd: there };
  });
  return {
    feesUsdYear: Number.isFinite(fees) ? round(fees) : undefined,
    rewardsUsdYear: round(rewardsYear),
    ranges,
    stakedShare: 1,
    reward: rewards.symbol ?? '',
    plain: 'position',
    bins: { step: depth.binStep, counts },
  };
}
