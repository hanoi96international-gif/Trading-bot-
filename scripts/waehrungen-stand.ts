// What stays of an earlier run of scripts/offene-listen.ts.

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
