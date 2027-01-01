import {
  type JsonRpcApiProvider,
  type TransactionReceipt,
  type TransactionRequest,
  Transaction,
  type Wallet,
  ZeroAddress,
  getAddress,
  id,
  formatEther,
  isError,
  parseUnits,
  toQuantity,
} from 'ethers';
import { isDefinite } from './apr.ts';
import { chainInfo, chainLabel } from './chains.ts';
import { sleep } from './timers.ts';

export const TRANSFER_TOPIC = id('Transfer(address,address,uint256)');

/** Reads are made at the block of the wallet's last transaction for so long after it was mined. */
const READ_PIN_MS = 60_000;

/** By then a transaction sent privately is mined or went out publicly (private-rpc.ts), and the nodes count it. */
const HIDDEN_NONCE_MS = 120_000;

/**
 * One transaction at a time per wallet and chain from fetching the nonce until the node has it: the bot and the
 * browser of the app share the wallet, two senders must never take the same nonce.
 */
export class SendLock {
  private tail: Promise<unknown> = Promise.resolve();
  /**
   * Highest block with a mined transaction of this wallet. Public RPCs answer from several nodes, and one of them
   * can lag a block or two behind the one that served the receipt: reads that must show the effect of the
   * transaction wait for this block or are made at it.
   */
  minBlock = 0;
  /** When minBlock was last raised (ms). */
  minBlockAt = 0;
  /** The next transaction needs at least this nonce: the nonce of a mined transaction is used for good. */
  minNonce = 0;

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => undefined);
    return result;
  }

  /**
   * Block tag for reads that must show the wallet's last transaction (balances, owner of a position): its block
   * while it is recent, so a node that lags behind cannot answer with the state before it (it fails instead and
   * the read is tried again). Later the latest state.
   */
  get readTag(): number | 'latest' {
    return this.minBlock > 0 && Date.now() - this.minBlockAt < READ_PIN_MS ? this.minBlock : 'latest';
  }

  /**
   * What the wallet holds now: read at the newest block, never at one older than the wallet's last transaction. At the
   * block of that one alone, what came in or went out since (another app with the same key) stayed unseen for a minute.
   * `at` reads at a block; a node that does not know the newest one yet answers for the last transaction's.
   */
  async readNow<T>(provider: Pick<JsonRpcApiProvider, 'getBlockNumber'>, at: (blockTag: number | 'latest') => Promise<T>): Promise<T> {
    const { readTag } = this;
    if (readTag === 'latest') return at('latest');
    const newest = await provider.getBlockNumber().catch(() => readTag);
    return newest > readTag ? at(newest).catch(() => at(readTag)) : at(readTag);
  }

  /** Nonce after the last transaction that went out privately (the public nodes do not count it), and when. */
  private hiddenNonce?: { next: number; at: number };

  /** A transaction with this nonce went to a private RPC (src/private-rpc.ts). */
  sentPrivately(nonce: number): void {
    this.hiddenNonce = { next: nonce + 1, at: Date.now() };
  }

  /** The least nonce the next transaction may have, as far as the app knows. */
  get leastNonce(): number {
    const hidden = this.hiddenNonce && Date.now() - this.hiddenNonce.at < HIDDEN_NONCE_MS ? this.hiddenNonce.next : 0;
    return Math.max(this.minNonce, hidden);
  }

  /** The app's ledger (src/app/ledger.ts): a transaction of the wallet by its hash, and what it was once that is known. */
  report?: (hash: string, name?: { kind: string; title?: string }) => void;

  /** A transaction of this wallet with this nonce was mined in this block. */
  settled(blockNumber: number, nonce?: number, hash?: string): void {
    if (hash) this.report?.(hash);
    if (blockNumber >= this.minBlock) {
      this.minBlock = blockNumber;
      this.minBlockAt = Date.now();
    }
    if (nonce !== undefined && nonce + 1 > this.minNonce) this.minNonce = nonce + 1;
  }
}

/**
 * Pause before the next look for a receipt: short at first (most chains of the app make a block every 0.2 to 2 s, a
 * rebalance waits for up to nine receipts in a row), then growing to `pollMs` (Ethereum: 12 s blocks).
 */
export function receiptPause(polls: number, pollMs: number): number {
  return Math.min(pollMs, RECEIPT_FIRST_POLL_MS * 2 ** polls);
}
const RECEIPT_FIRST_POLL_MS = 400;

/** Nonce for the next transaction: the node's count, but never one that a mined transaction used already. */
export async function nextNonce(provider: JsonRpcApiProvider, address: string, lock: SendLock): Promise<number> {
  const count = await provider.getTransactionCount(address, 'pending');
  return Math.max(count, lock.leastNonce);
}

/**
 * Waits (at most `timeoutMs`) until the RPC knows `block`, so the next reads and estimates see the wallet's last
 * transaction. Returns false if it did not catch up in time; reads that must be right are then made at the block.
 */
export async function waitForBlock(provider: JsonRpcApiProvider, block: number, timeoutMs = 20_000, pollMs = 1000): Promise<boolean> {
  if (block <= 0) return true;
  const end = Date.now() + timeoutMs;
  for (;;) {
    let head = -1;
    try {
      head = await provider.getBlockNumber();
    } catch (error) {
      if (!isNoAnswer(error)) throw error;
    }
    if (head >= block) return true;
    if (Date.now() + pollMs > end) return false;
    await sleep(pollMs);
  }
}

export interface SignedTx {
  hash: string;
  raw: string;
  nonce: number;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
}

/** A signed transaction that is not mined yet. */
export interface OpenTx extends SignedTx {
  /** Earlier versions of it (same nonce and content, lower fees): any one of them may be the one that is mined. */
  replaced?: string[];
}

/**
 * A transaction that is not in a block after this long is signed again with higher fees: same nonce, same content,
 * so only one of the versions can be mined and each has the same effect. Fees that were right when it was signed
 * can be too low a few blocks later (the base fee rose, the block is full of transactions that pay more).
 */
export const SPEED_UP_MS = 45_000;
/** The same for a wallet on HyperEVM's big blocks: one comes about every minute. */
export const SPEED_UP_BIG_BLOCKS_MS = 150_000;

/**
 * Fees of a new version of a waiting transaction: a quarter more than before (nodes take a replacement only if both
 * fees are at least 10 % higher), at least the node's tip and twice the base fee of now.
 */
export function fasterFees(
  before: { tip: bigint; maxFee: bigint },
  now: { baseFee: bigint; tip: bigint },
): { tip: bigint; maxFee: bigint } {
  const tip = max((before.tip * 5n) / 4n + 1n, now.tip);
  return { tip, maxFee: max((before.maxFee * 5n) / 4n + 1n, now.baseFee * 2n + tip) };
}

export type SpeedUpResult =
  | { status: 'sent'; tx: SignedTx }
  /** The node refused the new version (the old one may be mined meanwhile: "nonce too low"). */
  | { status: 'refused'; message: string };

export interface SendOptions {
  label: string;
  /** Fixed priority fee in wei; otherwise the node's suggestion is used. */
  priorityFeeWei?: bigint;
  /** Added to the gas limit for code paths the estimate can miss. Unused gas is not charged. */
  extraGas?: bigint;
  /** Called after signing and before broadcasting, so the hash can be stored first. */
  onSigned: (tx: SignedTx) => void;
  onBroadcastFailed: () => void;
}

/**
 * The wallet has too little of the chain's gas coin for a transaction. Nodes check gas limit × fee cap + value
 * against the balance before they take it ("insufficient funds for gas * price + value"); the fee cap is already
 * as low as it can safely be (see fitFeeCap). Nothing was sent.
 */
export class GasShortError extends Error {
  constructor(
    readonly chainId: bigint | string,
    /** Balance of the gas coin (wei); undefined: not known. */
    readonly have?: bigint,
    /** What the transaction needs at most (wei); undefined: not known (the node refused without saying). */
    readonly want?: bigint,
  ) {
    super(gasShortText(chainId, have, want));
    this.name = 'GasShortError';
  }
}

/** Gas coin amount for messages: 0,0000300 ETH (enough digits to see what is missing). */
export function gasAmountText(wei: bigint, symbol: string): string {
  const eth = Number(formatEther(wei));
  const digits = eth === 0 ? 0 : Math.min(9, Math.max(2, 3 - Math.floor(Math.log10(Math.abs(eth)))));
  return `${eth.toLocaleString('de-DE', { minimumFractionDigits: Math.min(digits, 4), maximumFractionDigits: digits })} ${symbol}`;
}

function gasShortText(chainId: bigint | string, have?: bigint, want?: bigint): string {
  const symbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
  const chain = chainLabel(chainId);
  if (have === undefined) return `Zu wenig ${symbol} für Gas auf ${chain}.`;
  if (want === undefined) return `Zu wenig ${symbol} für Gas auf ${chain}: im Wallet ${gasAmountText(have, symbol)}, das reicht für diese Transaktion nicht.`;
  return (
    `Zu wenig ${symbol} für Gas auf ${chain}: im Wallet ${gasAmountText(have, symbol)}, die Transaktion braucht bis zu ` +
    `${gasAmountText(want, symbol)} (bezahlt wird meist weniger).`
  );
}

/** What nodes answer when the balance does not cover gas limit × fee cap + value. */
const GAS_SHORT = /insufficient funds for (?:gas|intrinsic transaction cost)|gas required exceeds allowance/i;

/**
 * The node refused a transaction or an estimate because the wallet has too little of the gas coin: a GasShortError
 * with what the node named ("have … want …"); undefined for any other error.
 */
export function gasShortOf(error: unknown, chainId: bigint | string, balance?: bigint): GasShortError | undefined {
  if (error instanceof GasShortError) return error;
  const text = describeError(error);
  if (!isError(error, 'INSUFFICIENT_FUNDS') && !GAS_SHORT.test(text)) return undefined;
  const named = /have (\d+) want (\d+)/i.exec(text);
  if (named) return new GasShortError(chainId, BigInt(named[1]!), BigInt(named[2]!));
  return new GasShortError(chainId, balance);
}

/**
 * Lowest fee cap the app sends with: the base fee may rise by a quarter before the transaction is in a block (on
 * Ethereum about two full blocks in a row; L2 base fees barely move).
 */
export function minFeeCap(baseFee: bigint, tip: bigint): bigint {
  return (baseFee * 5n) / 4n + tip;
}

/**
 * The fee cap a transaction can go out with: the usual one (twice the base fee plus the tip) when the balance covers
 * gas limit × cap + value; else as much as the balance covers, if that is still at least minFeeCap (what is paid is
 * the base fee plus the tip, the cap is only the most). Undefined: the balance is too low even for that.
 */
export function fitFeeCap(balance: bigint, gasLimit: bigint, value: bigint, baseFee: bigint, tip: bigint, maxFee: bigint): bigint | undefined {
  if (gasLimit <= 0n || balance >= gasLimit * maxFee + value) return maxFee;
  if (balance <= value) return undefined;
  const affordable = (balance - value) / gasLimit;
  return affordable >= minFeeCap(baseFee, tip) ? affordable : undefined;
}

export class PendingError extends Error {
  constructor(readonly hash: string) {
    super(`Transaktion ${hash} ist noch nicht bestätigt.`);
  }
}

/** The RPC answered with a state from before the wallet's last transaction: asking again shortly will do. */
export class LaggingNodeError extends Error {}

/**
 * A node finds no code at a contract that is known to be there: it shows the chain as it was before the contract. No
 * reason to halt a position (Ink, 1 January 2027: its gateway had lost its nodes and read at block 0).
 */
export function contractNotYet(chain: string, contract: string): LaggingNodeError {
  return new LaggingNodeError(`Der Knoten von ${chain} ist gestört: Er zeigt einen alten Stand, in dem es ${contract} noch nicht gibt. Es geht von selbst weiter, sobald er wieder richtig antwortet.`);
}

export class RevertedError extends Error {
  constructor(
    readonly hash: string,
    link: string,
    /** Receipt of the reverted transaction: its gas is paid all the same. */
    readonly receipt?: TransactionReceipt,
  ) {
    super(`Transaktion ist fehlgeschlagen (Revert): ${link}`);
  }
}

export type PendingStatus =
  | { status: 'success'; receipt: TransactionReceipt }
  | { status: 'reverted'; receipt: TransactionReceipt }
  /** Not in a block yet; `waitsFor`: the nonce of an earlier transaction of the wallet that is not mined either. */
  | { status: 'pending'; waitsFor?: number }
  /** In a block according to the node, but the receipt is not served yet. */
  | { status: 'unconfirmed' }
  | { status: 'dropped' };

export class Chain {
  constructor(
    readonly provider: JsonRpcApiProvider,
    readonly wallet: Wallet | undefined,
    readonly chainId: bigint,
    private readonly log: (message: string) => void,
    /** How often to ask for the receipt of a sent transaction. */
    private readonly pollMs = 2000,
    /** Shared with everything else that sends from this wallet on this chain. */
    readonly sendLock = new SendLock(),
  ) {}

  /** HyperEVM: moves the wallet to the big blocks for a transaction that needs them (see send). */
  bigBlocks?: BigBlockSwitch;
  /** Tests: wait this long (ms) for a block before a transaction is sent again with higher fees. */
  speedUpMs?: number;

  get chainName(): string {
    return chainLabel(this.chainId);
  }

  txLink(hash: string): string {
    return txLink(this.chainId, hash);
  }

  async baseFee(): Promise<bigint> {
    let base = await latestBaseFee(this.provider);
    // HyperEVM: the big blocks have a base fee of their own; a wallet on them must pay that one
    if (this.wallet && (await usesBigBlocks(this.provider, this.chainId, this.wallet.address))) {
      try {
        const big = BigInt(await this.provider.send('eth_bigBlockGasPrice', []));
        if (big > base) base = big;
      } catch {
        // not known to this node: the base fee of the small blocks
      }
    }
    return base;
  }

  /** How long a transaction may wait for its block before it is sent again with higher fees. */
  async speedUpAfterMs(): Promise<number> {
    if (this.speedUpMs !== undefined) return this.speedUpMs;
    if (this.wallet && (await usesBigBlocks(this.provider, this.chainId, this.wallet.address))) return SPEED_UP_BIG_BLOCKS_MS;
    return SPEED_UP_MS;
  }

  async suggestedPriorityFee(): Promise<bigint> {
    try {
      return BigInt(await this.provider.send('eth_maxPriorityFeePerGas', []));
    } catch {
      return parseUnits('0.001', 'gwei');
    }
  }

  /**
   * Sends and waits for the receipt. A transaction larger than a small block of HyperEVM goes into a big block: with
   * `bigBlocks` the wallet moves there for it and back once it is mined.
   */
  async send(request: TransactionRequest, options: SendOptions): Promise<TransactionReceipt> {
    try {
      return await this.sendOnce(request, options);
    } catch (error) {
      if (!(error instanceof BlockGasError) || !error.fitsBigBlock || !this.bigBlocks) throw error;
      if (!(await this.bigBlocks.enable(error.needed, this.provider))) throw error;
    }
    let receipt: TransactionReceipt;
    try {
      receipt = await this.sendOnce(request, options);
    } catch (error) {
      // mined but reverted: back to the small blocks; pending: later, once it is mined (release checks)
      if (error instanceof RevertedError) await this.bigBlocks.release(this.provider);
      throw error;
    }
    await this.bigBlocks.release(this.provider);
    return receipt;
  }

  private async sendOnce(request: TransactionRequest, options: SendOptions): Promise<TransactionReceipt> {
    const wallet = this.requireWallet();
    let nonce = 0;
    const hash = await this.sendLock.run(async () => {
      // an estimate on a node that has not seen the last transaction yet would fail (tokens not there yet)
      await this.caughtUp();
      // independent reads at once: each round trip from a phone costs a few hundred ms, a rebalance sends up to nine
      const [baseFee, tip, next, balance] = await Promise.all([
        this.baseFee(),
        options.priorityFeeWei ?? this.suggestedPriorityFee(),
        nextNonce(this.provider, wallet.address, this.sendLock),
        this.provider.getBalance(wallet.address, this.sendLock.readTag),
      ]);
      nonce = next;
      const tx: TransactionRequest = {
        ...request,
        from: wallet.address,
        chainId: this.chainId,
        type: 2,
        nonce,
        maxPriorityFeePerGas: tip,
        maxFeePerGas: baseFee * 2n + tip,
      };
      const estimate = await this.estimateAfterLastTx(tx, baseFee, tip, balance);
      const bigBlocks = await usesBigBlocks(this.provider, this.chainId, wallet.address);
      tx.gasLimit = fitGasLimit(this.chainId, estimate, (estimate * 13n) / 10n + 20_000n + (options.extraGas ?? 0n), bigBlocks);
      // Nodes take a transaction only if the balance covers gas limit × fee cap + value. With little of the gas coin
      // left, the cap comes down to what the balance covers (what is paid is the base fee plus the tip anyway).
      const value = request.value === undefined || request.value === null ? 0n : BigInt(request.value);
      const usual = baseFee * 2n + tip;
      const cap = fitFeeCap(balance, tx.gasLimit, value, baseFee, tip, usual);
      if (cap === undefined) throw new GasShortError(this.chainId, balance, tx.gasLimit * minFeeCap(baseFee, tip) + value);
      if (cap < usual) {
        tx.maxFeePerGas = cap;
        this.log(
          `${options.label}: wenig ${chainInfo(this.chainId)?.gasSymbol ?? 'ETH'} im Wallet, Gebühren-Obergrenze auf ` +
            `${formatGwei(cap)} statt ${formatGwei(usual)} gwei gesenkt (der Grundpreis ist ${formatGwei(baseFee)} gwei).`,
        );
      }
      const raw = await wallet.signTransaction(tx);
      const signedHash = Transaction.from(raw).hash;
      if (!signedHash) throw new Error('Signierte Transaktion hat keinen Hash.');
      options.onSigned({
        hash: signedHash,
        raw,
        nonce,
        maxFeePerGas: cap.toString(),
        maxPriorityFeePerGas: tip.toString(),
      });
      try {
        await this.provider.broadcastTransaction(raw);
      } catch (error) {
        if (!isAlreadyKnown(error)) {
          if (isDefiniteRejection(error)) {
            options.onBroadcastFailed();
            throw gasShortOf(error, this.chainId, balance) ?? error;
          }
          // No clear answer (timeout, connection lost, gateway error): the transaction may have reached the node.
          // It stays recorded; the next round looks for its receipt and nonce and sends it again if it is unknown.
          this.log(
            `${options.label}: keine klare Antwort beim Senden (${describeError(error)}), ich prüfe ${this.txLink(signedHash)} beim nächsten Durchlauf.`,
          );
          throw new PendingError(signedHash);
        }
      }
      return signedHash;
    });
    this.log(`${options.label}: gesendet ${this.txLink(hash)}`);
    // not mined in time: the caller looks after it (checkPending, speedUp)
    const receipt = await this.waitForReceipt(hash, await this.speedUpAfterMs());
    if (!receipt) throw new PendingError(hash);
    this.sendLock.settled(receipt.blockNumber, nonce, receipt.hash);
    if (receipt.status !== 1) throw new RevertedError(hash, this.txLink(hash), receipt);
    return receipt;
  }

  /** Highest block with a mined transaction of this wallet (0: none yet). */
  get minBlock(): number {
    return this.sendLock.minBlock;
  }

  /**
   * Block tag for reads that must show the wallet's own last transaction (balances, owner of a position): its
   * block while it is recent, so a node that lags behind cannot answer with the state before it (it fails instead
   * and the read is tried again). Long after, the latest state.
   */
  /**
   * Gas estimate that sees the wallet's last transaction. A node behind it (the approval not there yet) makes the
   * estimate fail. Then it is asked again at the block of that transaction: works there → the node lagged and the
   * step is tried again shortly (LaggingNodeError, no failure); fails there too → a real revert.
   */
  private async estimateAfterLastTx(tx: TransactionRequest, baseFee: bigint, tip: bigint, balance: bigint): Promise<bigint> {
    try {
      return await this.provider.estimateGas(tx);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      await this.lagOrThrow(error, () => this.provider.send('eth_estimateGas', [this.provider.getRpcTransaction(tx), toQuantity(this.sendLock.readTag as number)]));
      return await this.estimateWithLittleGas(tx, baseFee, tip, balance, error);
    }
  }

  /**
   * The estimate failed. Nodes estimate with at most the gas the balance pays at the request's fee cap: with little
   * of the gas coin the estimate then fails for lack of funds, or the transaction runs out of gas inside a contract
   * and reverts there (Aero's gauge guard "GL"). Asked once more without fees, which no balance limits: fails as well
   * → the transaction itself would fail (the first error); works → the estimate, if the balance pays it at the lowest
   * fee cap the app sends with, else a GasShortError with what it needs.
   */
  private async estimateWithLittleGas(tx: TransactionRequest, baseFee: bigint, tip: bigint, balance: bigint, first: unknown): Promise<bigint> {
    const { maxFeePerGas: _cap, maxPriorityFeePerGas: _tip, ...free } = tx;
    let estimate: bigint;
    try {
      estimate = await this.provider.estimateGas(free);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      throw first;
    }
    const value = tx.value === undefined || tx.value === null ? 0n : BigInt(tx.value);
    const needs = ((estimate * 13n) / 10n + 20_000n) * minFeeCap(baseFee, tip) + value;
    if (balance < needs) throw new GasShortError(this.chainId, balance, needs);
    return estimate;
  }

  /**
   * After a failed read or simulation at the newest block: if it works at the block of the wallet's last
   * transaction (shortly after it), the answer came from a node behind that block and LaggingNodeError is thrown
   * (the step is tried again shortly). Otherwise returns and the caller throws its error.
   */
  async lagOrThrow(error: unknown, atLastTx: () => Promise<unknown>): Promise<void> {
    if (this.sendLock.readTag === 'latest' || isNoAnswer(error)) return;
    try {
      await atLastTx();
    } catch (second) {
      if (isNoAnswer(second)) throw second;
      return;
    }
    throw new LaggingNodeError(`Die Node kennt den Stand nach Block ${this.sendLock.readTag} noch nicht.`);
  }

  get readTag(): number | 'latest' {
    return this.sendLock.readTag;
  }

  /** Waits until the RPC knows the block of the wallet's last mined transaction (false: not within the time). */
  caughtUp(timeoutMs = 20_000): Promise<boolean> {
    return waitForBlock(this.provider, this.sendLock.minBlock, timeoutMs, Math.min(this.pollMs, 1000));
  }

  /** Polls for the receipt (plain requests only, no block subscriptions that keep timers running). */
  waitForReceipt(hash: string, timeoutMs: number): Promise<TransactionReceipt | null> {
    return this.waitForAnyReceipt([hash], timeoutMs);
  }

  /** Polls for the receipt of any of these transactions (versions of one with the same nonce). */
  async waitForAnyReceipt(hashes: string[], timeoutMs: number): Promise<TransactionReceipt | null> {
    const end = Date.now() + timeoutMs;
    for (let polls = 0; ; polls++) {
      const receipts = await Promise.all(hashes.map((hash) => this.provider.getTransactionReceipt(hash)));
      const receipt = receipts.find((each) => each !== null);
      if (receipt) return receipt;
      const left = end - Date.now();
      if (left <= 0) return null;
      await sleep(Math.min(receiptPause(polls, this.pollMs), left));
    }
  }

  /**
   * Finds out what happened to a transaction that was signed before a restart or timeout, or that waits for its
   * block: mined (any of its versions), still waiting (sent again, then waited for at most `waitMs`), in a block
   * without a receipt yet, or replaced by another transaction with its nonce.
   */
  async checkPending(tx: OpenTx, waitMs = 60_000): Promise<PendingStatus> {
    const wallet = this.requireWallet();
    const hashes = [tx.hash, ...(tx.replaced ?? []).filter((hash) => hash !== tx.hash)];
    const mined = (receipt: TransactionReceipt): PendingStatus => {
      this.sendLock.settled(receipt.blockNumber, tx.nonce, receipt.hash);
      return { status: receipt.status === 1 ? 'success' : 'reverted', receipt };
    };
    let receipt = await this.waitForAnyReceipt(hashes, 0);
    if (receipt) return mined(receipt);
    const latestNonce = await this.provider.getTransactionCount(wallet.address, 'latest');
    if (latestNonce > tx.nonce) {
      // The nonce is used. Either by this transaction (receipt not indexed yet) or by another one.
      receipt = await this.waitForAnyReceipt(hashes, 15_000);
      if (receipt) return mined(receipt);
      for (const hash of hashes) {
        const known = await this.provider.getTransaction(hash);
        if (known?.blockNumber != null) return { status: 'unconfirmed' };
      }
      return { status: 'dropped' };
    }
    try {
      await this.provider.broadcastTransaction(tx.raw);
    } catch {
      // already known to the node, or not accepted; both are fine here
    }
    receipt = await this.waitForAnyReceipt(hashes, waitMs);
    if (receipt) return mined(receipt);
    // a nonce below this one is not mined either: an earlier transaction of the wallet holds this one back
    return latestNonce < tx.nonce ? { status: 'pending', waitsFor: latestNonce } : { status: 'pending' };
  }

  /**
   * Signs the transaction again with higher fees (same nonce, same content) and sends it. `onSigned` gets the new
   * version before it goes out, so it can be stored first: whichever version is mined, it is known.
   */
  async speedUp(tx: OpenTx, onSigned: (next: SignedTx) => void): Promise<SpeedUpResult> {
    const wallet = this.requireWallet();
    return this.sendLock.run(async () => {
      const old = Transaction.from(tx.raw);
      const { tip, maxFee } = fasterFees(
        { tip: BigInt(tx.maxPriorityFeePerGas), maxFee: BigInt(tx.maxFeePerGas) },
        { baseFee: await this.baseFee(), tip: await this.suggestedPriorityFee() },
      );
      const raw = await wallet.signTransaction({
        type: 2,
        chainId: this.chainId,
        nonce: tx.nonce,
        to: old.to ?? undefined,
        value: old.value,
        data: old.data,
        gasLimit: old.gasLimit,
        accessList: old.accessList ?? undefined,
        maxPriorityFeePerGas: tip,
        maxFeePerGas: maxFee,
      });
      const hash = Transaction.from(raw).hash;
      if (!hash) throw new Error('Signierte Transaktion hat keinen Hash.');
      const next: SignedTx = { hash, raw, nonce: tx.nonce, maxFeePerGas: maxFee.toString(), maxPriorityFeePerGas: tip.toString() };
      onSigned(next);
      try {
        await this.provider.broadcastTransaction(raw);
      } catch (error) {
        // a clear no (fee still too low, not enough for gas, an older version mined meanwhile): the older versions
        // stay; no clear answer: it may have arrived like any other version
        if (!isAlreadyKnown(error) && isDefiniteRejection(error)) return { status: 'refused', message: describeError(error) };
      }
      return { status: 'sent', tx: next };
    });
  }

  /**
   * Replaces a stuck transaction with an empty one to the own address (same nonce, higher fees). Without its fees
   * (a transaction of the wallet the bot did not send itself) the cancel pays well above the current fees.
   */
  async cancel(tx: { nonce: number; maxFeePerGas: string; maxPriorityFeePerGas: string }): Promise<string> {
    const wallet = this.requireWallet();
    return this.sendLock.run(async () => {
      const baseFee = await this.baseFee();
      const suggested = await this.suggestedPriorityFee();
      const oldTip = BigInt(tx.maxPriorityFeePerGas);
      const oldMax = BigInt(tx.maxFeePerGas);
      const tip = max(max((oldTip * 15n) / 10n + 1n, suggested * 2n), parseUnits('0.001', 'gwei'));
      const maxFee = max(max((oldMax * 15n) / 10n + 1n, baseFee * 3n + tip), tip);
      // (Arbitrum, Robinhood Chain and Mantle count more than 21,000 for an empty transaction)
      const plain = await this.provider.estimateGas({ from: wallet.address, to: wallet.address, value: 0n }).catch(() => 21_000n);
      const raw = await wallet.signTransaction({
        to: wallet.address,
        value: 0n,
        from: wallet.address,
        chainId: this.chainId,
        type: 2,
        nonce: tx.nonce,
        gasLimit: plain <= 21_000n ? 21_000n : (plain * 13n) / 10n,
        maxPriorityFeePerGas: tip,
        maxFeePerGas: maxFee,
      });
      const response = await this.provider.broadcastTransaction(raw);
      return response.hash;
    });
  }

  requireWallet(): Wallet {
    if (!this.wallet) throw new Error('Für Transaktionen wird PRIVATE_KEY benötigt.');
    return this.wallet;
  }
}

/** Link to the transaction in the chain's block explorer (the bare hash on chains without one). */
export function txLink(chainId: bigint | string, hash: string): string {
  const chain = chainInfo(chainId);
  return chain ? `${chain.explorer}/tx/${hash}` : hash;
}

function topicToAddress(topic: string): string {
  return getAddress(`0x${topic.slice(26)}`);
}

/**
 * Change of `account`'s native coin through a transaction, without its gas: the balance at the transaction's block
 * minus the balance at the block before, plus the fee (on Robinhood Chain the fee is gas used × gas price, checked
 * 19.12.2026). Undefined where that is not certain: another transaction of the account in the same block, or a node
 * without balances of older blocks. No answer from the network is thrown.
 */
export async function nativeBalanceChange(
  provider: { getBalance(address: string, blockTag?: number): Promise<bigint>; getBlock(block: number, prefetch?: boolean): Promise<{ prefetchedTransactions: readonly { from: string; hash: string }[] } | null> },
  account: string,
  receipt: Pick<TransactionReceipt, 'blockNumber' | 'hash' | 'fee'>,
): Promise<bigint | undefined> {
  try {
    const [before, after, block] = await Promise.all([
      provider.getBalance(account, receipt.blockNumber - 1),
      provider.getBalance(account, receipt.blockNumber),
      provider.getBlock(receipt.blockNumber, true),
    ]);
    const mine = (block?.prefetchedTransactions ?? []).filter((tx) => getAddress(tx.from) === getAddress(account));
    if (!block || mine.length !== 1 || mine[0]!.hash !== receipt.hash) return undefined;
    return after - before + receipt.fee;
  } catch (error) {
    if (isNoAnswer(error)) throw error;
    return undefined;
  }
}

/** Net change of `token` for `account` in this transaction (ERC-20 Transfer events). */
export function netTokenFlow(
  receipt: TransactionReceipt,
  token: string,
  account: string,
  onlyFrom?: string,
): bigint {
  let net = 0n;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== token.toLowerCase()) continue;
    if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 3) continue;
    const from = topicToAddress(log.topics[1]!);
    const to = topicToAddress(log.topics[2]!);
    const value = log.data === '0x' ? 0n : BigInt(log.data);
    if (onlyFrom && from !== getAddress(onlyFrom)) continue;
    if (to === account) net += value;
    if (from === account) net -= value;
  }
  return net;
}

/** ERC-20 tokens `account` received in this transaction from anyone but `notFrom` (rewards of a gauge). */
export function incomingTransfers(receipt: TransactionReceipt, account: string, notFrom: string[]): Map<string, bigint> {
  const excluded = new Set(notFrom.map((address) => getAddress(address)));
  const result = new Map<string, bigint>();
  for (const log of receipt.logs) {
    if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 3) continue;
    const from = topicToAddress(log.topics[1]!);
    if (topicToAddress(log.topics[2]!) !== account || excluded.has(from)) continue;
    const token = getAddress(log.address);
    result.set(token, (result.get(token) ?? 0n) + (log.data === '0x' ? 0n : BigInt(log.data)));
  }
  return result;
}

/** Token ID of the position NFT minted to `account` in this transaction. */
export function mintedTokenId(receipt: TransactionReceipt, positionManager: string, account: string): bigint | undefined {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== positionManager.toLowerCase()) continue;
    if (log.topics[0] !== TRANSFER_TOPIC || log.topics.length !== 4) continue;
    if (topicToAddress(log.topics[1]!) !== ZeroAddress) continue;
    if (topicToAddress(log.topics[2]!) !== account) continue;
    return BigInt(log.topics[3]!);
  }
  return undefined;
}

/** Custom errors of tokens, routers, Permit2 and position managers the app meets, by selector: what they mean. */
const SLIPPAGE_TEXT = 'Der Kurs hat sich zwischen Angebot und Ausführung weiter bewegt, als die Slippage erlaubt.';
const SHORT_TEXT =
  'Laut der Node fehlt die Freigabe oder das Guthaben für diesen Schritt (oft kennt eine Node deine Transaktion von eben noch nicht: gleich noch einmal versuchen).';
const KNOWN_ERRORS: Record<string, string> = {
  '0xfb8f41b2': SHORT_TEXT, // ERC20InsufficientAllowance
  '0xf96fb071': SHORT_TEXT, // Permit2 InsufficientAllowance
  '0xe450d38c': 'Zu wenig Guthaben für diesen Schritt.', // ERC20InsufficientBalance
  '0xf4d678b8': 'Zu wenig Guthaben für diesen Schritt.', // InsufficientBalance
  '0xd81b2f2e': 'Die Freigabe über Permit2 ist abgelaufen.', // AllowanceExpired
  '0x756688fe': 'Die Signatur für Permit2 passt nicht mehr (schon benutzt).', // InvalidNonce
  '0xcd21db4f': 'Die Signatur für Permit2 ist abgelaufen.', // SignatureExpired
  '0x815e1d64': 'Die Signatur für Permit2 wurde nicht angenommen.', // InvalidSigner
  '0x39d35496': SLIPPAGE_TEXT, // V3TooLittleReceived
  '0x739dbe52': SLIPPAGE_TEXT, // V3TooMuchRequested
  '0x8b063d73': SLIPPAGE_TEXT, // V4TooLittleReceived
  '0x12bacdd3': SLIPPAGE_TEXT, // V4TooMuchRequested
  '0x31e30ad0': SLIPPAGE_TEXT, // MaximumAmountExceeded (V4 position manager)
  '0x12816f22': SLIPPAGE_TEXT, // MinimumAmountInsufficient
  '0xc9f52c71': SLIPPAGE_TEXT, // TooLittleReceived
  '0x5bf6f916': 'Die Frist der Transaktion ist abgelaufen.', // TransactionDeadlinePassed
  '0xbfb22adf': 'Die Frist der Transaktion ist abgelaufen.', // DeadlinePassed
  '0x486aa307': 'Den Pool gibt es nicht (nicht angelegt).', // PoolNotInitialized
  '0x2c4029e9': 'Ein Schritt im Router ist gescheitert.', // ExecutionFailed (UniversalRouter)
  '0x90bfb865': 'Der Hook des Pools oder ein Token hat abgelehnt.', // WrappedError (Uniswap V4)
};
/** Revert texts (require messages) of the same kinds. */
const KNOWN_REASONS: [RegExp, string][] = [
  [/^(?:STF|TF|ST)$|insufficient allowance|transfer amount exceeds allowance|allowance/i, SHORT_TEXT],
  [/exceeds balance|insufficient balance/i, 'Zu wenig Guthaben für diesen Schritt.'],
  [/price slippage check|too little received|too much requested|slippage/i, SLIPPAGE_TEXT],
  [/transaction too old|deadline|expired/i, 'Die Frist der Transaktion ist abgelaufen.'],
];

/** What a revert means, in words, if the app knows its error or message; else undefined. */
export function revertMeaning(error: unknown): string | undefined {
  const e = error as { data?: unknown; reason?: unknown; info?: { error?: { data?: unknown; message?: unknown } }; error?: { data?: unknown; message?: unknown } } | null;
  if (!e || typeof e !== 'object') return undefined;
  for (const data of [e.data, e.info?.error?.data, e.error?.data]) {
    if (typeof data === 'string' && data.length >= 10) {
      const known = KNOWN_ERRORS[data.slice(0, 10).toLowerCase()];
      if (known) return known;
    }
  }
  // the revert string: decoded by ethers (reason), or in the node's message after "execution reverted:"
  const reasons = [e.reason, e.info?.error?.message, e.error?.message].flatMap((text) => {
    if (typeof text !== 'string') return [];
    if (text === e.reason) return [text.trim()];
    const match = /^execution reverted:\s*(.+)$/i.exec(text.trim());
    return match ? [match[1]!.trim()] : [];
  });
  for (const reason of reasons) for (const [pattern, meaning] of KNOWN_REASONS) if (pattern.test(reason)) return meaning;
  return undefined;
}

export function describeError(error: unknown): string {
  if (error instanceof Error) {
    const e = error as Error & {
      shortMessage?: string;
      reason?: string | null;
      info?: { error?: { message?: string } };
      error?: { message?: unknown };
    };
    const parts = [e.shortMessage ?? e.message];
    if (e.reason && !parts[0]!.includes(e.reason)) parts.push(`Grund: ${e.reason}`);
    // the node's own words: in info.error for calls, in error for other requests (ethers' "could not coalesce
    // error" says nothing without them, e.g. "exceeds block gas limit" of a sent transaction)
    const inner = e.info?.error?.message ?? (typeof e.error?.message === 'string' ? e.error.message : undefined);
    if (inner && !parts.some((part) => part.includes(inner))) parts.push(inner);
    const meaning = revertMeaning(error);
    if (meaning) parts.push(meaning);
    return parts.join(' – ');
  }
  return String(error);
}

/** The transaction needs more gas than one block of the chain holds: no node takes it (HyperEVM: 3 million). */
export class BlockGasError extends Error {
  /** Gas of the chain's big blocks, if it has bigger ones the wallet could move to (HyperEVM): 30 million. */
  readonly bigBlockLimit?: bigint;

  constructor(
    readonly needed: bigint,
    readonly limit: bigint,
    chainName: string,
    /** The chain has bigger blocks the wallet could move to (HyperEVM). */
    bigBlocks?: number,
  ) {
    super(
      `Die Transaktion braucht ${Number(needed).toLocaleString('de-DE')} Gas, ein Block von ${chainName} fasst höchstens ` +
        `${Number(limit).toLocaleString('de-DE')}.` +
        (bigBlocks && BigInt(bigBlocks) > limit
          ? ` Große Blöcke (${Number(bigBlocks).toLocaleString('de-DE')} Gas) gibt es mit „Große Blöcke einschalten“ in der ` +
            'Wallet unter HyperCore (dafür muss HYPE auf HyperCore liegen).'
          : ''),
    );
    this.name = 'BlockGasError';
    if (bigBlocks && BigInt(bigBlocks) > limit) this.bigBlockLimit = BigInt(bigBlocks);
  }

  /** True if the transaction fits a big block of the chain. */
  get fitsBigBlock(): boolean {
    return this.bigBlockLimit !== undefined && this.needed <= this.bigBlockLimit;
  }
}

/** Moves the wallet to a chain's big blocks for a transaction that does not fit a small one (HyperEVM). */
export interface BigBlockSwitch {
  /** Puts the wallet on the big blocks; false if that is not possible (the reason is logged). */
  enable(needed: bigint, provider: JsonRpcApiProvider): Promise<boolean>;
  /** Back to the small blocks if `enable` moved the wallet there, once none of its transactions is pending. */
  release(provider?: JsonRpcApiProvider): Promise<void>;
}

/**
 * Gas limit of a transaction: the estimate with headroom (`padded`), but at most what one block of the chain holds,
 * since nodes refuse more ("exceeds block gas limit"); with `bigBlocks` (the sender moved to the chain's big blocks)
 * what a big block holds. An estimate above that cannot be sent at all: BlockGasError.
 */
export function fitGasLimit(chainId: bigint | string, estimate: bigint, padded: bigint, bigBlocks = false): bigint {
  const info = chainInfo(chainId);
  const cap = bigBlocks ? (info?.bigBlockGasLimit ?? info?.txGasLimit) : info?.txGasLimit;
  if (cap === undefined) return padded;
  const limit = BigInt(cap);
  if (estimate > limit) throw new BlockGasError(estimate, limit, chainLabel(chainId), bigBlocks ? undefined : info?.bigBlockGasLimit);
  return padded < limit ? padded : limit;
}

/** How long the answer of eth_usingBigBlocks counts (the switch is rare; after it the app forgets the answer). */
const BIG_BLOCKS_TTL_MS = 2 * 60_000;
const bigBlockAnswers = new Map<string, { at: number; on: boolean }>();

/**
 * True if `address` moved to the big blocks of a chain that has them (HyperEVM: HyperCore's evmUserModify); the
 * nodes then take transactions up to the big block's gas. False on other chains; an RPC that cannot tell counts as
 * the last answer (at first: small blocks).
 */
export async function usesBigBlocks(provider: { send(method: string, params: unknown[]): Promise<unknown> }, chainId: bigint | string, address: string): Promise<boolean> {
  if (chainInfo(chainId)?.bigBlockGasLimit === undefined) return false;
  const key = `${chainId}:${address.toLowerCase()}`;
  const known = bigBlockAnswers.get(key);
  if (known && Date.now() - known.at < BIG_BLOCKS_TTL_MS) return known.on;
  try {
    const on = (await provider.send('eth_usingBigBlocks', [address])) === true;
    bigBlockAnswers.set(key, { at: Date.now(), on });
    return on;
  } catch {
    return known?.on ?? false;
  }
}

/** The wallet switched between small and big blocks: ask the chain again at the next transaction. */
export function forgetBigBlocks(chainId: bigint | string, address: string): void {
  bigBlockAnswers.delete(`${chainId}:${address.toLowerCase()}`);
}

/**
 * True if the node itself refused the transaction, so it is neither in the mempool nor in a block and may be
 * signed again with a new nonce. Without such an answer it may have arrived, and sending it again could run a
 * step twice.
 */
export function isDefiniteRejection(error: unknown): boolean {
  if (isError(error, 'INSUFFICIENT_FUNDS') || isError(error, 'NONCE_EXPIRED') || isError(error, 'REPLACEMENT_UNDERPRICED')) {
    return true;
  }
  // any other error object in the JSON-RPC answer: ethers reports it as UNKNOWN_ERROR with the node's message
  if (!isError(error, 'UNKNOWN_ERROR')) return false;
  const message = (error as { error?: { message?: unknown } }).error?.message;
  if (typeof message !== 'string') return false;
  if (/time ?out|timed out|upstream|gateway|unavailable|temporar|try again|rate|too many|busy|overload|internal|invalid block (?:height|number)/i.test(message)) {
    return false;
  }
  return /fee|underpriced|gas|intrinsic|invalid|exceeds|nonce|insufficient|tip|chain ?id|signature|sender|too large|oversized|not supported/i.test(
    message,
  );
}

/** What nodes and gateways say when they have trouble themselves (overloaded, rate limit, not synced). */
const NODE_TROUBLE =
  /time ?out|timed out|upstream|gateway|unavailable|temporar|try again|rate|too many|limit exceeded|busy|overload|capacity|internal|header not found|block not found|unknown block|block .{0,40}not (?:found|available)|invalid block (?:height|number)|missing trie node|syncing|not synced|connection/i;

/**
 * What a node or the gateway in front of it says about itself, whatever was asked: nothing behind it, too many requests,
 * a key it wants. Another node may answer. (Refusals of a request, such as a range of blocks or an archive, are not here.)
 */
export const NODE_OWN_TROUBLE =
  /no backend|not healthy|unhealthy|\brate[- ]?limit|request rate|request limit|over rate|too many requests|compute units|\bquota\b|usage limit|daily (?:request|limit)|capacity exceeded|service unavailable|temporarily unavailable|overloaded|server (?:is )?busy|bad gateway|suitable provider|must (?:be authenticated|authenticate)|\bunauthori[sz]ed\b|invalid (?:api key|project id)|api key (?:is )?(?:missing|required|invalid|disabled|expired)|access denied|not synced|(?:node|still) (?:is )?syncing/i;

/**
 * The network gave no usable answer: no connection, timeout, HTTP error, rate limit, a broken reply or a node in
 * trouble. Asking again later can work and costs no gas. A revert, a refused transaction or any other answer of
 * the node (e.g. "gas required exceeds allowance" for a wallet without ETH) is not such a case.
 */
export function isNoAnswer(error: unknown): boolean {
  if (error instanceof LaggingNodeError) return true;
  if (isError(error, 'NETWORK_ERROR') || isError(error, 'TIMEOUT') || isError(error, 'SERVER_ERROR')) return true;
  if (isError(error, 'BAD_DATA')) return !isDefinite(error);
  if (isError(error, 'CALL_EXCEPTION') || isError(error, 'UNKNOWN_ERROR')) {
    if (isDefinite(error) || isDefiniteRejection(error)) return false;
    // the node's message: in info.error for calls (CALL_EXCEPTION), in error for other requests (UNKNOWN_ERROR)
    const e = error as { info?: { error?: { message?: unknown } }; error?: { message?: unknown } };
    const message = e.info?.error?.message ?? e.error?.message;
    return typeof message === 'string' && (NODE_TROUBLE.test(message) || NODE_OWN_TROUBLE.test(message));
  }
  // connection errors of Node.js on the command line: ECONNREFUSED, ENOTFOUND, ECONNRESET, EAI_AGAIN, ...
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^E[A-Z_]+$/.test(code);
}

/** The base fee of the newest block. */
export async function latestBaseFee(provider: Pick<JsonRpcApiProvider, 'getBlock' | 'send'>): Promise<bigint> {
  try {
    return (await provider.getBlock('latest'))?.baseFeePerGas ?? 0n;
  } catch (error) {
    // a node without the block it has just named ("invalid block height" on HyperEVM): the gas price instead (the
    // base fee plus a tip at most, so the fee cap only comes out a little higher)
    if (!isNoAnswer(error)) throw error;
    return BigInt(await provider.send('eth_gasPrice', []));
  }
}

/** How long a signed transaction nobody answered to is asked for and offered again before its outcome counts as open. */
const BROADCAST_MS = 45_000;

/** Does the node know the transaction (waiting or in a block)? Undefined: no answer. */
async function knowsTx(provider: Sender, hash: string): Promise<boolean | undefined> {
  try {
    return Boolean(await provider.send('eth_getTransactionByHash', [hash]));
  } catch {
    return undefined;
  }
}

interface Sender {
  send(method: string, params: unknown[]): Promise<unknown>;
}

/**
 * Sends a signed transaction. A clear refusal is thrown: nothing went out. No answer (the connection broke, a gateway's
 * timeout) is no refusal: the node may have taken it, and signing a new one could pay twice. So the chain is asked for
 * it and the very same transaction offered again (it can be mined only once) until somebody answers. False: nobody did
 * in time, it may be on its way or not. `unclear` is told as soon as the first answer is missing.
 */
export async function broadcast(provider: Sender, raw: string, unclear?: () => void, forMs = BROADCAST_MS): Promise<boolean> {
  const hash = Transaction.from(raw).hash!;
  const end = Date.now() + forMs;
  for (let tries = 0; ; tries++) {
    let refusal: unknown;
    try {
      await provider.send('eth_sendRawTransaction', [raw]);
      return true;
    } catch (error) {
      if (isAlreadyKnown(error)) return true;
      if (tries === 0 && isDefiniteRejection(error)) throw error;
      // its number is used up after a try without an answer: that try most likely went through
      if (tries > 0 && (isError(error, 'NONCE_EXPIRED') || /nonce too low/i.test(describeError(error)))) return true;
      if (!isNoAnswer(error)) refusal = error;
    }
    const known = await knowsTx(provider, hash);
    if (known) return true;
    // refused, in whatever words, and the chain does not have it
    if (refusal !== undefined && known === false) throw refusal;
    if (tries === 0) unclear?.();
    if (Date.now() >= end) return false;
    await sleep(3000);
  }
}

function formatGwei(wei: bigint): string {
  const gwei = Number(wei) / 1e9;
  return gwei.toLocaleString('de-DE', { maximumSignificantDigits: 4 });
}

function isAlreadyKnown(error: unknown): boolean {
  const message = describeError(error).toLowerCase();
  return message.includes('already known') || message.includes('known transaction');
}

function max(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}
