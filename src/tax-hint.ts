// Hints for a sale (since 2.3.0), from what the ledger knows was bought when: whether waiting a few days makes it free of
// tax (Germany, more than a year held), and in December which buys are below their price. Pure rules, first in, first out
// like the tax overview (src/tax.ts). Only hints: the app sells nothing because of them.
import { type OpenLot, freeFrom, overAYear } from './tax.ts';

/** Waiting is worth a word up to this many days. */
export const WAIT_DAYS = 60;
/** Less than this many euros says nothing. */
export const LEAST_EUR = 5;

export interface SaleHint {
  /** `wait`: a gain that is free soon; `hurry`: a loss that soon counts no more; `free`: all of it is free already. */
  kind: 'wait' | 'hurry' | 'free';
  /** Days until then, and the day itself. */
  days: number;
  from: number;
  /** How much of the sale this is about, and whether that is all of it. */
  amount: number;
  whole: boolean;
  /** Euros won (below zero: lost) on that part. */
  gain: number;
}

const DAY_MS = 86_400_000;
const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
/** Whole days between two dates (a day of the clock change has 23 or 25 hours). */
const daysUntil = (from: number, now: number): number => Math.max(0, Math.round((from - midnight(now)) / DAY_MS));

/** What to say before `amount` is sold for `euros`. `lots`: what the wallet holds of it, bought first comes first. */
export function saleHint(lots: readonly OpenLot[], amount: number, euros: number, now: number): SaleHint | undefined {
  if (!(amount > 0) || !(euros > 0)) return undefined;
  const price = euros / amount;
  const soon = { amount: 0, gain: 0, from: 0 };
  const free = { amount: 0, gain: 0 };
  let left = amount;
  for (const lot of lots) {
    if (!(left > 0)) break;
    const part = Math.min(left, lot.amount);
    left -= part;
    if (lot.at === undefined || !(lot.amount > 0)) continue;
    const gain = part * price - (lot.cost * part) / lot.amount;
    const from = freeFrom(lot.at);
    if (overAYear(lot.at, now)) {
      free.amount += part;
      free.gain += gain;
    } else if (daysUntil(from, now) <= WAIT_DAYS) {
      soon.amount += part;
      soon.gain += gain;
      soon.from = Math.max(soon.from, from);
    }
  }
  const all = (part: number) => part >= amount * 0.999;
  if (Math.abs(soon.gain) >= LEAST_EUR) {
    return { kind: soon.gain > 0 ? 'wait' : 'hurry', days: daysUntil(soon.from, now), from: soon.from, amount: soon.amount, whole: all(soon.amount), gain: soon.gain };
  }
  return all(free.amount) && free.gain >= LEAST_EUR ? { kind: 'free', days: 0, from: now, amount: free.amount, whole: true, gain: free.gain } : undefined;
}

export interface HeldAsset {
  asset: string;
  amount: number;
  /** Euros of all of it. */
  euros: number;
}

export interface LossLine {
  asset: string;
  /** Selling this much makes the largest loss that counts. */
  amount: number;
  /** Euros, above zero. */
  loss: number;
}

/**
 * What of the wallet makes a loss that counts when it is sold now, the largest first. What was bought first goes first:
 * a loss behind an older gain counts only less that gain.
 */
export function losses(lots: ReadonlyMap<string, readonly OpenLot[]>, held: readonly HeldAsset[], now: number): LossLine[] {
  const lines: LossLine[] = [];
  for (const { asset, amount, euros } of held) {
    if (!(amount > 0) || !(euros > 0)) continue;
    const price = euros / amount;
    const best = { amount: 0, gain: 0 };
    let [sold, gain] = [0, 0];
    for (const lot of lots.get(asset) ?? []) {
      const part = Math.min(amount - sold, lot.amount);
      if (!(part > 0)) break;
      sold += part;
      if (lot.at === undefined || overAYear(lot.at, now)) continue;
      gain += part * price - (lot.cost * part) / lot.amount;
      if (gain < best.gain) Object.assign(best, { amount: sold, gain });
    }
    if (best.gain <= -LEAST_EUR) lines.push({ asset, amount: best.amount, loss: -best.gain });
  }
  return lines.sort((a, b) => b.loss - a.loss);
}
