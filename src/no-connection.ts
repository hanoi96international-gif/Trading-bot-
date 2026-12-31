// "No answer" of a service (Hyperliquid, Merkl, Relay, KyberSwap, Jupiter …), told apart from its "no".

/**
 * A request to a service that brought no answer: no network, a timeout, a line that was cut, a server that is busy or
 * in trouble. Until 2.3.1 such an error was a plain one: a bot whose nodes answered took a silent price service for a
 * failure of its own and switched itself off after five.
 */
export class NoConnectionError extends Error {}

/**
 * True for a NoConnectionError and for a service's own error around one ("Relay ist gerade nicht erreichbar").
 * Not part of isNoAnswer (chain.ts) on purpose: that one means the chain's node, and a rebalance waits for the node, but
 * goes on without a silent server of rewards.
 */
export function isSilentService(error: unknown): boolean {
  return error instanceof NoConnectionError || (error as { cause?: unknown } | null)?.cause instanceof NoConnectionError;
}

/** What to hang on an error of the app as its `cause` where it says that somebody gave no answer. */
export function silentCause(what = 'keine Antwort'): { cause: NoConnectionError } {
  return { cause: new NoConnectionError(what) };
}

/** What to hang on an error of a service as its `cause` when the answer was only "not now" (busy, or in trouble). */
export function busyCause(status: number): { cause?: NoConnectionError } {
  return !status || status === 408 || status === 429 || status >= 500 ? { cause: new NoConnectionError(`HTTP ${status}`) } : {};
}
