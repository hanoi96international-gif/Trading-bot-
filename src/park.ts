/**
 * "Geld arbeitet bis zum Kauf" (since 2.3.0): money that waits for the buys of a savings plan or a price order lies in
 * a vault meanwhile. The rules only, without network: how much may go in, how much comes out for a buy, and whether the
 * interest is worth the gas.
 */

/** It parks from this many dollars. */
export const PARK_MIN_USD = 10;
/** Only vaults this large (dollars), with at least two weeks of data. */
export const PARK_MIN_TVL = 5_000_000;
/** How often it looks whether money lies idle. What came in counts only once it still lies there at the next look. */
export const PARK_LOOK_MS = 24 * 3_600_000;
/** The interest must be this many times the gas. */
export const PARK_GAS_TIMES = 3;
/** Below this rate (percent a year) nothing new goes in. */
export const PARK_MIN_APY = 1;
/** Another vault must pay this many points more, or the money stays where it is. */
export const PARK_SWITCH_POINTS = 1.5;
/** A price order waits nobody knows how long: the estimate counts this many days. */
const ORDER_DAYS = 30;
const DAYS_A_YEAR = 365;
/** At most this many buys are taken out of the vault at once. */
const MAX_AT_ONCE = 26;

export interface ParkQuestion {
  /** Dollars that go in. */
  usd: number;
  /** Percent a year. */
  apy: number;
  /** Gas of one deposit and one withdrawal together (dollars). */
  gasUsd: number;
  /** Savings plan: dollars per buy, and the hours between two. Without them: a price order. */
  buyUsd?: number;
  everyHours?: number;
}

export interface ParkForecast {
  /** The days the estimate counts: until the money is spent, a year at most (nobody knows the interest in ten years). */
  days: number;
  /** How long the money of a savings plan lasts. */
  lasts: number;
  interestUsd: number;
  gasUsd: number;
  /** Buys taken out of the vault with one withdrawal. */
  atOnce: number;
  pays: boolean;
}

/**
 * How many buys to take out at once: a withdrawal costs gas, money outside earns nothing. The least of both together is
 * the square root of 2 · gas / (interest one buy brings between two turns). On Base or Solana that is one.
 */
export function buysAtOnce({ buyUsd, everyHours, apy, gasUsd }: Pick<ParkQuestion, 'buyUsd' | 'everyHours' | 'apy' | 'gasUsd'>): number {
  if (!buyUsd || !everyHours || !(apy > 0) || !(gasUsd > 0)) return 1;
  const earned = (buyUsd * apy) / 100 * (everyHours / 24 / DAYS_A_YEAR);
  return Math.min(MAX_AT_ONCE, Math.max(1, Math.round(Math.sqrt(gasUsd / earned))));
}

/** What the money brings and costs until it is spent. */
export function parkForecast(question: ParkQuestion): ParkForecast {
  const { usd, apy, gasUsd, buyUsd, everyHours } = question;
  const atOnce = buysAtOnce(question);
  const plan = Boolean(buyUsd && everyHours);
  const buys = plan ? Math.max(1, usd / buyUsd!) : 1;
  const lasts = plan ? (buys * everyHours!) / 24 : ORDER_DAYS;
  const days = Math.min(DAYS_A_YEAR, lasts);
  const counted = (buys * days) / lasts;
  // a plan spends it bit by bit: on average what lies in the middle of the time is there
  const interestUsd = ((plan ? Math.max(usd / 2, usd - (counted * buyUsd!) / 2) : usd) * apy) / 100 * (days / DAYS_A_YEAR);
  const gas = gasUsd / 2 + (Math.ceil(counted / atOnce) * gasUsd) / 2;
  return { days, lasts, interestUsd, gasUsd: gas, atOnce, pays: usd >= PARK_MIN_USD && apy >= PARK_MIN_APY && interestUsd >= PARK_GAS_TIMES * gas };
}

/**
 * What goes into the vault now (base units): what lies in the wallet, up to `most` in the vault. After the first time
 * (`before`: what lay there a look ago) only what has been lying since: money that has just come in may be meant for
 * something else. `keep`: stays outside (what the user got from a sale, buys taken out at once).
 */
export function parkAmount({ loose, before, parked, most, keep }: { loose: bigint; before?: bigint; parked: bigint; most: bigint; keep: bigint }): bigint {
  const lying = before !== undefined && before < loose ? before : loose;
  const free = lying - keep;
  const room = most - parked;
  const amount = free < room ? free : room;
  return amount > 0n ? amount : 0n;
}

/**
 * What comes out of the vault for a buy (base units), with what the next ones need if that saves gas; all of it if
 * hardly anything would stay. 0: the wallet holds enough.
 */
export function fetchAmount({ need, loose, parked, atOnce, crumbs }: { need: bigint; loose: bigint; parked: bigint; atOnce: number; crumbs: bigint }): bigint {
  if (loose >= need || parked <= 0n) return 0n;
  const wanted = need * BigInt(Math.max(1, atOnce)) - loose;
  return wanted + crumbs >= parked ? parked : wanted;
}

/**
 * What a buy may spend of the money that is there: all of the money, if only a hair is missing. A vault rounds in its
 * own favour, and a buy of everything that waited would else miss its turn for a millionth.
 */
export function spendsAll(amount: bigint, there: bigint): bigint {
  return there < amount && (amount - there) * 10_000n <= amount ? there : amount;
}
