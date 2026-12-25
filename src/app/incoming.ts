// Notices money that arrives in the wallet: a balance that grew while the wallet itself sent nothing on that chain (its
// transaction count is the same). Worthless and unknown tokens are left out, gifts of that kind are mostly fraud.
import { isPlain } from '../saved.ts';
import type { KeyValueStorage } from './platform.ts';
import type { WalletBalances, WalletToken } from './wallet-home.ts';

const KEY = 'geldeingang';
/** Less is not worth a message (and not told apart from interest). */
const MIN_USD = 0.1;
/** A few tokens grow by themselves (interest): growth no faster than this in a year is theirs, not money that came. */
const INTEREST_A_YEAR = 0.5;
const YEAR_MS = 365 * 86_400_000;
/** A look that is older says nothing about when and how money came. */
const MAX_AGE_MS = 7 * 86_400_000;

/** After a look that missed a chain (no network yet at the start of the app) the next one comes this soon, then later. */
const RETRY_MS = 20_000;
/** An own transaction hides what comes with it: the next look, after it is through, keeps that time short. */
const AFTER_OWN_MS = 20_000;

/** Of a longer time the transfers are not searched (Base: 0.2 s a block, the nodes give some thousand blocks at once). */
const GAP_MS = 15 * 60_000;

/** When to look again. */
export class LookClock {
  private at = -Infinity;
  private again?: number;
  private soon?: number;

  isDue(usualMs: number, now = Date.now()): boolean {
    return now - this.at >= Math.min(usualMs, this.again ?? usualMs) || (this.soon !== undefined && now >= this.soon);
  }

  started(now = Date.now()): void {
    this.at = now;
    if (this.soon !== undefined && now >= this.soon) this.soon = undefined;
  }

  /** `complete`: every chain was looked at. What was missed must not wait for the usual time: what comes meanwhile would count as there before. */
  ended(complete: boolean): void {
    this.again = complete ? undefined : Math.min((this.again ?? RETRY_MS / 2) * 2, 60 * 60_000);
  }

  /** The wallet itself sends something. */
  own(now = Date.now()): void {
    this.soon = now + AFTER_OWN_MS;
  }
}

export interface Arrival {
  chainId: string;
  token: WalletToken;
  /** What came, in the smallest unit. */
  amount: bigint;
  usd: number;
}

const UNSURE = '?';

interface Look {
  at: number;
  /** Since when the count below was seen. */
  since?: number;
  /** When the whole token list was last looked at. */
  allAt?: number;
  /** The chain's block at that time. */
  block?: number;
  /** Transactions the account had sent on the chain. */
  sent: number;
  /** Token (lower case; '' for the gas coin) → amount; UNSURE: its balance did not come. */
  held: Record<string, string>;
}

export class IncomingWatch {
  /** "account:chain" → the last look. */
  private readonly looks: Record<string, Look>;

  /**
   * `kind`: 'always' for tokens looked at in every reading: "not there last time" means that there was none. 'listed'
   * for those of the token list, which is read as a whole now and then only. Of all others (a token of a position, one
   * the user added) the first sight only says that they are watched from now on.
   */
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly kind: (token: { chainId: string; address?: string }) => 'always' | 'listed' | undefined,
  ) {
    let looks: unknown;
    try {
      looks = JSON.parse(storage.get(KEY) ?? '{}');
    } catch {
      looks = {};
    }
    // (a broken look is as good as none: the next one begins anew instead of never seeing anything again)
    const whole = (look: unknown): look is Look => isPlain(look) && isPlain(look.held) && Object.values(look.held).every((amount) => amount === UNSURE || (typeof amount === 'string' && /^\d+$/.test(amount)));
    this.looks = isPlain(looks) ? Object.fromEntries(Object.entries(looks).filter((entry): entry is [string, Look] => whole(entry[1]))) : {};
  }

  /** Chains to look at for an account: those it held something on before, and the usual ones. */
  chainsOf(account: string, usual: readonly string[]): string[] {
    const mine = Object.entries(this.looks).flatMap(([key, look]) => (key.startsWith(`${account.toLowerCase()}:`) && Object.values(look.held ?? {}).some((amount) => amount !== '0' && amount !== UNSURE) ? [key.slice(account.length + 1)] : []));
    return [...new Set([...usual, ...mine])];
  }

  /**
   * Compares a fresh reading with the last one. `sent`: how many transactions the account has sent on a chain, read
   * before the balances (undefined: unknown, then nothing is said about the chain); `countedAt`: when.
   */
  compare(account: string, balances: WalletBalances, sent: ReadonlyMap<string, number>, now = Date.now(), countedAt = now, blocks: ReadonlyMap<string, number> = new Map()): Arrival[] {
    const arrivals: Arrival[] = [];
    for (const chainId of balances.read) {
      const count = sent.get(chainId);
      if (count === undefined) continue;
      const key = `${account.toLowerCase()}:${chainId}`;
      const last = this.looks[key];
      const at = (address: string) => `${chainId}:${address}`;
      // (a token that was silent stands there with what it held before: that is no reading)
      const silent = (address: string) => balances.looked?.silent.has(at(address)) ?? false;
      const tokens = balances.tokens.filter((token) => token.chainId === chainId && !silent(token.address?.toLowerCase() ?? ''));
      const held: Record<string, string> = {};
      if (balances.looked) {
        // what was not read now keeps its last amount: a token of a position the app does not know yet after a start, or
        // one that was silent. Taken for nothing, all of it would "arrive" at the next look.
        for (const [address, amount] of Object.entries(last?.held ?? {})) {
          if (address && !balances.looked.answered.has(at(address)) && (silent(address) || !this.kind({ chainId, address }))) held[address] = amount;
        }
        for (const key of balances.looked.silent) if (key.startsWith(at(''))) held[key.slice(at('').length)] ??= UNSURE;
        // nothing of a token that is not always looked at: what comes of it later is seen
        for (const key of balances.looked.answered) {
          const address = key.slice(at('').length);
          if (key.startsWith(at('')) && !this.kind({ chainId, address })) held[address] = '0';
        }
      }
      for (const token of tokens) held[token.address?.toLowerCase() ?? ''] = token.amount.toString();
      if (last && last.sent === count && now - last.at < MAX_AGE_MS) {
        for (const token of tokens) {
          const seen = last.held[token.address?.toLowerCase() ?? ''];
          if (seen === UNSURE) continue;
          if (seen === undefined) {
            const kind = this.kind(token);
            // bought or fetched by the wallet itself after the last look at the whole list: no arrival, only not seen yet
            if (!kind || (kind === 'listed' && balances.looked && !((last.allAt ?? 0) >= (last.since ?? Infinity)))) continue;
          }
          const before = BigInt(seen ?? '0');
          const amount = token.amount - before;
          if (amount <= 0n || token.usd === undefined || token.amount === 0n) continue;
          const usd = token.usd * (Number(amount) / Number(token.amount));
          if (usd < MIN_USD || (before > 0n && Number(amount) / Number(before) <= (INTEREST_A_YEAR * Math.max(60_000, now - last.at)) / YEAR_MS)) continue;
          arrivals.push({ chainId, token, amount, usd });
        }
      }
      const allAt = balances.looked?.allAt.get(chainId);
      this.looks[key] = { at: now, sent: count, since: last?.sent === count ? (last.since ?? countedAt) : countedAt, ...(allAt ? { allAt } : {}), ...(blocks.has(chainId) ? { block: blocks.get(chainId)! } : {}), held };
    }
    this.storage.set(KEY, JSON.stringify(this.looks));
    return arrivals;
  }

  /**
   * Chains where the wallet itself sent something since the last look: the balances cannot tell what came in between
   * from others, the transfers of the blocks after `after` can.
   */
  gaps(account: string, sent: ReadonlyMap<string, number>, now = Date.now()): { chainId: string; after: number }[] {
    return [...sent].flatMap(([chainId, count]) => {
      const last = this.looks[`${account.toLowerCase()}:${chainId}`];
      return last?.block !== undefined && last.sent !== count && now - last.at < GAP_MS ? [{ chainId, after: last.block }] : [];
    });
  }

  clear(): void {
    for (const key of Object.keys(this.looks)) delete this.looks[key];
    this.storage.remove(KEY);
  }
}

/** Transfers from others, as money that arrived: only of tokens the wallet knows a price of. */
export function arrivalsOf(chainId: string, received: readonly { token: string; amount: bigint }[], balances: WalletBalances): Arrival[] {
  return received.flatMap(({ token: address, amount }) => {
    const token = balances.tokens.find((entry) => entry.chainId === chainId && entry.address?.toLowerCase() === address.toLowerCase());
    if (!token?.usd || token.amount === 0n) return [];
    const usd = token.usd * (Number(amount) / Number(token.amount));
    return usd < MIN_USD ? [] : [{ chainId, token, amount, usd }];
  });
}
