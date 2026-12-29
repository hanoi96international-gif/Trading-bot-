// APR of a range as aero.xyz shows it: AERO emissions for staked liquidity, trading fees for unstaked liquidity.
// Read on-chain from the "tapes" of the Aero contracts: the gauge tape records the emissions of every gauge, the
// pool tape the swap fees of every pool. Values are instantaneous estimates (current liquidity, current prices,
// emission and fee rate of the last 24 hours) and assume the price stays inside the range.
import { Contract, type Provider, ZeroAddress, getAddress, isError } from 'ethers';
import { sqrtPriceAtTick } from './math.ts';
import { MULTICALL3 } from './multicall.ts';

const YEAR_SECONDS = 365 * 24 * 3600;
/** Look-back windows tried in this order (seconds). */
const WINDOWS = [86_400, 21_600, 3_600];
/**
 * The tape rates are averages over hours: read again after this long at most (and after a twelfth of the window
 * they were measured over), not in every check of the bot. Liquidity and prices are read fresh each time.
 */
const TAPE_RATES_MAX_AGE_MS = 10 * 60_000;

const GAUGE_TAPE_ABI = [
  'function observe(address gauge, uint48[] secondsAgo) view returns (tuple(uint112 cumulativeEffective, uint112 cumulativeCredited, uint32 blockTimestamp)[])',
];
const POOL_TAPE_ABI = [
  'function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 secondsPerStakedLiquidityCumulativeX128, uint40 blockTimestamp, uint32 swapCount, int24 closeTick, uint160 secondsPerLiquidityCumulativeX128, uint48 volatilityCorrob, uint120 cumulativeVolume0, uint120 cumulativeVolume1, uint120 cumulativeFee0, uint120 cumulativeFee1, uint120 cumulativeMevVolume0, uint120 cumulativeMevVolume1, uint120 cumulativeMevFee0, uint120 cumulativeMevFee1)[])',
];
const TAPE_OWNER_ABI = ['function clGaugeTape() view returns (address)', 'function clPoolTape() view returns (address)'];
const APR_POOL_ABI = [
  'function liquidity() view returns (uint128)',
  'function stakedLiquidity() view returns (uint128)',
  'function unstakedFee() view returns (uint24)',
];
const APR_GAUGE_ABI = ['function gaugeFactory() view returns (address)'];

/**
 * Token the gauges pay out, per chain: on Base (root chain) the AERO token itself, on the other chains the
 * receipt token that is redeemed for AERO (deployment-addresses of github.com/dromos-labs/metadex-public).
 */
export const REWARD_TOKENS: Record<string, string> = {
  '8453': '0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee',
  '10': '0xbdEaeA5205d16f34Cb40038052d91235D87B4C54',
  '42161': '0x436a085B2751cB87db270FFa66f8d698F87bEC82',
  '1': '0x9e148C5716b5aAdCFD3B71cEAE9EE7a9e22C29E2',
  '57073': '0x9e148C5716b5aAdCFD3B71cEAE9EE7a9e22C29E2',
  '4663': '0x9e148C5716b5aAdCFD3B71cEAE9EE7a9e22C29E2',
  '5042': '0x20077cC0d5E385A0Fe9C91bbC7DC744f51559307',
};

/** Emission and fee rates of a pool, raw token units per second. */
export interface PoolRates {
  liquidity: number;
  stakedLiquidity: number;
  /** Share of the fees of unstaked liquidity that goes to the voters (0 … 1). */
  unstakedFee: number;
  /** Reward token (smallest unit) per second the gauge emits; undefined without gauge or gauge tape. */
  emissionsPerSecond?: number;
  emissionWindow?: number;
  fees0PerSecond?: number;
  fees1PerSecond?: number;
  feeWindow?: number;
}

export interface Prices {
  usd0: number;
  usd1: number;
  decimals0: number;
  decimals1: number;
  /** Dollar price of the reward token; undefined if unknown. */
  rewardUsd?: number;
  rewardDecimals: number;
}

export interface Apr {
  /** AERO emissions in % per year for staked liquidity; undefined if not computable. */
  aero?: number;
  /** Trading fees in % per year for unstaked liquidity. */
  fees?: number;
}

/** Dollar value of one unit of liquidity in [tickLower, tickUpper) at the price sqrtP (raw, token1 per token0). */
export function liquidityUnitValue(sqrtP: number, tickLower: number, tickUpper: number, prices: Prices): number {
  const sqrtA = sqrtPriceAtTick(tickLower);
  const sqrtB = sqrtPriceAtTick(tickUpper);
  const s = Math.min(Math.max(sqrtP, sqrtA), sqrtB);
  const amount0 = (sqrtB - s) / (s * sqrtB);
  const amount1 = s - sqrtA;
  return (amount0 / 10 ** prices.decimals0) * prices.usd0 + (amount1 / 10 ** prices.decimals1) * prices.usd1;
}

/**
 * APR of a position with `liquidity` worth `valueUsd`. `otherActive` and `otherStaked` are the pool's active and
 * staked liquidity at the current tick without this position.
 */
export function aprOf(
  liquidity: number,
  valueUsd: number,
  inRange: boolean,
  otherActive: number,
  otherStaked: number,
  rates: PoolRates,
  prices: Prices,
): Apr {
  const result: Apr = {};
  const valid = valueUsd > 0 && liquidity > 0;
  if (rates.emissionsPerSecond !== undefined && prices.rewardUsd !== undefined) {
    const yearly = (rates.emissionsPerSecond / 10 ** prices.rewardDecimals) * prices.rewardUsd * YEAR_SECONDS;
    result.aero = valid && inRange ? ((yearly * liquidity) / (Math.max(otherStaked, 0) + liquidity) / valueUsd) * 100 : 0;
  }
  if (rates.fees0PerSecond !== undefined && rates.fees1PerSecond !== undefined) {
    const yearly =
      ((rates.fees0PerSecond / 10 ** prices.decimals0) * prices.usd0 +
        (rates.fees1PerSecond / 10 ** prices.decimals1) * prices.usd1) *
      YEAR_SECONDS *
      (1 - rates.unstakedFee);
    result.fees = valid && inRange ? ((yearly * liquidity) / (Math.max(otherActive, 0) + liquidity) / valueUsd) * 100 : 0;
  }
  return result;
}

/** Reads the rates from the pool, the gauge and the tapes of the Aero contracts. */
interface TapeRates {
  at: number;
  maxAgeMs: number;
  emissions?: { perSecond: number; window: number };
  fees?: { fee0: number; fee1: number; window: number };
}

export class AprReader implements GaugeRatesReader {
  private poolTape?: Contract | null;
  private readonly gaugeTapes = new Map<string, Contract | null>();
  /** Factory of each gauge (fixed for a gauge); null: the gauge has none. */
  private readonly gaugeFactories = new Map<string, string | null>();
  /** Last tape rates per pool and gauge. */
  private readonly tapeRates = new Map<string, TapeRates>();

  constructor(
    private readonly provider: Provider,
    private readonly clFactory: string,
  ) {}

  async rates(poolAddress: string, gaugeAddress: string, now = Date.now()): Promise<PoolRates> {
    const pool = new Contract(poolAddress, APR_POOL_ABI, this.provider);
    const key = `${poolAddress}:${gaugeAddress}`;
    const cached = this.tapeRates.get(key);
    // liquidity always fresh, the tapes (hour-long averages) only when the last reading is old; all in one round
    const [liquidity, stakedLiquidity, unstakedFee, tapes] = await Promise.all([
      pool.liquidity() as Promise<bigint>,
      (pool.stakedLiquidity() as Promise<bigint>).catch(zeroIfMissing),
      (pool.unstakedFee() as Promise<bigint>).catch(zeroIfMissing),
      cached && now - cached.at >= 0 && now - cached.at < cached.maxAgeMs ? cached : this.readTapes(key, poolAddress, gaugeAddress, now),
    ]);
    const rates: PoolRates = {
      liquidity: Number(liquidity),
      stakedLiquidity: Number(stakedLiquidity),
      unstakedFee: Number(unstakedFee) / 1_000_000,
    };
    const { emissions, fees } = tapes;
    if (emissions) {
      rates.emissionsPerSecond = emissions.perSecond;
      rates.emissionWindow = emissions.window;
    }
    if (fees) {
      rates.fees0PerSecond = fees.fee0;
      rates.fees1PerSecond = fees.fee1;
      rates.feeWindow = fees.window;
    }
    return rates;
  }

  /** Reads both tapes; kept only when both answered (a network error is not "no data"). */
  private async readTapes(key: string, poolAddress: string, gaugeAddress: string, now: number): Promise<TapeRates> {
    const [emissions, fees] = await Promise.all([this.emissions(gaugeAddress), this.fees(poolAddress)]);
    const windows = [emissions?.window, fees?.window].filter((window): window is number => window !== undefined);
    const maxAgeMs = Math.min(TAPE_RATES_MAX_AGE_MS, ...windows.map((window) => (window * 1000) / 12));
    const tapes: TapeRates = { at: now, maxAgeMs, emissions, fees };
    this.tapeRates.set(key, tapes);
    return tapes;
  }

  private async emissions(gaugeAddress: string): Promise<{ perSecond: number; window: number } | undefined> {
    if (gaugeAddress === ZeroAddress) return undefined;
    const tape = await this.gaugeTape(gaugeAddress);
    if (!tape) return undefined;
    for (const window of WINDOWS) {
      try {
        const [now, then] = (await tape.observe(gaugeAddress, [0, window])) as {
          cumulativeEffective: bigint;
          blockTimestamp: bigint;
        }[];
        const seconds = Number(now!.blockTimestamp) - Number(then!.blockTimestamp);
        if (Number(then!.blockTimestamp) === 0 || seconds < 600) continue;
        const delta = now!.cumulativeEffective - then!.cumulativeEffective;
        return { perSecond: delta > 0n ? Number(delta) / seconds : 0, window: seconds };
      } catch (error) {
        // the tape refused this window: try a shorter one; a network error keeps the last APR (caller)
        if (!isDefinite(error)) throw error;
      }
    }
    return undefined;
  }

  private async fees(poolAddress: string): Promise<{ fee0: number; fee1: number; window: number } | undefined> {
    const tape = await this.getPoolTape();
    if (!tape) return undefined;
    for (const window of WINDOWS) {
      try {
        const [now, then] = (await tape.observe(poolAddress, [0, window])) as {
          blockTimestamp: bigint;
          cumulativeFee0: bigint;
          cumulativeFee1: bigint;
        }[];
        // zeroed observations: the tape has no history for the pool (yet) or not that far back
        if (Number(now!.blockTimestamp) === 0) return undefined;
        if (Number(then!.blockTimestamp) === 0) continue;
        const seconds = Number(now!.blockTimestamp) - Number(then!.blockTimestamp);
        if (seconds < 600) continue;
        const fee0 = now!.cumulativeFee0 - then!.cumulativeFee0;
        const fee1 = now!.cumulativeFee1 - then!.cumulativeFee1;
        return { fee0: Number(fee0 > 0n ? fee0 : 0n) / seconds, fee1: Number(fee1 > 0n ? fee1 : 0n) / seconds, window: seconds };
      } catch (error) {
        // pool younger than the window: try a shorter one; a network error keeps the last APR (caller)
        if (!isDefinite(error)) throw error;
      }
    }
    return undefined;
  }

  private async gaugeTape(gaugeAddress: string): Promise<Contract | null> {
    let factory = this.gaugeFactories.get(gaugeAddress);
    if (factory === undefined) {
      try {
        factory = getAddress(await new Contract(gaugeAddress, APR_GAUGE_ABI, this.provider).gaugeFactory());
      } catch (error) {
        if (!isDefinite(error)) throw error;
        factory = null;
      }
      this.gaugeFactories.set(gaugeAddress, factory);
    }
    if (factory === null) return null;
    if (!this.gaugeTapes.has(factory)) {
      let tape: Contract | null = null;
      try {
        const address = getAddress(await new Contract(factory, TAPE_OWNER_ABI, this.provider).clGaugeTape());
        if (address !== ZeroAddress) tape = new Contract(address, GAUGE_TAPE_ABI, this.provider);
      } catch (error) {
        // only a factory without tape is remembered; a network hiccup is asked again next time
        if (!isDefinite(error)) throw error;
      }
      this.gaugeTapes.set(factory, tape);
    }
    return this.gaugeTapes.get(factory)!;
  }

  private async getPoolTape(): Promise<Contract | null> {
    if (this.poolTape === undefined) {
      let tape: Contract | null = null;
      try {
        const address = getAddress(await new Contract(this.clFactory, TAPE_OWNER_ABI, this.provider).clPoolTape());
        if (address !== ZeroAddress) tape = new Contract(address, POOL_TAPE_ABI, this.provider);
      } catch (error) {
        if (!isDefinite(error)) throw error;
      }
      this.poolTape = tape;
    }
    return this.poolTape;
  }
}

const CLASSIC_RATE_ABI = ['function rewardRate() view returns (uint256)', 'function periodFinish() view returns (uint256)'];

/** What the rebalancer asks for the APR of a pool with gauge. */
export interface GaugeRatesReader {
  rates(poolAddress: string, gaugeAddress: string, now?: number): Promise<PoolRates>;
}

/**
 * Rates of the first Slipstream (up.): emissions are the gauge's reward rate until its period ends, fees are
 * measured from the pool's fee growth. That growth is per unit of unstaked liquidity and already net of the share
 * the voters get (CLPool.calculateFees), so the fee rate counts as if all active liquidity earned it, without
 * unstakedFee: aprOf then gives a position growth × its liquidity, as the pool pays it.
 */
export class ClassicGaugeReader implements GaugeRatesReader {
  private readonly feeGrowth: FeeGrowthReader;

  /**
   * `hybra`: Hybra's gauges (src/hybra.ts) keep the reward period to the pool (rewardRate and periodFinish of the
   * pool, synced by the gauge) and pay rHYBR, worth `redeemShare` HYBR each when redeemed: the emissions count at that.
   */
  constructor(
    private readonly provider: Provider,
    private readonly clock: () => number = () => Date.now(),
    private readonly hybra?: { redeemShare(gauge: string): Promise<number> },
  ) {
    this.feeGrowth = new FeeGrowthReader(provider, clock);
  }

  async rates(poolAddress: string, gaugeAddress: string): Promise<PoolRates> {
    const pool = new Contract(poolAddress, APR_POOL_ABI, this.provider);
    const source = gaugeAddress === ZeroAddress ? undefined : new Contract(this.hybra ? poolAddress : gaugeAddress, CLASSIC_RATE_ABI, this.provider);
    // Hybra's pools give unstaked liquidity none of the fees (unstakedFee 100 %, the rest goes to the voters with the
    // staked part): known at once, without measuring the fee growth (which then stands still)
    const noFees = this.hybra ? ((pool.unstakedFee() as Promise<bigint>).then((fee) => fee >= 1_000_000n).catch(() => false)) : false;
    const [stakedLiquidity, emission, share, none] = await Promise.all([
      (pool.stakedLiquidity() as Promise<bigint>).catch(zeroIfMissing),
      source ? (Promise.all([source.rewardRate(), source.periodFinish()]) as Promise<[bigint, bigint]>) : undefined,
      this.hybra && gaugeAddress !== ZeroAddress ? this.hybra.redeemShare(gaugeAddress) : 1,
      noFees,
    ]);
    const fees = none ? { liquidity: Number(await pool.liquidity()), fees0PerSecond: 0, fees1PerSecond: 0 } : await this.feeGrowth.rates(poolAddress);
    const rates: PoolRates = { ...fees, stakedLiquidity: Number(stakedLiquidity), unstakedFee: 0 };
    if (emission) {
      const [rate, finish] = emission;
      rates.emissionsPerSecond = Number(finish) * 1000 > this.clock() ? Number(rate) * share : 0;
    }
    return rates;
  }
}

const FEE_GROWTH_ABI = [
  'function liquidity() view returns (uint128)',
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
];
/** Fee growth is measured over at least this long before a fee APR is shown (seconds). */
const FEE_GROWTH_MIN_WINDOW = 600;
const FEE_GROWTH_MAX_WINDOW = 86_400;
const Q128 = 2 ** 128;
/**
 * How far back the first reading looks for a sample of the past (seconds, tried in this order): an hour, 20 minutes,
 * just over the minimum. Public nodes keep the state of the last blocks only (live 18.12.2026: Base, BNB Chain, OP,
 * Avalanche, Unichain an hour and more, Arbitrum 30 minutes, Ethereum 12 minutes, Polygon and Robinhood Chain none).
 */
const PAST_SAMPLE_AGES = [3600, 1200, 660] as const;
/** Blocks between the two headers the block time is taken from. */
const BLOCK_TIME_SPAN = 1000;

interface FeeGrowthSample {
  at: number;
  growth0: bigint;
  growth1: bigint;
}

/** Reads active liquidity and global fee growth of a pool by its key, now or at a past block. */
export type FeeGrowthRead = (pool: string, blockTag?: number) => Promise<[bigint, bigint, bigint]>;

/**
 * Fee rates of pools without tapes (Uniswap V3): the pool's fee growth per unit of liquidity (feeGrowthGlobal) is
 * sampled at every reading; the rate is the growth between the oldest sample of the last 24 hours and now, times
 * the active liquidity. The first reading of a pool also asks, in the background, for its fee growth at a block of the
 * past (an hour ago, else less), so the fee APR is there from the next reading on; a node without that state leaves it
 * to the measuring, whose first rate comes after FEE_GROWTH_MIN_WINDOW. So does a node that answers an old block with
 * the newest state (HyperEVM's RPCs, December 2026): Multicall3's getBlockNumber() at that block tells. Samples live in
 * memory (a restart of the app looks back again).
 */
export class FeeGrowthReader {
  private readonly samples = new Map<string, FeeGrowthSample[]>();
  /** Pools whose past was looked for in this run (once each, it worked or not). */
  private readonly pastAsked = new Set<string>();
  /** The lookups for the past still running. */
  private readonly lookingBack = new Map<string, Promise<void>>();

  /**
   * `read` gives active liquidity and global fee growth of a pool by its key (at a block, if given); by default it
   * asks the pool contract at that address (Uniswap V3 and its forks). Uniswap V4 passes its StateView reader (pools
   * keyed by id).
   */
  constructor(
    private readonly provider: Provider,
    private readonly now: () => number = () => Date.now(),
    private readonly read?: FeeGrowthRead,
  ) {}

  private readAt(poolAddress: string, blockTag?: number): Promise<[bigint, bigint, bigint]> {
    if (this.read) return this.read(poolAddress, blockTag);
    const pool = new Contract(poolAddress, FEE_GROWTH_ABI, this.provider);
    const at = blockTag !== undefined ? [{ blockTag }] : [];
    return Promise.all([pool.liquidity(...at), pool.feeGrowthGlobal0X128(...at), pool.feeGrowthGlobal1X128(...at)]) as Promise<
      [bigint, bigint, bigint]
    >;
  }

  async rates(poolAddress: string): Promise<PoolRates> {
    const [liquidity, growth0, growth1] = await this.readAt(poolAddress);
    if (!this.pastAsked.has(poolAddress)) {
      this.pastAsked.add(poolAddress);
      // in the background: the check of the position does not wait for it, the next reading has the rate
      this.lookingBack.set(
        poolAddress,
        this.pastSample(poolAddress).then((past) => {
          this.lookingBack.delete(poolAddress);
          if (!past) return;
          const list = this.samples.get(poolAddress) ?? [];
          const at = this.now() / 1000 - past.age;
          if (!list.length || at < list[0]!.at) list.unshift({ at, growth0: past.growth0, growth1: past.growth1 });
          this.samples.set(poolAddress, list);
        }),
      );
    }
    const at = this.now() / 1000;
    const list = this.samples.get(poolAddress) ?? [];
    while (list.length > 1 && at - list[1]!.at >= FEE_GROWTH_MAX_WINDOW) list.shift();
    const last = list[list.length - 1];
    // one sample a minute is plenty; the oldest one decides the window
    if (!last || at - last.at >= 60) list.push({ at, growth0, growth1 });
    this.samples.set(poolAddress, list);
    const rates: PoolRates = { liquidity: Number(liquidity), stakedLiquidity: 0, unstakedFee: 0 };
    const oldest = list[0]!;
    const seconds = at - oldest.at;
    if (seconds >= FEE_GROWTH_MIN_WINDOW) {
      // fee growth wraps around in the contract (unchecked arithmetic): a negative difference is a wrap
      const delta = (now: bigint, then: bigint) => (now >= then ? now - then : now + (1n << 256n) - then);
      const active = Number(liquidity);
      rates.fees0PerSecond = (Number(delta(growth0, oldest.growth0)) / Q128 / seconds) * active;
      rates.fees1PerSecond = (Number(delta(growth1, oldest.growth1)) / Q128 / seconds) * active;
      rates.feeWindow = Math.round(seconds);
    }
    return rates;
  }

  /** Waits for the lookups of the past still running (tests; the app does not wait). */
  async settled(): Promise<void> {
    await Promise.all(this.lookingBack.values());
  }

  /**
   * The pool's fee growth at a block of the past and how long ago that was (by the chain's clock, from the newest
   * block): the block time from two headers, then the oldest of PAST_SAMPLE_AGES the node still has the state of.
   * Undefined if none (a node keeps only the newest state, a young local chain): measuring starts now.
   */
  private async pastSample(poolAddress: string): Promise<{ age: number; growth0: bigint; growth1: bigint } | undefined> {
    try {
      const latest = await this.provider.getBlock('latest');
      if (!latest || latest.number < 2) return undefined;
      const back = Math.min(BLOCK_TIME_SPAN, latest.number - 1);
      const earlier = await this.provider.getBlock(latest.number - back);
      if (!earlier || !(latest.timestamp > earlier.timestamp)) return undefined;
      const blockTime = (latest.timestamp - earlier.timestamp) / back;
      for (const age of PAST_SAMPLE_AGES) {
        const number = Math.max(1, latest.number - Math.ceil(age / blockTime));
        try {
          const [block, [, growth0, growth1], ranAt] = await Promise.all([
            this.provider.getBlock(number),
            this.readAt(poolAddress, number),
            this.blockOfCall(number),
          ]);
          if (!block) continue;
          // the node answered with the state of another block (its newest): no past to look back to
          if (ranAt !== undefined && ranAt !== number) return undefined;
          const seconds = latest.timestamp - block.timestamp;
          // the chain is younger than that (a test chain), or its blocks came slower: measuring needs it this old
          if (seconds < FEE_GROWTH_MIN_WINDOW) return undefined;
          return { age: seconds, growth0, growth1 };
        } catch {
          // the node no longer has the state of that block: a younger one
        }
      }
    } catch {
      // no headers: measuring starts now
    }
    return undefined;
  }

  /**
   * The block an eth_call at this block ran at, by Multicall3's getBlockNumber(); undefined if that cannot be told (no
   * Multicall3 on the chain, a node that refuses the call).
   */
  private async blockOfCall(number: number): Promise<number | undefined> {
    try {
      const answer = await this.provider.call({ to: MULTICALL3, data: GET_BLOCK_NUMBER, blockTag: number });
      return answer.length === 66 ? Number(BigInt(answer)) : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Multicall3's getBlockNumber(): the number of the block the call runs in. */
const GET_BLOCK_NUMBER = '0x42cbb15c';

/**
 * A pool without the function counts as 0. A network error is passed on: with 0 staked liquidity in its place, the
 * whole emission of the gauge would look like it went to this one position (an APR far too high).
 */
function zeroIfMissing(error: unknown): bigint {
  if (isDefinite(error)) return 0n;
  throw error;
}

/**
 * The contract itself answered (revert, no such function): unlike a network error, asking again changes nothing.
 * ethers turns every error answer to an eth_call into CALL_EXCEPTION, also "rate limit" or "header not found" of
 * the node: a real revert carries revert data or says "revert". BAD_DATA also stands for a broken RPC answer
 * ("missing response"); only a call result that does not fit the ABI is final.
 */
export function isDefinite(error: unknown): boolean {
  if (isError(error, 'CALL_EXCEPTION')) {
    if (typeof error.data === 'string') return true;
    const answer = (error.info as { error?: { message?: unknown } } | undefined)?.error?.message;
    return typeof answer === 'string' && /revert/i.test(answer);
  }
  return isError(error, 'BAD_DATA') && typeof (error.info as { method?: unknown } | undefined)?.method === 'string';
}

/** What the chain's machine says of a call that failed without a revert: also an answer of the contract. */
const MACHINE_SAYS_NO = /opcode|out ?of ?gas|gas required|stack ?(?:under|over)flow|invalid jump|jump ?dest|\b[er]?vm\b.{0,20}(?:error|exception|halt)/i;

/**
 * The contract says no to a call: it has no such function, or refuses it. A node in trouble says CALL_EXCEPTION too
 * (isDefinite), with words of its own: that is no answer. On 27.12.2026 the pool directory took the "too many requests"
 * of Base's node for "no such function", and left 77 pools of Aero, Uniswap, PancakeSwap and SushiSwap out for 90 days.
 */
export function contractSaysNo(error: unknown): boolean {
  if (isDefinite(error)) return true;
  if (!isError(error, 'CALL_EXCEPTION')) return false;
  const answer = (error.info as { error?: { message?: unknown } } | undefined)?.error?.message;
  return typeof answer === 'string' && MACHINE_SAYS_NO.test(answer);
}
