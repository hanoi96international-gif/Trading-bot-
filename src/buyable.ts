// What a savings plan or a price order can buy on a chain without holding it already: the funds, baskets, metals,
// commodities and stocks of the tab "ETF" that trade there (src/rwa.ts, src/stock-tokens.ts) and the coins of the token
// list (src/token-list.ts). Matched by address only, like everywhere: anyone can make a token with a fund's name.
import { getAddress } from 'ethers';
import { SOLANA_CHAIN } from './bots.ts';
import { currencyAt, currencyWords, isDoubtfulDollar } from './currencies.ts';
import { isDollarAt } from './fund-tokens.ts';
import { RWA_ISSUERS, RWA_SOLANA, RWA_TOKENS, type RwaLive, type RwaToken, type RwaTraders, rwaKey, rwaPoolCategory, rwaSearchText } from './rwa.ts';
import { matchesWords, searchWords } from './search.ts';
import { stockTokens } from './stock-tokens.ts';
import { issuerName, listedTokens } from './token-list.ts';

/** Groups of the choice, in its order. */
export type BuyKind = 'fund' | 'basket' | 'stock' | 'metal' | 'commodity' | 'currency' | 'crypto';

export const BUY_KINDS: readonly BuyKind[] = ['fund', 'basket', 'stock', 'metal', 'commodity', 'currency', 'crypto'];

export const BUY_KIND_NAMES: Readonly<Record<BuyKind, string>> = {
  fund: 'ETFs und Fonds',
  basket: 'Krypto-Körbe',
  stock: 'Aktien',
  metal: 'Edelmetalle',
  commodity: 'Rohstoffe',
  currency: 'Währungen',
  crypto: 'Krypto',
};

export interface BuyableToken {
  /** Chain id of the bots (Solana: SOLANA_CHAIN). */
  chainId: string;
  /** Contract address (checksummed), on Solana the mint. */
  address: string;
  symbol: string;
  name: string;
  kind: BuyKind;
  /** Name of who issues it; none for coins. */
  issuer?: string;
  liquidityUsd: number;
  /** Solana, no pool: traders sell it over Jupiter. */
  traders?: RwaTraders;
  /** The entry of the tab "ETF" it belongs to. */
  asset?: RwaToken;
  /** CoinGecko's logo of a coin of the token list. */
  logoUrl?: string;
  /** It lies in the wallet, and no list (Solana: Jupiter) knows it: it may only bear a coin's name. */
  unchecked?: true;
  /** Lower-case words the search looks through. */
  text: string;
}

/** Below this a token has a pool in name only (the tab "ETF" offers no "Kaufen" either). */
export const BUY_MIN_USD = 1_000;
/** Below this liquidity the choice warns: a buy of a few hundred dollars moves the price. */
export const BUY_THIN_USD = 10_000;

/** What the choice says of a coin that is neither fund, stock nor metal: its group, and the words that find it there. */
export function coinKind(chainId: string, address: string): { kind: BuyKind; words: string } {
  const currency = currencyAt(chainId === SOLANA_CHAIN ? undefined : chainId, address);
  return currency ? { kind: 'currency', words: currencyWords(currency) } : { kind: 'crypto', words: 'krypto' };
}

const KIND_OF: Record<ReturnType<typeof rwaPoolCategory>, BuyKind> = { etf: 'fund', index: 'basket', stock: 'stock', metal: 'metal', commodity: 'commodity' };

/**
 * What a bot may buy of the tab "ETF": the catalog, the stocks, and what the app found itself. Not what only the app's
 * directory of pools names (learned-tokens.ts): a bot buys without asking again, from lists the app was made with.
 */
export function assetsOf(found: readonly RwaToken[] = []): readonly RwaToken[] {
  return [...RWA_TOKENS, ...stockTokens(), ...found].flatMap((token) => {
    if (!token.solana?.learned && !token.chains.some((chain) => chain.learned)) return [token];
    const { solana, ...rest } = token;
    const own = { ...rest, chains: token.chains.filter((chain) => !chain.learned), ...(solana && !solana.learned ? { solana } : {}) };
    return own.chains.length || own.solana ? [own] : [];
  });
}

/** The place of an entry on a chain of the bots: its address and liquidity there (live where the app has read it). */
export function placeOn(token: RwaToken, chainId: string, live?: ReadonlyMap<string, RwaLive>): { address: string; liquidityUsd: number; traders?: RwaTraders } | undefined {
  const place = chainId === SOLANA_CHAIN ? token.solana : token.chains.find((chain) => chain.chainId === chainId);
  if (!place) return undefined;
  const now = live?.get(rwaKey(chainId === SOLANA_CHAIN ? RWA_SOLANA : chainId, place.address));
  return {
    address: chainId === SOLANA_CHAIN ? place.address : getAddress(place.address),
    liquidityUsd: now?.liquidityUsd ?? place.liquidityUsd,
    ...('traders' in place && place.traders ? { traders: place.traders } : {}),
  };
}

/** The chains of the bots an entry trades on, the most liquid first. */
export function placesOf(token: RwaToken, live?: ReadonlyMap<string, RwaLive>): { chainId: string; address: string; liquidityUsd: number; traders?: RwaTraders }[] {
  return [...token.chains.map((chain) => chain.chainId), ...(token.solana ? [SOLANA_CHAIN] : [])]
    .map((chainId) => ({ chainId, ...placeOn(token, chainId, live)! }))
    .filter((place) => place.liquidityUsd >= BUY_MIN_USD || place.traders)
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

/**
 * Where a savings plan for an entry starts: on the chain with the most of the wallet's stablecoins among those deep
 * enough, else where it trades most. `dollars` tells the stablecoins the wallet holds on a chain.
 */
export function planPlace(places: readonly { chainId: string; address: string; liquidityUsd: number; traders?: RwaTraders }[], dollars: (chainId: string) => number): { chainId: string; address: string } | undefined {
  const deep = places.filter((place) => place.liquidityUsd >= BUY_THIN_USD || place.traders);
  const usable = deep.length ? deep : places;
  const paying = usable.filter((place) => dollars(place.chainId) >= 1);
  if (!paying.length) return usable[0];
  return paying.reduce((best, place) => (dollars(place.chainId) > dollars(best.chainId) ? place : best));
}

/** The entry of the tab "ETF" at an address of a chain of the bots. */
export function assetAt(assets: readonly RwaToken[], chainId: string, address: string): RwaToken | undefined {
  if (chainId === SOLANA_CHAIN) return assets.find((token) => token.solana?.address === address);
  const wanted = address.toLowerCase();
  return assets.find((token) => token.chains.some((chain) => chain.chainId === chainId && chain.address.toLowerCase() === wanted));
}

/** What an entry is called at its address on a chain: most EVM chains trade the wrapped form of some ("wNVDAx"). */
export const symbolOn = (token: RwaToken, chainId: string, address: string): string =>
  token.chains.find((chain) => chain.chainId === chainId && chain.address.toLowerCase() === address.toLowerCase())?.symbol ?? token.symbol;

/** Coins of Solana the app knows, for the choice there. */
export interface SolanaCoin {
  token: string;
  symbol: string;
  name?: string;
  /** Not checked by Jupiter. */
  unchecked?: true;
}

/** A coin found at Jupiter by its name is offered from this liquidity on (and only if Jupiter checked it). */
export const FOUND_MIN_USD = 100_000;
/** Coins a search at Jupiter offers at most. */
const FOUND_MOST = 10;

/** What a search at Jupiter adds to the choice on Solana: checked coins with enough money in their pools, no dollar tokens. */
export function foundCoins(
  found: readonly { mint: string; symbol: string; name?: string; logoUrl?: string; verified: boolean; liquidityUsd?: number }[],
  known: readonly BuyableToken[],
  isDollar: (mint: string, symbol: string) => boolean,
): BuyableToken[] {
  const seen = new Set(known.map((token) => token.address));
  return found
    .filter((token) => token.verified && (token.liquidityUsd ?? 0) >= FOUND_MIN_USD && !seen.has(token.mint) && !isDollar(token.mint, token.symbol))
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
    .slice(0, FOUND_MOST)
    .map((token) => {
      const { kind, words } = coinKind(SOLANA_CHAIN, token.mint);
      return {
        chainId: SOLANA_CHAIN,
        address: token.mint,
        symbol: token.symbol,
        name: token.name ?? token.symbol,
        kind,
        liquidityUsd: token.liquidityUsd!,
        ...(token.logoUrl ? { logoUrl: token.logoUrl } : {}),
        text: `${token.symbol} ${token.name ?? ''} ${words} ${token.mint}`.toLowerCase(),
      };
    });
}

/** Everything the choice offers on a chain, the most liquid first. */
export function buyableTokens(chainId: string, assets: readonly RwaToken[] = assetsOf(), live?: ReadonlyMap<string, RwaLive>, solanaCoins: readonly SolanaCoin[] = []): BuyableToken[] {
  const out: BuyableToken[] = [];
  const seen = new Set<string>();
  const key = (address: string) => (chainId === SOLANA_CHAIN ? address : address.toLowerCase());
  for (const token of assets) {
    const place = placeOn(token, chainId, live);
    if (!place || (place.liquidityUsd < BUY_MIN_USD && !place.traders) || seen.has(key(place.address))) continue;
    // (a stablecoin that broke and goes on as an "index": Neutrino's USDN, 0.015 $)
    if (isDoubtfulDollar(chainId, place.address)) continue;
    seen.add(key(place.address));
    out.push({
      ...(place.traders ? { traders: place.traders } : {}),
      chainId,
      address: place.address,
      symbol: symbolOn(token, chainId, place.address),
      name: token.name,
      kind: KIND_OF[rwaPoolCategory(token.kind)],
      issuer: RWA_ISSUERS[token.issuer].name,
      liquidityUsd: place.liquidityUsd,
      asset: token,
      text: rwaSearchText(token),
    });
  }
  for (const token of chainId === SOLANA_CHAIN ? [] : listedTokens(chainId)) {
    // (what a bot pays with is a dollar, so it buys none, nor what only calls itself one: broken, or a bridge's copy; francs
    // or yen it can buy, and FRAX, the renamed shares)
    const dollar = isDollarAt(chainId, token.address, token.symbol) || isDoubtfulDollar(chainId, token.address);
    if (dollar || token.liquidityUsd < BUY_MIN_USD || seen.has(key(token.address))) continue;
    const issuer = issuerName(token.issuer);
    const kind = token.currency || token.kind === 'stable' ? 'currency' : token.kind;
    out.push({
      chainId,
      address: token.address,
      symbol: token.symbol,
      name: token.name,
      kind,
      ...(issuer ? { issuer } : {}),
      liquidityUsd: token.liquidityUsd,
      ...(token.logoUrl ? { logoUrl: token.logoUrl } : {}),
      text: [token.symbol, token.name, issuer ?? '', BUY_KIND_NAMES[kind], token.currency ? currencyWords(token.currency) : '', token.address].join(' ').toLowerCase(),
    });
  }
  for (const coin of chainId === SOLANA_CHAIN ? solanaCoins : []) {
    if (seen.has(coin.token)) continue;
    seen.add(coin.token);
    const { kind, words } = coinKind(chainId, coin.token);
    out.push({ chainId, address: coin.token, symbol: coin.symbol, name: coin.name ?? coin.symbol, kind, liquidityUsd: 0, ...(coin.unchecked ? { unchecked: true as const } : {}), text: `${coin.symbol} ${coin.name ?? ''} ${words} ${coin.token}`.toLowerCase() });
  }
  return out.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

/** The coin of this name on another chain, for a basket that moves there: never one that may only bear the name. */
export function sameCoinIn(tokens: readonly BuyableToken[], symbol: string | undefined): BuyableToken | undefined {
  return tokens.find((token) => token.kind === 'crypto' && token.symbol === symbol && !token.unchecked);
}

/** The tokens a search finds (every word somewhere), the symbol or ticker itself first; the most liquid first within each. */
export function searchBuyable(tokens: readonly BuyableToken[], query: string, kind?: BuyKind): BuyableToken[] {
  const words = searchWords(query);
  const first = words[0] ?? '';
  const rank = (token: BuyableToken): number => {
    const symbol = token.symbol.toLowerCase();
    if (symbol === first || token.asset?.ticker?.toLowerCase() === first) return 0;
    return symbol.startsWith(first) ? 1 : token.name.toLowerCase().includes(first) ? 2 : 3;
  };
  const found = tokens.filter((token) => (!kind || token.kind === kind) && words.every((word) => (!token.asset && token.symbol.toLowerCase().includes(word)) || matchesWords(token.text, [word])));
  return words.length ? found.sort((a, b) => rank(a) - rank(b) || b.liquidityUsd - a.liquidityUsd) : found;
}

/** Easter Sunday of a year (Gregorian): month 1 to 12 and day. */
function easter(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return [Math.floor(f / 31), (f % 31) + 1];
}

/**
 * The exchange's own calendar in New York: "closed" on its holidays, "short" on the days it closes at 13:00. By its
 * rules: a holiday on a Saturday is kept on the Friday before (not New Year), one on a Sunday on the Monday after.
 */
export function usMarketDay(year: number, month: number, day: number): 'closed' | 'short' | 'open' {
  const weekday = (m: number, d: number) => new Date(Date.UTC(year, m - 1, d)).getUTCDay();
  const today = weekday(month, day);
  if (today === 0 || today === 6) return 'closed';
  const nth = (m: number, wanted: number, n: number) => 1 + ((wanted - weekday(m, 1) + 7) % 7) + 7 * (n - 1);
  const kept = (m: number, d: number) => (m === month && ((d === day && today > 0 && today < 6) || (d === day + 1 && today === 5 && !(m === 1 && d === 1)) || (d === day - 1 && today === 1))) as boolean;
  const good = new Date(Date.UTC(year, easter(year)[0] - 1, easter(year)[1] - 2));
  const thanks = nth(11, 4, 4);
  const lastMay = 31 - ((weekday(5, 31) + 6) % 7);
  const closed =
    kept(1, 1) ||
    (month === 1 && day === nth(1, 1, 3)) ||
    (month === 2 && day === nth(2, 1, 3)) ||
    (month === good.getUTCMonth() + 1 && day === good.getUTCDate()) ||
    (month === 5 && day === lastMay) ||
    kept(6, 19) ||
    kept(7, 4) ||
    (month === 9 && day === nth(9, 1, 1)) ||
    (month === 11 && day === thanks) ||
    kept(12, 25);
  if (closed) return 'closed';
  const short = (month === 7 && day === 3) || (month === 11 && day === thanks + 1) || (month === 12 && day === 24);
  return short ? 'short' : 'open';
}

/**
 * Whether the exchange in New York trades at a time (Monday to Friday, 9:30 to 16:00 there, without its holidays). The
 * tokens on shares and funds trade around the clock: outside these hours nothing keeps them at the fund's price.
 */
export function usMarketOpen(at: number): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? '0');
  const kind = usMarketDay(part('year'), part('month'), part('day'));
  if (kind === 'closed') return false;
  const minutes = part('hour') * 60 + part('minute');
  return minutes >= 9 * 60 + 30 && minutes < (kind === 'short' ? 13 : 16) * 60;
}

/** When the US exchange opens next, to a quarter of an hour; `at` itself while it is open. */
export function nextUsMarketOpen(at: number): number {
  const step = 15 * 60_000;
  let time = at;
  for (let i = 0; i < 4 * 24 * 5 && !usMarketOpen(time); i++) time = Math.floor(time / step) * step + step;
  return time;
}
