// Profit and loss of a position over time intervals, from value samples taken by the bot.
import { type EarningsView, earningsView, entryCost, joinEarnings, paidIn, sumEarnings, takenOut } from './earnings.ts';
import type { PositionLook, Stats, StatsSample } from './state.ts';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const MAX_SAMPLES = 1000;

export const INTERVALS = [
  { key: 'tag', label: '1 Tag', ms: DAY },
  { key: 'woche', label: '1 Woche', ms: 7 * DAY },
  { key: 'monat', label: '1 Monat', ms: 30 * DAY },
  { key: 'jahr', label: '1 Jahr', ms: 365 * DAY },
  { key: 'gesamt', label: 'Gesamt', ms: Number.POSITIVE_INFINITY },
] as const;

export type IntervalKey = (typeof INTERVALS)[number]['key'];

export interface PnlValue {
  key: IntervalKey;
  label: string;
  /** Change of value plus payouts minus gas, in the unit of the stats. */
  amount: number;
  /** Value at the start of the interval. */
  base: number;
  percent?: number;
  /** The position is younger than the interval: the value covers the time since the start only. */
  partial: boolean;
}

export function emptyStats(unit: string, now: number): Stats {
  return { unit, since: now, gas: 0, gasEth: 0, payout: 0, samples: [] };
}

/** Adds a sample at most once an hour; older samples are thinned out to one per day. */
export function addSample(stats: Stats, value: number, now: number): void {
  const last = stats.samples[stats.samples.length - 1];
  if (last && now - last.t < HOUR) return;
  stats.samples.push(sampleOf(stats, value, now));
  stats.samples = thin(stats.samples, now);
}

/** A sample of the record as it stands. */
export function sampleOf(stats: Stats, value: number, now: number): StatsSample {
  const { earn } = stats;
  return { t: now, v: value, g: stats.gas, p: stats.payout, ...(earn ? { e: earn.fees + earn.rewards, h: earn.hold } : {}) };
}

const KEEP_MS = 5 * 60_000;
const KEEP_SHARE = 0.002;

/** Keeps the value just read in the record, every five minutes or when it moved by 0.2 %. True: the record is to be saved. */
export function keepValue(stats: Stats, sample: StatsSample): boolean {
  const before = stats.last;
  if (before && sample.t - before.t < KEEP_MS && sample.p === before.p && Math.abs(sample.v - before.v) <= KEEP_SHARE * Math.abs(before.v)) return false;
  stats.last = sample;
  return true;
}

/** The newest value known: the last sample, the one kept since, or `live` (this run of the app knows it, nothing else). */
export function newestValue<T extends { t: number }>(stats: Stats, live?: T): StatsSample | T | undefined {
  let newest: StatsSample | T | undefined = stats.samples[stats.samples.length - 1];
  for (const other of [stats.last, live]) if (other && (!newest || other.t > newest.t)) newest = other;
  return newest;
}

/** Gas of an ended position that nobody could price while its bot ran, at the price of the coin now. True: the record changed. */
export function settleGas(stats: Stats, usd: number): boolean {
  if (!stats.gasOpen || stats.unit !== 'USD' || !(usd > 0)) return false;
  const paid = stats.gasOpen * usd;
  stats.gas += paid;
  const last = stats.samples[stats.samples.length - 1];
  if (last) last.g += paid;
  delete stats.gasOpen;
  return true;
}

/** The record of a position that is over: the newest value is its last sample. */
export function closeRecord(stats: Stats, live?: StatsSample): Stats {
  const copy = JSON.parse(JSON.stringify(stats)) as Stats;
  const newest = newestValue(stats, live);
  if (newest && newest.t > (copy.samples[copy.samples.length - 1]?.t ?? 0)) copy.samples.push({ ...newest });
  delete copy.last;
  return copy;
}

/** What opening a position in the app took out of the wallet, in dollars: the tokens, swaps, fees and rents that stay away. */
export interface Opening {
  at: number;
  usd: number;
}

/** What opening a position may have taken out of the wallet, as a share of what arrived in it. */
const OPENING_SHARE_MIN = 0.97;
const OPENING_SHARE_MAX = 2;

/**
 * The record of a position opened in the app begins with what it took out of the wallet, not with what arrived in it:
 * the way in is the first cost. `value`: what it is worth at the first look. Call it right after that look's `observe`.
 * `exact`: the sum is from the transactions themselves (Solana), not from the wallet's balances before and after.
 */
export function recordOpening(stats: Stats, opening: Opening, value: number, exact = false): boolean {
  if (stats.unit !== 'USD' || stats.opened || !(opening.usd > 0) || !(value > 0)) return false;
  // a first look that was faster than the sum of the opening is only the second sample
  const first = stats.samples[0];
  if (first && first.t < opening.at) return false;
  // measured at the wallet: something else moving there at the same time would show as a cost or a gain
  const worth = first?.v ?? value;
  const share = opening.usd / worth;
  if (!exact && (share < OPENING_SHARE_MIN || share > OPENING_SHARE_MAX)) return false;
  const [gas, payout] = [first?.g ?? stats.gas, first?.p ?? stats.payout];
  stats.since = opening.at;
  stats.opened = true;
  stats.samples.unshift({ t: opening.at, v: opening.usd, g: gas, p: payout });
  if (stats.earn) {
    stats.earn.base = { v: opening.usd, g: gas, p: payout };
    entryCost(stats.earn, opening.usd - worth);
  }
  return true;
}

/**
 * Money put in: `paid` is what it took out of the wallet (swaps and fees included), `arrived` what the position is worth
 * more. Holding would have the tokens that arrived; the difference is what the way in cost.
 */
export function bookIncrease(stats: Stats, paid: number, arrived: { amount0: number; amount1: number; value: number }): void {
  stats.payout -= paid;
  if (!stats.earn) return;
  paidIn(stats.earn, arrived.amount0, arrived.amount1, arrived.value);
  entryCost(stats.earn, paid - arrived.value);
}

/** Open fees or rewards that fell below this share of what they were have been collected. */
const CLAIMED_SHARE = 0.5;

/**
 * Money that went in or out since the last look though the bot did nothing (on the DEX's page, in another app): booked
 * like the bot's own, so it is neither profit nor loss. Returns the amounts, undefined if there were none. Keeps the
 * look for the next time.
 */
export function bookForeignFlows(stats: Stats, now: PositionLook): { paid: number; taken: number; claimed: number } | undefined {
  const before = stats.look;
  stats.look = now;
  if (!before || before.id !== now.id) return undefined;
  const [had, has] = [Number(before.liquidity), Number(now.liquidity)];
  let paid = 0;
  let taken = 0;
  if (had > 0 && has > 0 && before.liquidity !== now.liquidity) {
    // the tokens of the liquidity that came or went, at the prices of now
    const share = (has - had) / has;
    const amount0 = now.amount0 * share;
    const amount1 = now.amount1 * share;
    const value = amount0 * now.price0 + amount1 * now.price1;
    if (value > 0) {
      paid = value;
      stats.payout -= value;
      if (stats.earn) paidIn(stats.earn, amount0, amount1, value);
    } else {
      taken = -value;
      stats.payout += taken;
      if (stats.earn) takenOut(stats.earn, taken, now);
    }
  }
  const gone = (was: number, is: number, price: number | undefined) => (was > 0 && is < was * CLAIMED_SHARE && price !== undefined ? was * price : 0);
  const claimed =
    gone(before.fees0, now.fees0, now.price0) + gone(before.fees1, now.fees1, now.price1) + gone(before.rewards, now.rewards, now.priceReward ?? before.priceReward);
  stats.payout += claimed;
  return paid || taken || claimed ? { paid, taken, claimed } : undefined;
}

/** Fees and rewards of the last `ms`; undefined without a record of them. A younger record: all it has. */
export function earnedWithin(stats: Stats, ms: number, now: number): number | undefined {
  const { earn } = stats;
  if (!earn) return undefined;
  let base = 0;
  for (const sample of stats.samples) {
    if (sample.t > now - ms) break;
    if (sample.e !== undefined) base = sample.e;
  }
  return earn.fees + earn.rewards - base;
}

function thin(samples: Stats['samples'], now: number): Stats['samples'] {
  const recent = samples.filter((sample) => now - sample.t <= 2 * DAY);
  const older = samples.filter((sample) => now - sample.t > 2 * DAY);
  const perDay = new Map<number, Stats['samples'][number]>();
  for (const sample of older) perDay.set(Math.floor(sample.t / DAY), sample); // the last one of each day
  // the first sample stays: it is the base for "Gesamt"
  const first = samples[0];
  const kept = [...perDay.values()];
  if (first && now - first.t > 2 * DAY && kept[0] !== first) kept.unshift(first);
  const result = [...kept, ...recent];
  // capped, but never without the first sample
  return result.length > MAX_SAMPLES ? [result[0]!, ...result.slice(-(MAX_SAMPLES - 1))] : result;
}

/** Profit or loss for each interval, with `current` as the value now. */
export function profitAndLoss(stats: Stats, current: number, now: number): PnlValue[] {
  const first = stats.samples[0];
  if (!first) return [];
  return INTERVALS.map(({ key, label, ms }) => {
    const start = now - ms;
    let base = first;
    for (const sample of stats.samples) {
      if (sample.t <= start) base = sample;
      else break;
    }
    const amount = current - base.v + (stats.payout - base.p) - (stats.gas - base.g);
    // money put in since then is part of what the result is measured by
    const money = base.v + Math.max(0, base.p - stats.payout);
    return {
      key,
      label,
      amount,
      base: money,
      percent: money > 0 ? (amount / money) * 100 : undefined,
      partial: Number.isFinite(ms) && first.t > start,
    };
  });
}

/** A position for the total: one the bot manages now (with its value now) or one that ended (its last sample). */
export interface PnlSource {
  stats: Stats;
  /** Value now; unset for a position that ended (its last sample is its final value). */
  current?: number;
  /** The coin its chain takes gas in ("ETH"): for gas nobody could price yet. */
  coin?: string;
}

/**
 * Profit and loss of several positions together (same unit), also of positions that ended. The amount is the sum
 * of the positions' amounts within the interval. The percent relates it to the money that was in the positions
 * during the interval (Modified Dietz): value at the start of the interval, plus positions added later and minus
 * positions that ended, each weighted by the share of the interval it was in. So money that moved from an ended
 * position into a new one counts once, not twice.
 */
export function totalProfitAndLoss(sources: PnlSource[], now: number): PnlValue[] {
  const used = sources.filter((source) => source.stats.samples.length > 0);
  if (!used.length) return [];
  const firstAt = Math.min(...used.map((source) => source.stats.samples[0]!.t));
  const result: PnlValue[] = [];
  for (const { key, label, ms } of INTERVALS) {
    // before the first sample there is nothing to weigh: a day of which an hour is recorded counts as that hour, or the
    // money of a new position would count for a twenty-fourth and its percentage show twenty-four times too much
    const start = Math.max(firstAt, now - ms);
    const length = Math.max(1, now - start);
    let amount = 0;
    let base = 0;
    let invested = 0;
    let counted = 0;
    for (const { stats, current } of used) {
      const samples = stats.samples;
      const first = samples[0]!;
      const end = current === undefined ? samples[samples.length - 1]! : { t: now, v: current, g: stats.gas, p: stats.payout };
      if (end.t <= start && current === undefined) continue; // ended before the interval
      let from = first;
      if (first.t <= start) {
        for (const sample of samples) {
          if (sample.t <= start) from = sample;
          else break;
        }
        base += from.v;
        invested += from.v;
      } else {
        // added during the interval: its money counts for the part of the interval it was in
        invested += (from.v * (now - from.t)) / length;
      }
      if (current === undefined) invested -= (end.v * (now - end.t)) / length;
      amount += end.v - from.v + (end.p - from.p) - (end.g - from.g);
      counted++;
    }
    if (!counted) continue;
    result.push({
      key,
      label,
      amount,
      base,
      percent: invested > 0 ? (amount / invested) * 100 : undefined,
      partial: Number.isFinite(ms) && firstAt > now - ms,
    });
  }
  return result;
}

/** Result of a position that ended: from its first to its last sample. */
export function finalResult(stats: Stats): { amount: number; percent?: number; from: number; to: number; earnings?: EarningsView } | undefined {
  const first = stats.samples[0];
  const last = stats.samples[stats.samples.length - 1];
  if (!first || !last) return undefined;
  const amount = last.v - first.v + (last.p - first.p) - (last.g - first.g);
  return {
    amount,
    percent: first.v > 0 ? (amount / first.v) * 100 : undefined,
    from: first.t,
    to: last.t,
    ...(stats.earn ? { earnings: earningsView(stats.earn, last.v, stats.gas, stats.payout, last.t) } : {}),
  };
}

/** A position's result for the page: live, or as last recorded while it cannot be valued (`asOf`). */
export interface PositionResult {
  /** 'USD', or the symbol of token1 without a dollar price. */
  unit: string;
  pnl: PnlValue[];
  /** Value the result was reckoned with. */
  value: number;
  /** Start of the record (first value). */
  since: number;
  /** Rebalances the record went through (0 or unset: none, or not known). */
  rebalances?: number;
  /**
   * The value is an older one, of this time: after a start of the app (also after an update) until the position is read,
   * while its chain does not answer, and during a rebalance (its tokens are on their way then). Gas since is in the
   * result; what was paid out or put in since is taken off or added to the value, it is no profit or loss.
   */
  asOf?: number;
  /** Gas (in the chain's coin) paid while no price for it was known: not in the result yet. */
  gasOpen?: number;
  /** Taken apart: earned, paid, against just holding (its record may be younger than the result's). */
  earnings?: EarningsView;
}

/** The result with the value now, or (without one) with the last one known: `last` or the newest sample. */
export function positionResult(stats: Stats | undefined, now: number, current?: number, last?: { t: number; v: number; p?: number }): PositionResult | undefined {
  const first = stats?.samples[0];
  if (!stats || !first) return undefined;
  const known = newestValue(stats, last)!;
  // the value was read before the last payouts (or deposits): without them it would count that money twice
  const value = current ?? Math.max(0, known.v - (stats.payout - (known.p ?? stats.payout)));
  return {
    unit: stats.unit,
    pnl: profitAndLoss(stats, value, now),
    value,
    since: first.t,
    ...(current === undefined ? { asOf: known.t } : {}),
    ...(stats.gasOpen ? { gasOpen: stats.gasOpen } : {}),
    ...(stats.earn ? { earnings: earningsView(stats.earn, value, stats.gas, stats.payout, now) } : {}),
  };
}

/** The result with the number of rebalances in the history of a position (entries of other kinds name theirs). */
export function withRebalances(result: PositionResult | undefined, history: readonly { kind?: string }[] | undefined): PositionResult | undefined {
  return result && { ...result, rebalances: (history ?? []).filter((entry) => entry.kind === undefined || entry.kind === 'rebalance').length };
}

/** A new position takes the place of an ended one in the same pool within this time … */
const SUCCESSOR_MAX_GAP_MS = 7 * DAY;
/** … and with a value at most this many times larger or smaller. */
const SUCCESSOR_MAX_RATIO = 2;

/**
 * How well a position whose record starts at `first` fits as the successor of one whose record ends at `last` (same
 * pool): 0 is best, undefined does not fit (it started before, much later, or with quite another value).
 */
export function successorScore(last: { t: number; v: number }, first: { t: number; v: number }): number | undefined {
  if (first.t < last.t || first.t - last.t > SUCCESSOR_MAX_GAP_MS || !(last.v > 0) || !(first.v > 0)) return undefined;
  const ratio = Math.abs(Math.log(first.v / last.v));
  return ratio <= Math.log(SUCCESSOR_MAX_RATIO) ? ratio : undefined;
}

/** Beyond this difference between two records' values, money was put in or taken out in between (no profit or loss). */
const JOIN_FLOW_SHARE = 0.2;
/** The same where it is known what the first one held: the change of the prices is taken off then. */
const JOIN_FLOW_SHARE_KNOWN = 0.05;

/** What was put in (+) or taken out (−) between the end of one record and the beginning of the next one. */
function joinFlow(before: Stats, after: Stats, last: number, first: number): number {
  const [held, then] = [before.look, after.look];
  if (held && then) {
    const rewards = held.rewards * (then.priceReward ?? held.priceReward ?? 0);
    const kept = (held.amount0 + held.fees0) * then.price0 + (held.amount1 + held.fees1) * then.price1 + rewards;
    const shown = (held.amount0 + held.fees0) * held.price0 + (held.amount1 + held.fees1) * held.price1 + held.rewards * (held.priceReward ?? 0);
    // what the look leaves out of the value (leftovers) stays as it was
    const expected = kept + Math.max(0, last - shown);
    return expected > 0 && Math.abs(first - expected) > JOIN_FLOW_SHARE_KNOWN * expected ? first - expected : 0;
  }
  return Math.abs(first - last) > JOIN_FLOW_SHARE * last ? first - last : 0;
}

/**
 * One record out of two: a position that was closed and opened again (a rebalance on another device or on the DEX's
 * page, a move to another pool, taken out of the app and added again) goes on with its first value, not from zero. What
 * the value changed in between is part of the result; a larger difference (`joinFlow`) counts as money put in or taken
 * out, unless the bot moved the position itself (`moved`: nothing else went in). Undefined if they do not fit.
 */
export function joinStats(before: Stats, after: Stats, moved = false): Stats | undefined {
  const last = before.samples[before.samples.length - 1];
  const first = after.samples[0];
  if (!last || !first || before.unit !== after.unit || first.t < last.t) return undefined;
  const flow = moved ? 0 : joinFlow(before, after, last.v, first.v);
  // gas and payouts of the first record go on counting: the second one's start at its end
  const gas = before.gas - first.g;
  const payout = before.payout - flow - first.p;
  const earn = joinEarnings(before.earn, after.earn, gas, payout);
  const earned = before.earn && after.earn ? { e: before.earn.fees + before.earn.rewards, h: before.earn.hold } : { e: 0, h: 0 };
  const onward = (sample: StatsSample): StatsSample => ({
    t: sample.t,
    v: sample.v,
    g: sample.g + gas,
    p: sample.p + payout,
    ...(sample.e === undefined ? {} : { e: sample.e + earned.e, h: (sample.h ?? 0) + earned.h }),
  });
  return {
    unit: before.unit,
    since: before.since,
    gas: after.gas + gas,
    gasEth: after.gasEth + before.gasEth,
    ...(before.gasOpen || after.gasOpen ? { gasOpen: (before.gasOpen ?? 0) + (after.gasOpen ?? 0) } : {}),
    payout: after.payout + payout,
    samples: [
      ...before.samples,
      ...after.samples.map(onward),
    ],
    ...(after.last ? { last: onward(after.last) } : {}),
    ...(earn ? { earn } : {}),
    ...(before.opened ? { opened: true } : {}),
    ...(after.look ? { look: after.look } : {}),
  };
}

/** The positions behind a total: their records with the value now, and how many of which kind. */
export interface ResultSources {
  list: PnlSource[];
  value: number;
  positions: number;
  ended: number;
  /** Positions without a dollar price or a value yet: not in it. */
  skipped: number;
  /** Positions in it with their last value known (not read yet since the start, or in the middle of a rebalance). */
  older: number;
}

export interface ResultTotal extends Omit<ResultSources, 'list'> {
  unit: string;
  pnl: PnlValue[];
  /** All positions' earnings and costs together, as far as they are recorded. */
  earnings?: EarningsView;
  /** Gas paid while no price for it was known, by coin: not in the result yet. */
  gasOpen?: Record<string, number>;
}

/** Profit and loss of all positions of `sources` together (only those valued in dollars). */
export function resultTotal(sources: ResultSources, now: number): ResultTotal | undefined {
  const pnl = totalProfitAndLoss(sources.list, now);
  if (!pnl.length) return undefined;
  const { list, value, positions, ended, skipped, older } = sources;
  const parts = list.flatMap(({ stats, current }) => {
    const last = stats.samples[stats.samples.length - 1];
    const view = earningsView(stats.earn, current ?? last?.v ?? 0, stats.gas, stats.payout, current === undefined ? (last?.t ?? now) : now);
    return stats.earn && view ? [{ record: stats.earn, view }] : [];
  });
  const earnings = sumEarnings(parts);
  const gasOpen: Record<string, number> = {};
  for (const { stats, coin = 'ETH' } of list) if (stats.gasOpen) gasOpen[coin] = (gasOpen[coin] ?? 0) + stats.gasOpen;
  return { unit: 'USD', pnl, value, positions, ended, skipped, older, ...(earnings ? { earnings } : {}), ...(Object.keys(gasOpen).length ? { gasOpen } : {}) };
}
