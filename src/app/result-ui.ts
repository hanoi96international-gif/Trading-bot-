// Profit or loss of one position, always in sight on its card (EVM chains and Solana): since the record began, across
// all rebalances, and by period.
import type { EarningsView } from '../earnings.ts';
import type { PositionResult } from '../pnl.ts';
import { h, money, num, percent, time } from './dom.ts';

/** Colour of an amount: green, red or neither. */
export function signClass(amount: number | undefined): string {
  // what is shown as 0 (four digits at most) has no colour: a rest of rounding is no loss
  return amount === undefined || Math.abs(amount) < 0.00005 ? '' : amount > 0 ? 'good' : 'bad';
}

const SHORT: Record<string, string> = { tag: '1 Tag', woche: '1 Woche', monat: '1 Monat', jahr: '1 Jahr' };
const RECENT_MS = 60 * 60_000;

/** "12.12.2026", or "heute, 14:05" on the day it began. */
function sinceText(at: number): string {
  const day = new Date(at);
  const today = new Date();
  return day.toDateString() === today.toDateString() ? `heute, ${time(at)}` : day.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** The time of an older value; the date too when it is not from the last hour. */
function asOfText(at: number): string {
  return Date.now() - at < RECENT_MS ? time(at) : `${new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${time(at)}`;
}

/** Every part of the result, so that they add up to it. */
function earningsParts(view: EarningsView, unit: string, gasOpen?: Record<string, number>): HTMLElement {
  const row = (label: string, amount: number, cls = '') =>
    h('div', { class: `earnings-row ${cls}` }, h('span', {}, label), h('span', { class: signClass(amount) }, money(amount, unit, true)));
  const noSwaps = Math.abs(view.swaps) < 0.005;
  // paid, but nobody named a price for the coin yet: never a zero
  const open = Object.entries(gasOpen ?? {}).filter(([, amount]) => amount > 0).map(([coin, amount]) => `${num(amount, 6)} ${coin}`).join(', ');
  const priced = Math.abs(view.gas) >= 0.005 ? `${money(-view.gas, unit, true)} und ` : '';
  return h(
    'div',
    { class: 'earnings-parts' },
    row('Gebühren', view.fees),
    view.rewards ? row('Rewards', view.rewards) : null,
    open
      ? h('div', { class: 'earnings-row' }, h('span', {}, 'Gas'), h('span', { class: 'muted' }, `${priced}${open} (noch ohne Kurs)`))
      : row('Gas', -view.gas),
    noSwaps ? null : row('Tauschkosten beim Rebalance', -view.swaps),
    Math.abs(view.entry) < 0.005 ? null : row('Kosten beim Einzahlen (Tausch, Gebühren)', -view.entry),
    row(noSwaps ? 'Range (und Tausche)' : 'Range', view.range),
    row('Gegen nur halten', view.versusHold, 'earnings-sum'),
    row('Kursänderung der Token', view.hold),
    row('Gewinn/Verlust in dieser Zeit', view.result, 'earnings-sum'),
    h(
      'p',
      { class: 'small muted' },
      '„Range“: Eine Position verkauft in steigende Kurse und kauft in fallende. Das kostet gegenüber bloßem Halten fast immer etwas; Gebühren und Rewards müssen mehr bringen. ' +
        '„Nur halten“ rechnet mit den Token, die zu Beginn in der Position lagen, samt späterer Ein- und Auszahlungen.',
    ),
  );
}

/** What was earned, and whether it beat holding: two lines in sight, the parts folded away. */
export function earningsBox(view: EarningsView | undefined, unit: string, options: { sinceText?: boolean; gasOpen?: Record<string, number> } = {}): HTMLElement | null {
  if (!view) return null;
  return h(
    'div',
    { class: 'earnings' },
    h(
      'div',
      { class: 'earnings-line' },
      h('span', {}, 'Verdient', view.apr !== undefined ? h('span', { class: 'small muted' }, ` ${percent(view.apr)} im Jahr`) : null),
      h('strong', { class: signClass(view.earned) }, money(view.earned, unit, true)),
    ),
    h(
      'div',
      { class: 'earnings-line' },
      h('span', {}, 'Gegen nur halten'),
      h('strong', { class: signClass(view.versusHold) }, money(view.versusHold, unit, true)),
    ),
    options.sinceText === false ? null : h('p', { class: 'small muted earnings-since' }, `Aufgezeichnet seit ${sinceText(view.since)}.`),
    h('details', { class: 'earnings-details' }, h('summary', {}, 'Woraus es sich ergibt'), earningsParts(view, unit, options.gasOpen)),
  );
}

/** Block on the position's card: the result since the beginning, large, and the periods the record covers. */
export function resultBox(result: PositionResult | undefined, options: { running?: boolean; gone?: boolean; coin?: string } = {}): HTMLElement | null {
  const total = result?.pnl.find((entry) => entry.key === 'gesamt');
  if (!result || !total) return null;
  const cls = signClass(total.amount);
  // a period longer than the record would only show the total again
  const periods = result.pnl.filter((entry) => entry.key !== 'gesamt' && !entry.partial);
  const count = result.rebalances ?? 0;
  const about = [`seit ${sinceText(result.since)}`, count ? `über ${count === 1 ? '1 Rebalance' : `${count} Rebalances`} hinweg` : ''].filter(Boolean).join(', ');
  return h(
    'div',
    { class: `position-pnl ${cls}` },
    h(
      'div',
      { class: 'position-pnl-head' },
      h('div', { class: 'position-pnl-text' }, h('span', { class: 'label' }, 'Gewinn/Verlust gesamt'), h('span', { class: 'small muted' }, about)),
      h(
        'div',
        { class: 'position-pnl-value' },
        h('strong', { class: `position-pnl-big ${cls}` }, money(total.amount, result.unit, true)),
        h('span', { class: `small ${cls}` }, percent(total.percent, true)),
      ),
    ),
    periods.length
      ? h(
          'div',
          { class: 'position-pnl-periods' },
          ...periods.map((entry) =>
            h('span', { class: 'position-pnl-period' }, h('span', { class: 'small muted' }, SHORT[entry.key] ?? entry.label), h('span', { class: `small ${signClass(entry.amount)}` }, money(entry.amount, result.unit, true))),
          ),
        )
      : null,
    earningsBox(result.earnings, result.unit, result.gasOpen ? { gasOpen: { [options.coin ?? 'ETH']: result.gasOpen } } : {}),
    result.asOf !== undefined
      ? h(
          'p',
          { class: 'small muted position-pnl-asof' },
          options.running
            ? `Mit dem Wert von ${asOfText(result.asOf)} Uhr, abzüglich Gas bis jetzt: Der Vorgang läuft noch.`
            : options.gone
              ? `Mit dem letzten Wert, von ${asOfText(result.asOf)} Uhr.`
              : `Mit dem Wert von ${asOfText(result.asOf)} Uhr: Die Position wird gerade neu gelesen.`,
        )
      : null,
  );
}

/** Only the amount, where the room is small: "+12,34 $". */
export function gainLine(result: PositionResult | undefined, className: string): HTMLElement | null {
  const total = result?.pnl.find((entry) => entry.key === 'gesamt');
  if (!result || !total) return null;
  return h('span', { class: `small ${className} ${signClass(total.amount)}` }, money(total.amount, result.unit, true));
}
