// The finder's numbers of a pool against two sources that do not depend on the list it came from: what the pool holds
// now (read from the chain) and what was traded in it in the 24 hours up to now (DexScreener; Orca and Raydium
// themselves). The lists lag: DefiLlama's are up to a day old and wrong for some DEXes. Measured on 23.12.2026
// (notes/apr-pruefung): BROK/SOL on Meteora 112,266 % with 1.9 million $ traded, where 525 $ were left of it;
// WAVAX/USDC on Avalanche 9.5 % on 3.6 million $, where 1.06 million $ earn the same fees; SPCX/USDG on Uniswap V4 of
// Robinhood Chain 0.02 % with 30 $ traded instead of 46,557 $.
import type { DexId } from './dexes.ts';
import { lpShare } from './pool-sources.ts';
import { type FinderPool, MIN_TVL_USD, SAME_TVL, feesPerDay } from './pools.ts';

/** The last six hours' trades as a pace against the whole day (1: as busy as the day; the day holds them, so 4 at most). */
export const paceOf = (sixHoursUsd: number, dayUsd: number): number => (dayUsd > 0 ? Math.min(4, (Math.min(sixHoursUsd, dayUsd) / dayUsd) * 4) : 0);

/** What was traded in a pool in the 24 hours up to now. */
export interface LiveTrading {
  volumeUsd1d?: number;
  /** Fees of these 24 hours for the liquidity, where the DEX itself names them (Orca, Raydium). */
  feesUsd1d?: number;
  /** Trading of the last 6 hours over the day's average (1: the same, 0: none any more). */
  recent?: number;
  /** What was traded in the last hour. */
  hourUsd?: number;
  /** What DexScreener says the pool holds. */
  tvlUsd?: number;
}

/** The fees of a day count as the source's up to this factor: DexScreener misses a part of the trades of some DEXes. */
export const SAME_FEES = 2;
/** With less than this share left, and the APR gone with it, a pool is emptied. */
export const EMPTIED_SHARE = 0.5;
/**
 * With less than this share left it is in any case, on Solana or where nothing is known of the trading. (On the other
 * chains DefiLlama counts some living pools up to 30 times too high: AERO/USDC on Uniswap V3, 103,517 $ for 3,534 $.)
 */
const EMPTIED_SURELY = 0.15;
/** Fees above the source's need trading in the last 6 hours too: DexScreener has days of 30 million $ in a dead pool. */
const STILL_TRADED = 0.1;
/** Below this a source's volume says nothing of the share the liquidity gets. */
const MIN_VOLUME_USD = 1_000;
/**
 * Trading of the last 6 hours at this part of the day's average is nothing special: at night it was at 0.44 in the
 * middle of all pools and at 0.29 or less in every fourth (23.12.2026, 13 h UTC). Less than that cuts the fees of a
 * pool that has less in it than counted; on Solana, where the money was taken out, any slowing down does.
 */
const QUIET = 0.25;
/** DEXes whose fees go to the liquidity in every pool: with the fee tier the volume alone gives the fees. */
export const FEE_TIER_DEXES: ReadonlySet<DexId> = new Set<DexId>(['uniswap-v3', 'uniswap-v4', 'pancake-v3', 'sushi-v3', 'fluxion', 'project-x', 'hyperswap-v3', 'community-v3', 'agni']);
/** DEXes on Algebra: what their positions get of the fees is set pool by pool. */
const POOL_SHARE_DEXES: ReadonlySet<DexId> = new Set<DexId>(['quickswap-v3', 'camelot-v3', 'nest-cl', 'alandale', 'blackhole-clmm', 'thena-integral', 'kittenswap', 'supernova-cl']);
/** What a pool's chain says of it now. */
export interface PoolNow {
  /** What the pool holds, in dollars. */
  heldUsd?: number;
  /** Its swap fee in millionths. */
  fee?: number;
  /** The share of the swap fee the positions of the pool get, read from it. */
  lpFeeShare?: number;
  live?: LiveTrading;
}

const known = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value >= 0;
const apart = (a: number, b: number, factor: number) => a > b * factor || b > a * factor;

/** The fees behind the APR shown (`feesUsd1d` and the volume can be of two sources). */
const feesOfApr = (pool: FinderPool): number => feesPerDay({ ...pool, feesUsd1d: undefined });

/**
 * GeckoTerminal names no fee but in the pool's name, and Ramses changes the fee of its pools: PONS/WETH, there "1%",
 * took 0.1 % on 23.12.2026 (1,939 % APR instead of 190 %). The fees of such a list with the fee of the chain, and with the
 * share its positions get there (QQQ/USDG a half, most others three quarters). The pool put right carries both (`fee`,
 * `lpShare`): the next look must not take them off once more (on 29.12.2026 PONS/WETH had 88.8 % in the list, and 7.1 %
 * as soon as its card was read).
 */
function withChainFee(pool: FinderPool, fees: number, fee: number | undefined, lpFeeShare: number | undefined): number | undefined {
  if (pool.bot !== 'ramses-v3' || pool.sources?.[0] !== 'geckoterminal' || !fee || !pool.fee) return undefined;
  const taken = pool.lpShare ?? lpShare(pool.bot, pool.fee, pool.chainId ?? '');
  return ((fees * fee) / pool.fee) * (lpFeeShare === undefined || !(taken > 0) ? 1 : lpFeeShare / taken);
}

/**
 * What the liquidity gets of the fees of QuickSwap and Camelot is set pool by pool (23.12.2026: 85 % in most, all of them
 * in MYST/USDC on Polygon). KyberSwap names the whole fees, the others are reckoned with the usual share: here with the
 * share read from the pool (`lpShare` tells it, a pool put right once stays). The pools of Algebra Integral with a gauge
 * or a farm leave their positions nothing: a list that only names the volume does not know that (Alandale's WETH/SPY
 * showed 27 % of fees on 26.12.2026, all of them the voters'); DefiLlama does.
 */
function withPoolShare(pool: FinderPool, fees: number, lpFeeShare: number | undefined): number | undefined {
  if (lpFeeShare === undefined || !pool.bot) return undefined;
  if (lpFeeShare === 0) return 0;
  if (!POOL_SHARE_DEXES.has(pool.bot) || (pool.bot !== 'quickswap-v3' && pool.bot !== 'camelot-v3' && pool.sources?.[0] === 'defillama')) return undefined;
  const taken = pool.lpShare ?? (pool.sources?.[0] === 'kyberswap' ? 1 : lpShare(pool.bot, pool.fee ?? 0, pool.chainId ?? ''));
  return taken > 0 ? (fees * lpFeeShare) / taken : undefined;
}

/** The fees of the last 24 hours by the live trading; undefined where it does not tell them. */
function liveFees(pool: FinderPool, live: LiveTrading | undefined, counted: number): number | undefined {
  if (known(live?.feesUsd1d)) return live.feesUsd1d;
  if (!known(live?.volumeUsd1d)) return undefined;
  const volume = pool.volumeUsd1d;
  // the part of the volume the liquidity gets, as the source has it (dynamic fees, the protocol's or the voters' share)
  if (known(volume) && volume >= MIN_VOLUME_USD) return live.volumeUsd1d * (counted / volume);
  if (pool.bot && FEE_TIER_DEXES.has(pool.bot) && pool.fee !== undefined && pool.chainId) {
    return ((live.volumeUsd1d * pool.fee) / 1_000_000) * lpShare(pool.bot, pool.fee, pool.chainId);
  }
  return undefined;
}

/**
 * A DEX's own numbers of the day where another source saw more of the trades: Raydium's statistics had 77 % of the
 * turnover of its largest pool (WSOL/USDC, 23.12.2026; notes/apr-pruefung/solana-umsatz.ts), Orca's all of it. More
 * than SAME_FEES apart one of the two is wrong, and the DEX's own stay.
 */
export function wholeDay<T extends Pick<LiveTrading, 'volumeUsd1d' | 'feesUsd1d'>>(own: T, other: LiveTrading | undefined): T {
  const [had, all] = [own.volumeUsd1d, other?.volumeUsd1d];
  if (!known(had) || !known(all) || !known(own.feesUsd1d) || !(had > 0) || all <= had || all > had * SAME_FEES) return own;
  return { ...own, volumeUsd1d: all, feesUsd1d: (own.feesUsd1d * all) / had };
}

/**
 * The fees of the last 24 hours as the pool books them: what was traded, times its fee, times the share it leaves its
 * positions, both read from the pool. Against the books of 111 pools on 23.12.2026 this was off by 1 % in the middle
 * and by 6 % for every tenth, where the sources were off by 39 to 51 % for every tenth (Uniswap V4's protocol share
 * not taken off, days that are not over).
 */
function bookedFees(pool: FinderPool, { fee, lpFeeShare, live }: PoolNow): number | undefined {
  // (a fee of 0 is one: some Uniswap V4 pools leave their positions nothing, whatever is traded)
  if (!pool.bot || !FEE_TIER_DEXES.has(pool.bot) || fee === undefined || lpFeeShare === undefined || !known(live?.volumeUsd1d)) return undefined;
  return ((live.volumeUsd1d * fee) / 1_000_000) * lpFeeShare;
}

/**
 * The pool with its numbers of now where its source is off: `tvlUsd`, volume, fees and the APRs of the last day, with
 * `check` telling what was put right. Fees known better than the source's by less than SAME_FEES are taken without a
 * word (no `check`). The same object while nothing better is known. The means of 7 and 30 days stay the source's.
 */
export function checkedPool(pool: FinderPool, now: PoolNow): FinderPool {
  const { heldUsd: read, fee, lpFeeShare, live } = now;
  // where the chain names no dollars DexScreener does: on Solana without Jupiter's prices, and for Uniswap V4, whose
  // tokens lie in one contract for all pools. Worked out from the ticks of 16 V4 pools on 23.12.2026 it was right to
  // 4 %, where KyberSwap's TVL was 0.3 to 76 times that (notes/apr-pruefung/v4-bestand.ts)
  const heldUsd = read ?? (pool.solana || pool.bot === 'uniswap-v4' ? live?.tvlUsd : undefined);
  const countedUsd = pool.tvlUsd;
  if (!(countedUsd > 0)) return pool;
  // the chain says something else than the source; if DexScreener agrees with the source, the app's price of a token is
  // off (but nothing is nothing at any price)
  const agrees = known(live?.tvlUsd) && live.tvlUsd >= countedUsd * SAME_TVL && live.tvlUsd * SAME_TVL <= countedUsd && read !== 0;
  const less = known(heldUsd) && heldUsd < countedUsd * SAME_TVL && !agrees;
  const more = known(heldUsd) && heldUsd * SAME_TVL > countedUsd && !agrees;
  const tvlUsd = less || more ? heldUsd! : countedUsd;

  // what the APR shown counts, and the fees of its whole day
  const shown = feesOfApr(pool);
  const seen = known(live?.volumeUsd1d) || known(live?.feesUsd1d);
  // (nobody tells the trading now: what was reckoned with it last time stays)
  const listed = (seen ? pool.dayFeesUsd : undefined) ?? shown;
  const shared = withPoolShare(pool, listed, lpFeeShare);
  const onChain = withChainFee(pool, listed, fee, lpFeeShare);
  const countedFees = shared ?? onChain ?? listed;
  const booked = bookedFees(pool, now);
  let fresh = booked ?? liveFees(pool, live, countedFees);
  if (fresh !== undefined && fresh > countedFees && live?.recent !== undefined && live.recent < STILL_TRADED) fresh = undefined;
  // a difference of less than one point of APR is not worth a word
  const traded = fresh !== undefined && apart(fresh, countedFees, SAME_FEES) && Math.abs(fresh - countedFees) * 36_500 > tvlUsd;
  // (Orca and Raydium name the fees of the day themselves; Orca's are the chain's, notes/apr-pruefung/README.md)
  const exact = fresh !== undefined && (booked !== undefined || (pool.solana !== undefined && known(live?.feesUsd1d)));
  let fees = fresh !== undefined && (traded || exact) ? fresh : countedFees;
  const whole = fees;
  const slowed = seen && pool.dayFeesUsd !== undefined;
  if (less || slowed) {
    // less in it than counted: taken out since, or never there. DefiLlama counts Solana's pools right, so there it was
    // taken out, and the rest earns at most its part of the fees; the same where nothing is known of the trading.
    // Elsewhere the fees go on as the trading does
    if (seen) fees *= Math.min(1, (live?.recent ?? 1) / (pool.solana ? 1 : QUIET));
    if (less && (!seen || pool.solana || heldUsd! < MIN_TVL_USD)) fees = Math.min(fees, (countedFees * heldUsd!) / countedUsd);
  }
  const otherFee = shared === undefined && apart(countedFees, listed, 1.1);
  const silent = !less && !more && !traded && !otherFee;
  // the pool names its own fee: KyberSwap's of a Uniswap V4 pool has Uniswap's part in it, others change theirs
  const ownFee = fee !== undefined && pool.fee !== undefined && fee !== pool.fee ? { fee } : undefined;
  if (silent && !((exact || shared !== undefined || onChain !== undefined || slowed) && Math.abs(fees - shown) > shown * 0.005)) return ownFee ? { ...pool, ...ownFee } : pool;

  // Merkl's APR is on the liquidity Merkl counts; the other rewards are dollars, shared by the money that is there
  const merkl = Math.min(pool.merkl?.apr ?? 0, pool.apyReward ?? 0);
  const spread = (reward: number) => merkl + (tvlUsd > 0 ? ((reward - merkl) * countedUsd) / tvlUsd : 0);
  const apyBase = tvlUsd > 0 ? (fees * 36_500) / tvlUsd : 0;
  // all of the source's APR that is not fees (some name no rewards of their own)
  const apy = apyBase + spread(Math.max(merkl, pool.apy - (shown * 36_500) / countedUsd));
  const share = less ? heldUsd! / countedUsd : 1;
  // a pool nobody traded in had no APR to lose
  const lost = apy < pool.apy * EMPTIED_SHARE && (pool.volumeUsd1d ?? MIN_VOLUME_USD) >= MIN_VOLUME_USD;
  const emptied = less && (heldUsd! < MIN_TVL_USD || (share < EMPTIED_SURELY && (!seen || pool.solana !== undefined)) || (share < EMPTIED_SHARE && lost));
  const volumeUsd1d = known(live?.volumeUsd1d) && (traded || less || exact) ? live.volumeUsd1d : pool.volumeUsd1d;
  const { dayFeesUsd: _, ...rest } = pool;
  return {
    ...rest,
    tvlUsd,
    apy,
    ...(pool.apyBase !== undefined || fees > 0 ? { apyBase } : {}),
    ...(pool.apyReward !== undefined ? { apyReward: spread(pool.apyReward) } : {}),
    ...(volumeUsd1d !== undefined ? { volumeUsd1d } : {}),
    feesUsd1d: fees,
    ...(seen && !pool.solana && fees < whole ? { dayFeesUsd: whole } : {}),
    ...(!seen && pool.dayFeesUsd !== undefined && shown > 0 ? { dayFeesUsd: (pool.dayFeesUsd * fees) / shown } : {}),
    ...(shared !== undefined || (onChain !== undefined && lpFeeShare !== undefined) ? { lpShare: lpFeeShare } : {}),
    ...ownFee,
    ...(silent
      ? {}
      : {
          check: {
            countedUsd,
            countedApy: pool.apy,
            ...(volumeUsd1d !== pool.volumeUsd1d && traded ? { countedVolumeUsd: pool.volumeUsd1d ?? 0 } : {}),
            emptied,
          },
        }),
  };
}
