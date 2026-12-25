// The tokens of the wallet in one list on the overview: the EVM chains, Solana and HyperCore together, the most valuable
// first. The same coin on several chains is one line; a tap on it shows each of them.
import { money, num } from './dom.ts';
import { h } from './dom.ts';

export interface HomeToken {
  symbol: string;
  /** Where it is ("Base", "Solana", "HyperCore Perps"). */
  place: string;
  amount: number;
  usd?: number;
  /**
   * The coin it is, the same on every chain ("USDC"): only for tokens the app knows as genuine. A token that merely calls
   * itself USDC has none and keeps a line of its own.
   */
  coin?: string;
  /** What bots keep of it ("0,5 für Sparplan"). */
  kept?: string;
  /** Said besides the place ("nicht geprüft"). */
  note?: string;
  /** Its sign, with or without the small logo of the chain. */
  avatar(badge: boolean): HTMLElement;
  open(): void;
  className?: string;
  /** Place in the list over a new drawing. */
  key?: string;
}

/** Lines of the list: one or several tokens each. */
export interface HomeRow {
  tokens: HomeToken[];
  amount: number;
  /** undefined: no price is known for any of it. */
  usd?: number;
}

export function homeRows(tokens: readonly HomeToken[]): HomeRow[] {
  const rows: HomeRow[] = [];
  const byCoin = new Map<string, HomeRow>();
  for (const token of tokens) {
    const known = token.coin === undefined ? undefined : byCoin.get(token.coin);
    if (!known) {
      const row: HomeRow = { tokens: [token], amount: token.amount, usd: token.usd };
      rows.push(row);
      if (token.coin !== undefined) byCoin.set(token.coin, row);
      continue;
    }
    known.tokens.push(token);
    known.amount += token.amount;
    if (token.usd !== undefined) known.usd = (known.usd ?? 0) + token.usd;
  }
  const worth = (entry: { usd?: number }) => entry.usd ?? -1;
  for (const row of rows) row.tokens.sort((a, b) => worth(b) - worth(a));
  return rows.sort((a, b) => worth(b) - worth(a));
}

/** Dollars of the whole list; undefined while no price is known for anything in it. */
export function rowsUsd(rows: readonly HomeRow[]): number | undefined {
  const priced = rows.filter((row) => row.usd !== undefined);
  return priced.length ? priced.reduce((sum, row) => sum + row.usd!, 0) : undefined;
}

const PLACES_SHOWN = 3;

/** "Base, Solana" or "Base, Arbitrum, Solana und 2 weitere". */
export function placesText(tokens: readonly HomeToken[]): string {
  const places = [...new Set(tokens.map((token) => token.place))];
  if (places.length <= PLACES_SHOWN) return places.join(', ');
  return `${places.slice(0, PLACES_SHOWN - 1).join(', ')} und ${places.length - PLACES_SHOWN + 1} weitere`;
}

const amountText = (value: number) => num(value, value >= 1_000 ? 2 : value >= 1 ? 4 : 6);

/** One line of the list. `onOpen` for a coin on several chains: shows them. */
export function homeRow(row: HomeRow, onOpen: (row: HomeRow) => void): HTMLElement {
  const first = row.tokens[0]!;
  const many = row.tokens.length > 1;
  const kept = row.tokens.map((token) => token.kept).filter(Boolean).join(', ');
  // some of it without a price: the sum would claim to be all of it
  const partly = many && row.usd !== undefined && row.tokens.some((token) => token.usd === undefined);
  return h(
    'li',
    {
      class: `wallet-token opens ${many ? 'wallet-coin' : (first.className ?? '')}`.trim(),
      role: 'button',
      'aria-label': many ? `${first.symbol} auf ${row.tokens.length} Chains` : `${first.symbol} auf ${first.place}`,
      'data-key': many ? `coin:${first.coin}` : first.key,
      onclick: () => (many ? onOpen(row) : first.open()),
    },
    first.avatar(!many),
    h(
      'span',
      { class: 'wallet-symbol' },
      h('strong', {}, first.symbol),
      h('span', { class: 'small muted' }, [placesText(row.tokens), many ? '' : first.note].filter(Boolean).join(' · ')),
      kept ? h('span', { class: 'small wallet-reserved' }, kept) : null,
    ),
    h(
      'span',
      { class: 'wallet-values' },
      h('span', { class: 'wallet-usd' }, row.usd === undefined ? '–' : `${partly ? 'über ' : ''}${money(row.usd)}`),
      h('span', { class: 'wallet-amount small muted' }, amountText(row.amount)),
    ),
  );
}
