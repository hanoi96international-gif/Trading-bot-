// Quotes can be asked for together, many in one call through Multicall3 (src/app/platform.ts): what a quoter answers depends
// on the pool and on who started the transaction (tx.origin: some DEXes give an address a lower fee), not on who called it.
// An offer for a swap asks dozens of them, and the phone sends only four requests at once to a host (Lanes.java). Everything else with a sender (a
// simulation of the wallet's own swap, mint or claim) depends on it and goes out on its own.
import { DEXES } from './dexes.ts';
import { SWAP_QUOTER_ADDRESS, SWAP_QUOTER_CODE } from './swap-quoter.ts';

const OWN = SWAP_QUOTER_ADDRESS.toLowerCase();
const quotersOf = (dex: (typeof DEXES)[keyof typeof DEXES]): string[] => Object.values(dex.chains).map(({ quoter }) => quoter.toLowerCase());
const QUOTERS = new Set(Object.values(DEXES).flatMap(quotersOf).filter((address) => address !== OWN));
const V4_QUOTERS = new Set([...quotersOf(DEXES['uniswap-v4']), ...quotersOf(DEXES.fables)]);

/** quoteExactInputSingle of Uniswap V4's quoter: the word with the pool's hook (offset, two currencies, fee, tick spacing, hook). */
const HOOK_AT = 2 + 8 + 5 * 64;

/**
 * Is this call a question a quoter answers the same way when Multicall3 passes it on? `override`: the state override of the
 * call, which the app's own quoter needs (it is on no chain) and no other. A pool of Uniswap V4 with a hook is asked alone:
 * the quoter tells a hook who is asking (msgSender), and a hook may charge by that.
 */
export function isQuote(to: string, data: string, override: unknown): boolean {
  const target = to.toLowerCase();
  if (target === OWN) return bringsOwnQuoterOnly(override);
  if (override !== undefined || !QUOTERS.has(target)) return false;
  return !V4_QUOTERS.has(target) || /^0{64}$/.test(data.slice(HOOK_AT, HOOK_AT + 64));
}

function bringsOwnQuoterOnly(override: unknown): boolean {
  if (!override || typeof override !== 'object') return false;
  const [entry, ...others] = Object.entries(override as Record<string, unknown>);
  if (!entry || others.length || entry[0].toLowerCase() !== OWN) return false;
  const { code, ...rest } = (entry[1] ?? {}) as { code?: unknown };
  return code === SWAP_QUOTER_CODE && Object.keys(rest).length === 0;
}
