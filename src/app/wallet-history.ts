// The wallet's own transactions from the app (transfers, swaps, bridges, new positions, vaults): kept on the
// phone, shown in the wallet card with a link to the block explorer. The bot's rebalances and compounds stay in the
// protocol.
import { HYPERCORE_ID, SOLANA_RELAY_ID } from '../chains.ts';
import type { KeyValueStorage } from './platform.ts';
import type { TxWatch } from './tx.ts';

export type WalletTxKind = 'send' | 'receive' | 'swap' | 'position' | 'bridge' | 'vault' | 'claim';
export type WalletTxStatus = 'pending' | 'ok' | 'failed';

export interface WalletTx {
  at: number;
  chainId: string;
  kind: WalletTxKind;
  /** E.g. "0,5 USDC gesendet". */
  title: string;
  /** E.g. "an 0x12…ab" or "über Uniswap V3 0,05 %". */
  detail?: string;
  hash: string;
  status: WalletTxStatus;
  /** The same transaction sent again with higher fees: any of them may be the one that got into a block. */
  also?: string[];
  /** New positions: the DEX, to find the position in the receipt if the app was closed meanwhile. */
  dex?: string;
  /** Its number (nonce): tells for certain if it never went out. */
  nonce?: number;
  /** Solana: the last block it can get into. */
  validUntil?: number;
  /** Bridges: where Relay tells how far it is (after a restart of the app too). */
  relay?: { statusPath?: string; requestId?: string };
  /** Those of its versions that take it back (an empty transaction in its place). */
  stops?: string[];
  /** Bridges: where the wallet's own money comes out (`token`: its contract; none: the gas coin or not known). */
  to?: { chainId: string; token?: string; landed?: boolean };
}

/** A transfer being taken back carries this before its detail until it is clear which of the two won. */
const STOPPING = 'Abbruch läuft · ';
const KEY = 'walletHistory';
const MAX_ENTRIES = 50;
/** Own money from another chain is expected for this long. */
const LANDING_MS = 3 * 60 * 60_000;
/** Stands in place of a hash the app does not know. */
const ARRIVED = 'eingang-';

export class WalletHistory {
  /** Transactions somebody waits for right now: nobody else looks up their end (`settlePending` in ui.ts). */
  readonly waiting = new Set<string>();

  constructor(
    private readonly storage: KeyValueStorage,
    /** Each new entry (the ledger names its transaction after it). */
    private readonly onAdd?: (tx: WalletTx) => void,
  ) {}

  /** Newest first. */
  list(): WalletTx[] {
    try {
      const data = JSON.parse(this.storage.get(KEY) ?? '[]') as unknown;
      return Array.isArray(data) ? data.filter(isWalletTx) : [];
    } catch {
      return [];
    }
  }

  /** A transaction with its outcome; takes the place of its entry from when it went out. */
  add(tx: WalletTx): void {
    this.put(tx);
    this.onAdd?.(tx);
  }

  /**
   * It is on its way: in the list from now on, so that it is not forgotten when the app is closed before the block.
   * Another version of it (`first`: the hash of the entry) is only noted there.
   */
  sent(tx: WalletTx, first?: string): void {
    const list = this.list();
    const entry = first === undefined ? undefined : list.find((item) => item.hash === first && item.chainId === tx.chainId);
    if (!entry) return this.put({ ...tx, status: 'pending' });
    entry.also = [...(entry.also ?? []), tx.hash];
    this.save(list);
  }

  /** Its end is known: takes the place of `first`, the entry from when it went out (on Solana a trader gives it another id). */
  done(first: string | undefined, tx: WalletTx): void {
    if (first !== undefined && first !== tx.hash) this.save(this.list().filter((entry) => entry.hash !== first || entry.chainId !== tx.chainId));
    this.add(tx);
  }

  /** Came to nothing before it was one (a trader's offer that was not taken): not worth a line. */
  drop(chainId: string, hash: string): void {
    this.save(this.list().filter((entry) => entry.hash !== hash || entry.chainId !== chainId));
  }

  private put(tx: WalletTx): void {
    const list = this.list().filter((entry) => entry.chainId !== tx.chainId || (entry.hash !== tx.hash && !entry.also?.includes(tx.hash)));
    list.unshift(tx);
    this.save(list);
  }

  /** Money that came by itself (incoming.ts): the app knows no transaction for it. */
  arrived(entry: { at: number; chainId: string; title: string; detail?: string }): void {
    this.save([{ ...entry, kind: 'receive', hash: `${ARRIVED}${entry.at}-${this.list().length}`, status: 'ok' }, ...this.list()]);
  }

  /** Is what came on this chain the wallet's own money out of a bridge? Each bridge brings it once. */
  landed(chainId: string, token: string | undefined, now = Date.now()): boolean {
    const list = this.list();
    const same = (known: string | undefined) => known === undefined || (/^0x0{40}$/.test(known) ? token === undefined : known.toLowerCase() === token?.toLowerCase());
    const entry = list.find((tx) => tx.kind === 'bridge' && tx.status !== 'failed' && tx.to?.chainId === chainId && !tx.to.landed && now - tx.at < LANDING_MS && same(tx.to.token));
    if (!entry) return false;
    entry.to!.landed = true;
    // it is there, whatever Relay says or not
    entry.status = 'ok';
    this.save(list);
    return true;
  }

  /** A transfer went out again with higher fees, or is being taken back: the same entry with the new transaction. */
  replace(chainId: string, hash: string, next: string, how: 'faster' | 'cancel'): void {
    const list = this.list();
    const entry = list.find((item) => item.hash === hash && item.chainId === chainId);
    if (!entry) return;
    entry.hash = next;
    // (each of them may still win)
    entry.also = [...(entry.also ?? []), hash];
    // (one sent again faster has the content of the last: still the empty one)
    if (how === 'cancel' && !entry.stops) entry.detail = `${STOPPING}${entry.detail ?? ''}`;
    if (how === 'cancel' || entry.stops) entry.stops = [...(entry.stops ?? []), next];
    this.save(list);
  }

  setStatus(chainId: string, hash: string, status: WalletTxStatus): void {
    const list = this.list();
    const entry = list.find((item) => item.hash === hash && item.chainId === chainId);
    if (!entry || entry.status === status) return;
    entry.status = status;
    this.save(list);
  }

  /**
   * What became of a transfer or swap on its way: `hash` is the version of it that got into a block. Undefined if it
   * was settled already.
   */
  settled(tx: WalletTx, hash: string, status: 'ok' | 'failed'): 'arrived' | 'failed' | 'cancelled' | undefined {
    const list = this.list();
    const entry = list.find((item) => item.hash === tx.hash && item.chainId === tx.chainId && item.status === 'pending');
    if (!entry) return undefined;
    const cancelled = entry.stops?.includes(hash) === true;
    if (cancelled) entry.detail = 'abgebrochen, nichts gesendet';
    else if (entry.stops) entry.detail = entry.detail?.replace(STOPPING, '') || undefined;
    const told = entry.kind === 'send' && entry.hash === hash && !entry.also;
    entry.hash = hash;
    entry.status = cancelled ? 'ok' : status;
    delete entry.also;
    delete entry.stops;
    this.save(list);
    // the ledger knows a plain transfer from when it went out; an empty transaction moved nothing
    if (!told && !cancelled) this.onAdd?.(entry);
    return cancelled ? 'cancelled' : status === 'ok' ? 'arrived' : 'failed';
  }

  /** It is certain that nothing happened: no transaction with its number is in a block or waits for one, or it expired. */
  never(tx: WalletTx, detail = 'ging nie hinaus, dein Geld ist in der Wallet geblieben'): 'failed' | undefined {
    const list = this.list();
    const entry = list.find((item) => item.hash === tx.hash && item.chainId === tx.chainId && item.status === 'pending');
    if (!entry) return undefined;
    entry.status = 'failed';
    entry.detail = detail;
    delete entry.also;
    delete entry.stops;
    this.save(list);
    return 'failed';
  }

  /** Forgets everything (the wallet was removed from the app). */
  clear(): void {
    this.storage.remove(KEY);
  }

  private save(list: WalletTx[]): void {
    this.storage.set(KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  }
}

/**
 * Does something that sends a transaction, in the history from just before it goes out (`entry`): an app closed before
 * the block looks up its end at the next start (ui.ts, settlePending). `done` says what it was in the end.
 */
export async function onRecord<T>(
  history: WalletHistory,
  entry: Pick<WalletTx, 'chainId' | 'kind' | 'title' | 'detail' | 'dex'>,
  work: (watch: TxWatch) => Promise<T>,
  done: (result: T) => Pick<WalletTx, 'title' | 'detail' | 'hash'>,
): Promise<T> {
  let first: string | undefined;
  try {
    const result = await work({
      signed: (hash, nonce) => {
        if (first === undefined) history.waiting.add(hash);
        history.sent({ ...entry, at: Date.now(), hash, status: 'pending', nonce }, first);
        first ??= hash;
      },
    });
    history.done(first, { ...entry, ...done(result), at: Date.now(), status: 'ok' });
    return result;
  } catch (error) {
    // clear that it did not go through; without a confirmation it stays open and is looked up
    if (first !== undefined && !/Keine Bestätigung/.test((error as Error).message)) history.setStatus(entry.chainId, first, 'failed');
    throw error;
  } finally {
    if (first !== undefined) history.waiting.delete(first);
  }
}

function isWalletTx(value: unknown): value is WalletTx {
  const tx = value as Partial<WalletTx> | null;
  return (
    typeof tx?.at === 'number' &&
    typeof tx.chainId === 'string' &&
    typeof tx.title === 'string' &&
    typeof tx.hash === 'string' &&
    [tx.also, tx.stops].every((hashes) => hashes === undefined || (Array.isArray(hashes) && hashes.every((hash) => typeof hash === 'string'))) &&
    // a transaction hash, or a signature on Solana (bridges and swaps from the Solana wallet; "rfq:": the wallet's own
    // signature of a trade with a trader, until it is through), or the number of an action on HyperCore
    (/^0x[0-9a-fA-F]{64}$/.test(tx.hash) || (tx.kind === 'receive' && tx.hash.startsWith(ARRIVED)) || (tx.chainId === HYPERCORE_ID && /^core-\d+$/.test(tx.hash)) || (tx.chainId === SOLANA_RELAY_ID && /^(?:rfq:)?[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(tx.hash))) &&
    (tx.kind === 'send' || tx.kind === 'receive' || tx.kind === 'swap' || tx.kind === 'position' || tx.kind === 'bridge' || tx.kind === 'vault' || tx.kind === 'claim') &&
    (tx.status === 'pending' || tx.status === 'ok' || tx.status === 'failed')
  );
}
