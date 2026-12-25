// The parts of a position's card in the tab Positionen, for the EVM chains (ui.ts) and Solana (solana-positions-ui.ts)
// alike: both cards are built from these, so they look and work the same.
import type { PositionResult } from '../pnl.ts';
import { type Child, h, money, num, percent, price } from './dom.ts';
import { type IconName, icon } from './icons.ts';

export const MODE_LABELS = { aus: 'Aus', beobachten: 'Nur beobachten', automatisch: 'Automatisch' } as const;
export type PositionMode = keyof typeof MODE_LABELS;

/**
 * A range form reads the APRs anew this long after a field was left: leaving it is often the tap on "Speichern", and a
 * table that grows in that moment moves the button away under the finger.
 */
export const RELOAD_AFTER_TYPING_MS = 400;
/** Widths a range form offers beside the free field. */
export const RANGE_CHIPS = [0.5, 1.5, 3.5, 10];
/** The range optimizer's choice in the range dialogs. */
export const AUTO_RANGE_LABEL = 'Automatisch: die Breite mit der besten Netto-APR nach den Kosten der Rebalances';
const COMPOUND_CHOICES = [0, 1, 2, 4, 6, 8, 12, 24];
/** Option of "Automatisch (nach Gas)" in the compound choices (the default of new positions since 1.57.0). */
const COMPOUND_AUTO_LABEL = 'automatisch (nach Gas)';

/** The choice "Auto-Compound": automatically by the gas, off or at most every n hours. */
export function compoundSelect(auto: boolean, hours: number): HTMLSelectElement {
  const select = h(
    'select',
    { 'aria-label': 'Auto-Compound' },
    h('option', { value: 'auto', selected: auto }, COMPOUND_AUTO_LABEL),
    ...COMPOUND_CHOICES.map((choice) => h('option', { value: String(choice), selected: !auto && hours === choice }, choice === 0 ? 'aus' : `spätestens alle ${choice} h`)),
  ) as HTMLSelectElement;
  if (!auto && !COMPOUND_CHOICES.includes(hours)) select.appendChild(h('option', { value: String(hours), selected: true }, `spätestens alle ${hours} h`));
  return select;
}

/** The value of `compoundSelect` for the patch of a position ('auto' or hours). */
export function compoundValue(select: HTMLSelectElement): 'auto' | number {
  return select.value === 'auto' ? 'auto' : Number(select.value);
}

/** Pair, where it is, and the state as a badge. */
export function positionHead(options: { logos: Node | null; title: string; sub: Child[]; badge: HTMLElement }): HTMLElement {
  return h(
    'div',
    { class: 'position-head' },
    options.logos,
    h('div', { class: 'position-title' }, h('h2', {}, options.title), h('span', { class: 'small muted logo-line' }, ...options.sub)),
    options.badge,
  );
}

/**
 * The APR of a card: live where it is known, else what the position itself earned (from the first hour on), else "–" with
 * the reason. "…" only while it is read for the first time: a source that does not answer never leaves it standing.
 */
export function cardApr(options: {
  /** Percent a year now (undefined: not known). */
  live?: number;
  perDayUsd?: number;
  /** Read for the first time: no answer yet, good or bad. */
  reading: boolean;
  /** In range with liquidity: it can earn at all. */
  earns: boolean;
  result?: PositionResult;
  why?: string;
  note?: string;
}): Pick<Parameters<typeof positionHero>[0], 'aprLabel' | 'apr' | 'earning' | 'perDayUsd' | 'note'> {
  const { live, result } = options;
  if (live !== undefined) return { aprLabel: 'APR live', apr: percent(live), earning: live > 0, perDayUsd: live > 0 ? options.perDayUsd : undefined, note: options.note };
  if (options.reading) return { aprLabel: 'APR', apr: undefined, earning: false };
  const measured = options.earns ? result?.earnings?.early : undefined;
  if (measured !== undefined) {
    return { aprLabel: 'APR gemessen', apr: percent(measured), earning: measured > 0, perDayUsd: result!.unit === 'USD' && measured > 0 ? (measured / 100 / 365) * result!.value : undefined, note: 'aus dem, was sie selbst verdient hat' };
  }
  return { aprLabel: 'APR', apr: '–', earning: false, note: options.why ?? 'gerade nicht lesbar' };
}

/** Value and APR, large. `apr` undefined: still read. */
export function positionHero(options: { value: string; aprLabel: string; apr?: string; earning: boolean; perDayUsd?: number; note?: string }): HTMLElement {
  return h(
    'div',
    { class: 'position-hero' },
    h('div', { class: 'stat' }, h('span', { class: 'label' }, 'Wert'), h('strong', { class: 'stat-big' }, options.value)),
    h(
      'div',
      { class: 'stat end' },
      h('span', { class: 'label' }, options.aprLabel),
      h('strong', { class: `stat-big${options.earning ? ' good' : ''}` }, options.apr ?? '…'),
      options.perDayUsd !== undefined ? h('span', { class: 'small muted' }, `≈ ${money(options.perDayUsd)} pro Tag`) : null,
      options.note ? h('span', { class: 'small muted fables-apr' }, options.note) : null,
    ),
  );
}

/** What is open and can be collected, big at the top of the card. */
export function openHero(options: { logo: Node | null; label: string; detail: string; value: string }): HTMLElement {
  return h(
    'div',
    { class: 'rewards-hero' },
    options.logo,
    h('div', { class: 'rewards-main' }, h('span', { class: 'label' }, options.label), h('span', { class: 'small' }, options.detail)),
    h('strong', { class: 'rewards-value' }, options.value),
  );
}

/** The range as a bar: where the price is between the bounds, and the range the bot uses at the next rebalance. */
export function rangeBlock(options: {
  price: number;
  lower: number;
  upper: number;
  state: 'in' | 'out' | 'empty';
  symbols: readonly [string, string];
  /** "wie beim Start: ±10 % um den Preis" */
  next: string;
  nextLower?: number;
  nextUpper?: number;
  onDialog: () => void;
}): HTMLElement {
  const { lower, upper } = options;
  const where = upper > lower ? (options.price - lower) / (upper - lower) : 0.5;
  const marker = h('span', { class: 'range-marker' });
  // CSSOM, not a style attribute: the page's CSP allows no inline styles
  marker.style.left = `${Math.min(100, Math.max(0, where * 100))}%`;
  return h(
    'div',
    { class: 'range-box' },
    h(
      'div',
      { class: 'range-head' },
      h('span', { class: 'label' }, 'Range'),
      h('span', { class: 'small' }, `${price(options.price)} ${options.symbols[1]} je ${options.symbols[0]}`),
    ),
    h('div', { class: `range-track ${options.state}`, role: 'img', 'aria-label': `Preis ${price(options.price)} in der Range ${price(lower)} bis ${price(upper)}` }, marker),
    h('div', { class: 'range-ends small muted' }, h('span', {}, price(lower)), h('span', {}, price(upper))),
    h(
      'div',
      { class: 'range-next' },
      h(
        'span',
        { class: 'small' },
        h('span', { class: 'muted' }, 'Beim Rebalance: '),
        options.next,
        options.nextLower !== undefined && options.nextUpper !== undefined ? h('span', { class: 'muted' }, ` (jetzt ${price(options.nextLower)} – ${price(options.nextUpper)})`) : null,
      ),
      h('button', { type: 'button', class: 'small-button', onclick: options.onDialog }, 'Range & APR'),
    ),
  );
}

/** Three equal buttons under the range: more in, some out, collect. */
export function opsRow(options: { increase: () => void; decrease: () => void; claim: () => void }): HTMLElement {
  const button = (cls: string, name: IconName, text: string, onclick: () => void) =>
    h('button', { type: 'button', class: `op ${cls}`, onclick }, h('span', { class: 'op-icon', 'aria-hidden': 'true' }, icon(name)), h('span', {}, text));
  return h(
    'div',
    { class: 'position-ops', role: 'group', 'aria-label': 'Position ändern' },
    button('increase-position', 'up', 'Erhöhen', options.increase),
    button('decrease-position', 'down', 'Verringern', options.decrease),
    button('claim-position', 'gift', 'Abholen', options.claim),
  );
}

/** "Modus" with its three choices; `onPick` only for another one than now. */
export function modeSection(active: PositionMode, onPick: (mode: PositionMode) => void): HTMLElement {
  return h(
    'div',
    { class: 'position-section' },
    h('span', { class: 'label' }, 'Modus'),
    h(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Modus' },
      ...(Object.keys(MODE_LABELS) as PositionMode[]).map((mode) =>
        h(
          'button',
          {
            type: 'button',
            class: mode === active ? 'active' : '',
            onclick: () => {
              if (mode !== active) onPick(mode);
            },
          },
          MODE_LABELS[mode],
        ),
      ),
    ),
  );
}

/** The auto-compound's state with its button (none while something runs). */
export function compoundInfo(text: string, onNow: (() => void) | undefined): HTMLElement {
  return h(
    'div',
    { class: 'info-row' },
    h('span', { class: 'info-main' }, h('span', { class: 'label' }, 'Auto-Compound'), h('span', { class: 'small' }, text)),
    onNow ? h('button', { type: 'button', class: 'small-button', onclick: onNow }, 'Jetzt compounden') : null,
  );
}

/** One position in the short list of the overview; a tap opens its card. */
export function summaryRow(options: {
  logos: Node | null;
  title: string;
  sub: string;
  amounts?: string;
  open?: { logo: Node | null; text: string };
  value: string;
  result: Node | null;
  apr?: string;
  badge: Node;
  onOpen: () => void;
}): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'summary-row', onclick: options.onOpen },
    options.logos,
    h(
      'span',
      { class: 'summary-main' },
      h('span', { class: 'summary-title' }, h('strong', {}, options.title), options.badge),
      h('span', { class: 'small muted' }, options.sub),
    ),
    h(
      'span',
      { class: 'summary-side' },
      h('strong', {}, options.value),
      options.result,
    ),
    h(
      'span',
      { class: 'summary-foot' },
      options.amounts ? h('span', { class: 'small muted summary-amounts' }, options.amounts) : null,
      h(
        'span',
        { class: 'summary-meta' },
        options.open ? h('span', { class: 'summary-rewards' }, options.open.logo, options.open.text) : null,
        options.apr ? h('span', { class: 'small good summary-apr' }, `APR ${options.apr}`) : null,
      ),
    ),
  );
}

export interface ValuePart {
  label: string;
  /** "123,45 $ · 98 %" */
  value: string;
  detail: string;
  note?: string;
}

/** "Zusammensetzung des Werts". */
export function valueParts(parts: readonly (ValuePart | null)[]): HTMLElement {
  return h(
    'div',
    { class: 'value' },
    h(
      'div',
      { class: 'parts' },
      ...parts.map((part) =>
        part
          ? h(
              'div',
              { class: 'part' },
              h('span', { class: 'label' }, part.label),
              h('strong', {}, part.value),
              h('span', { class: 'small' }, part.detail),
              part.note ? h('span', { class: 'small muted' }, part.note) : null,
            )
          : null,
      ),
    ),
  );
}

export function kv(label: string, value: string): HTMLElement {
  return h('div', { class: 'kv' }, h('span', { class: 'label' }, label), h('span', {}, value));
}

/** One line of a history: icon, what, where, when. */
export function eventLine(options: { icon: IconName; kind: string; title: Child[]; sub: Child[]; when: string }): HTMLElement {
  return h(
    'li',
    { class: 'event' },
    h('span', { class: `event-icon ${options.kind}` }, icon(options.icon)),
    h('span', { class: 'event-main' }, h('strong', {}, ...options.title), h('span', { class: 'small muted' }, ...options.sub)),
    h('span', { class: 'event-when small muted' }, options.when),
  );
}

/** "−3 % / +8 % um den Preis" or "±5 % um den Preis". */
export function widthText(below: number, above: number): string {
  return Math.abs(below - above) < 1e-6 ? `±${num(below)} % um den Preis` : `−${num(below)} % / +${num(above)} % um den Preis`;
}

/** A share (0.25, 0.5, 0.75, 1) of a raw amount. */
export function shareOf(amount: bigint, share: number): bigint {
  return share >= 1 ? amount : (amount * BigInt(Math.round(share * 10_000))) / 10_000n;
}

/**
 * 25, 50, 75 % and everything of a balance under an amount field. `amount` gives the text for a share of 1 (what can go
 * in at most) or less; the button of the share taken last stays marked until the user types. Every token of a form has
 * them; `held` false: there is nothing of it in the wallet, they are grey.
 */
export function shareButtons(input: HTMLInputElement, amount: (share: number) => string | Promise<string>, label: string, held = true): HTMLElement {
  const shares: [number, string][] = [
    [0.25, '25 %'],
    [0.5, '50 %'],
    [0.75, '75 %'],
    [1, 'Max'],
  ];
  const row = h('div', { class: 'segmented share-buttons', role: 'group', 'aria-label': `Anteil des Guthabens ${label}`.trim() });
  const mark = (chosen?: Element) => {
    for (const button of row.children) button.classList.toggle('active', button === chosen);
  };
  for (const [share, text] of shares) {
    const button = h('button', { type: 'button', 'aria-label': `${text} ${label}`.trim(), disabled: !held }, text);
    button.addEventListener('click', async () => {
      if (input.disabled) return;
      input.value = (await amount(share)).replace('.', ',');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      mark(button);
    });
    row.appendChild(button);
  }
  input.addEventListener('input', () => mark());
  return row;
}
