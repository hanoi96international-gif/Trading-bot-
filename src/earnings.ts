// What a position earned: fees and rewards since the record began, what gas and swaps cost, and the result against just
// holding the tokens it began with. Read from the position's open fees and rewards at every look (whatever the DEX), so
// no step of an operation has to book anything: what is open grows until it is collected, then begins again near zero.

export interface OpenEarnings {
  /** The position they belong to (a rebalance opens another one). */
  id: string;
  fees0: number;
  fees1: number;
  rewards: number;
}

/** What holding compares with: tokens of the pair and an amount of money (rewards that were open at the start). */
export interface Holding {
  /** The pair's tokens as at the start, plus what the user paid in, less the share taken out since. */
  amount0: number;
  amount1: number;
  rest: number;
  /** Value at the start, plus what was paid in since. */
  start: number;
  /** Value taken out since. */
  paid: number;
  /** Result of holding before this stretch (another position of the same record: pools order their tokens differently). */
  before: number;
}

/** All amounts in the unit of the record, valued when they were earned or paid. */
export interface Earnings {
  since: number;
  fees: number;
  rewards: number;
  /** Swaps of rebalances and compounds against the price right before (fee, price impact); gas is in the stats. */
  swaps: number;
  /** What putting the money in cost: opening the position in the app and adding to it (swaps, fees, rents that stay away). */
  entry?: number;
  /** Result of just holding, at the last look. */
  hold: number;
  holding: Holding;
  /** Value, gas and payouts of the record when it began (it may be younger than the profit and loss). */
  base: { v: number; g: number; p: number };
  open: OpenEarnings;
  /** Value × time (ms), and when it was added up last: for the yearly rate. */
  valueTime: number;
  at: number;
}

/** One look at a position. */
export interface EarningsLook {
  open: OpenEarnings;
  /** Everything it holds in the pair's tokens: liquidity, open fees, leftovers. */
  total0: number;
  total1: number;
  /** Prices in the unit of the record; the reward's may be unknown. */
  price0: number;
  price1: number;
  priceReward?: number;
  /** Total value, rewards included. */
  value: number;
}

/** A small step back is a correction of the reading (a rate that moved); beyond this share the rest was collected. */
const COLLECTED_SHARE = 0.5;

/** What one kind of open earnings grew by since the last look. */
export function accrued(before: number, now: number): number {
  return now >= before * COLLECTED_SHARE ? now - before : now;
}

function heldValue(holding: Holding, look: { price0: number; price1: number }): number {
  return holding.amount0 * look.price0 + holding.amount1 * look.price1 + holding.rest;
}

function holdResult(holding: Holding, look: { price0: number; price1: number }): number {
  return holding.before + heldValue(holding, look) + holding.paid - holding.start;
}

/** Adds a look to the record (or begins it). `gas` and `payout`: the stats' sums so far. */
export function observe(record: Earnings | undefined, look: EarningsLook, now: number, gas: number, payout: number): Earnings {
  if (!record) {
    return {
      since: now,
      fees: 0,
      rewards: 0,
      swaps: 0,
      hold: 0,
      holding: {
        amount0: look.total0,
        amount1: look.total1,
        rest: look.value - look.total0 * look.price0 - look.total1 * look.price1,
        start: look.value,
        paid: 0,
        before: 0,
      },
      base: { v: look.value, g: gas, p: payout },
      open: { ...look.open, rewards: look.priceReward === undefined ? 0 : look.open.rewards },
      valueTime: 0,
      at: now,
    };
  }
  const same = record.open.id === look.open.id;
  const before = same ? record.open : { fees0: 0, fees1: 0, rewards: 0 };
  record.fees += accrued(before.fees0, look.open.fees0) * look.price0 + accrued(before.fees1, look.open.fees1) * look.price1;
  // rewards without a price now wait for the next look with one
  let rewards = before.rewards;
  if (look.priceReward !== undefined) {
    record.rewards += accrued(before.rewards, look.open.rewards) * look.priceReward;
    rewards = look.open.rewards;
  }
  record.open = { ...look.open, rewards };
  record.hold = holdResult(record.holding, look);
  record.valueTime += look.value * Math.max(0, now - record.at);
  record.at = now;
  return record;
}

/** The user paid tokens in: holding would have them as well. */
export function paidIn(record: Earnings, amount0: number, amount1: number, value: number): void {
  record.holding.amount0 += amount0;
  record.holding.amount1 += amount1;
  record.holding.start += value;
}

/**
 * A part of the position was taken out, worth `value`: the same worth of the held tokens goes with it. Negative: money
 * was paid in, of which only the value is known (counted as more of the same mix).
 */
export function takenOut(record: Earnings, value: number, prices: { price0: number; price1: number }): void {
  const { holding } = record;
  const held = heldValue(holding, prices);
  if (!(held > 0) || !Number.isFinite(value)) return;
  const share = Math.min(1, value / held);
  holding.amount0 *= 1 - share;
  holding.amount1 *= 1 - share;
  holding.rest *= 1 - share;
  holding.paid += share * held;
}

/** What putting money in cost, beside the value that arrived in the position. */
export function entryCost(record: Earnings, cost: number): void {
  if (Number.isFinite(cost)) record.entry = (record.entry ?? 0) + cost;
}

/** The record in another unit (dollars instead of token1). */
export function convertEarnings(record: Earnings, factor: number): void {
  record.fees *= factor;
  record.rewards *= factor;
  record.swaps *= factor;
  if (record.entry !== undefined) record.entry *= factor;
  record.hold *= factor;
  record.valueTime *= factor;
  const { holding, base } = record;
  for (const key of ['rest', 'start', 'paid', 'before'] as const) holding[key] *= factor;
  for (const key of ['v', 'g', 'p'] as const) base[key] *= factor;
}

/**
 * One record out of two that follow each other (see `joinStats`). `gas` and `payout`: what the second one's sums are
 * moved by. The second one's stretch of holding goes on after the first one's result.
 */
export function joinEarnings(before: Earnings | undefined, after: Earnings | undefined, gas: number, payout: number): Earnings | undefined {
  // without the later part nothing can go on; without the earlier one the record is as young as the later one
  if (!after) return undefined;
  if (!before) return { ...after, base: { v: after.base.v, g: after.base.g + gas, p: after.base.p + payout } };
  return {
    since: before.since,
    fees: before.fees + after.fees,
    rewards: before.rewards + after.rewards,
    swaps: before.swaps + after.swaps,
    ...(before.entry !== undefined || after.entry !== undefined ? { entry: (before.entry ?? 0) + (after.entry ?? 0) } : {}),
    hold: before.hold + after.hold,
    holding: { ...after.holding, before: before.hold + after.holding.before },
    base: before.base,
    open: after.open,
    valueTime: before.valueTime + after.valueTime,
    at: after.at,
  };
}

/** The result taken apart; all parts add up: price + fees + rewards − gas − swaps − entry + range = result. */
export interface EarningsView {
  since: number;
  fees: number;
  rewards: number;
  earned: number;
  gas: number;
  swaps: number;
  /** What putting the money in cost (0: nothing recorded). */
  entry: number;
  /** What the tokens' prices did to the money, had it just been held. */
  hold: number;
  /** The rest: concentrated liquidity sells into a rise and buys into a fall (impermanent loss), forfeited rewards. */
  range: number;
  result: number;
  /** Result less holding: what the position was worth doing. */
  versusHold: number;
  /** Fees and rewards per year over the average value (%); undefined in the first hours. */
  apr?: number;
  /** The same from the first hour on, for a card nobody else has a number for. */
  early?: number;
}

/** Below this age a yearly rate is chance. */
const APR_MIN_MS = 6 * 60 * 60_000;
const EARLY_MIN_MS = 60 * 60_000;
const YEAR_MS = 365 * 24 * 60 * 60_000;

export function earningsView(record: Earnings | undefined, value: number, gas: number, payout: number, now: number): EarningsView | undefined {
  if (!record) return undefined;
  const { base } = record;
  const earned = record.fees + record.rewards;
  const paidGas = gas - base.g;
  const entry = record.entry ?? 0;
  const result = value - base.v + (payout - base.p) - paidGas;
  const age = now - record.since;
  const average = age > 0 ? record.valueTime / Math.max(1, record.at - record.since) : 0;
  const yearly = average > 0 ? (earned / average) * (YEAR_MS / Math.max(1, record.at - record.since)) * 100 : 0;
  return {
    since: record.since,
    fees: record.fees,
    rewards: record.rewards,
    earned,
    gas: paidGas,
    swaps: record.swaps,
    entry,
    hold: record.hold,
    range: result - record.hold - earned + paidGas + record.swaps + entry,
    result,
    versusHold: result - record.hold,
    ...(age >= APR_MIN_MS && average > 0 ? { apr: yearly } : {}),
    ...(age >= EARLY_MIN_MS && average > 0 ? { early: yearly } : {}),
  };
}

/** Several positions together (all in dollars): amounts add up, the rate is over their value and time. */
export function sumEarnings(list: readonly { record: Earnings; view: EarningsView }[]): EarningsView | undefined {
  if (!list.length) return undefined;
  const sum = (key: 'fees' | 'rewards' | 'earned' | 'gas' | 'swaps' | 'entry' | 'hold' | 'range' | 'result' | 'versusHold') =>
    list.reduce((total, { view }) => total + view[key], 0);
  const valueTime = list.reduce((total, { record }) => total + record.valueTime, 0);
  const since = Math.min(...list.map(({ view }) => view.since));
  const longest = Math.max(...list.map(({ record }) => record.at - record.since));
  const earned = sum('earned');
  return {
    since,
    fees: sum('fees'),
    rewards: sum('rewards'),
    earned,
    gas: sum('gas'),
    swaps: sum('swaps'),
    entry: sum('entry'),
    hold: sum('hold'),
    range: sum('range'),
    result: sum('result'),
    versusHold: sum('versusHold'),
    ...(longest >= APR_MIN_MS && valueTime > 0 ? { apr: (earned / valueTime) * YEAR_MS * 100 } : {}),
  };
}
