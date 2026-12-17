// Solana in the test process: LiteSVM runs the real programs (Raydium CLMM, Token-2022 of mainnet) on accounts of a
// mainnet snapshot (e2e/solana-artefakte.ts). `post` answers the JSON-RPC calls of the app's SolanaRpc, so the app's
// own code builds, simulates, signs and sends against it.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { decodeBase64, encodeBase58, encodeBase64, publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import type { PostFn } from '../src/http.ts';
import { parseTransaction } from '../src/solana/tx.ts';

const require = createRequire(import.meta.url);
// the native binding: raw transaction bytes in, no @solana/kit objects needed
const native = require('litesvm/dist/internal.js') as {
  LiteSvm: new () => NativeSvm;
  Account: new (lamports: bigint, data: Uint8Array, owner: Uint8Array, executable: boolean, rentEpoch: bigint) => NativeAccount;
  Clock: new (slot: bigint, epochStart: bigint, epoch: bigint, leaderEpoch: bigint, unix: bigint) => unknown;
};

interface NativeAccount {
  lamports(): bigint;
  data(): Uint8Array;
  owner(): Uint8Array;
  executable(): boolean;
}
interface NativeMeta {
  signature(): Uint8Array;
  logs(): string[];
  computeUnitsConsumed(): bigint;
}
interface NativeFailed {
  err(): unknown;
  meta(): NativeMeta;
}
interface NativeSim {
  meta(): NativeMeta;
  postAccounts(): { address: Uint8Array; account(): NativeAccount }[];
}
interface NativeSvm {
  getAccount(address: Uint8Array): NativeAccount | null;
  setAccount(address: Uint8Array, account: NativeAccount): void;
  addProgram(id: Uint8Array, bytes: Uint8Array): void;
  airdrop(address: Uint8Array, lamports: bigint): unknown;
  latestBlockhash(): string;
  expireBlockhash(): void;
  sendLegacyTransaction(bytes: Uint8Array): NativeMeta | NativeFailed;
  sendVersionedTransaction(bytes: Uint8Array): NativeMeta | NativeFailed;
  simulateLegacyTransaction(bytes: Uint8Array): NativeSim | NativeFailed;
  simulateVersionedTransaction(bytes: Uint8Array): NativeSim | NativeFailed;
  setSigverify(on: boolean): void;
  setClock(clock: unknown): void;
  getClock(): { slot: bigint; unixTimestamp: bigint };
  warpToSlot(slot: bigint): void;
  setComputeBudget(budget: unknown): void;
}

export const TEST_POOLS = {
  /** QQQx/USDC, Raydium CLMM, tick spacing 10, 0.1 % (the largest ETF pool on Solana). */
  qqqx: 'GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG',
  /** SPYx/SOL, Raydium CLMM (a pool with wrapped SOL). */
  spyxSol: 'BS9uyGV6XmNnPkM4f3xgxCdQEaFv7RSKs6fwrpvYHxfL',
};

export const ARTEFACTS = new URL('./solana-artefakte/', import.meta.url).pathname;
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export interface SvmAccount {
  lamports: bigint;
  owner: string;
  data: Uint8Array;
  executable: boolean;
}

const failed = (result: object): result is NativeFailed => typeof (result as NativeFailed).err === 'function';

/** Text of a failed transaction's error (LiteSVM's own objects). */
function errorText(error: unknown): unknown {
  if (error && typeof error === 'object') {
    const text = String(error);
    return text === '[object Object]' ? JSON.stringify(error, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) : text;
  }
  return String(error);
}

export class SvmChain {
  readonly svm: NativeSvm;
  private readonly statuses = new Map<string, { err: unknown }>();
  private height = 1_000;
  /** Logs of the last transaction that ran (also failed ones). */
  lastLogs: string[] = [];
  /** Sends that landed, in order. */
  readonly sent: string[] = [];
  readonly snapshotTime: number;

  constructor(programs: Record<string, string>) {
    this.svm = new native.LiteSvm();
    for (const [id, file] of Object.entries(programs)) this.svm.addProgram(publicKeyBytes(id), readFileSync(`${ARTEFACTS}${file}`));
    const snapshot = JSON.parse(readFileSync(`${ARTEFACTS}accounts.json`, 'utf8')) as {
      time: number;
      slot: number;
      accounts: Record<string, { lamports: number; owner: string; executable: boolean; data: string }>;
    };
    for (const [address, account] of Object.entries(snapshot.accounts)) {
      this.set(address, { lamports: BigInt(account.lamports), owner: account.owner, executable: account.executable, data: decodeBase64(account.data) });
    }
    this.snapshotTime = snapshot.time;
    this.setTime(snapshot.time, BigInt(snapshot.slot));
  }

  /** Moves the clock (and the slot along). */
  setTime(unix: number, slot = this.svm.getClock().slot + 1n): void {
    this.svm.warpToSlot(slot);
    this.svm.setClock(new native.Clock(slot, BigInt(unix), 0n, 0n, BigInt(unix)));
  }

  get time(): number {
    return Number(this.svm.getClock().unixTimestamp);
  }

  get(address: string): SvmAccount | undefined {
    const account = this.svm.getAccount(publicKeyBytes(address));
    if (!account || (account.lamports() === 0n && account.data().length === 0)) return undefined;
    return { lamports: account.lamports(), owner: encodeBase58(account.owner()), data: account.data(), executable: account.executable() };
  }

  set(address: string, account: SvmAccount): void {
    this.svm.setAccount(publicKeyBytes(address), new native.Account(account.lamports, account.data, publicKeyBytes(account.owner), account.executable, 0n));
  }

  airdrop(address: string, lamports: bigint): void {
    const account = this.get(address);
    this.set(address, { lamports: (account?.lamports ?? 0n) + lamports, owner: account?.owner ?? '11111111111111111111111111111111', data: account?.data ?? new Uint8Array(), executable: false });
  }

  /** Sets the amount of an existing token account (Token or Token-2022, amount at byte 64). */
  setTokenAmount(address: string, amount: bigint): void {
    const account = this.get(address);
    if (!account) throw new Error(`Token-Konto ${address} fehlt`);
    const data = Uint8Array.from(account.data);
    data.set(u64Bytes(amount), 64);
    this.set(address, { ...account, data });
  }

  tokenAmount(address: string): bigint {
    const account = this.get(address);
    if (!account) return 0n;
    return new DataView(account.data.buffer, account.data.byteOffset).getBigUint64(64, true);
  }

  /** Runs a signed transaction; throws with the program's logs if it fails. */
  execute(signed: Uint8Array): string {
    const versioned = (parseTransaction(signed).messageBytes[0] & 0x80) !== 0;
    const result = versioned ? this.svm.sendVersionedTransaction(signed) : this.svm.sendLegacyTransaction(signed);
    const meta = failed(result) ? result.meta() : result;
    this.lastLogs = meta.logs();
    const signature = encodeBase58(parseTransaction(signed).signatures[0]);
    if (failed(result)) {
      this.statuses.set(signature, { err: errorText(result.err()) });
      throw new Error(`Transaktion gescheitert: ${errorText(result.err())}\n${this.lastLogs.slice(-12).join('\n')}`);
    }
    this.statuses.set(signature, { err: null });
    this.sent.push(signature);
    this.height++;
    this.svm.expireBlockhash();
    return signature;
  }

  private simulate(bytes: Uint8Array, addresses: string[]): { err: unknown; logs: string[]; unitsConsumed: number; accounts: (SvmAccount | undefined)[] } {
    const versioned = (parseTransaction(bytes).messageBytes[0] & 0x80) !== 0;
    this.svm.setSigverify(false);
    let result: NativeSim | NativeFailed;
    try {
      result = versioned ? this.svm.simulateVersionedTransaction(bytes) : this.svm.simulateLegacyTransaction(bytes);
    } finally {
      this.svm.setSigverify(true);
    }
    const meta = result.meta();
    this.lastLogs = meta.logs();
    if (failed(result)) return { err: errorText(result.err()), logs: meta.logs(), unitsConsumed: Number(meta.computeUnitsConsumed()), accounts: [] };
    const after = new Map<string, SvmAccount>();
    for (const entry of result.postAccounts()) {
      const account = entry.account();
      after.set(encodeBase58(entry.address), { lamports: account.lamports(), owner: encodeBase58(account.owner()), data: account.data(), executable: account.executable() });
    }
    const accounts = addresses.map((address) => {
      const account = after.has(address) ? after.get(address) : this.get(address);
      return account && (account.lamports > 0n || account.data.length) ? account : undefined;
    });
    return { err: null, logs: meta.logs(), unitsConsumed: Number(meta.computeUnitsConsumed()), accounts };
  }

  private json(account: SvmAccount | undefined): object | null {
    if (!account) return null;
    return { lamports: Number(account.lamports), owner: account.owner, executable: account.executable, rentEpoch: 0, data: [encodeBase64(account.data), 'base64'] };
  }

  /** JSON-RPC as a node answers it (the calls the app makes). */
  readonly post: PostFn = async (_url, body) => {
    const request = JSON.parse(body) as { id: number; method: string; params: unknown[] };
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) });
    const error = (code: number, message: string) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code, message } }) });
    const params = request.params;
    switch (request.method) {
      case 'getBalance':
        return reply({ context: { slot: 1 }, value: Number(this.get(params[0] as string)?.lamports ?? 0n) });
      case 'getAccountInfo':
        return reply({ context: { slot: 1 }, value: this.json(this.get(params[0] as string)) });
      case 'getMultipleAccounts':
        return reply({ context: { slot: 1 }, value: (params[0] as string[]).map((address) => this.json(this.get(address))) });
      case 'getLatestBlockhash':
        return reply({ context: { slot: 1 }, value: { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: this.height + 150 } });
      case 'getBlockHeight':
        return reply(this.height);
      case 'getSlot':
        return reply(Number(this.svm.getClock().slot));
      case 'getTokenAccountsByOwner':
        return error(-32601, 'Method not found');
      case 'simulateTransaction': {
        const options = params[1] as { accounts?: { addresses: string[] } };
        const result = this.simulate(decodeBase64(params[0] as string), options.accounts?.addresses ?? []);
        return reply({
          context: { slot: 1 },
          value: { err: result.err, logs: result.logs, unitsConsumed: result.unitsConsumed, accounts: result.accounts.map((account) => this.json(account)) },
        });
      }
      case 'sendTransaction': {
        const bytes = decodeBase64(params[0] as string);
        try {
          return reply(this.execute(bytes));
        } catch (failure) {
          return error(-32002, `Transaction simulation failed: ${(failure as Error).message.split('\n')[0]}`);
        }
      }
      case 'getSignatureStatuses':
        return reply({
          context: { slot: 1 },
          value: (params[0] as string[]).map((signature) => {
            const status = this.statuses.get(signature);
            return status ? { slot: 1, confirmations: null, err: status.err, confirmationStatus: 'confirmed' } : null;
          }),
        });
      default:
        return error(-32601, `Method ${request.method} not found`);
    }
  };
}

export const RAYDIUM_PROGRAMS = { CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'raydium-clmm.so', [TOKEN_2022]: 'token-2022.so' };
