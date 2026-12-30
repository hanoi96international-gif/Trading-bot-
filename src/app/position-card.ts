// The parts of a position's card in the tab Positionen, for the EVM chains (ui.ts) and Solana (solana-positions-ui.ts)
// alike: both cards are built from these, so they look and work the same.
import type { PositionResult } from '../pnl.ts';
import { type Child, append, h, money, num, percent, price } from './dom.ts';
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

/** What a position does right now, in a word: on its card and in the short list of the overview. */
export interface PositionState {
  text: string;
  /** '' while all is well; yellow and red only where something needs a look. */
  tone: '' | 'busy' | 'warn' | 'bad';
}

export function stateBadge(state: PositionState): HTMLElement {
  return h('span', { class: `badge position-state${state.tone ? ` ${state.tone}` : ''}` }, state.text);
}

/** Out of the range: on which side, and that it earns nothing there. */
export function outText(price: number, lower: number, upper: number): string {
  return `${price > upper ? 'Über' : price < lower ? 'Unter' : 'Außerhalb'}${price >= lower && price <= upper ? '' : ' dem Bereich'}: verdient nichts`;
}

/** Pair, where it is and in which mode; on the right what it is worth and what it brought. */
export function positionHead(options: { logos: Node | null; title: string; id?: string; sub: string; value?: string; result?: Node | null }): HTMLElement {
  return h(
    'div',
    { class: 'position-head' },
    options.logos,
    h('div', { class: 'position-title' }, h('h2', {}, options.title, options.id ? h('span', { class: 'position-id' }, ` ${options.id}`) : null), h('span', { class: 'small muted position-sub' }, options.sub)),
    options.value !== undefined ? h('div', { class: 'position-worth' }, h('strong', {}, options.value), options.result ?? null) : null,
  );
}

export interface PositionApr {
  aprLabel: string;
  /** undefined: still read. */
  apr?: string;
  earning: boolean;
  perDayUsd?: number;
  note?: string;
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
}): PositionApr {
  const { live, result } = options;
  if (live !== undefined) return { aprLabel: 'APR live', apr: percent(live), earning: live > 0, perDayUsd: live > 0 ? options.perDayUsd : undefined, note: options.note };
  if (options.reading) return { aprLabel: 'APR', apr: undefined, earning: false };
  const measured = options.earns ? result?.earnings?.early : undefined;
  if (measured !== undefined) {
    return { aprLabel: 'APR gemessen', apr: percent(measured), earning: measured > 0, perDayUsd: result!.unit === 'USD' && measured > 0 ? (measured / 100 / 365) * result!.value : undefined, note: 'aus dem, was sie selbst verdient hat' };
  }
  return { aprLabel: 'APR', apr: '–', earning: false, note: options.why ?? 'gerade nicht lesbar' };
}

/** The three numbers under the range: what is open, the APR and what that makes a day. */
export function positionStats(options: PositionApr & { open?: string }): HTMLElement {
  const stat = (cls: string, label: string, value: string) => h('div', { class: `stat ${cls}` }, h('span', { class: 'label' }, label), h('strong', {}, value));
  return h(
    'div',
    { class: 'position-stats' },
    options.open !== undefined ? stat('stat-open', 'Offen', options.open) : null,
    stat('stat-apr', options.aprLabel, options.apr ?? '…'),
    options.perDayUsd !== undefined ? stat('stat-day', 'Pro Tag', `≈ ${money(options.perDayUsd)}`) : null,
    options.note ? h('span', { class: 'small muted apr-note' }, options.note) : null,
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

export interface RangeOptions {
  price: number;
  lower: number;
  upper: number;
  state: 'in' | 'out' | 'empty';
}

/** Places on the bar in percent: the range between its ends, and room on both sides for a price that left it. */
const RANGE_FROM = 12;
const RANGE_TO = 88;
const SPOT_BELOW = 5;
const SPOT_ABOVE = 95;

/** Where the price stands on the bar (percent from the left). */
export function spotAt({ price: now, lower, upper }: Pick<RangeOptions, 'price' | 'lower' | 'upper'>): number {
  if (!(upper > lower)) return 50;
  if (now > upper) return SPOT_ABOVE;
  if (now < lower) return SPOT_BELOW;
  return RANGE_FROM + ((now - lower) / (upper - lower)) * (RANGE_TO - RANGE_FROM);
}

/** The range as a bar: where the price stands in it, or beside it. */
export function rangeBar(options: RangeOptions): HTMLElement {
  const marker = h('span', { class: 'range-marker' });
  // CSSOM, not a style attribute: the page's CSP allows no inline styles
  marker.style.left = `${spotAt(options)}%`;
  const where = options.state === 'empty' ? 'leer' : options.price > options.upper ? 'über dem Bereich' : options.price < options.lower ? 'unter dem Bereich' : 'im Bereich';
  return h(
    'span',
    { class: `range-track ${options.state}`, role: 'img', 'aria-label': `Preis ${price(options.price)}, Range ${price(options.lower)} bis ${price(options.upper)}: ${where}` },
    h('span', { class: 'range-band' }),
    marker,
  );
}

/** The bar with its numbers: the ends of the range and the price of now, each where it belongs. */
export function rangeBlock(options: RangeOptions & { symbols: readonly [string, string] }): HTMLElement {
  const end = (cls: string, value: number) => h('span', { class: cls }, price(value));
  const now = end('range-now', options.price);
  const numbers = [end('range-end', options.lower), end('range-end', options.upper)];
  // the price stands left of the range, in it or right of it: so do the numbers
  numbers.splice(options.price < options.lower ? 0 : options.price > options.upper ? 2 : 1, 0, now);
  return h(
    'div',
    { class: `range-box ${options.state}` },
    rangeBar(options),
    h('div', { class: 'range-ends small' }, ...numbers),
    h('span', { class: 'small muted range-unit' }, `${options.symbols[1]} je ${options.symbols[0]}`),
  );
}

/** The range the bot uses at the next rebalance, with the way to change it. */
export function nextRange(options: {
  /** "wie beim Start: ±10 % um den Preis" */
  next: string;
  nextLower?: number;
  nextUpper?: number;
  onDialog: () => void;
}): HTMLElement {
  return h(
    'div',
    { class: 'info-row range-next' },
    h(
      'span',
      { class: 'info-main' },
      h('span', { class: 'label' }, 'Beim Rebalance'),
      h('span', { class: 'small' }, options.next, options.nextLower !== undefined && options.nextUpper !== undefined ? h('span', { class: 'muted' }, ` (jetzt ${price(options.nextLower)} – ${price(options.nextUpper)})`) : null),
    ),
    h('button', { type: 'button', class: 'small-button', onclick: options.onDialog }, 'Range & APR'),
  );
}

/** Sections of cards the user opened ("Mehr"): they stay open while the page is drawn anew. */
const opened = new Set<string>();

/**
 * The rest of a card behind a button: built when it is opened for the first time, so a page with many cards is drawn
 * fast. `key` names the card.
 */
export function moreSection(key: string, build: () => Child[], label = 'Mehr'): { button: HTMLElement; body: HTMLElement } {
  const body = h('div', { class: 'more-body' });
  let built = false;
  const show = (open: boolean) => {
    if (open && !built) {
      built = true;
      append(body, build());
    }
    body.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.classList.toggle('open', open);
  };
  const button = h(
    'button',
    {
      type: 'button',
      class: 'op more-button',
      onclick: () => {
        const open = !opened.has(key);
        if (open) opened.add(key);
        else opened.delete(key);
        show(open);
      },
    },
    label,
    icon('chevron'),
  );
  show(opened.has(key));
  return { button, body };
}

/** The whole head of a list entry as the button of its section (`toggle` from moreSection): a tap opens and closes it. */
export function headButton(toggle: HTMLElement, attrs: { class: string }, ...children: Child[]): HTMLElement {
  const head = h('button', { type: 'button', class: `${attrs.class} head-toggle`, 'aria-expanded': toggle.getAttribute('aria-expanded') ?? 'false' }, ...children, h('span', { class: 'head-mark', 'aria-hidden': 'true' }, icon('chevron')));
  head.addEventListener('click', () => {
    toggle.click();
    head.setAttribute('aria-expanded', toggle.getAttribute('aria-expanded') ?? 'false');
  });
  return head;
}

/** The buttons under a card, side by side: what one mostly does, the rest behind "Mehr". */
export function opsRow(...buttons: (HTMLElement | null)[]): HTMLElement {
  return h('div', { class: 'position-ops', role: 'group', 'aria-label': 'Position ändern' }, ...buttons);
}

export function opButton(cls: string, text: string, onclick: () => void, primary = false): HTMLElement {
  return h('button', { type: 'button', class: `op ${cls}${primary ? ' primary' : ''}`, onclick }, text);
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
  id?: string;
  state: PositionState;
  /** Beside the state while all is well: the mode. */
  mode: string;
  range?: RangeOptions;
  value: string;
  result: Node | null;
  onOpen: () => void;
}): HTMLElement {
  const { state } = options;
  return h(
    'button',
    { type: 'button', class: 'summary-row', onclick: options.onOpen },
    options.logos,
    h(
      'span',
      { class: 'summary-main' },
      h('strong', {}, options.title, options.id ? h('span', { class: 'position-id' }, ` ${options.id}`) : null),
      h('span', { class: `small summary-state${state.tone ? ` ${state.tone}` : ' muted'}` }, state.tone ? state.text : `${state.text} · ${options.mode}`),
    ),
    h('span', { class: 'summary-side' }, h('strong', {}, options.value), options.result),
    options.range ? rangeBar(options.range) : null,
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

/** What stands under a title that the text begins with itself: "Compound" and "Compound gestartet." read twice. */
export function afterTitle(title: string, text: string): string {
  const rest = text.startsWith(title) ? /^(?::\s*|\s+)(\S.*)$/su.exec(text.slice(title.length))?.[1] : undefined;
  // (the name of a server stays as it is written)
  return rest === undefined ? text : /^\S+\.\S/.test(rest) ? rest : rest[0]!.toUpperCase() + rest.slice(1);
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
  // (what of the gas coin can be spent is asked of the chain: it may be silent, and the user goes on meanwhile)
  const silent = h('p', { class: 'small warning share-silent', role: 'status' }, 'Guthaben gerade nicht lesbar. Tippe gleich noch einmal oder gib den Betrag ein.');
  /** Goes up with each tap and each typing: only the answer to the last one counts. */
  let turn = 0;
  for (const [share, text] of shares) {
    const button = h('button', { type: 'button', 'aria-label': `${text} ${label}`.trim(), disabled: !held }, text);
    button.addEventListener('click', async () => {
      if (input.disabled) return;
      const mine = ++turn;
      let text: string;
      try {
        text = await amount(share);
      } catch {
        if (mine === turn && row.isConnected) row.after(silent);
        return;
      }
      // (the form shows another token meanwhile: this row is gone)
      if (mine !== turn || !row.isConnected) return;
      input.value = text.replace('.', ',');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      mark(button);
    });
    row.appendChild(button);
  }
  input.addEventListener('input', () => {
    turn++;
    silent.remove();
    mark();
  });
  return row;
}
