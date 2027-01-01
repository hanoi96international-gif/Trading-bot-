// The controls above the lists of the tab "Pools" (pools, vaults, ETF): one layout for all three. Search, the filter
// button and refresh in one line, quick selections, categories, chain and protocol, the order. What is needed less often
// sits in a panel behind the filter button; what is set there shows as a chip that a tap removes.
import { CURRENCIES, currencyLabel } from '../currencies.ts';
import { EARNS_NAMES, type PoolEarns } from '../pools.ts';
import { readable } from '../readable.ts';
import { type Child, h, num, onChoice } from './dom.ts';
import { type IconName, icon } from './icons.ts';

/** A round choice with an icon ("Hervorgehoben", "Handelbar"). */
export function tagChip(label: string, symbol: IconName, on: boolean, toggle: () => void, name = label, className = ''): HTMLElement {
  return h(
    'button',
    { type: 'button', class: `tag-chip${className ? ` ${className}` : ''}${on ? ' active' : ''}`, 'aria-label': name, 'aria-pressed': String(on), onclick: toggle },
    icon(symbol),
    h('span', {}, label),
  );
}

/** Where the reading of a finder's lists stands. */
interface FinderReading {
  loading: boolean;
  supported: boolean;
}

/** "Aktualisieren" beside the search: turns and waits while the lists are read. */
export function refreshButton(label: string, { loading, supported }: FinderReading, onRefresh: () => void): HTMLElement {
  return h(
    'button',
    { type: 'button', class: `icon-button finder-refresh${loading ? ' spin' : ''}`, title: label, 'aria-label': label, disabled: loading || !supported, onclick: onRefresh },
    icon('refresh'),
  );
}

/**
 * While the search field has the focus the page is not drawn anew: the button and the lines under the list (by their
 * class) follow the reading here, else they would go on saying "lädt …" long after it.
 */
export function showReading(card: ParentNode, { loading, supported }: FinderReading, lines: Record<string, string>): void {
  const button = card.querySelector<HTMLButtonElement>('.finder-refresh');
  if (button) {
    button.disabled = loading || !supported;
    button.classList.toggle('spin', loading);
  }
  for (const [name, text] of Object.entries(lines)) {
    const line = card.querySelector(`.${name}`);
    if (line) line.textContent = readable(text);
  }
}

/** The select of a choice; the page is drawn anew with what was picked. */
function choice(label: string, value: string, options: [string, string][], onPick: (value: string) => void): HTMLSelectElement {
  const select = h('select', { 'aria-label': label }, ...options.map(([key, text]) => h('option', { value: key, selected: key === value }, text)));
  onChoice(select, onPick);
  return select;
}

/**
 * A choice as a pill: the logo of what is chosen, the select over the whole pill. `bare`: only the words, as wide as
 * what is chosen (a select is as wide as its longest choice, so it lies unseen over them).
 */
export function finderPick(label: string, logo: Child, value: string, options: [string, string][], onPick: (value: string) => void, bare = false): HTMLElement {
  return h(
    'label',
    { class: `finder-pick${value ? ' chosen' : ''}${bare ? ' bare' : ''}` },
    logo,
    // (the chosen words themselves, the select lies unseen above them: a select is as wide as its longest choice)
    h('span', { class: 'finder-pick-text', 'aria-hidden': 'true' }, options.find(([key]) => key === value)?.[1] ?? ''),
    choice(label, value, options, onPick),
    icon('unfold'),
  );
}

/** What the pools of a list earn: all of them, fees alone, or a farming token too. */
export function earnsPick(earns: PoolEarns | undefined, onPick: (earns: PoolEarns | undefined) => void): HTMLElement {
  const button = (value: PoolEarns | undefined, label: string) =>
    h('button', { type: 'button', class: earns === value ? 'active' : '', 'aria-pressed': String(earns === value), onclick: () => onPick(value) }, label);
  return h(
    'div',
    { class: 'segmented earns', role: 'group', 'aria-label': 'Was die Pools verdienen' },
    button(undefined, 'Alle'),
    button('fees', EARNS_NAMES.fees),
    button('rewards', EARNS_NAMES.rewards),
  );
}

/** The currencies of the stablecoins in a list, each with its number of pools: one row, a second tap on one shows all again. */
export function currencyChips(counts: ReadonlyMap<string, number>, chosen: string | undefined, onPick: (currency: string | undefined) => void): HTMLElement {
  const chip = (code: string, count: number) =>
    h(
      'button',
      {
        type: 'button',
        class: `currency-chip${code === chosen ? ' active' : ''}`,
        'aria-pressed': String(code === chosen),
        'aria-label': `${currencyLabel(code)}: ${num(count, 0)} ${count === 1 ? 'Pool' : 'Pools'}`,
        onclick: () => onPick(code === chosen ? undefined : code),
      },
      h('strong', {}, code === 'USD' ? 'Nur Dollar' : (CURRENCIES[code]?.name ?? code)),
      h('span', {}, num(count, 0)),
    );
  // (one chosen before the list lost its pools stays in the row, else nothing would show why the list is empty)
  const codes = [...new Set([...counts.keys(), ...(chosen ? [chosen] : [])])];
  return h('div', { class: 'currency-chips', role: 'group', 'aria-label': 'Währung' }, ...codes.map((code) => chip(code, counts.get(code) ?? 0)));
}

/** The line above a list: how many there are, and the order as a plain choice at its end. */
export function listHead(count: string, sort: string, sorts: [string, string][], onSort: (sort: string) => void): HTMLElement {
  return h('div', { class: 'list-head' }, h('span', { class: 'small muted pool-count' }, count), finderPick('Reihenfolge', icon('sort'), sort, sorts, onSort, true));
}

/** A choice of the filter panel with its label above it. */
export function finderField(label: string, value: string, options: [string, string][], onPick: (value: string) => void): HTMLElement {
  return h(
    'label',
    { class: 'field' },
    label,
    choice(label, value, options, onPick),
  );
}

/** The order: the sorts at hand (a second tap turns the chosen one round) and a button for the direction. */
export function sortBar<S extends string>(options: {
  /** Sort, its short name on the button, its full name for screen readers. */
  sorts: readonly [S, string, string][];
  current: S;
  ascending: boolean;
  /** Sorts without an arrow (a ranking, not a number). */
  plain?: S;
  onSort: (sort: S) => void;
  onTurn: () => void;
}): HTMLElement {
  const { current, ascending } = options;
  const row = h('div', { class: 'segmented compact sorts', role: 'group', 'aria-label': 'Sortieren nach' });
  for (const [sort, label, name] of options.sorts) {
    const active = sort === current;
    row.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: active ? 'active' : '',
          'aria-label': `Sortieren nach ${name}`,
          'aria-pressed': String(active),
          onclick: () => (active ? options.onTurn() : options.onSort(sort)),
        },
        label,
        active && sort !== options.plain ? h('span', { class: 'sort-arrow' }, ascending ? '↑' : '↓') : null,
      ),
    );
  }
  const direction = ascending ? 'niedrig → hoch' : 'hoch → niedrig';
  return h(
    'div',
    { class: 'sort-bar' },
    row,
    h(
      'button',
      {
        type: 'button',
        class: `sort-direction${ascending ? ' up' : ''}`,
        title: ascending ? 'Niedrig zuerst' : 'Hoch zuerst',
        'aria-label': `Reihenfolge ${direction}, umdrehen`,
        onclick: options.onTurn,
      },
      icon('sort'),
    ),
  );
}

/** A filter that is set in the panel: named on a chip, removed with a tap. */
export interface ActiveFilter {
  label: string;
  clear: () => void;
}

/** The filter button and its panel; whether it is open stays across redraws of the page. */
export class FilterPanel {
  private open = false;

  /** The button for the search line, the panel, and the chips of what is set in it. */
  parts(active: readonly ActiveFilter[], ...fields: Child[]): { button: HTMLElement; panel: HTMLElement; chips: HTMLElement | null } {
    const panel = h('div', { class: `finder-panel${this.open ? '' : ' hidden'}` }, ...fields);
    const button = h(
      'button',
      {
        type: 'button',
        class: `icon-button finder-filter${active.length ? ' set' : ''}`,
        title: 'Filter',
        'aria-label': active.length ? `Filter (${active.length} gesetzt)` : 'Filter',
        'aria-expanded': String(this.open),
        onclick: () => {
          this.open = !this.open;
          panel.classList.toggle('hidden', !this.open);
          button.setAttribute('aria-expanded', String(this.open));
        },
      },
      icon('filter'),
      active.length ? h('span', { class: 'finder-filter-count' }, String(active.length)) : null,
    );
    const chips = active.length
      ? h(
          'div',
          { class: 'finder-active', role: 'group', 'aria-label': 'Gesetzte Filter' },
          ...active.map((filter) =>
            h('button', { type: 'button', class: 'finder-active-chip', 'aria-label': `Filter „${filter.label}“ entfernen`, onclick: filter.clear }, h('span', {}, filter.label), icon('close')),
          ),
        )
      : null;
    return { button, panel, chips };
  }
}
