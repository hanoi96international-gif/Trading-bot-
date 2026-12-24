// Every transaction the app sent, with what it moved: read from the chain after it was mined (tokens in and out, the
// gas coin, the fee) and priced then. Kept by month on the phone, for the history as a table (CSV): each rebalance
// contains swaps a tax return may have to name. The wallet card's short list (wallet-history.ts) stays as it is.
import { Interface, formatUnits, getAddress, toQuantity } from 'ethers';
import { CHAINS, SOLANA_RELAY_ID, chainInfo, chainLabel, explorerOf } from '../chains.ts';
import { TRANSFER_TOPIC } from '../chain.ts';
import type { KeyValueStorage } from './platform.ts';

export const NATIVE_TOKEN = 'native';
const LEDGER_KEY = 'kassenbuch';
const QUEUE_KEY = 'kassenbuch-offen';

export interface LedgerMove {
  /** Address or mint; NATIVE_TOKEN for the gas coin. */
  token: string;
  symbol: string;
  /** Whole tokens, + into the wallet, − out of it. */
  amount: number;
  /** Dollars per token when it was read (soon after the transaction). */
  usd?: number;
}

export interface LedgerEntry {
  at: number;
  chainId: string;
  hash: string;
  /** What it was, in German ("Tausch", "Position angelegt"). */
  kind: string;
  title: string;
  moves: LedgerMove[];
  gas?: { symbol: string; amount: number; usd?: number };
  /** Dollars per euro on that day (since 1.69.0). */
  eur?: number;
}

/** A transaction whose content is still to be read from its chain. */
interface Waiting {
  at: number;
  chainId: string;
  hash: string;
  kind: string;
  title: string;
  tries?: number;
  /** Read, but a price was missing: how often it was asked for again. */
  priceTries?: number;
  nextAt?: number;
}

/** What a reader finds in a transaction. */
export interface TransactionContent {
  /** Raw amounts by token (address, mint or NATIVE_TOKEN). */
  flows: Map<string, bigint>;
  /** In the smallest unit of the gas coin. */
  gas: bigint;
}

export interface LedgerHooks {
  storage: KeyValueStorage;
  /**
   * Reads a transaction from its chain; undefined: the node does not know it (yet). `tries`: how often it failed
   * before (after a few, a reader may leave out what the node no longer has).
   */
  read(chainId: string, hash: string, tries: number): Promise<TransactionContent | undefined>;
  token(chainId: string, token: string): Promise<{ symbol: string; decimals: number } | null | undefined>;
  usd(chainId: string, token: string): Promise<number | undefined>;
  /** Dollars per euro now. */
  eur?(): Promise<number | undefined>;
  /** True while the app must ask nothing (closed, with the bot off): the ledger waits as well. */
  resting?(): boolean;
  /** A row was added or named. */
  changed?(): void;
  now?(): number;
}

/** A transaction that cannot be read is tried again, with growing pauses, for about a day; then it stays without amounts. */
const MAX_TRIES = 14;
const RETRY_MS = 30_000;
const RETRY_MAX_MS = 3 * 60 * 60_000;
/** A new transaction is read after a moment: its title often follows it, and other nodes see it then as well. */
const FIRST_LOOK_MS = 8_000;
/**
 * A price nobody can tell right now (the app just started, no network) is asked for again, longer than the oracle
 * remembers none (a minute); some tokens have none.
 */
const PRICE_TRIES = 3;
const PRICE_RETRY_MS = 25_000;
const MAX_QUEUE = 500;
const ARC_ID = CHAINS.find((chain) => chain.name === 'Arc')?.id;

/** What each kind of the bot's transactions is called in the table. */
export const LEDGER_KINDS: Record<string, string> = {
  unstake: 'Entstakt',
  withdraw: 'Liquidität entnommen',
  collect: 'Gebühren eingesammelt',
  swapReward: 'Rewards getauscht',
  swap: 'Tausch',
  mint: 'Position angelegt',
  increase: 'Position erhöht',
  stake: 'Gestakt',
  claim: 'Erträge abgeholt',
  approve: 'Freigabe',
  wrap: 'Umgewandelt',
  unwrap: 'Umgewandelt',
  gasSwap: 'Tausch für Gas',
  gasUnwrap: 'Umgewandelt',
  send: 'Gesendet',
  position: 'Position angelegt',
  bridge: 'Bridge',
  vault: 'Verzinsung',
};
/** A transaction of the app nothing named (yet). */
export const UNNAMED = 'Transaktion';

export function monthOf(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export class Ledger {
  private queue: Waiting[];
  private working = false;
  private timer?: ReturnType<typeof setTimeout>;
  /** Read, but waiting for a price: only that is asked for again. */
  private readonly contents = new WeakMap<Waiting, TransactionContent>();

  constructor(private readonly hooks: LedgerHooks) {
    this.queue = parse<Waiting>(hooks.storage.get(QUEUE_KEY)).filter((entry) => typeof entry.hash === 'string' && typeof entry.chainId === 'string');
    if (this.queue.length) this.later(FIRST_LOOK_MS);
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  /** A transaction of the wallet was mined. Known already: only its name gets better. */
  track(tx: { at?: number; chainId: string; hash: string; kind?: string; title?: string }): void {
    if (tx.chainId !== SOLANA_RELAY_ID && !/^0x[0-9a-fA-F]{64}$/.test(tx.hash)) return;
    const named = tx.kind !== undefined || tx.title !== undefined;
    const kind = tx.kind === undefined ? UNNAMED : (LEDGER_KINDS[tx.kind] ?? tx.kind);
    const waiting = this.queue.find((entry) => entry.hash === tx.hash && entry.chainId === tx.chainId);
    if (waiting) {
      if (named) Object.assign(waiting, { kind, title: tx.title ?? waiting.title });
      this.saveQueue();
      return;
    }
    const at = tx.at ?? this.now();
    // read already (the title came later than the look at the chain)
    for (const month of new Set([monthOf(at), monthOf(at - 60 * 60_000)])) {
      const list = this.month(month);
      const known = list.find((entry) => entry.hash === tx.hash && entry.chainId === tx.chainId);
      if (!known) continue;
      if (named && (known.kind === UNNAMED || known.title === '')) {
        Object.assign(known, { kind, title: tx.title ?? known.title });
        this.saveMonth(month, list);
      }
      return;
    }
    this.queue.push({ at, chainId: tx.chainId, hash: tx.hash, kind, title: tx.title ?? '', nextAt: this.now() + FIRST_LOOK_MS });
    if (this.queue.length > MAX_QUEUE) this.queue = this.queue.slice(-MAX_QUEUE);
    this.saveQueue();
    this.later(FIRST_LOOK_MS + 50);
  }

  /** Reads what is due from the chains. */
  async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      for (const entry of [...this.queue]) {
        if (this.hooks.resting?.()) break;
        if ((entry.nextAt ?? 0) > this.now()) continue;
        let unknown = false;
        let done: Awaited<ReturnType<Ledger['read']>>;
        try {
          done = await this.read(entry);
          unknown = !done;
        } catch {
          // no answer: asked again
        }
        if (!done) {
          entry.tries = (entry.tries ?? 0) + 1;
          entry.nextAt = this.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (entry.tries - 1));
          if (entry.tries < MAX_TRIES) continue;
        } else if (!done.priced && (entry.priceTries ?? 0) < PRICE_TRIES) {
          entry.priceTries = (entry.priceTries ?? 0) + 1;
          entry.nextAt = this.now() + PRICE_RETRY_MS;
          continue;
        }
        // the name may have come while it was read; one its chain never knew was never mined
        const eur = unknown || !done ? undefined : await this.hooks.eur?.().catch(() => undefined);
        if (!unknown) this.store({ at: entry.at, chainId: entry.chainId, hash: entry.hash, kind: entry.kind, title: entry.title, moves: done?.moves ?? [], ...(done?.gas ? { gas: done.gas } : {}), ...(eur ? { eur } : {}) });
        this.queue = this.queue.filter((other) => other !== entry);
      }
    } finally {
      this.working = false;
      this.saveQueue();
      if (this.queue.length) this.later(Math.max(this.hooks.resting?.() ? RETRY_MS : 1000, Math.min(...this.queue.map((entry) => entry.nextAt ?? 0)) - this.now() + 50));
    }
  }

  private async read(entry: Waiting): Promise<(Pick<LedgerEntry, 'moves' | 'gas'> & { priced: boolean }) | undefined> {
    const content = this.contents.get(entry) ?? (await this.hooks.read(entry.chainId, entry.hash, entry.tries ?? 0));
    if (!content) return undefined;
    this.contents.set(entry, content);
    const moves: LedgerMove[] = [];
    const gasSymbol = entry.chainId === SOLANA_RELAY_ID ? 'SOL' : (chainInfo(entry.chainId)?.gasSymbol ?? 'ETH');
    const gasDecimals = entry.chainId === SOLANA_RELAY_ID ? 9 : 18;
    for (const [token, raw] of content.flows) {
      if (raw === 0n) continue;
      // Arc pays gas in USDC, which its ERC-20 contract shows as well: one movement, not two
      if (token === NATIVE_TOKEN && entry.chainId === ARC_ID && content.flows.size > 1) continue;
      const meta = token === NATIVE_TOKEN ? { symbol: gasSymbol, decimals: gasDecimals } : await this.hooks.token(entry.chainId, token);
      const usd = await this.hooks.usd(entry.chainId, token).catch(() => undefined);
      // no token (an NFT contract with the same event): nothing to write down
      if (!meta) continue;
      moves.push({ token, symbol: meta.symbol, amount: Number(formatUnits(raw, meta.decimals)), ...(usd === undefined ? {} : { usd }) });
    }
    const gasUsd = await this.hooks.usd(entry.chainId, NATIVE_TOKEN).catch(() => undefined);
    const priced = moves.every((move) => move.usd !== undefined) && (content.gas === 0n || gasUsd !== undefined);
    return { priced, moves, gas: { symbol: gasSymbol, amount: Number(formatUnits(content.gas, gasDecimals)), ...(gasUsd === undefined ? {} : { usd: gasUsd }) } };
  }

  private store(entry: LedgerEntry): void {
    const month = monthOf(entry.at);
    const list = this.month(month).filter((other) => other.hash !== entry.hash || other.chainId !== entry.chainId);
    list.push(entry);
    list.sort((a, b) => a.at - b.at);
    this.saveMonth(month, list);
  }

  /** Entries between two times, oldest first; those not read from the chain yet come without amounts. */
  entries(from: number, to: number): LedgerEntry[] {
    const result: LedgerEntry[] = [];
    const months = this.months();
    for (const month of months) {
      if (month < monthOf(from) || month > monthOf(to)) continue;
      result.push(...this.month(month));
    }
    result.push(...this.queue.map(({ at, chainId, hash, kind, title }) => ({ at, chainId, hash, kind, title, moves: [] })));
    return result.filter((entry) => entry.at >= from && entry.at <= to).sort((a, b) => a.at - b.at);
  }

  /** Months with entries ("2026-12"), oldest first. */
  months(): string[] {
    return parse<string>(this.hooks.storage.get(LEDGER_KEY)).filter((month) => typeof month === 'string');
  }

  /** Keys of the storage it uses, for the backup. */
  keys(): string[] {
    return [LEDGER_KEY, QUEUE_KEY, ...this.months().map((month) => `${LEDGER_KEY}/${month}`)];
  }

  clear(): void {
    for (const key of this.keys()) this.hooks.storage.remove(key);
    this.queue = [];
  }

  private month(month: string): LedgerEntry[] {
    return parse<LedgerEntry>(this.hooks.storage.get(`${LEDGER_KEY}/${month}`)).filter((entry) => entry && typeof entry.at === 'number' && Array.isArray(entry.moves));
  }

  private saveMonth(month: string, list: LedgerEntry[]): void {
    const months = this.months();
    if (!months.includes(month)) this.hooks.storage.set(LEDGER_KEY, JSON.stringify([...months, month].sort()));
    this.hooks.storage.set(`${LEDGER_KEY}/${month}`, JSON.stringify(list));
    this.hooks.changed?.();
  }

  private saveQueue(): void {
    this.hooks.storage.set(QUEUE_KEY, JSON.stringify(this.queue));
  }

  private later(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.work(), ms);
    (this.timer as { unref?: () => void }).unref?.();
  }
}

function parse<T>(text: string | undefined): T[] {
  try {
    const list = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(list) ? (list as T[]) : [];
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ reading a transaction

const wethEvents = new Interface(['event Deposit(address indexed dst, uint256 wad)', 'event Withdrawal(address indexed src, uint256 wad)']);
const WETH_DEPOSIT = wethEvents.getEvent('Deposit')!.topicHash;
const WETH_WITHDRAWAL = wethEvents.getEvent('Withdrawal')!.topicHash;

/** ERC-20 tokens in and out of `account`, from the receipt's Transfer events and WETH's own (it wraps without one). */
export function tokenFlows(receipt: { logs: readonly { address: string; topics: readonly string[]; data: string }[] }, account: string): Map<string, bigint> {
  const flows = new Map<string, bigint>();
  const me = account.toLowerCase().slice(2).padStart(64, '0');
  const add = (token: string, amount: bigint) => flows.set(getAddress(token), (flows.get(getAddress(token)) ?? 0n) + amount);
  const wrapped = new Map<string, bigint>();
  const minted = new Set<string>();
  for (const log of receipt.logs) {
    const [topic, a, b] = log.topics;
    if (topic === TRANSFER_TOPIC && log.topics.length === 3) {
      const value = log.data === '0x' ? 0n : BigInt(log.data.slice(0, 66));
      const [from, to] = [a!.slice(2), b!.slice(2)];
      if (to === me) add(log.address, value);
      if (from === me) add(log.address, -value);
      // some wrapped coins report a wrap as a transfer from or to nobody as well
      if (/^0+$/.test(from) || /^0+$/.test(to)) minted.add(log.address.toLowerCase());
    } else if ((topic === WETH_DEPOSIT || topic === WETH_WITHDRAWAL) && log.topics.length === 2 && a!.slice(2) === me && log.data.length === 66) {
      const token = log.address.toLowerCase();
      wrapped.set(token, (wrapped.get(token) ?? 0n) + (topic === WETH_DEPOSIT ? BigInt(log.data) : -BigInt(log.data)));
    }
  }
  for (const [token, amount] of wrapped) if (!minted.has(token)) add(token, amount);
  for (const [token, amount] of flows) if (amount === 0n) flows.delete(token);
  return flows;
}

interface RawReceipt {
  status?: string;
  from: string;
  blockNumber: string;
  gasUsed: string;
  effectiveGasPrice: string;
  l1Fee?: string;
  logs: { address: string; topics: string[]; data: string }[];
}

/** A node that has forgotten the balances of a block is asked this often before the transaction's own value has to do. */
const BALANCE_TRIES = 3;

/** A mined transaction of `account` on an EVM chain; undefined while the node does not know it. */
export async function readEvmTransaction(
  provider: { send(method: string, params: unknown[]): Promise<unknown> },
  account: string,
  hash: string,
  tries = 0,
): Promise<TransactionContent | undefined> {
  const receipt = (await provider.send('eth_getTransactionReceipt', [hash])) as RawReceipt | null;
  if (!receipt) return undefined;
  const mine = receipt.from.toLowerCase() === account.toLowerCase();
  const gas = mine ? BigInt(receipt.gasUsed) * BigInt(receipt.effectiveGasPrice) + BigInt(receipt.l1Fee ?? 0) : 0n;
  if (BigInt(receipt.status ?? 1) === 0n) return { flows: new Map(), gas };
  const flows = tokenFlows(receipt, account);
  // the gas coin has no events: the balance before and after the block, without the fee
  const block = BigInt(receipt.blockNumber);
  const balanceAt = async (number: bigint) => BigInt((await provider.send('eth_getBalance', [account, toQuantity(number)])) as string);
  let native: bigint;
  try {
    const [before, after] = await Promise.all([balanceAt(block - 1n), balanceAt(block)]);
    native = after - before + gas;
  } catch (error) {
    if (tries < BALANCE_TRIES) throw error;
    const tx = (await provider.send('eth_getTransactionByHash', [hash])) as { value?: string } | null;
    native = mine ? -BigInt(tx?.value ?? 0) : 0n;
  }
  if (native !== 0n) flows.set(NATIVE_TOKEN, native);
  return { flows, gas };
}

// ------------------------------------------------------------------ the table

const german = (value: number, digits = 18) => value.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: digits });
const cell = (text: string) => (/[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : /^[=+@]/.test(text) ? `'${text}` : text);
const two = (value: number) => String(value).padStart(2, '0');

export const CSV_HEAD = ['Datum', 'Uhrzeit', 'Chain', 'Art', 'Vorgang', 'Token', 'Menge', 'Kurs USD', 'Wert USD', 'Token-Adresse', 'Transaktion', 'Link', 'Dollar je Euro'];

/**
 * The table: one row per token that moved and one per fee, German numbers and semicolons (Excel and LibreOffice open it
 * as it is), with a byte order mark for the umlauts.
 */
export function ledgerCsv(entries: readonly LedgerEntry[]): string {
  const rows: string[][] = [CSV_HEAD];
  for (const entry of entries) {
    const date = new Date(entry.at);
    const head = [`${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`, `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`];
    const chain = entry.chainId === SOLANA_RELAY_ID ? 'Solana' : chainLabel(entry.chainId);
    const link = entry.chainId === SOLANA_RELAY_ID ? `https://solscan.io/tx/${entry.hash}` : explorerOf(entry.chainId) ? `${explorerOf(entry.chainId)}/tx/${entry.hash}` : '';
    const row = (kind: string, title: string, symbol: string, amount: number | undefined, usd: number | undefined, token: string) =>
      rows.push([
        ...head,
        chain,
        kind,
        title,
        symbol,
        amount === undefined ? '' : german(amount),
        usd === undefined ? '' : german(usd, 10),
        usd === undefined || amount === undefined ? '' : german(amount * usd, 2),
        token === NATIVE_TOKEN ? '' : token,
        entry.hash,
        link,
        entry.eur === undefined ? '' : german(entry.eur, 4),
      ]);
    for (const move of entry.moves) row(entry.kind, entry.title, move.symbol, move.amount, move.usd, move.token);
    if (!entry.moves.length) row(entry.kind, entry.title, '', undefined, undefined, '');
    if (entry.gas && entry.gas.amount) row('Netzwerkgebühr', entry.title || entry.kind, entry.gas.symbol, -entry.gas.amount, entry.gas.usd, NATIVE_TOKEN);
  }
  return `\ufeff${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
