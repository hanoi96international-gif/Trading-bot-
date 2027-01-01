// Solana in the test process: LiteSVM runs the real programs (Raydium CLMM, Orca Whirlpool, Token-2022 of mainnet) on
// accounts of a mainnet snapshot (e2e/solana-artefakte.ts). `post` answers the JSON-RPC calls of the app's SolanaRpc, so the app's
// own code builds, simulates, signs and sends against it.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { decodeBase64, encodeBase58, encodeBase64, publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import type { PostFn } from '../src/http.ts';
import {
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  syncNative,
  transferSol,
} from '../src/solana/programs.ts';
import { type RaydiumDex, parseRaydiumPool } from '../src/solana/raydium-clmm.ts';
import type { ClmmDex } from '../src/solana/clmm.ts';
import type { SolanaKeypair } from '../src/solana/keys.ts';
import { type Instruction, addSignature, compileLegacyMessage, parseMessage, parseTransaction, signTransaction, unsignedTransaction } from '../src/solana/tx.ts';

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
  minimumBalanceForRentExemption(dataLen: bigint): bigint;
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

/** Pools of the snapshot: the largest ETF pools of both programs and one with wrapped SOL each. */
export const TEST_POOLS = {
  /** QQQx/USDC, Raydium CLMM, tick spacing 10, 0.1 % (the largest ETF pool on Solana). */
  qqqx: { dex: 'raydium', address: 'GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG' },
  /** SPYx/SOL, Raydium CLMM (a pool with wrapped SOL). */
  spyxSol: { dex: 'raydium', address: 'BS9uyGV6XmNnPkM4f3xgxCdQEaFv7RSKs6fwrpvYHxfL' },
  /** GLDx/USDC, Orca Whirlpool, tick spacing 4, 0.04 %. */
  gldx: { dex: 'orca', address: '5tGLudhm9pHtqbtfymvdarbD59AyMyYimXXwbFfzETV9' },
  /** SOL/QQQx, Orca Whirlpool (wrapped SOL). */
  solQqqx: { dex: 'orca', address: '8Z9m9PzPSMJymPHY7Rsbye4QCJHzxTrban5kcgujc6bw' },
  /** SOL/bSOL, Orca Whirlpool with running BLZE rewards. */
  solBsol: { dex: 'orca', address: '8phK65jxmTPEN158xLgSr4oZvssw9SyTErpNZj3g7px4' },
  /** SOL/USDC, Raydium CLMM with a RAY reward (ended on mainnet; the test lets it run again). */
  solUsdc: { dex: 'raydium', address: '3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv' },
  /** QUANTUM/SOL, Raydium CLMM: a Token-2022 token that keeps 0.5 % of every transfer. */
  quantumSol: { dex: 'raydium', address: 'Br1S43TBmmsutYZJrcXHAHovZyeWEB9bvgwBSRhEd9pS' },
  /** SPCX/USDC, Raydium CLMM, 0.25 %: a swap pays its fee in USDC whichever way it goes (30 % of Raydium's pools, 12/2026). */
  spcx: { dex: 'raydium', address: 'FjuBy7jjf9DXj9d3R7cHpvcnoFW2iQxf7F7P3vqx4Jza', feesIn: 'B' },
  /** SPY/USDC, Raydium CLMM, 0.8 %: the same, and the fee rises while the price moves. */
  spyRising: { dex: 'raydium', address: 'GhUirLuWhXoHfyTGadP8R6BUJXVqQPvq6VankLmiHAKv', feesIn: 'B' },
  /** SPYx/USDC, Byreal, tick spacing 10: a fee of the pool's own (0.008 instead of 0.2 %), tick arrays of both kinds. */
  spyxByreal: { dex: 'byreal', address: '27x6aSxcAm6SoazoxmmTtFg6fWMQuNmdKJmHagq1DUZy' },
  /** SOL/USDC, Byreal, tick spacing 1: wrapped SOL, every tick array of the kind that grows, a fee that moves. */
  solUsdcByreal: { dex: 'byreal', address: '9GTj99g9tbz9U6UYDsX6YeRTgUnkYG6GTnHv3qLa5aXq' },
  /** SOL/USDC, PancakeSwap, tick spacing 10 (the one most traded) with a CAKE reward (ended on mainnet). */
  solUsdcPancake: { dex: 'pancake', address: 'DJNtGuBGEQiUCWE8F981M2C3ZghZt2XLD8f2sQdZ6rsZ' },
  /** USDT/USDC, PancakeSwap, 0.01 %. */
  dollarsPancake: { dex: 'pancake', address: '4sC7TFsmHodm4sfFFBcKXKbL1K2V5pav52zAiokufnQy' },
} as const satisfies Record<string, { dex: ClmmDex; address: string; feesIn?: 'A' | 'B' }>;

/** Meteora DLMM pairs of their snapshot. */
export const METEORA_TEST_PAIRS = {
  /** SOL/USDC, bin step 1 (0.01 %), the largest DLMM pair. */
  solUsdc: 'HTvjzsfX3yU6BUodCjZ5vZkUrAxMDTrBs3CJaq43ashR',
  /** SPYx/SOL, bin step 20: a Token-2022 xStock against wrapped SOL. */
  spyxSol: 'Ad36eQiYRSJEKdTjCYR1UhFBKkWWr9MUf3iG4zM5pwHB',
} as const;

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
  /** Landed transactions with their accounts, oldest first (getSignaturesForAddress, getTransaction). */
  private readonly history: { signature: string; keys: string[] }[] = [];
  private height = 1_000;
  /** Logs of the last transaction that ran (also failed ones). */
  lastLogs: string[] = [];
  /** Sends that landed, in order. */
  readonly sent: string[] = [];
  readonly snapshotTime: number;
  /** Every address the chain has seen (snapshot and transactions): a node's index for getTokenAccountsByOwner. */
  private readonly known = new Set<string>();
  /**
   * A lagging node: after each transaction, this many reads (getBalance, getAccountInfo, getMultipleAccounts,
   * getTokenAccountsByOwner) still show the accounts it wrote as they were before it.
   */
  lagReads = 0;
  private stale = new Map<string, SvmAccount | undefined>();
  private staleLeft = 0;

  constructor(programs: Record<string, string>) {
    this.svm = new native.LiteSvm();
    for (const [id, file] of Object.entries(programs)) this.svm.addProgram(publicKeyBytes(id), readFileSync(`${ARTEFACTS}${file}`));
    const snapshot = JSON.parse(readFileSync(`${ARTEFACTS}accounts.json`, 'utf8')) as {
      time: number;
      slot: number;
      accounts: Record<string, { lamports: number; owner: string; executable: boolean; data: string }>;
    };
    // Meteora's pairs come in a snapshot of their own (taken later, the other one stays as it is)
    const meteora = `${ARTEFACTS}meteora-accounts.json`;
    const extra = existsSync(meteora) ? (JSON.parse(readFileSync(meteora, 'utf8')) as typeof snapshot).accounts : {};
    for (const [address, account] of Object.entries({ ...snapshot.accounts, ...extra })) {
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

  /** An account as a (maybe lagging) node shows it. */
  read(address: string): SvmAccount | undefined {
    return this.staleLeft > 0 && this.stale.has(address) ? this.stale.get(address) : this.get(address);
  }

  private readCall(): void {
    if (this.staleLeft > 0) this.staleLeft--;
  }

  get(address: string): SvmAccount | undefined {
    const account = this.svm.getAccount(publicKeyBytes(address));
    if (!account || (account.lamports() === 0n && account.data().length === 0)) return undefined;
    return { lamports: account.lamports(), owner: encodeBase58(account.owner()), data: account.data(), executable: account.executable() };
  }

  set(address: string, account: SvmAccount): void {
    this.known.add(address);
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
    const keys = parseMessage(parseTransaction(signed).messageBytes).staticKeys;
    const before = new Map(keys.map((key) => [key, this.get(key)] as const));
    for (const key of keys) this.known.add(key);
    const result = versioned ? this.svm.sendVersionedTransaction(signed) : this.svm.sendLegacyTransaction(signed);
    const meta = failed(result) ? result.meta() : result;
    this.lastLogs = meta.logs();
    const signature = encodeBase58(parseTransaction(signed).signatures[0]);
    if (failed(result)) {
      this.statuses.set(signature, { err: errorText(result.err()) });
      throw new Error(`Transaktion gescheitert: ${errorText(result.err())}\n${this.lastLogs.slice(-12).join('\n')}`);
    }
    this.statuses.set(signature, { err: null });
    this.history.push({ signature, keys });
    if (this.lagReads > 0) {
      this.stale = before;
      this.staleLeft = this.lagReads;
    }
    this.sent.push(signature);
    this.height++;
    this.svm.expireBlockhash();
    return signature;
  }

  /** A node that forgot the statuses of earlier transactions (it keeps them only for a few minutes). */
  forgetStatuses(): void {
    this.statuses.clear();
  }

  /** Blocks pass: blockhashes of before expire. */
  advanceHeight(blocks: number): void {
    this.height += blocks;
    this.svm.expireBlockhash();
  }

  /** Signs with the payer (and `signers`) and runs the transaction. */
  send(payer: SolanaKeypair, instructions: Instruction[], signers: SolanaKeypair[] = []): string {
    const message = compileLegacyMessage(payer.address, instructions, this.svm.latestBlockhash());
    let transaction = parseTransaction(unsignedTransaction(message));
    for (const signer of signers) transaction = addSignature(transaction, signer);
    return this.execute(signTransaction(transaction, payer));
  }

  /** Gives `owner` an amount of a token (wrapped SOL the real way, others by setting the account). */
  fund(owner: SolanaKeypair, mint: string, program: string, amount: bigint): void {
    const account = associatedTokenAddress(owner.address, mint, program);
    if (mint === WSOL_MINT) {
      this.airdrop(owner.address, amount);
      this.send(owner, [createAssociatedTokenAccountIdempotent(owner.address, owner.address, mint, program), transferSol(owner.address, account, amount), syncNative(account)]);
      return;
    }
    this.send(owner, [createAssociatedTokenAccountIdempotent(owner.address, owner.address, mint, program)]);
    this.setTokenAmount(account, this.tokenAmount(account) + amount);
  }

  /**
   * Raydium's rewards all ended in 2026: lets the pool's rewards run again from now for 30 days (state, open, end
   * and last update time in the pool account) and fills their vaults, so the tests see real payouts.
   */
  reviveRaydiumRewards(address: string, dex: RaydiumDex = 'raydium'): void {
    const account = this.get(address)!;
    const data = Uint8Array.from(account.data);
    const view = new DataView(data.buffer);
    const now = BigInt(this.time);
    for (let i = 0; i < 3; i++) {
      const at = 397 + i * 169;
      if (data[at] === 0) continue;
      data[at] = 2; // opening
      view.setBigUint64(at + 1, now - 1n, true);
      view.setBigUint64(at + 9, now + 30n * 86_400n, true);
      view.setBigUint64(at + 17, now, true);
      const vault = parseRaydiumPool(dex, address, data).rewards.find((reward) => reward.index === i)!.vault;
      this.setTokenAmount(vault, 10n ** 15n);
    }
    this.set(address, { ...account, data });
  }

  /**
   * Byreal's pools whose fee moves with the market want the prices of an oracle with every trade (`swap_v3_dyn`). The
   * tests' own trades go without: the fee stays at the pool's own. Nothing else of the pool depends on it.
   */
  steadyByrealFee(address: string): void {
    const account = this.get(address)!;
    const data = Uint8Array.from(account.data);
    data[1096]! &= ~(1 << 4);
    this.set(address, { ...account, data });
  }

  /** Token accounts of an owner under a token program, as getTokenAccountsByOwner with jsonParsed returns them. */
  private tokenAccounts(owner: string, program: string): object[] {
    const out: object[] = [];
    for (const address of this.known) {
      const account = this.read(address);
      if (!account || account.owner !== program || account.data.length < 165) continue;
      if (encodeBase58(account.data.slice(32, 64)) !== owner) continue;
      const mint = encodeBase58(account.data.slice(0, 32));
      const amount = new DataView(account.data.buffer, account.data.byteOffset).getBigUint64(64, true);
      const decimals = this.get(mint)?.data[44] ?? 0;
      const ui = Number(amount) / 10 ** decimals;
      out.push({
        pubkey: address,
        account: {
          lamports: Number(account.lamports),
          owner: program,
          data: { program: 'spl-token', parsed: { type: 'account', info: { mint, owner, tokenAmount: { amount: amount.toString(), decimals, uiAmountString: String(ui) } } } },
        },
      });
    }
    return out;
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

  private json(account: SvmAccount | undefined, slice?: { offset: number; length: number }): object | null {
    if (!account) return null;
    const data = slice ? account.data.slice(slice.offset, slice.offset + slice.length) : account.data;
    return { lamports: Number(account.lamports), owner: account.owner, executable: account.executable, rentEpoch: 0, data: [encodeBase64(data), 'base64'] };
  }

  /** JSON-RPC as a node answers it (the calls the app makes). */
  readonly post: PostFn = async (_url, body) => {
    const request = JSON.parse(body) as { id: number; method: string; params: unknown[] };
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) });
    const error = (code: number, message: string) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code, message } }) });
    const params = request.params;
    switch (request.method) {
      case 'getBalance':
        this.readCall();
        return reply({ context: { slot: 1 }, value: Number(this.read(params[0] as string)?.lamports ?? 0n) });
      case 'getAccountInfo':
        this.readCall();
        return reply({ context: { slot: 1 }, value: this.json(this.read(params[0] as string)) });
      case 'getMultipleAccounts': {
        const slice = (params[1] as { dataSlice?: { offset: number; length: number } } | undefined)?.dataSlice;
        const value = (params[0] as string[]).map((address) => this.json(this.read(address), slice));
        this.readCall();
        return reply({ context: { slot: 1 }, value });
      }
      case 'getLatestBlockhash':
        return reply({ context: { slot: 1 }, value: { blockhash: this.svm.latestBlockhash(), lastValidBlockHeight: this.height + 150 } });
      case 'getBlockHeight':
        return reply(this.height);
      case 'getMinimumBalanceForRentExemption':
        return reply(Number(this.svm.minimumBalanceForRentExemption(BigInt(params[0] as number))));
      case 'getSlot':
        return reply(Number(this.svm.getClock().slot));
      case 'getTokenAccountsByOwner': {
        const program = (params[1] as { programId: string }).programId;
        const value = this.tokenAccounts(params[0] as string, program);
        this.readCall();
        return reply({ context: { slot: 1 }, value });
      }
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
      case 'getSignaturesForAddress': {
        const options = (params[1] ?? {}) as { limit?: number; before?: string; until?: string };
        const newest = [...this.history].reverse().filter((entry) => entry.keys.includes(params[0] as string));
        const from = options.before ? newest.findIndex((entry) => entry.signature === options.before) + 1 : 0;
        const to = options.until ? newest.findIndex((entry) => entry.signature === options.until) : -1;
        const list = newest.slice(from, to < 0 ? undefined : to).slice(0, options.limit ?? 1000);
        return reply(list.map((entry) => ({ signature: entry.signature, slot: 1, err: null, memo: null, blockTime: null, confirmationStatus: 'confirmed' })));
      }
      case 'getTransaction': {
        const entry = this.history.find((item) => item.signature === params[0]);
        if (!entry) return reply(null);
        return reply({ slot: 1, transaction: { signatures: [entry.signature], message: { accountKeys: entry.keys } }, meta: { err: null, loadedAddresses: { writable: [], readonly: [] } } });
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

/** The programs of the snapshot (the DEXes and the Token-2022 of mainnet). */
export const SOLANA_PROGRAMS = {
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'raydium-clmm.so',
  REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2: 'byreal-clmm.so',
  HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq: 'pancake-clmm.so',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'whirlpool.so',
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'meteora-dlmm.so',
  [TOKEN_2022]: 'token-2022.so',
};
