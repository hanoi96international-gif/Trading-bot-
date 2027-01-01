// Which of the pools a chain has go into the app's directory, what lies in them, and how many stay out for which reason:
// the rules of scripts/pool-verzeichnis.ts that need neither a node nor a service.
import { currencyAt, isDoubtfulDollar } from '../../src/currencies.ts';
import { famousName, fundAddresses, fundNamed, isDollarAt, isMoney, trustedToken } from '../../src/fund-tokens.ts';
import { atScaleEnd } from '../../src/math.ts';
import type { DirectoryPool, Omission } from '../../src/pool-directory.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, MOST_CLAIMED, type PoolNumbers, fairlyPriced, isFair, pricedAs, withHeld } from '../../src/pool-numbers.ts';
import type { Refusal } from '../../src/pool-verify.ts';
import { plainLine } from '../../src/readable.ts';
import { MOST_POOL_USD } from '../../src/screener.ts';
import { type Coin, type ScannedPool, knownWorth } from './lesen.ts';

const DAY = 86_400_000;
const NATIVE = /^0x0{40}$/;
const NONE: ReadonlySet<string> = new Set();

/**
 * What a coin nobody trades is meant to be worth: a dollar coin a dollar, one of another currency its rate. On 31.12.2026
 * EURe, eMXN and eUSD counted as nothing on Polygon, and with them every pool that holds only such coins. (A coin that lost
 * its worth is traded, so the market names its price first; the known ones are no dollars, isDoubtfulDollar.)
 */
export const parOf =
  (chainId: string, rates: ReadonlyMap<string, { usd: number }>) =>
  (token: string): number | undefined => {
    const code = currencyAt(chainId, token);
    return code ? rates.get(code)?.usd : isDollarAt(chainId, token, '') ? 1 : undefined;
  };

/** The thousands of coins only others list are asked for in turns, all of them once in so many runs: what one finds stays in the directory. */
export const TURNS = 3;
export const isTurnOf = (token: string, turn: number): boolean => Number.parseInt(token.slice(-6), 16) % TURNS === turn % TURNS;

/** What it takes to be listed for a pool with a token the app does not know: in all, of the known one, traded a day, days since it was made. */
export interface Demands {
  tvlUsd: number;
  knownUsd: number;
  volumeUsd1d: number;
  days: number;
}
/** A coin against one nobody lists: thousands of such pools are made every day, most are dead the next one. */
export const AGAINST_COIN: Demands = { tvlUsd: 10_000, knownUsd: 2_500, volumeUsd1d: 1_000, days: 3 };
/** A fund, stock, metal or currency against it: there are few of those. */
export const AGAINST_FUND: Demands = { tvlUsd: LEAST_POOL_USD, knownUsd: KNOWN_POOL_USD, volumeUsd1d: 100, days: 3 };
/** Any token against one that is listed elsewhere, a coin like those of the app's own list, which is never complete (31.12.2026: SAN, MOR, SDL): only money. */
export const AGAINST_LISTED: Demands = { tvlUsd: LEAST_POOL_USD, knownUsd: KNOWN_POOL_USD, volumeUsd1d: 0, days: 0 };
/** With so much of the known token in it a pool is listed though nobody trades, and with as much trading on its first day. */
export const PLENTY_USD = 25_000;
/**
 * In all a pool holds at most so many times what of it lies in tokens the app knows. The rest has any price its owner
 * likes: on 31.12.2026 "50 million $" of POO lay against 27,053 $.
 */
export const MOST_OF_KNOWN = 20;

/** Undefined for a pool of two tokens the app knows (isMoney), else what is asked of it. `listed`: the coins somebody else lists, by "chain:address". */
export function demandsOf(chainId: string, tokens: readonly string[], listed: ReadonlySet<string> = NONE): Demands | undefined {
  const known = tokens.filter((token) => isMoney(chainId, token));
  if (known.length === tokens.length) return undefined;
  if (known.length && tokens.every((token) => trustedToken(chainId, token) || listed.has(`${chainId}:${token}`))) return AGAINST_LISTED;
  return known.some((token) => fundAddresses().has(`${chainId}:${token}`) || currencyAt(chainId, token) !== undefined) ? AGAINST_FUND : AGAINST_COIN;
}

/** Whether a symbol names a token and nothing else: some are a line of advertising with a web address in it. */
export const plainName = (symbol: string): boolean =>
  symbol.trim() !== '' && symbol.length <= 24 && symbol === plainLine(symbol) && !/https?:|www\.|t\.me\b|\w\.(?:com|net|org|io|xyz|app|fi|gg|me|site|online|live|link|vip|top)\b/i.test(symbol);

/** Whether there is enough in a pool with an unknown token, and enough going on. */
export function isAlive({ tvlUsd, knownUsd, volumeUsd1d, createdAt }: Pick<PoolNumbers, 'tvlUsd' | 'knownUsd' | 'volumeUsd1d' | 'createdAt'>, wanted: Demands, now: number): boolean {
  const [plenty, young] = [knownUsd >= PLENTY_USD, createdAt !== undefined && now - createdAt < wanted.days * DAY];
  return tvlUsd >= wanted.tvlUsd && knownUsd >= wanted.knownUsd && (plenty || volumeUsd1d >= wanted.volumeUsd1d) && (!young || (plenty && volumeUsd1d >= PLENTY_USD));
}
/**
 * Whether nothing more needs to be asked about a pool with a token nobody lists: too little money in it or too little
 * trading, by what DexScreener says. It forgets a pool in which nobody trades after a day or two; then the known money the
 * chain counted decides (`countedUsd`): on 31.12.2026 pools with 8,402 and 270 WETH in them were dropped for its silence.
 * `silent`: it did not answer, or it is blind there, so nothing is known yet.
 */
export function isIdle({ numbers, countedUsd = 0, silent }: { numbers?: PoolNumbers; countedUsd?: number; silent: boolean }, wanted: Demands | undefined, now: number): boolean {
  if (!wanted?.volumeUsd1d || silent) return false;
  if (!numbers) return countedUsd < PLENTY_USD;
  // (of the two only its count of the money is ever wrong)
  const most = numbers.volumeUsd1d >= wanted.volumeUsd1d ? Infinity : Math.max(numbers.tvlUsd, countedUsd);
  return !isAlive({ ...numbers, tvlUsd: most, knownUsd: most }, wanted, now);
}
/** Whether its money is mostly a price somebody made up. */
export const isHollow = ({ tvlUsd, knownUsd }: Pick<PoolNumbers, 'tvlUsd' | 'knownUsd'>): boolean => tvlUsd > knownUsd * MOST_OF_KNOWN;

/**
 * Whether the app had better not show a pool another source of its finder names (PoolDirectory.blanks): nothing lies in it,
 * next to nothing against a coin of its maker, far less than that source says (`claimedUsd`), or the bot cannot manage it.
 * One that is only small or quiet is real and stays. `why`: what spoke against listing it; `bare`: its contract holds neither
 * token.
 */
export function isBlank({ numbers, countedUsd, bare, why, claimedUsd = 0 }: { numbers?: PoolNumbers; countedUsd?: number; bare?: boolean; why?: Omission | Refusal; claimedUsd?: number }): boolean {
  // (nobody answered, or nobody knows how the pool was made: that says nothing against it)
  if (why === 'stumm' || why === 'Schlüssel unbekannt') return false;
  if (bare || (why && why !== 'unbekannter Token')) return true;
  if (numbers && claimedUsd > numbers.tvlUsd * MOST_CLAIMED) return true;
  const known = numbers?.knownUsd ?? countedUsd;
  return known !== undefined && (known < KNOWN_POOL_USD || (numbers !== undefined && isHollow(numbers)));
}

/** A pool with its numbers, before the chain is asked about it. */
export interface Candidate {
  chainId: string;
  tokens?: [string, string];
  /** A pool of a tokenized fund, stock or metal, or of a coin of another currency than the dollar. */
  fund: boolean;
  numbers: PoolNumbers;
  /** They are those of the last run: nobody answered this time. */
  stayed?: boolean;
}
export interface Judged {
  /** The coins somebody else lists, by "chain:address". */
  listed: ReadonlySet<string>;
  /** What a token costs elsewhere (`pricedAs`). */
  market: (chainId: string, token: string) => number | undefined;
  now: number;
}

/** So much must be traded of a token in a day before that says what it costs. */
const ENOUGH_TRADED_USD = 1_000;

/**
 * What the tokens cost elsewhere (`fairlyPriced`), by "chain:address": the price of the middle dollar traded in a day in
 * the pools of two tokens the app knows. The largest pool alone does not say it: on 31.12.2026 DexScreener named 2.3
 * billion $ for a pool of three coins on Curve and a price of ETH to go with them, and 821 pools of Ethereum counted as
 * priced by themselves alone. Where next to nobody traded, what the app itself says of it counts first (`known`, coinsOn:
 * a yen coin cost a third of a yen in pools with 55 $ in them); then the little trading, then the middle dollar that lies
 * in the pools and stands behind their price.
 */
export function marketOf(pools: Iterable<{ chainId: string; tokens?: readonly string[]; numbers?: PoolNumbers }>, known: (chainId: string, token: string) => number | undefined = () => undefined): Map<string, number> {
  const named = new Map<string, { usd: number; traded: number; held: number }[]>();
  for (const { chainId, tokens, numbers } of pools) {
    // (with nothing on one side a price is where the last one left it: 6 * 10^26 $ for a slisBNB)
    if (!numbers?.prices || numbers.provenUsd === 0 || !tokens?.every((token) => trustedToken(chainId, token))) continue;
    for (const [token, usd] of numbers.prices) {
      const key = `${chainId}:${pricedAs(chainId, token)}`;
      if (usd > 0) (named.get(key) ?? named.set(key, []).get(key)!).push({ usd, traded: numbers.volumeUsd1d, held: numbers.provenUsd ?? numbers.tvlUsd });
    }
  }
  return new Map(
    [...named].map(([key, list]) => {
      const traded = list.reduce((sum, entry) => sum + entry.traded, 0);
      const said = traded < ENOUGH_TRADED_USD ? known(...(key.split(':') as [string, string])) : undefined;
      if (said) return [key, said];
      const weight = traded > 0 ? 'traded' : 'held';
      const all = list.sort((a, b) => a.usd - b.usd).reduce((sum, entry) => sum + entry[weight], 0);
      let sum = 0;
      return [key, (list.find((entry) => (sum += entry[weight]) >= all / 2) ?? list[0]!).usd];
    }),
  );
}

/**
 * Whether an unknown token has the name of a big coin, or of a fund, a stock or a metal of the app, and nobody lists it: on
 * 31.12.2026 a "TRX" of which there are a hundred billion counted 28.7 million $ on Ethereum, and a pool "MSFT/MSFT" had one
 * of each kind. (Real coins have such names, too: OPEN, ANT, DIA.)
 */
const isCopy = (chainId: string, token: string, symbol: string, listed: ReadonlySet<string>): boolean =>
  !trustedToken(chainId, token) && !listed.has(`${chainId}:${token}`) && (famousName(symbol) || fundNamed(symbol));

/** Why a pool with money is not listed, whatever the chain says of it (undefined: nothing speaks against it). */
export function unfitBecause({ chainId, tokens, fund, numbers, stayed }: Candidate, { listed, market, now }: Judged): Omission | undefined {
  const wanted = tokens && demandsOf(chainId, tokens, listed);
  // (of a coin that calls itself a dollar and is none nobody asks who made it)
  const unnamed = wanted && tokens.some((token) => !trustedToken(chainId, token));
  const names = (tokens ?? []).map((token) => [token, numbers.symbols.get(token) ?? ''] as const);
  if (wanted) {
    if (!stayed && !isAlive(numbers, wanted, now)) return unnamed ? 'unbekannter Token' : 'Geld nur in unbekannten Token';
    if (isHollow(numbers)) return 'Geld nur in unbekannten Token';
    if (names.some(([token, symbol]) => isCopy(chainId, token, symbol, listed))) return 'Nachahmer';
    if (names.some(([token, symbol]) => !trustedToken(chainId, token) && !plainName(symbol))) return 'ohne Namen';
  }
  // (a coin of one's own costs whatever its pool says, and no pool holds a billion)
  if (numbers.tvlUsd > MOST_POOL_USD) return 'Kurs nur aus diesem Pool';
  if ((fund || wanted) && tokens && !stayed && !fairlyPriced(chainId, { tokens, numbers }, (token) => market(chainId, token))) return 'Kurs nur aus diesem Pool';
  return undefined;
}

/**
 * What the last directory says of a pool no node and no service says anything of this time: all of it was looked at then. Not
 * so of a coin that only calls itself a dollar: a directory made before that was known has millions of it (isMoney).
 */
export function lastNumbers({ chainId, tokens, symbols, tvlUsd, volumeUsd1d, createdAt }: Pick<DirectoryPool, 'chainId' | 'tokens' | 'symbols' | 'tvlUsd' | 'volumeUsd1d' | 'createdAt'>): PoolNumbers {
  const none = tokens.some((token) => isDoubtfulDollar(chainId, token));
  return { symbols: new Map([[tokens[0], symbols[0]], [tokens[1], symbols[1]]]), tvlUsd, knownUsd: none ? 0 : tvlUsd, volumeUsd1d, gecko: true, ...(createdAt ? { createdAt } : {}) };
}

/** Traded for less than this in a day, nobody pays the price of a pool. */
const QUIET_USD = 100;
/**
 * Whether a pool nobody trades in stands far from what its two tokens cost elsewhere (`usd`): everybody left, and the price
 * is where the last one put it. Who deposits there loses the difference to the first who comes along. On 31.12.2026 that
 * were 111 pools, one of them with 7.7 million $ of OHM at the end of the scale. `rate`: so many of the second token for
 * one of the first (undefined: nobody said).
 */
export function isForsaken(rate: number | undefined, usd: readonly [number | undefined, number | undefined], volumeUsd1d: number): boolean {
  return Boolean(rate && usd[0] && usd[1] && volumeUsd1d < QUIET_USD && !isFair(rate * usd[1], usd[0]));
}

/** Whether a pool of a DEX's list is large enough to ask the services about it. */
export function largeEnough(chainId: string, pool: ScannedPool, coins: ReadonlyMap<string, Coin>, listed?: ReadonlySet<string>): boolean {
  const usd = knownWorth(pool, coins);
  const wanted = demandsOf(chainId, pool.tokens, listed);
  if (wanted) return usd >= wanted.knownUsd;
  // (one of the two without a price: half of the money counts)
  return usd >= (pool.tokens.every((token) => coins.get(token)?.usd) ? LEAST_POOL_USD : KNOWN_POOL_USD);
}

/** What lies in a pool of a DEX's list, in whole tokens, by address; undefined where nobody counted it. */
export function amountsIn({ tokens, held }: Pick<ScannedPool, 'tokens' | 'held'>, decimalsOf: (token: string) => number | undefined): Map<string, number> | undefined {
  if (!held) return undefined;
  const digits = tokens.map((token) => (NATIVE.test(token) ? 18 : decimalsOf(token)));
  if (digits.includes(undefined)) return undefined;
  return new Map(tokens.map((token, at) => [token, Number(held[at]) / 10 ** digits[at]!]));
}

/**
 * The numbers of a pool nobody else has any of: the money in it, at the prices of the market. A token without one costs
 * what the pool says (`rate`: so many of the second token for one of the first), and all of it at most as much as what
 * lies against it: a pool with next to nothing on the other side can name any price. Undefined where nothing has a price.
 */
export function countedNumbers(chainId: string, amounts: ReadonlyMap<string, number>, priceOf: (token: string) => number | undefined, symbolOf: (token: string) => string | undefined, rate?: number): PoolNumbers | undefined {
  const [first, second] = [...amounts.keys()] as [string, string];
  const prices = new Map([first, second].flatMap((token) => ((usd) => (usd ? [[token, usd] as const] : []))(priceOf(token))));
  const made = !prices.has(first) ? first : !prices.has(second) ? second : undefined;
  if (made) {
    const usd = prices.get(made === first ? second : first);
    if (!usd || !rate) return undefined;
    prices.set(made, made === first ? usd * rate : usd / rate);
  }
  const worth = new Map([...amounts].map(([token, amount]) => [token, amount * prices.get(token)!]));
  if (made) worth.set(made, Math.min(worth.get(made)!, worth.get(made === first ? second : first)!));
  const sum = (tokens: readonly string[]) => tokens.reduce((total, token) => total + worth.get(token)!, 0);
  return {
    symbols: new Map([first, second].map((token) => [token, symbolOf(token) ?? ''])),
    tvlUsd: sum([first, second]),
    knownUsd: sum([first, second].filter((token) => isMoney(chainId, token))),
    prices,
    volumeUsd1d: 0,
    gecko: true,
  };
}

/** GeckoTerminal's numbers with the money the chain counted, and the names the tokens have there, where it was asked for them. */
export const withCounted = (named: PoolNumbers, { symbols, tvlUsd, knownUsd, prices }: PoolNumbers): PoolNumbers => ({
  ...named,
  symbols: new Map([...symbols].map(([token, symbol]) => [token, symbol || (named.symbols.get(token) ?? '')])),
  tvlUsd,
  knownUsd,
  prices,
});

/**
 * The numbers of a pool with what the chain says lies in it (`held`, in whole tokens). DexScreener's stay where the two are
 * about the same (withHeld). GeckoTerminal's money counts no more than that, and it does not say which of the two tokens
 * it lies in: on 31.12.2026 654,847 USDG against a coin nobody lists passed for a pool without any known money, and with it
 * every such pool where only GeckoTerminal names them (X Layer, Uniswap V4 on Arbitrum, Polygon and OP Mainnet).
 */
export function withAmounts(chainId: string, { address, numbers, rate }: { address: string; numbers?: PoolNumbers; rate?: number }, held: ReadonlyMap<string, number>, priceOf: (token: string) => number | undefined, symbolOf: (token: string) => string | undefined): PoolNumbers | undefined {
  const counted = numbers && !numbers.gecko ? undefined : countedNumbers(chainId, held, priceOf, symbolOf, rate);
  if (!numbers) return counted;
  return counted ? withCounted(numbers, counted) : withHeld(chainId, numbers, held, address.length === 66, priceOf);
}

/** The square root of the price in a `slot0` (or Algebra's globalState), whose first word may hold more behind it. */
const rootIn = (slot0: bigint | undefined): bigint => (slot0 ?? 0n) & ((1n << 160n) - 1n);

/** The price a pool of Uniswap V4 has in its `slot0`: so many of the second token for one of the first, in whole tokens. */
export function rateIn(slot0: bigint | undefined, decimals: readonly [number | undefined, number | undefined]): number | undefined {
  const root = Number(rootIn(slot0)) / 2 ** 96;
  return root > 0 && decimals[0] !== undefined && decimals[1] !== undefined ? root ** 2 * 10 ** (decimals[0] - decimals[1]) : undefined;
}

/**
 * Whether a pool was bought out: its price stands at an end of the scale (atScaleEnd). On 31.12.2026 that were 44 listed
 * pools, one of them with 487 WETH in it. isForsaken says nothing of a token nobody else names a price for.
 */
export const isSoldOut = (slot0: bigint | undefined): boolean => atScaleEnd(rootIn(slot0));

/** How many pools with money there are on each chain, how many are listed, and why the others are not. */
export class Tally {
  private readonly chains = new Map<string, { listed: number; out: Map<string, { count: number; usd: number }> }>();
  private at(chainId: string) {
    return this.chains.get(chainId) ?? this.chains.set(chainId, { listed: 0, out: new Map() }).get(chainId)!;
  }
  listed(chainId: string): void {
    this.at(chainId).listed++;
  }
  out(chainId: string, reason: Refusal | Omission, usd: number): void {
    const { out } = this.at(chainId);
    const entry = out.get(reason) ?? out.set(reason, { count: 0, usd: 0 }).get(reason)!;
    entry.count++;
    entry.usd += usd;
  }
  /** By chain: listed, and by reason what is not, the most frequent first. */
  chain(chainId: string): { listed: number; out: { reason: string; count: number; usd: number }[] } {
    const { listed, out } = this.at(chainId);
    return { listed, out: [...out].map(([reason, entry]) => ({ reason, ...entry })).sort((a, b) => b.count - a.count) };
  }
  ids(): string[] {
    return [...this.chains.keys()];
  }
  /** Over all chains. */
  reasons(): { reason: string; count: number; usd: number }[] {
    const all = new Map<string, { reason: string; count: number; usd: number }>();
    for (const chainId of this.chains.keys()) {
      for (const { reason, count, usd } of this.chain(chainId).out) {
        const entry = all.get(reason) ?? all.set(reason, { reason, count: 0, usd: 0 }).get(reason)!;
        entry.count += count;
        entry.usd += usd;
      }
    }
    return [...all.values()].sort((a, b) => b.usd - a.usd);
  }
}
