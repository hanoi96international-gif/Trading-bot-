// JSON-RPC of Solana over the app's POST (Java side or fetch), with a second node when one does not answer.
import type { PostFn } from '../http.ts';
import { hostOf } from '../http.ts';
import { NoConnectionError } from '../no-connection.ts';
import { sleep } from '../timers.ts';
import { decodeBase64, encodeBase64 } from './base.ts';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, WSOL_MINT, mintTransferFeeBps, mintUiMultiplier } from './programs.ts';
import { transactionId } from './tx.ts';

/** Public nodes without a key; in a browser (web app) only publicnode answers, see NODE_REFUSES. */
export const SOLANA_RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
const TIMEOUT_MS = 20_000;
const ACCOUNTS_PER_CALL = 10;
/** Answers of a node that cannot serve this call (but another may). */
// (api.mainnet-beta.solana.com answers "Access forbidden" to pages in a browser, the web app's requests)
const NODE_REFUSES = /personal token|request blocked|access forbidden|not (?:allowed|supported|available)|method not found|disabled|rate limit|too many requests/i;

/** A node whose newest slot stands still or is far behind the others' is left alone for so long. */
const STILL_PAUSE_MS = 10 * 60_000;
/** Slots a node may be behind (Solana makes 2 to 5 a second); at least so many come in a second. */
const LATE_SLOTS = 150;
const LEAST_SLOTS_A_SECOND = 1;
/** No other node answered or has more: the next look at them comes after this pause. */
const LOOK_AGAIN_MS = 5 * 60_000;

/** The node answered with an error (not a network problem): asking another node would give the same. */
export class SolanaRpcError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly data?: unknown,
    /** Another node was asked before and gave no answer: a transaction may have gone out through that one. */
    readonly afterSilence = false,
  ) {
    super(message);
  }
}

export interface RawAccount {
  lamports: bigint;
  owner: string;
  data: Uint8Array;
  executable: boolean;
}

export interface TokenHolding {
  /** The token account. */
  account: string;
  mint: string;
  program: string;
  amount: bigint;
  decimals: number;
  /** Amount for people (Token-2022 with a scaled amount, e.g. xStocks after a split, already applied). */
  uiAmount: string;
}

export interface Simulation {
  err: unknown;
  logs: string[];
  unitsConsumed?: number;
  /** Accounts after the simulation, in the order asked for (undefined: does not exist). */
  accounts: (RawAccount | undefined)[];
}

interface RpcAccountJson {
  lamports: number;
  owner: string;
  data: [string, string] | { parsed?: unknown; program?: string };
  executable: boolean;
}

function rawAccount(json: RpcAccountJson | null): RawAccount | undefined {
  if (!json) return undefined;
  const data = Array.isArray(json.data) ? decodeBase64(json.data[0]) : new Uint8Array();
  return { lamports: BigInt(json.lamports), owner: json.owner, data, executable: json.executable };
}

/** All accounts asked for, each whole (a holey one would be read as another account). */
const wholeAccounts = (count: number) => (result: { value: (RpcAccountJson | null)[] }): boolean =>
  Array.isArray(result?.value) && result.value.length === count && result.value.every((entry) => entry === null || (typeof entry?.owner === 'string' && Number.isFinite(entry.lamports) && entry.data !== null && entry.data !== undefined));

export class SolanaRpc {
  private next = 0;
  private readonly rents = new Map<number, bigint>();
  private id = 1;
  /** The newest slot any node named, and when (tells a node that stands still). */
  private newest?: { slot: number; at: number };
  private readonly still = new Map<string, number>();
  private lookAgainAt = 0;
  /** The app's ledger (src/app/ledger.ts): a confirmed transaction of the wallet, and what it was once that is known. */
  report?: (signature: string, name?: { kind: string; title?: string }) => void;

  constructor(
    private readonly post: PostFn,
    private readonly urls: string[] = SOLANA_RPCS,
  ) {}

  /**
   * One call; on a network error, 429 or 5xx the next node is asked (each at most once), and also when the answer is not
   * of the kind this call has (`fits`): a node that is overloaded sometimes answers with nothing in it.
   */
  async call<T>(method: string, params: unknown[] | Record<string, unknown>, fits?: (result: T) => boolean): Promise<T> {
    let lastError: Error | undefined;
    let silent = false;
    const { urls, next } = this;
    const order = urls.map((_, index) => (next + index) % urls.length);
    // (one that stands still comes last: an old answer only if there is no other)
    const isStill = (index: number) => (this.still.get(urls[index]) ?? 0) > Date.now();
    order.sort((a, b) => Number(isStill(a)) - Number(isStill(b)));
    for (const index of order) {
      const url = urls[index];
      let refused = false;
      try {
        const response = await this.post(url, JSON.stringify({ jsonrpc: '2.0', id: this.id++, method, params }), TIMEOUT_MS);
        refused = response.status === 429;
        if (response.status === 429 || response.status >= 500 || response.status === 0) {
          throw new Error(`${hostOf(url)} antwortet mit HTTP ${response.status}`);
        }
        let json: { result?: T; error?: { code: number; message: string; data?: unknown } };
        try {
          json = JSON.parse(response.body) as typeof json;
        } catch {
          throw new Error(`${hostOf(url)} antwortet unlesbar (HTTP ${response.status})`);
        }
        if (json?.error) {
          // 429 inside the body, "node is behind", or a method this node does not serve without a key (publicnode
          // refuses getTokenAccountsByOwner): another node may answer
          if (json.error.code === 429 || json.error.code === -32005 || NODE_REFUSES.test(json.error.message)) {
            refused = true;
            throw new Error(`${hostOf(url)}: ${json.error.message}`);
          }
          throw new SolanaRpcError(json.error.message, json.error.code, json.error.data, silent);
        }
        if (!json || typeof json !== 'object' || !('result' in json)) throw new Error(`${hostOf(url)} antwortet ohne Ergebnis`);
        if (fits && !fits(json.result as T)) throw new Error(`${hostOf(url)} antwortet unvollständig`);
        const slot = (json.result as { context?: { slot?: unknown } } | null)?.context?.slot;
        if (typeof slot === 'number' && !isStill(index) && (await this.standsStill(url, slot))) {
          refused = true;
          throw new Error(`${hostOf(url)} hinkt hinterher`);
        }
        this.next = index;
        return json.result as T;
      } catch (error) {
        if (error instanceof SolanaRpcError) throw error;
        lastError = error as Error;
        silent ||= !refused;
      }
    }
    this.next = (this.next + 1) % this.urls.length;
    // (told apart from a no: a bot looks again later instead of counting a fault, isSilentService)
    throw new NoConnectionError(lastError?.message ?? 'Kein Solana-Knoten erreichbar.', { cause: lastError });
  }

  /**
   * True if this answer comes from a node far behind another one: its slot has not grown as it must since the last look,
   * or was old from the start (the others are asked once in the background then). Old prices and balances would come
   * from it for hours. A chain that stands still itself has no node that is ahead.
   */
  private async standsStill(url: string, slot: number): Promise<boolean> {
    if (this.urls.length < 2) return false;
    const now = Date.now();
    const before = this.newest;
    const least = before ? before.slot + ((now - before.at) / 1000) * LEAST_SLOTS_A_SECOND - LATE_SLOTS : slot;
    if (!before || slot > before.slot) this.newest = { slot, at: now };
    if (!before) void this.othersSlot(url);
    if (slot >= least || now < this.lookAgainAt) return false;
    this.lookAgainAt = now + LOOK_AGAIN_MS;
    const others = await this.othersSlot(url);
    if (others !== undefined && others - slot > LATE_SLOTS) {
      this.still.set(url, Date.now() + STILL_PAUSE_MS);
      this.lookAgainAt = 0;
      return true;
    }
    this.newest = { slot, at: now };
    return false;
  }

  /** The newest slot of the other nodes; undefined: none answered. */
  private async othersSlot(url: string): Promise<number | undefined> {
    const slots = await Promise.all(
      this.urls.filter((other) => other !== url).map(async (other) => {
        try {
          const response = await this.post(other, JSON.stringify({ jsonrpc: '2.0', id: this.id++, method: 'getSlot', params: [{ commitment: 'confirmed' }] }), TIMEOUT_MS);
          return Number((JSON.parse(response.body) as { result?: unknown }).result) || 0;
        } catch {
          return 0;
        }
      }),
    );
    const slot = Math.max(...slots);
    if (slot > (this.newest?.slot ?? 0)) this.newest = { slot, at: Date.now() };
    return slot > 0 ? slot : undefined;
  }

  /** A question about NFTs (Digital Asset Standard): only the official node answers it, and not in a browser. */
  async ask(method: 'getAssetsByOwner' | 'getAssetProof', params: Record<string, unknown>): Promise<unknown> {
    const { next } = this;
    try {
      return await this.call<unknown>(method, params, (r) => typeof r === 'object' && r !== null);
    } finally {
      // (all other questions stay with the node they were with: the official one soon has enough of a phone)
      this.next = next;
    }
  }

  /** All accounts of a program that are `bytes` long: like `ask`, only the official node answers it, and not in a browser. */
  async programAccounts(program: string, bytes: number): Promise<{ address: string; data: Uint8Array }[]> {
    const { next } = this;
    try {
      const found = await this.call<{ pubkey: string; account: RpcAccountJson }[]>(
        'getProgramAccounts',
        [program, { encoding: 'base64', commitment: 'confirmed', filters: [{ dataSize: bytes }] }],
        // (none at all is the answer of a node without an index)
        (r) => Array.isArray(r) && r.length > 0 && r.every((entry) => typeof entry?.pubkey === 'string' && Array.isArray(entry.account?.data)),
      );
      return found.map(({ pubkey, account }) => ({ address: pubkey, data: rawAccount(account)!.data }));
    } finally {
      this.next = next;
    }
  }

  async balance(address: string): Promise<bigint> {
    const result = await this.call<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }], (r) => Number.isSafeInteger(r?.value));
    return BigInt(result.value);
  }

  /** All token accounts of `owner` (Token and Token-2022), also empty ones. */
  async tokenHoldings(owner: string): Promise<TokenHolding[]> {
    const lists = await Promise.all(
      [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map(async (program) => {
        const result = await this.call<{
          value: {
            pubkey: string;
            account: {
              data: { parsed?: { info?: { mint?: string; tokenAmount?: { amount: string; decimals: number; uiAmountString?: string } } } };
            };
          }[];
        }>('getTokenAccountsByOwner', [owner, { programId: program }, { encoding: 'jsonParsed', commitment: 'confirmed' }], (r) => Array.isArray(r?.value) && r.value.every((entry) => typeof entry?.pubkey === 'string' && entry.account?.data));
        const holdings: TokenHolding[] = [];
        for (const entry of result.value) {
          const info = entry.account.data.parsed?.info;
          const amount = info?.tokenAmount;
          if (!info?.mint || !amount) continue;
          holdings.push({
            account: entry.pubkey,
            mint: info.mint,
            program,
            amount: BigInt(amount.amount),
            decimals: amount.decimals,
            uiAmount: amount.uiAmountString ?? '0',
          });
        }
        return holdings;
      }),
    );
    return lists.flat();
  }

  /** Lamports an account of `bytes` bytes must hold (rent exemption); asked once per size. */
  async rentExempt(bytes: number): Promise<bigint> {
    const known = this.rents.get(bytes);
    if (known !== undefined) return known;
    const lamports = BigInt(await this.call<number>('getMinimumBalanceForRentExemption', [bytes, { commitment: 'confirmed' }], Number.isSafeInteger));
    this.rents.set(bytes, lamports);
    return lamports;
  }

  async latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
    const result = await this.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }], (r) => typeof r?.value?.blockhash === 'string' && Number.isSafeInteger(r.value.lastValidBlockHeight));
    return result.value;
  }

  async blockHeight(): Promise<number> {
    return this.call<number>('getBlockHeight', [{ commitment: 'confirmed' }], Number.isSafeInteger);
  }

  async accounts(addresses: string[]): Promise<(RawAccount | undefined)[]> {
    // publicnode answers at most 10 accounts per call
    const chunks: string[][] = [];
    for (let i = 0; i < addresses.length; i += ACCOUNTS_PER_CALL) chunks.push(addresses.slice(i, i + ACCOUNTS_PER_CALL));
    const results = await Promise.all(
      chunks.map((chunk) =>
        this.call<{ value: (RpcAccountJson | null)[] }>('getMultipleAccounts', [chunk, { encoding: 'base64', commitment: 'confirmed' }], wholeAccounts(chunk.length)),
      ),
    );
    return results.flatMap((result) => result.value.map(rawAccount));
  }

  /** The first `length` bytes of each account (`dataSlice`): enough to tell what an account is without its data. */
  async accountHeads(addresses: string[], length: number): Promise<(RawAccount | undefined)[]> {
    const chunks: string[][] = [];
    for (let i = 0; i < addresses.length; i += ACCOUNTS_PER_CALL) chunks.push(addresses.slice(i, i + ACCOUNTS_PER_CALL));
    const results = await Promise.all(
      chunks.map((chunk) =>
        this.call<{ value: (RpcAccountJson | null)[] }>('getMultipleAccounts', [chunk, { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length } }], wholeAccounts(chunk.length)),
      ),
    );
    return results.flatMap((result) => result.value.map(rawAccount));
  }

  /** Program (Token or Token-2022), decimals and the factor of shown amounts (`mintUiMultiplier`) of a mint. */
  async mintInfo(mint: string): Promise<{ program: string; decimals: number; uiMultiplier?: number; transferFeeBps?: number } | undefined> {
    const [account] = await this.accounts([mint]);
    if (!account || (account.owner !== TOKEN_PROGRAM && account.owner !== TOKEN_2022_PROGRAM) || account.data.length < 82) return undefined;
    const uiMultiplier = mintUiMultiplier(account.owner, account.data, Math.floor(Date.now() / 1000));
    const transferFeeBps = mintTransferFeeBps(account.owner, account.data);
    return { program: account.owner, decimals: account.data[44], ...(uiMultiplier !== undefined ? { uiMultiplier } : {}), ...(transferFeeBps > 0 ? { transferFeeBps } : {}) };
  }

  /** Runs the transaction without sending it (no signature needed) and returns the given accounts afterwards. */
  async simulate(transaction: Uint8Array, addresses: string[]): Promise<Simulation> {
    const result = await this.call<{
      value: { err: unknown; logs: string[] | null; unitsConsumed?: number; accounts?: (RpcAccountJson | null)[] | null };
    }>('simulateTransaction', [
      encodeBase64(transaction),
      {
        encoding: 'base64',
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: 'confirmed',
        accounts: { encoding: 'base64', addresses },
      },
    ], (r) => typeof r?.value === 'object' && r.value !== null);
    const value = result.value;
    return { err: value.err, logs: value.logs ?? [], unitsConsumed: value.unitsConsumed, accounts: (value.accounts ?? []).map(rawAccount) };
  }

  async send(signed: Uint8Array): Promise<string> {
    return this.call<string>('sendTransaction', [
      encodeBase64(signed),
      { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 0 },
    ], (r) => typeof r === 'string');
  }

  /**
   * Signatures of transactions that touched `address`, newest first (at most `limit`, 1…1000): older than `before`,
   * newer than `until`. Failed ones are left out.
   */
  async signatures(address: string, options: { limit?: number; before?: string; until?: string } = {}): Promise<{ signature: string; slot: number; failed?: boolean }[]> {
    const config: Record<string, unknown> = { limit: Math.min(1000, Math.max(1, options.limit ?? 1000)), commitment: 'confirmed' };
    if (options.before) config.before = options.before;
    if (options.until) config.until = options.until;
    const result = await this.call<{ signature: string; slot: number; err: unknown }[]>('getSignaturesForAddress', [address, config], Array.isArray);
    // failed ones too (marked): a page is full only by the node's count, and the last one is where the next begins
    return result.filter((entry) => entry && typeof entry.signature === 'string').map((entry) => ({ signature: entry.signature, slot: entry.slot, ...(entry.err ? { failed: true } : {}) }));
  }

  /**
   * The accounts a landed transaction names (its own and those from lookup tables), or undefined if the node does not
   * have it (too old, or not landed). Asks for transaction versions up to 1 (since 2026 on mainnet; with 0 the node
   * refuses those); the answer has the same shape for all.
   */
  async transactionAccounts(signature: string): Promise<string[] | undefined> {
    const result = await this.call<{
      transaction?: { message?: { accountKeys?: unknown[] } };
      meta?: { err?: unknown; loadedAddresses?: { writable?: string[]; readonly?: string[] } } | null;
    } | null>('getTransaction', [signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
    if (!result) return undefined;
    const keys = (result.transaction?.message?.accountKeys ?? []).map((key) => (typeof key === 'string' ? key : (key as { pubkey?: string })?.pubkey)).filter((key): key is string => typeof key === 'string');
    const loaded = result.meta?.loadedAddresses;
    return [...keys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
  }

  /**
   * What a landed transaction changed for `owner`: raw amounts by mint (wrapped SOL counted as SOL, which is
   * 'native'), and the fee if the owner paid it. Undefined where the node does not know the transaction.
   */
  async transactionFlows(signature: string, owner: string): Promise<{ flows: Map<string, bigint>; fee: bigint } | undefined> {
    interface TokenBalance {
      mint?: string;
      owner?: string;
      uiTokenAmount?: { amount?: string };
    }
    const result = await this.call<{
      transaction?: { message?: { accountKeys?: unknown[] } };
      meta?: { err?: unknown; fee?: number; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
    } | null>('getTransaction', [signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
    if (!result?.meta) return undefined;
    const { meta } = result;
    const keys = (result.transaction?.message?.accountKeys ?? []).map((key) => (typeof key === 'string' ? key : (key as { pubkey?: string })?.pubkey));
    const paid = keys[0] === owner ? BigInt(meta.fee ?? 0) : 0n;
    const flows = new Map<string, bigint>();
    const add = (mint: string, amount: bigint) => flows.set(mint, (flows.get(mint) ?? 0n) + amount);
    const index = keys.indexOf(owner);
    if (index >= 0) add('native', BigInt(meta.postBalances?.[index] ?? 0) - BigInt(meta.preBalances?.[index] ?? 0) + paid);
    for (const [list, sign] of [[meta.postTokenBalances, 1n], [meta.preTokenBalances, -1n]] as const) {
      for (const entry of list ?? []) {
        if (entry.owner !== owner || !entry.mint) continue;
        add(entry.mint === WSOL_MINT ? 'native' : entry.mint, sign * BigInt(entry.uiTokenAmount?.amount ?? 0));
      }
    }
    for (const [mint, amount] of flows) if (amount === 0n) flows.delete(mint);
    return { flows, fee: paid };
  }

  /** A transaction of any age: undefined where the node does not know it, else whether it failed. */
  async landed(signature: string): Promise<{ err: unknown } | undefined> {
    const result = await this.call<{ meta?: { err?: unknown } | null } | null>('getTransaction', [
      signature,
      { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' },
    ]);
    return result ? { err: result.meta?.err ?? null } : undefined;
  }

  /**
   * The transaction of `address` that carries this signature of a second signer (a trader's offer: its id is the
   * trader's signature, which the wallet does not know before). Looks through the newest `limit` ones.
   */
  async signedBy(address: string, signature: string, limit = 12): Promise<{ signature: string; err: unknown } | undefined> {
    for (const entry of await this.signatures(address, { limit })) {
      const found = await this.call<{ transaction?: { signatures?: string[] }; meta?: { err?: unknown } | null } | null>('getTransaction', [
        entry.signature,
        { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' },
      ]);
      if (found?.transaction?.signatures?.includes(signature)) return { signature: entry.signature, err: found.meta?.err ?? null };
    }
    return undefined;
  }

  async status(signature: string): Promise<{ confirmed: boolean; err: unknown } | undefined> {
    const result = await this.call<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>('getSignatureStatuses', [
      [signature],
      { searchTransactionHistory: false },
    ], (r) => Array.isArray(r?.value));
    const entry = result.value[0];
    if (!entry) return undefined;
    return { confirmed: entry.confirmationStatus === 'confirmed' || entry.confirmationStatus === 'finalized', err: entry.err };
  }
}

/** Without any answer of the nodes for this long, waiting for a confirmation ends (the caller looks again later). */
const NO_ANSWER_MS = 10 * 60_000;

/** The transaction failed on the chain or expired (text for the user). */
export class SolanaSendError extends Error {
  /**
   * `expired`: without a status, so it did not land, unless the node that answered lags (the chain then tells).
   * `refused`: the chain said no to what it does, before or in its block, so nothing of it happened.
   */
  constructor(
    message: string,
    readonly expired = false,
    readonly refused = false,
  ) {
    super(message);
  }
}

/**
 * Hands a signed transaction to the chain. A refusal is thrown: nothing went out. False: no clear answer, it may be on
 * its way (the node was silent, or a second one refused what the first may have taken).
 */
async function offer(rpc: SolanaRpc, signed: Uint8Array): Promise<boolean> {
  try {
    await rpc.send(signed);
    return true;
  } catch (error) {
    if (!(error instanceof SolanaRpcError)) return false;
    if (/already (?:been )?processed/i.test(error.message)) return true;
    if (error.afterSilence) return false;
    throw error;
  }
}

/**
 * For a page that watches its transaction itself: sent, and where no node answers looked for and sent again for a
 * while. A refusal is thrown; false: nobody answered, it may be on its way.
 */
export async function sendSigned(rpc: SolanaRpc, signed: Uint8Array, tries = 8): Promise<boolean> {
  const signature = transactionId(signed);
  for (let round = 0; round < tries; round++) {
    if (round) await sleep(3_000);
    if (await offer(rpc, signed)) return true;
    if (await rpc.status(signature).catch(() => undefined)) return true;
  }
  return false;
}

/**
 * Sends a signed transaction and sends it again every few seconds until it is confirmed or its blockhash expired
 * (then it can never land: safe to build a new one).
 */
export async function sendAndConfirm(
  rpc: SolanaRpc,
  signed: Uint8Array,
  lastValidBlockHeight: number,
  onStatus?: (text: string) => void,
): Promise<string> {
  const signature = transactionId(signed);
  try {
    // (no answer: it may have arrived; keep checking and sending below)
    await offer(rpc, signed);
  } catch (error) {
    throw new SolanaSendError(`Der Knoten lehnt die Transaktion ab: ${(error as Error).message}`, false, true);
  }
  onStatus?.('Wartet auf Bestätigung …');
  let answeredAt = Date.now();
  for (let round = 0; ; round++) {
    await sleep(2_000);
    let state: Awaited<ReturnType<SolanaRpc['status']>>;
    try {
      state = await rpc.status(signature);
      answeredAt = Date.now();
    } catch {
      // one bot that waits for a dead network must not hold up all the others
      if (Date.now() - answeredAt > NO_ANSWER_MS) {
        throw new SolanaSendError(`Keine Bestätigung: Solana antwortet seit 10 Minuten nicht (Transaktion ${signature}). Sie kann noch durchgehen.`);
      }
      continue;
    }
    if (state?.err) throw new SolanaSendError(`Die Transaktion ist gescheitert (${JSON.stringify(state.err)}).`, false, true);
    if (state?.confirmed) {
      rpc.report?.(signature);
      return signature;
    }
    if (round % 2 === 1) {
      let height: number | undefined;
      try {
        height = await rpc.blockHeight();
      } catch {
        // checked again next round
      }
      if (height !== undefined && height > lastValidBlockHeight) {
        // one last look: it may have landed in the last blocks
        const last = await rpc.status(signature).catch(() => undefined);
        if (last?.confirmed && !last.err) {
          rpc.report?.(signature);
          return signature;
        }
        throw new SolanaSendError('Die Transaktion kam nicht rechtzeitig in einen Block (abgelaufen). Es wurde nichts ausgeführt.', true);
      }
      rpc.send(signed).catch(() => undefined);
    }
  }
}
