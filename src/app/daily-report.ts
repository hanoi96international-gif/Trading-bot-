// Once a day a short summary on the phone (and over Telegram): what the positions made in 24 hours, what they earned,
// what the bot did and what waits for the user.
import type { PnlValue } from '../pnl.ts';
import { inShown, shownSign } from '../currency.ts';

/** Hour of the summary unless the user chose another one (local time). */
export const REPORT_HOUR = 20;
export const REPORT_KEY = 'tagesbericht';
const DAY_MS = 24 * 3_600_000;

export interface ReportInput {
  pnl: readonly PnlValue[];
  /** Fees and rewards of the last 24 hours in dollars; undefined: not recorded yet. */
  earned?: number;
  value: number;
  inRange: number;
  outOfRange: number;
  /** How often each thing was done in the last 24 hours, by its name ("Rebalance"). */
  done: ReadonlyMap<string, number>;
  /** What waits for the user or hangs ("WETH/USDC wartet auf Gas"). */
  problems: readonly string[];
}

const dollars = (exact: number, signed = false) => {
  // "−0,00 $" is no loss
  const value = Math.abs(inShown(exact)) < 0.005 ? 0 : inShown(exact);
  return `${signed && value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${shownSign()}`;
};

/** The summary's text; undefined: there is nothing to tell (no positions, nothing done). */
export function reportText({ pnl, earned, value, inRange, outOfRange, done, problems }: ReportInput): string | undefined {
  const positions = inRange + outOfRange;
  if (!positions && !done.size && !problems.length) return undefined;
  const lines: string[] = [];
  const day = pnl.find((entry) => entry.key === 'tag');
  const all = pnl.find((entry) => entry.key === 'gesamt');
  if (day) {
    const share = day.percent === undefined ? '' : ` (${day.percent > 0 ? '+' : day.percent < 0 ? '−' : ''}${Math.abs(day.percent).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %)`;
    lines.push(`24 h: ${dollars(day.amount, true)}${share}${all ? `, gesamt ${dollars(all.amount, true)}` : ''}.`);
  }
  if (earned !== undefined) lines.push(`Gebühren und Rewards: ${dollars(earned)}.`);
  if (positions) {
    lines.push(
      `${positions === 1 ? 'Eine Position' : `${positions} Positionen`}, ${dollars(value)}${outOfRange ? `, ${outOfRange} außerhalb der Range` : positions === 1 ? ', in der Range' : ', alle in der Range'}.`,
    );
  }
  if (done.size) lines.push(`${[...done].map(([name, count]) => `${count} × ${name}`).join(', ')}.`);
  if (problems.length) lines.push(`Bitte ansehen: ${problems.join('; ')}.`);
  return lines.join(' ');
}

/** "2026-12-22" in local time. */
export function dayOf(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * True once a day from `hour` on. `last`: the day of the last summary; undefined at the first look of all: that day
 * only counts if the hour is still to come (no summary of a day the app did not see).
 */
export function reportDue(hour: number, last: string | undefined, now: number): boolean {
  if (hour < 0 || last === undefined) return false;
  return new Date(now).getHours() >= hour && last !== dayOf(now);
}

/** What to store as the last day at the first look: today if today's hour has passed, else yesterday. */
export function firstDay(hour: number, now: number): string {
  return dayOf(new Date(now).getHours() >= hour ? now : now - DAY_MS);
}
