// The well-known tokens of each chain of the app (src/token-list-data.ts, written by scripts/token-liste.mjs from
// CoinGecko and GeckoTerminal): the largest coins, stablecoins, tokenized stocks, funds, metals and commodities, each
// at the address CoinGecko names for it (tokens with the same name at other addresses are fakes and are not listed).
// For the swap's choice of tokens and the wallet's balances.
import { getAddress } from 'ethers';
import { currencyAt, currencyWords } from './currencies.ts';
import { matchesWords, searchWords } from './search.ts';
import { TOKEN_LIST, TOKEN_LIST_DATE } from './token-list-data.ts';

export { TOKEN_LIST_DATE };

export type ListedKind = 'stable' | 'crypto' | 'stock' | 'fund' | 'metal' | 'commodity';

/** [address, symbol, name, decimals (-1: unknown), kind, issuer, logo, liquidity in dollars], as the script writes them. */
export type ListedTokenRow = readonly [string, string, string, number, ListedKind, string, string, number];

export interface ListedToken {
  chainId: string;
  /** Contract address, checksummed. */
  address: string;
  symbol: string;
  name: string;
  /** Decimals of the token, where the list knows them (the app reads them from the contract anyway). */
  decimals?: number;
  kind: ListedKind;
  /** A stablecoin of another currency than the dollar: its code ("CHF"). */
  currency?: string;
  /** Who issues a tokenized stock or fund ("robinhood", "xstocks" …); empty for coins. */
  issuer: string;
  /** CoinGecko's logo, if it has one. */
  logoUrl?: string;
  /** Liquidity on DEXes when the list was written, in dollars. */
  liquidityUsd: number;
}

/** The groups the choice of tokens shows them in, in this order: their kinds, the stablecoins of other currencies by themselves. */
export type ListedGroup = ListedKind | 'currency';
export const LISTED_GROUPS: readonly ListedGroup[] = ['stable', 'currency', 'crypto', 'stock', 'fund', 'metal', 'commodity'];
export const listedGroup = ({ kind, currency }: Pick<ListedToken, 'kind' | 'currency'>): ListedGroup => (currency ? 'currency' : kind);

export const LISTED_GROUP_NAMES: Readonly<Record<ListedGroup, string>> = {
  stable: 'Stablecoins',
  currency: 'Währungen',
  crypto: 'Krypto',
  stock: 'Aktien',
  fund: 'ETFs und Fonds',
  metal: 'Edelmetalle',
  commodity: 'Rohstoffe',
};

const ISSUER_NAMES: Readonly<Record<string, string>> = {
  robinhood: 'Robinhood',
  coinbase: 'Coinbase',
  xstocks: 'xStocks',
  ondo: 'Ondo',
  bstocks: 'bStocks',
  anchored: 'Anchored',
  dinari: 'Dinari',
  reality: 'Reality',
  backed: 'Backed',
  st0x: 'ST0x',
  backpack: 'Backpack',
  eqx: 'EQX',
  stove: 'Stove',
  openstocks: 'OpenStocks',
};

/** "Robinhood" for "robinhood"; undefined for coins and unknown issuers. */
export function issuerName(issuer: string): string | undefined {
  return ISSUER_NAMES[issuer];
}

const byChain = new Map<string, { list: ListedToken[]; byAddress: Map<string, ListedToken> }>();

function chainList(chainId: string): { list: ListedToken[]; byAddress: Map<string, ListedToken> } {
  let entry = byChain.get(chainId);
  if (!entry) {
    const list = (TOKEN_LIST[chainId] ?? []).map(
      ([address, symbol, name, decimals, kind, issuer, logo, liquidityUsd]): ListedToken => {
        const currency = currencyAt(chainId, address);
        return {
          chainId,
          address: getAddress(address),
          symbol,
          name,
          ...(decimals >= 0 ? { decimals } : {}),
          kind,
          ...(currency ? { currency } : {}),
          issuer,
          ...(logo ? { logoUrl: `https://coin-images.coingecko.com/coins/images/${logo}` } : {}),
          liquidityUsd,
        };
      },
    );
    entry = { list, byAddress: new Map(list.map((token) => [token.address.toLowerCase(), token])) };
    byChain.set(chainId, entry);
  }
  return entry;
}

/** The listed tokens of a chain, the most liquid first. */
export function listedTokens(chainId: string): readonly ListedToken[] {
  return chainList(chainId).list;
}

/** A listed token by its address (any case); undefined for the gas coin and tokens not on the list. */
export function listedToken(chainId: string | undefined, address: string | undefined): ListedToken | undefined {
  if (!chainId || !address) return undefined;
  return chainList(chainId).byAddress.get(address.toLowerCase());
}

/**
 * The tokens a search finds: every word must be in the symbol, the name, the issuer, the kind, the currency or the
 * address ("nvda", "apple", "robinhood", "gold", "franken", "0x…"). The symbol itself comes first, then a symbol or name that begins with
 * the first word, then the rest; the most liquid first within each.
 */
export function searchListed(tokens: readonly ListedToken[], query: string): ListedToken[] {
  const words = searchWords(query);
  if (!words.length) return [...tokens];
  const first = words[0]!;
  const found: { token: ListedToken; rank: number }[] = [];
  for (const token of tokens) {
    const symbol = token.symbol.toLowerCase();
    const name = token.name.toLowerCase();
    const text = [symbol, name, issuerName(token.issuer) ?? '', LISTED_GROUP_NAMES[token.kind], token.kind === 'stable' ? currencyWords(token.currency ?? 'USD') : '', token.address].join(' ').toLowerCase();
    // anywhere in the symbol: "btc" is in cbBTC, "spy" in rSPY (the list knows no tickers)
    if (!words.every((word) => symbol.includes(word) || matchesWords(text, [word]))) continue;
    const rank = symbol === first ? 0 : symbol.startsWith(first) ? 1 : name.startsWith(first) || name.includes(` ${first}`) ? 2 : 3;
    found.push({ token, rank });
  }
  return found.sort((a, b) => a.rank - b.rank || b.token.liquidityUsd - a.token.liquidityUsd).map((entry) => entry.token);
}
