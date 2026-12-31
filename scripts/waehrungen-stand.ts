// What stays of an earlier run of scripts/offene-listen.ts.
import type { ListedKind } from '../src/token-list.ts';

/** Contracts by chain. */
export type ByChain = Map<string, Set<string>>;

/**
 * Adds to `now` what stood there `before`, unless this run looked at a contract and found otherwise (`refused`, by
 * "chain:address"): a list drops a coin somebody still holds, a node that does not answer says nothing, and neither does
 * a day on which nobody trades. (A broken dollar that fell out of the table would count as 1 $ again.) Returns what it
 * added.
 */
export function keepEarlier(now: ByChain, before: Readonly<Record<string, readonly string[]>>, refused: ReadonlySet<string>): string[] {
  const kept: string[] = [];
  for (const [chainId, tokens] of Object.entries(before)) {
    for (const token of tokens) {
      const key = `${chainId}:${token}`;
      if (refused.has(key) || now.get(chainId)?.has(token)) continue;
      now.set(chainId, (now.get(chainId) ?? new Set()).add(token));
      kept.push(key);
    }
  }
  return kept;
}

const isCoin = (kind: ListedKind): boolean => kind === 'stable' || kind === 'crypto';
/**
 * What a token of the app's list is when scripts/token-liste.mjs finds it again: whether a coin counts as a stablecoin was
 * decided by scripts/offene-listen.ts (a proof, and its price), and CoinGecko's category must not turn that back.
 */
export const keptKind = (before: ListedKind, now: ListedKind): ListedKind => (isCoin(before) && isCoin(now) ? before : now);
