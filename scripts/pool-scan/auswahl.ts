// Which of the pools a chain has go into the app's directory, what lies in them, and how many stay out for which reason:
// the rules of scripts/pool-verzeichnis.ts that need neither a node nor a service.
import { currencyAt } from '../../src/currencies.ts';
import { fundAddresses, trustedToken } from '../../src/fund-tokens.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type PoolNumbers } from '../../src/pool-numbers.ts';
import { knownWeth } from '../../src/prices.ts';
import { type Coin, type ScannedPool, knownWorth } from './lesen.ts';

const DAY = 86_400_000;
const NATIVE = /^0x0{40}$/;

/** What it takes to be listed for a pool with a token nobody vouches for: in all, of the known one, traded a day, days since it was made. */
export interface Demands {
  tvlUsd: number;
  knownUsd: number;
  volumeUsd1d: number;
  days: number;
}
/** A coin against it: thousands of such pools are made every day, most are dead the next one. */
export const AGAINST_COIN: Demands = { tvlUsd: 10_000, knownUsd: 2_500, volumeUsd1d: 1_000, days: 3 };
/** A fund, stock, metal or currency against it: there are few of those. */
export const AGAINST_FUND: Demands = { tvlUsd: LEAST_POOL_USD, knownUsd: KNOWN_POOL_USD, volumeUsd1d: 100, days: 3 };

/** The tokens of a scanned pool as the other sources name them: the wrapped coin for the chain's own. */
export const wrappedTokens = (chainId: string, tokens: readonly [string, string]) => tokens.map((token) => (NATIVE.test(token) ? (knownWeth(chainId)?.toLowerCase() ?? token) : token)) as [string, string];

/** Undefined for a pool of two tokens the app knows, else what is asked of it. */
export function demandsOf(chainId: string, tokens: readonly string[]): Demands | undefined {
  const known = tokens.filter((token) => trustedToken(chainId, token));
  if (known.length === tokens.length) return undefined;
  return known.some((token) => fundAddresses().has(`${chainId}:${token}`) || currencyAt(chainId, token) !== undefined) ? AGAINST_FUND : AGAINST_COIN;
}

/** Whether there is enough going on in a pool with an unknown token. */
export const isAlive = ({ tvlUsd, knownUsd, volumeUsd1d, createdAt }: PoolNumbers, wanted: Demands, now: number): boolean =>
  tvlUsd >= wanted.tvlUsd && knownUsd >= wanted.knownUsd && volumeUsd1d >= wanted.volumeUsd1d && !(createdAt && now - createdAt < wanted.days * DAY);

/** Whether a pool of a DEX's list is large enough to ask the services about it. */
export function largeEnough(chainId: string, pool: ScannedPool, coins: ReadonlyMap<string, Coin>): boolean {
  const usd = knownWorth(pool, coins);
  const wanted = demandsOf(chainId, wrappedTokens(chainId, pool.tokens));
  if (wanted) return usd >= wanted.knownUsd;
  // (one of the two without a price: half of the money counts)
  return usd >= (pool.tokens.every((token) => coins.get(token)?.usd) ? LEAST_POOL_USD : KNOWN_POOL_USD);
}

/** What lies in a pool of a DEX's list, in whole tokens, by address (wrapped for the chain's own coin); undefined where nobody counted it. */
export function amountsIn(chainId: string, { tokens, held }: Pick<ScannedPool, 'tokens' | 'held'>, decimalsOf: (token: string) => number | undefined): Map<string, number> | undefined {
  if (!held) return undefined;
  const digits = tokens.map((token) => (NATIVE.test(token) ? 18 : decimalsOf(token)));
  if (digits.includes(undefined)) return undefined;
  return new Map(wrappedTokens(chainId, tokens).map((token, at) => [token, Number(held[at]) / 10 ** digits[at]!]));
}

/** The numbers of a pool nobody else has any of: the money in it, at the prices of the market. Undefined where one of the two has none. */
export function countedNumbers(amounts: ReadonlyMap<string, number>, priceOf: (token: string) => number | undefined, symbolOf: (token: string) => string | undefined): PoolNumbers | undefined {
  const prices = new Map<string, number>();
  let tvlUsd = 0;
  for (const [token, amount] of amounts) {
    const usd = priceOf(token);
    if (!usd) return undefined;
    prices.set(token, usd);
    tvlUsd += amount * usd;
  }
  return { symbols: new Map([...amounts.keys()].map((token) => [token, symbolOf(token) ?? ''])), tvlUsd, knownUsd: tvlUsd, prices, volumeUsd1d: 0, gecko: true };
}

/** How many pools with money there are on each chain, how many are listed, and why the others are not. */
export class Tally {
  private readonly chains = new Map<string, { listed: number; out: Map<string, { count: number; usd: number }> }>();
  private at(chainId: string) {
    return this.chains.get(chainId) ?? this.chains.set(chainId, { listed: 0, out: new Map() }).get(chainId)!;
  }
  listed(chainId: string): void {
    this.at(chainId).listed++;
  }
  out(chainId: string, reason: string, usd: number): void {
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
