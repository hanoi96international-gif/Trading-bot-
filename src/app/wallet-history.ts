// The wallet's own transactions from the app (transfers, swaps, bridges, new positions, vaults): kept on the
// phone, shown in the wallet card with a link to the block explorer. The bot's rebalances and compounds stay in the
// protocol.
import { SOLANA_RELAY_ID } from '../chains.ts';
import type { KeyValueStorage } from './platform.ts';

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
  /** Bridges: where the wallet's own money comes out (`token`: its contract; none: the gas coin or not known). */
  to?: { chainId: string; token?: string; landed?: boolean };
}

const KEY = 'walletHistory';
const MAX_ENTRIES = 50;
/** Own money from another chain is expected for this long. */
const LANDING_MS = 3 * 60 * 60_000;
/** Stands in place of a hash the app does not know. */
const ARRIVED = 'eingang-';

export class WalletHistory {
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

  add(tx: WalletTx): void {
    const list = this.list().filter((entry) => entry.hash !== tx.hash || entry.chainId !== tx.chainId);
    list.unshift(tx);
    this.save(list);
    this.onAdd?.(tx);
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
    this.save(list);
    return true;
  }

  /** A transfer went out again with higher fees, or was taken back: the same entry with the new transaction. */
  replace(chainId: string, hash: string, next: string, detail?: string): void {
    const list = this.list();
    const entry = list.find((item) => item.hash === hash && item.chainId === chainId);
    if (!entry) return;
    entry.hash = next;
    if (detail !== undefined) entry.detail = detail;
    this.save(list);
  }

  setStatus(chainId: string, hash: string, status: WalletTxStatus): void {
    const list = this.list();
    const entry = list.find((item) => item.hash === hash && item.chainId === chainId);
    if (!entry || entry.status === status) return;
    entry.status = status;
    this.save(list);
  }

  /** Forgets everything (the wallet was removed from the app). */
  clear(): void {
    this.storage.remove(KEY);
  }

  private save(list: WalletTx[]): void {
    this.storage.set(KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  }
}

function isWalletTx(value: unknown): value is WalletTx {
  const tx = value as Partial<WalletTx> | null;
  return (
    typeof tx?.at === 'number' &&
    typeof tx.chainId === 'string' &&
    typeof tx.title === 'string' &&
    typeof tx.hash === 'string' &&
    // a transaction hash, or a signature on Solana (bridges and swaps from the Solana wallet)
    (/^0x[0-9a-fA-F]{64}$/.test(tx.hash) || (tx.kind === 'receive' && tx.hash.startsWith(ARRIVED)) || (tx.chainId === SOLANA_RELAY_ID && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(tx.hash))) &&
    (tx.kind === 'send' || tx.kind === 'receive' || tx.kind === 'swap' || tx.kind === 'position' || tx.kind === 'bridge' || tx.kind === 'vault' || tx.kind === 'claim') &&
    (tx.status === 'pending' || tx.status === 'ok' || tx.status === 'failed')
  );
}
