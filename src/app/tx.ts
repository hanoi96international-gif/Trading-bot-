// Signs one transaction of the app's wallet, sends it and waits until it is mined. Used by the trades (swap, new
// position), the bridge and the aggregator swaps. The caller holds the chain's send lock (engine.sendLock), so the
// nonce cannot clash with the bot or a transfer.
import { Contract, Transaction, type Provider, type TransactionReceipt } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { ERC20_ABI } from '../abis.ts';
import {
  BlockGasError,
  GasShortError,
  broadcast,
  fitFeeCap,
  gasShortOf,
  minFeeCap,
  SPEED_UP_BIG_BLOCKS_MS,
  SPEED_UP_MS,
  fasterFees,
  fitGasLimit,
  isNoAnswer,
  nextNonce,
  receiptPause,
  usesBigBlocks,
  waitForBlock,
} from '../chain.ts';
import { sleep } from '../timers.ts';
import type { PostRpcProvider } from './platform.ts';
import { shortError, silence } from './chain-error.ts';
import type { WalletHome } from './wallet-home.ts';

const erc20 = lazyInterface(ERC20_ABI);

/**
 * The approve calls (calldata to the token) that let `spender` take `amount` of the token: none if it may already,
 * else one for the amount. A token like USDT on Ethereum refuses a new allowance while the old one is not 0: then the
 * allowance is set to 0 first. No answer from the network is no refusal (thrown, asked again later).
 */
export async function approveCalls(provider: Provider, owner: string, token: string, spender: string, amount: bigint): Promise<string[]> {
  if (amount === 0n) return [];
  const current = (await new Contract(token, ERC20_ABI, provider).allowance(owner, spender)) as bigint;
  if (current >= amount) return [];
  const approve = (value: bigint) => erc20.encodeFunctionData('approve', [spender, value]);
  if (current > 0n) {
    try {
      await provider.estimateGas({ from: owner, to: token, data: approve(amount) });
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      return [approve(0n), approve(amount)];
    }
  }
  return [approve(amount)];
}

/** The one of these versions of a transaction that got into a block; undefined: none yet. No answer is thrown. */
export async function minedOf(provider: Pick<Provider, 'getTransactionReceipt'>, hashes: readonly string[]): Promise<TransactionReceipt | undefined> {
  const looks = await Promise.allSettled(hashes.map((hash) => provider.getTransactionReceipt(hash)));
  for (const look of looks) if (look.status === 'fulfilled' && look.value) return look.value;
  for (const look of looks) if (look.status === 'rejected') throw look.reason;
  return undefined;
}

/** True if no transaction of the account with this number is in a block or waits for one: it never went out. */
export async function neverOut(provider: Pick<Provider, 'getTransactionCount'>, account: string, nonce: number): Promise<boolean> {
  const counts = await Promise.all((['latest', 'pending'] as const).map((tag) => provider.getTransactionCount(account, tag)));
  return counts.every((count) => count <= nonce);
}

export interface TxRequest {
  to: string;
  data: string;
  value?: bigint;
}

/** Reading what a confirmed transaction brought: this often, with this pause. */
const READ_TRIES = 3;
const READ_PAUSE_MS = 2000;

/**
 * Reads something right after a transaction that is through. A node that is silent now must not make it look like a
 * failure (somebody, or a bot, would do it again): asked a few times, then `otherwise` stands in.
 */
export async function afterwards<T>(read: () => Promise<T>, otherwise: () => T): Promise<T> {
  for (let tries = 0; tries < READ_TRIES; tries++) {
    if (tries) await sleep(READ_PAUSE_MS);
    try {
      return await read();
    } catch {
      // asked again
    }
  }
  return otherwise();
}

/** What becomes of a transaction, told while it happens. Each version of it (sent again with higher fees) by itself. */
export interface TxWatch {
  /** It is signed and goes out next: whoever keeps its hash now can tell for certain later whether it went through. */
  signed?(hash: string, nonce: number): void;
  /** It is on its way (or may be: nobody answered). */
  sent?(hash: string): void;
  /** The chain refused it: it never was on its way. */
  refused?(hash: string): void;
}

/** A transaction that waits for its block is sent again with higher fees at most this often. */
const MAX_SPEED_UPS = 4;

/**
 * Throws `fail(message)` when the transaction would revert, cannot be sent, failed or was not mined in time. One that
 * waits for its block longer than usual goes out again with higher fees (same nonce and content). `refused`: the chain
 * said no to what the transaction does (before it went out, or in its block), so nothing of it happened.
 */
export async function sendAndWait(
  wallet: WalletHome,
  chainId: string,
  tx: TxRequest,
  fail: (message: string, refused?: boolean) => Error,
  timeoutMs = 10 * 60_000,
  /** Tests: wait this long (ms) for a block before the transaction goes out again with higher fees. */
  speedUpAfterMs?: number,
  watch: TxWatch = {},
): Promise<TransactionReceipt> {
  const engine = wallet.requireEngine();
  const provider: PostRpcProvider = wallet.provider(chainId);
  const lock = engine.sendLock(chainId);
  const value = tx.value ?? 0n;
  // the step before (an approval, a swap) must be visible to the estimate, or it fails on a node that lags behind
  await waitForBlock(provider, lock.minBlock);
  let gasLimit: bigint;
  try {
    const estimate = BigInt(
      await provider.send('eth_estimateGas', [{ from: engine.address, to: tx.to, data: tx.data, value: `0x${value.toString(16)}` }]),
    );
    gasLimit = fitGasLimit(chainId, estimate, (estimate * 13n) / 10n + 20_000n, await usesBigBlocks(provider, chainId, engine.address));
  } catch (error) {
    if (error instanceof BlockGasError) throw fail(error.message, true);
    // (nobody said it would fail: the chain just did not answer, and a bot waits for it instead of counting a fault)
    if (isNoAnswer(error)) {
      const silent = fail(`Die Chain antwortet gerade nicht, nichts gesendet: ${shortError(error)}`);
      silent.cause = silence(error).cause;
      throw silent;
    }
    throw fail(`Die Transaktion würde fehlschlagen: ${shortError(error)}`, true);
  }
  let [fees, nonce, balance] = await Promise.all([
    wallet.fees(provider),
    nextNonce(provider, engine.address, lock),
    provider.getBalance(engine.address, lock.readTag),
  ]);
  // little of the gas coin left: the fee cap down to what the balance covers (paid is the base fee plus the tip)
  const baseFee = (fees.maxFee - fees.tip) / 2n;
  const cap = fitFeeCap(balance, gasLimit, value, baseFee, fees.tip, fees.maxFee);
  if (cap === undefined) throw fail(new GasShortError(chainId, balance, gasLimit * minFeeCap(baseFee, fees.tip) + value).message);
  fees = { tip: fees.tip, maxFee: cap };
  const sign = (tip: bigint, maxFee: bigint) =>
    engine.signerOn(provider).signTransaction({
      type: 2,
      chainId: BigInt(chainId),
      nonce,
      to: tx.to,
      value,
      data: tx.data,
      gasLimit,
      maxFeePerGas: maxFee,
      maxPriorityFeePerGas: tip,
    });
  const raw = await sign(fees.tip, fees.maxFee);
  const hash = Transaction.from(raw).hash!;
  let told = false;
  const tell = () => {
    if (!told) watch.sent?.(hash);
    told = true;
  };
  watch.signed?.(hash, nonce);
  try {
    // (without an answer it may be on its way: told at once, and waited for like any other)
    await broadcast(provider, raw, tell);
  } catch (error) {
    watch.refused?.(hash);
    const short = gasShortOf(error, chainId, balance);
    if (short) throw fail(short.message);
    throw fail(`Senden fehlgeschlagen: ${shortError(error)}`);
  }
  tell();
  // every version of it (same nonce and content): whichever is mined
  const hashes = [hash];
  const speedUpMs = speedUpAfterMs ?? ((await usesBigBlocks(provider, chainId, engine.address)) ? SPEED_UP_BIG_BLOCKS_MS : SPEED_UP_MS);
  let lastSent = Date.now();
  const end = lastSent + timeoutMs;
  for (let polls = 0; Date.now() < end; polls++) {
    const receipts = await Promise.all(hashes.map((each) => provider.getTransactionReceipt(each).catch(() => null)));
    const receipt = receipts.find((each) => each !== null);
    if (receipt) {
      lock.settled(receipt.blockNumber, nonce, receipt.hash);
      if (receipt.status !== 1) throw fail(`Transaktion fehlgeschlagen: ${receipt.hash}`, true);
      return receipt;
    }
    if (hashes.length <= MAX_SPEED_UPS && Date.now() - lastSent >= speedUpMs) {
      lastSent = Date.now();
      try {
        const now = await wallet.fees(provider);
        const next = fasterFees({ tip: fees.tip, maxFee: fees.maxFee }, { baseFee: now.maxFee - now.tip, tip: now.tip });
        const faster = await sign(next.tip, next.maxFee);
        const again = Transaction.from(faster).hash!;
        hashes.push(again);
        watch.signed?.(again, nonce);
        watch.sent?.(again);
        await provider.send('eth_sendRawTransaction', [faster]);
        fees = next;
      } catch {
        // refused (fee still too low, an older version mined meanwhile) or no answer: the versions sent go on
      }
    }
    await sleep(receiptPause(polls, 1500));
  }
  throw fail(`Keine Bestätigung nach ${Math.round(timeoutMs / 60_000)} Minuten: ${hash}`);
}
