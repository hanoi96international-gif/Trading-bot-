// Small DOM helpers for the app. Text always goes in as text (never as HTML), so data from the chain cannot
// inject markup.
import { fromShown, inShown, shownSign } from '../currency.ts';
import { parseDecimal, tokenText } from '../numbers.ts';
import { readable } from '../readable.ts';

export type Child = Node | string | number | null | undefined | false;
type Handler<E extends Event = Event> = (event: E) => void;

export interface Attrs {
  class?: string;
  id?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  title?: string;
  src?: string;
  alt?: string;
  name?: string;
  for?: string;
  rows?: number;
  min?: string;
  max?: string;
  step?: string;
  inputmode?: string;
  autocomplete?: string;
  autocapitalize?: string;
  enterkeyhint?: string;
  disabled?: boolean;
  checked?: boolean;
  selected?: boolean;
  spellcheck?: boolean;
  role?: string;
  'aria-label'?: string;
  'aria-hidden'?: string;
  'aria-selected'?: string;
  'aria-pressed'?: string;
  'aria-expanded'?: string;
  'aria-current'?: string;
  'data-id'?: string;
  'data-token'?: string;
  /** Scope of the sections in a card, so the page keeps them open over a new drawing (page-memory.ts). */
  'data-key'?: string;
  'data-initial'?: string;
  onclick?: Handler<MouseEvent>;
  oninput?: Handler;
  onchange?: Handler;
  onkeydown?: Handler<KeyboardEvent>;
}

/**
 * What is picked in a select whose page is drawn anew with it. The field is left first: the page is not drawn while a
 * field of it has the focus, and a select keeps it after the choice (until 2.3.3 a new order of the pool list showed only
 * once the user tapped somewhere else). Android's WebView sends input, some pickers only change: told once per choice.
 */
export function onChoice(select: HTMLSelectElement, pick: (value: string) => void): void {
  let shown = select.value;
  const changed = () => {
    if (select.value === shown) return;
    shown = select.value;
    select.blur();
    pick(select.value);
  };
  select.addEventListener('change', changed);
  select.addEventListener('input', changed);
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2), value as EventListener);
    } else if (key === 'class') {
      element.className = String(value);
    } else if (key === 'value') {
      (element as unknown as HTMLInputElement).value = String(value);
    } else if (key === 'checked' || key === 'disabled' || key === 'selected') {
      (element as unknown as Record<string, boolean>)[key] = Boolean(value);
    } else if (key === 'spellcheck') {
      element.spellcheck = Boolean(value);
    } else if (typeof value === 'boolean') {
      if (value) element.setAttribute(key, '');
    } else {
      element.setAttribute(key, String(value));
    }
  }
  append(element, children);
  // icons are blocks (the tiles want that): next to plain words in a button or heading they stand on their line
  if ((tag === 'button' || tag === 'h2') && children.some((child) => child instanceof SVGElement) && children.some((child) => typeof child === 'string' && child.trim())) element.classList.add('icon-words');
  return element;
}

export function append(parent: Node, children: Child[]): void {
  // (the lines of a list to choose from never break, and the system's own list shows them as they are)
  const shown = parent.nodeName === 'OPTION' ? readable : (text: string) => glue(readable(text));
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(typeof child === 'string' ? shown(child) : String(child)) : child);
  }
}

export function clear(element: Element): void {
  while (element.firstChild) element.removeChild(element.firstChild);
}

/**
 * The element the page scrolls in: in the web app the app's own box (#app; the document itself never scrolls there,
 * web/style.css "html.web-app" and web-viewport.ts), else the document.
 */
export function pageScroller(): Element {
  const app = document.documentElement.classList.contains('web-app') ? document.getElementById('app') : null;
  return app ?? document.scrollingElement ?? document.documentElement;
}

/** Scrolls the page to `top` (the top by default). */
export function scrollPage(top = 0): void {
  pageScroller().scrollTop = top;
}

// ------------------------------------------------------------------ formatting (German)

export function num(value: number | undefined, digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  return value.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function price(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  // always six significant digits, so the bounds of a range line up (3.108,83 – 3.203,50)
  return value.toLocaleString('de-DE', { minimumSignificantDigits: 6, maximumSignificantDigits: 6 });
}

export function amount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  if (value !== 0 && Math.abs(value) < 0.000001) return '< 0,000001';
  return tokenText(value);
}

/**
 * Amount of money: dollars (or euros, where the user wants them) with cents; below 1 $ with two significant digits more
 * (0,0038 $), so small profits of a young or small position do not show as 0,00 $.
 */
export function money(value: number | undefined, unit = 'USD', signed = false): string {
  return unit === 'USD' ? written(value === undefined ? undefined : inShown(value), shownSign(), signed) : written(value, unit, signed);
}

/** What 1,000 in a pool or vault earn a day, `value` in what is shown: below a cent nobody wants the digits, and a narrow phone cuts them off. */
export function dailyText(value: number): string {
  return value > 0 && value < 0.01 ? `< 0,01 ${shownSign()}` : `≈ ${money(fromShown(value))}`;
}

/** Money of the bots and their limits: always dollars. */
export function dollarMoney(value: number | undefined, signed = false): string {
  return written(value, '$', signed);
}

function written(value: number | undefined, unit: string, signed: boolean): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  const cents = unit === '$' || unit === '€';
  const digits = cents ? smallDigits(abs, 2, 6) : 6;
  const text = abs.toLocaleString('de-DE', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: digits });
  const shown = Number(abs.toFixed(digits));
  const sign = shown === 0 ? '' : signed && value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${text} ${unit}`;
}

/** Money where the size counts, not the cent: "883 $", "850 Tsd. $", "12,3 Mio. $", "1,2 Mrd. $". */
export function compactUsd(value: number): string {
  return compact(inShown(value), shownSign());
}

/** The same, always in dollars: filters, limits and other round numbers the app works with. */
export function compactDollars(value: number): string {
  return compact(value, '$');
}

function compact(value: number, unit: '$' | '€'): string {
  const abs = Math.abs(value);
  // (the steps lie where the smaller unit would round up to 1.000)
  if (abs >= 999_950_000) return `${num(value / 1e9, 1)} Mrd. ${unit}`;
  if (abs >= 999_500) return `${num(value / 1e6, 1)} Mio. ${unit}`;
  if (abs >= 999.5) return `${num(value / 1e3, 0)} Tsd. ${unit}`;
  return value === 0 || abs >= 100 ? `${num(value, 0)} ${unit}` : written(value, unit, false);
}

/** Money as prices are written: cents, none from 10.000 on, `small` significant digits below 1. */
export function priceMoney(usd: number, small = 6): string {
  const value = inShown(usd);
  if (value >= 10_000) return `${num(value, 0)} ${shownSign()}`;
  return value >= 1 ? written(value, shownSign(), false) : `${value.toLocaleString('de-DE', { maximumSignificantDigits: small })} ${shownSign()}`;
}

export function percent(value: number | undefined, signed = false): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : smallDigits(abs, 2, 4);
  const shown = Number(abs.toFixed(digits));
  const sign = shown === 0 ? '' : signed && value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${abs.toLocaleString('de-DE', { maximumFractionDigits: digits })} %`;
}

const UNIT_GAP = /(\d|Tsd\.|Mio\.|Mrd\.) (?=[$€%]|(?:Tsd\.|Mio\.|Mrd\.) [$€]|(?:min|h|s)(?![\p{L}\d]))/gu;

/**
 * A number and its unit stay on one line ("3.001,95 $" broke before the "$" on narrow cards, "3,1 Mio. $" and "8 min"
 * too), "Ø" and its number as well. `append` does it for every text on the page.
 */
export function glue(text: string): string {
  return text.includes(' ') ? text.replace(UNIT_GAP, '$1\u00a0').replace(/Ø /g, 'Ø\u00a0') : text;
}

/** Facts in one line, "Aero · Base · vor 5 min": it breaks after a dot, never inside a fact that says when. */
export function dotted(facts: (string | undefined | null | false)[]): string {
  return facts
    .filter((fact): fact is string => Boolean(fact))
    .map((fact) => (fact.length <= 24 && /^(vor |in |\d)/.test(fact) ? fact.replace(/ /g, '\u00a0') : fact))
    .join('\u00a0· ');
}

/** Decimals for two significant digits of a value below 1 (0,0038), at least `min`, at most `max`. */
function smallDigits(abs: number, min: number, max: number): number {
  if (abs >= 1 || abs === 0) return min;
  return Math.min(max, Math.max(min, 1 - Math.floor(Math.log10(abs))));
}

export function time(at: number | undefined): string {
  if (!at) return '–';
  return new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

/** Time with seconds, for values that are read again every few seconds. */
export function clock(at: number | undefined): string {
  if (!at) return '–';
  return new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function dateTime(at: number | undefined): string {
  if (!at) return '–';
  return new Date(at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** "vor 3 h", "in 21 min" */
export function relative(at: number | undefined, now = Date.now()): string {
  if (!at) return '–';
  const diff = at - now;
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60_000);
  const text =
    minutes < 1 ? 'weniger als 1 min' : minutes < 90 ? `${minutes} min` : abs < 48 * 3_600_000 ? `${Math.round(abs / 3_600_000)} h` : `${Math.round(abs / 86_400_000)} Tagen`;
  return diff >= 0 ? `in ${text}` : `vor ${text}`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Parses a German or English decimal number ("0,5", "0.5", "1.000"); NaN if empty or invalid. */
export function parseNumber(text: string): number {
  return parseDecimal(text);
}

/**
 * A stored number for its field, digit for digit: saving the form without a change must not change it (a price limit of
 * 0.0000123 $ rounded to cents would be 0, and 0 means "no limit").
 */
export function exactInput(value: number): string {
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 15, useGrouping: false });
}

/** A number worked out for an input field: German decimal comma, no thousands dots (they would be read back wrongly). */
export function numInput(value: number, digits = 2): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: digits, useGrouping: false });
}
