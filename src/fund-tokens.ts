// The tokenized funds, stocks, metals and commodities of the app by the addresses of their tokens: which tokens of a pool
// are one, and which a search in the pool finder means ("S&P 500" finds the pools of SPYx, SPYon, IVVon …).
import { CHAINS } from './chains.ts';
import { currencyAt, currencyNamed, currencyWords, isBrokenDollar, isDoubtfulDollar, isNoDollar } from './currencies.ts';
import { onLearned } from './learned-tokens.ts';
import { isDollarToken } from './pegs.ts';
import { isStableSymbol, knownTokens, listedDollar } from './prices.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaToken, rwaSearchText } from './rwa.ts';
import { matchesWords, meaningWords, searchWords } from './search.ts';
import { solanaStocks, stockTokens } from './stock-tokens.ts';
import { listedToken, listedTokens } from './token-list.ts';

export interface FundAddress {
  chainId: string;
  address: string;
  symbol: string;
  /** Undefined for a token only the list of tokens has. */
  token?: RwaToken;
}

/** A search that fits more tokens than this means none of them ("aktie", "ondo"). */
const MOST_MEANT = 150;

let funds: ReadonlyMap<string, FundAddress> | undefined;
onLearned(() => {
  funds = undefined;
  texts = undefined;
  fundNames = undefined;
});
/** Every one of them on the EVM chains, by "chain:address". */
export function fundAddresses(): ReadonlyMap<string, FundAddress> {
  if (funds) return funds;
  const all = new Map<string, FundAddress>();
  for (const token of [...RWA_TOKENS, ...stockTokens()]) {
    for (const { chainId, address } of token.chains) all.set(`${chainId}:${address.toLowerCase()}`, { chainId, address: address.toLowerCase(), symbol: token.symbol, token });
  }
  for (const { id } of CHAINS) {
    for (const { address, symbol, kind } of listedTokens(id)) {
      const key = `${id}:${address.toLowerCase()}`;
      if (['stock', 'fund', 'metal', 'commodity'].includes(kind) && !all.has(key)) all.set(key, { chainId: id, address: address.toLowerCase(), symbol });
    }
  }
  return (funds = all);
}

const builtIn = new Map<string, ReadonlySet<string>>();
/** The main coins of a chain, built into the app (small letters). */
function mainCoins(chainId: string): ReadonlySet<string> {
  let coins = builtIn.get(chainId);
  if (!coins) builtIn.set(chainId, (coins = new Set(knownTokens(chainId).map((token) => token.toLowerCase()))));
  return coins;
}

/** A token the app knows by its address: of its lists, the chain's main coins, a coin of a currency or a tokenized fund. */
export function trustedToken(chainId: string, token: string): boolean {
  const address = token.toLowerCase();
  return /^0x0{40}$/.test(address) || mainCoins(chainId).has(address) || listedToken(chainId, address) !== undefined || currencyAt(chainId, address) !== undefined || fundAddresses().has(`${chainId}:${address}`);
}

/**
 * Does what a pool holds of this token count as money? That of every token the app knows, but not of a coin that calls
 * itself a dollar and is none: its own pools name any price for it. On 31.12.2026 51 million "Lydia USAD" lay against 320
 * USDT on Base and 50 million USDX against eight cents on BNB Chain, and both led the list of the largest pools.
 */
export const isMoney = (chainId: string, token: string): boolean => trustedToken(chainId, token) && !isDoubtfulDollar(chainId, token);

/** What the app's own lists call the token at this address (a pool only the chain knows comes without names). */
export const symbolAt = (chainId: string, token: string): string | undefined =>
  listedToken(chainId, token)?.symbol ?? fundAddresses().get(`${chainId}:${token.toLowerCase()}`)?.symbol;

/** Names so well known that a token nobody knows takes them to look like one. */
const FAMOUS = new Set(
  'ETH WETH BTC WBTC CBBTC BTCB BNB WBNB SOL WSOL XRP DOGE ADA AVAX WAVAX HYPE WHYPE TRX TON LTC BCH DOT ZEC SHIB PEPE LINK UNI AAVE POL MATIC XMR XAUT PAXG'.split(' '),
);
/** A symbol as the lists write it: no difference between USD₮0, USDt0 and USDT0. */
const plainSymbol = (symbol: string): string => symbol.trim().replaceAll('₮', 'T').toUpperCase();
/** The name of a big coin, of a dollar everybody knows or of a coin that stands for another currency (EURC, ZCHF). */
export const famousName = (symbol: string): boolean => FAMOUS.has(plainSymbol(symbol)) || isStableSymbol(plainSymbol(symbol)) || currencyNamed(symbol) !== undefined;

let fundNames: ReadonlySet<string> | undefined;
/** Whether a fund, a stock or a metal of the app's lists is called so: on this chain, or (none given) on any, Solana too. */
export function fundNamed(symbol: string, chainId?: string): boolean {
  fundNames ??= new Set([
    ...[...fundAddresses().values()].flatMap((fund) => [plainSymbol(fund.symbol), `${fund.chainId}:${plainSymbol(fund.symbol)}`]),
    ...[...RWA_TOKENS.filter((token) => token.solana).map((token) => token.symbol), ...solanaStocks().map(([, own]) => own)].flatMap((own) => [plainSymbol(own), `${RWA_SOLANA}:${plainSymbol(own)}`]),
  ]);
  return fundNames.has(chainId ? `${chainId}:${plainSymbol(symbol)}` : plainSymbol(symbol));
}

/** Given as a token's logo: it only bears the name of a known coin, so it gets neither that coin's picture nor its own (often the same). */
export const NO_LOGO = 'none';

/**
 * A token on a chain of the app that has such a name, or that of a fund or stock there, but is in no list of the app: it
 * gets no logo of the coin either. (On Robinhood Chain "MCD" is McDonald's, and a coin called Meridian Capital.)
 */
export function isStranger(chainId: string | undefined, address: string | undefined, symbol: string): boolean {
  if (!chainId || !address || !/^0x[0-9a-fA-F]{40}$/.test(address) || !listedTokens(chainId).length || !(famousName(symbol) || fundNamed(symbol, chainId))) return false;
  return !/^0xe{40}$/i.test(address) && !trustedToken(chainId, address);
}

/**
 * Does this token count as a dollar? On a chain of the app its lists decide, by the address: a name proves nothing there
 * (deUSD and sUSD lost their dollar, and any coin can be called CASH). Only on a test chain, and for a token whose address
 * nobody told, the name counts. None that lost its dollar, and no coin of another currency.
 */
export function isDollarAt(chainId: string | undefined, address: string | undefined, symbol: string): boolean {
  if (currencyAt(chainId, address) || isNoDollar(address) || isDoubtfulDollar(chainId, address)) return false;
  return listedDollar(chainId, address) ?? isDollarToken(symbol);
}

/**
 * Whether the stablecoin watch looks at a coin. 'sure': the app's lists call it a dollar, or say that it lost it (the first
 * to warn about). 'named': no list has it, or nobody answers for it, and only its name says so: it counts from when it was
 * seen at a dollar, or a coin that is a joke about the dollar would raise an alarm.
 */
export function watchedDollar(chainId: string | undefined, address: string, symbol: string): 'sure' | 'named' | undefined {
  if (isDollarAt(chainId, address, symbol) || isBrokenDollar(chainId, address)) return 'sure';
  if (!isDollarToken(symbol) && !isDoubtfulDollar(chainId, address)) return undefined;
  return isNoDollar(address) || currencyAt(chainId, address) || isStranger(chainId, address, symbol) ? undefined : 'named';
}

/**
 * Does the price of this token move as its name says (WETH like Ethereum, USDC not at all)? Not that of one which only
 * bears the name of a known coin, nor of one called like a dollar that is none.
 */
export const movesAsNamed = (chainId: string, address: string, symbol: string): boolean =>
  !isStranger(chainId, address, symbol) && (!isStableSymbol(symbol) || isDollarAt(chainId, address, symbol));

/**
 * Which tokens of a pool on an EVM chain carry a famous name, or that of a fund or stock on the chain, but are in no list
 * of the app (their places in `names`): a "USDC" on Ethereum was a joke with a trillion pieces, two "USDT" on Base were
 * worth nothing. `names` and `tokens` need not be in the same order (the sources differ): the names of the tokens the app
 * knows are taken off first.
 */
export function strangers(chainId: string, tokens: readonly string[], names: readonly string[]): number[] {
  const unknown = tokens.map((token) => !trustedToken(chainId, token));
  if (tokens.length !== names.length || !unknown.some(Boolean)) return [];
  const left = new Set(names.keys());
  const known = [...tokens.entries()].filter(([index]) => !unknown[index]).map(([index, token]) => ({ index, symbol: plainSymbol(listedToken(chainId, token)?.symbol ?? '') }));
  // the same name first, then one in the other (USDT0 is called USDT, WETH ETH), then the place
  for (const same of [(a: string, b: string) => a === b, (a: string, b: string) => a.includes(b) || b.includes(a)]) {
    for (const token of known.splice(0)) {
      const at = token.symbol ? [...left].find((place) => same(plainSymbol(names[place]!), token.symbol)) : undefined;
      if (at !== undefined) left.delete(at);
      else known.push(token);
    }
  }
  for (const { index } of known) left.delete(left.has(index) ? index : [...left][0]!);
  return [...left].filter((place) => famousName(names[place]!) || fundNamed(names[place]!, chainId));
}

const chainName = (chainId: string): string => CHAINS.find((chain) => chain.id === chainId)?.name ?? '';
let texts: ReadonlyMap<string, string> | undefined;
/** What a search finds these tokens by, beside their symbol: name, ticker, theme, issuer; '' for other tokens. */
export function fundWords(chainId: string | undefined, tokens: readonly string[] | undefined): string {
  if (!texts) {
    const all = new Map<string, string>();
    for (const token of [...RWA_TOKENS, ...stockTokens()]) {
      const text = rwaSearchText({ ...token, chains: [], solana: undefined, basket: undefined });
      for (const chain of token.chains) all.set(`${chain.chainId}:${chain.address.toLowerCase()}`, text);
      if (token.solana) all.set(`${RWA_SOLANA}:${token.solana.address}`, text);
    }
    texts = all;
  }
  const at = chainId ?? RWA_SOLANA;
  return (tokens ?? []).map((token) => texts!.get(`${at}:${at === RWA_SOLANA ? token : token.toLowerCase()}`) ?? '').join(' ').trim();
}

/** The same with what names the currency of a coin ("franken" finds ZCHF, "fremdwährung" all of them), for the pool finder. */
export function poolWords(chainId: string | undefined, tokens: readonly string[] | undefined): string {
  const currencies = [...new Set((tokens ?? []).flatMap((token) => currencyAt(chainId, token) ?? []))];
  return [fundWords(chainId, tokens), ...currencies.map(currencyWords)].filter(Boolean).join(' ');
}

/** The tokens a search means, the most traded first; none where it fits too many. */
export function fundsMeant(query: string | undefined): FundAddress[] {
  const words = meaningWords(searchWords((query ?? '').replace(/[/,]/g, ' '))).filter((word) => word.length >= 2);
  if (!words.some((word) => word.length >= 3)) return [];
  const meant = [...fundAddresses().values()].filter((fund) =>
    matchesWords(fund.token ? rwaSearchText({ ...fund.token, chains: [], solana: undefined, basket: undefined }) + ` ${chainName(fund.chainId).toLowerCase()}` : `${fund.symbol} ${chainName(fund.chainId)}`.toLowerCase(), words),
  );
  const held = ({ token, chainId }: FundAddress): number => token?.chains.find((chain) => chain.chainId === chainId)?.liquidityUsd ?? 0;
  return meant.length <= MOST_MEANT ? meant.sort((a, b) => held(b) - held(a)) : [];
}
