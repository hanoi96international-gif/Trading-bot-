// Private sending on Ethereum and the BNB Chain: a swap that waits in the public mempool is an invitation to buy ahead
// of it and sell behind it (sandwich). These RPCs hand the transaction to block builders instead. One that is not in a
// block after a moment goes the usual public way (same transaction: it can be mined only once), so nothing waits for
// good. The rollups of the app have no public mempool.
import { Transaction } from 'ethers';

export interface PrivateRoute {
  /** Tried in this order; the first that takes the transaction gets it. */
  urls: readonly string[];
  /** Not mined after this long: it goes to the public RPCs too. */
  waitMs: number;
}

const ROUTES: Record<string, PrivateRoute> = {
  // blocks of 12 s: three of them
  '1': { urls: ['https://rpc.mevblocker.io/fast', 'https://rpc.flashbots.net/fast'], waitMs: 40_000 },
  // blocks of less than a second; only some builders take part
  '56': { urls: ['https://bscrpc.pancakeswap.finance', 'https://rpc.48.club'], waitMs: 12_000 },
};

export function privateRouteOf(chainId: string): PrivateRoute | undefined {
  return ROUTES[chainId];
}

export const PRIVATE_CHAINS = Object.keys(ROUTES);

/** transfer, approve and the gas coin alone: nobody gains by going ahead of them, they take the usual way. */
const PLAIN = /^0x(?:a9059cbb|095ea7b3)/i;

/** Hash and nonce of a signed transaction worth hiding; undefined: it goes the public way. */
export function hideable(raw: string): { hash: string; nonce: number } | undefined {
  try {
    const tx = Transaction.from(raw);
    return tx.hash && tx.to && tx.data !== '0x' && !PLAIN.test(tx.data) ? { hash: tx.hash, nonce: tx.nonce } : undefined;
  } catch {
    return undefined;
  }
}
