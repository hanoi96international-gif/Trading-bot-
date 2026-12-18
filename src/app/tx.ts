// Signs one transaction of the app's wallet, sends it and waits until it is mined. Used by the trades (swap, new
// position), the bridge and the aggregator swaps. The caller holds the chain's send lock (engine.sendLock), so the
// nonce cannot clash with the bot or a transfer.
import { Transaction, type TransactionReceipt } from 'ethers';
import { BlockGasError, fitGasLimit, nextNonce, usesBigBlocks, waitForBlock } from '../chain.ts';
import { sleep } from '../timers.ts';
import type { PostRpcProvider } from './platform.ts';
import { type WalletHome, shortError } from './wallet-home.ts';

export interface TxRequest {
  to: string;
  data: string;
  value?: bigint;
}

/** Throws `fail(message)` when the transaction would revert, cannot be sent, failed or was not mined in time. */
export async function sendAndWait(
  wallet: WalletHome,
  chainId: string,
  tx: TxRequest,
  fail: (message: string) => Error,
  timeoutMs = 10 * 60_000,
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
    if (error instanceof BlockGasError) throw fail(error.message);
    throw fail(`Die Transaktion würde fehlschlagen: ${shortError(error)}`);
  }
  const { tip, maxFee } = await wallet.fees(provider);
  const nonce = await nextNonce(provider, engine.address, lock);
  const raw = await engine.signerOn(provider).signTransaction({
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
  const hash = Transaction.from(raw).hash!;
  try {
    await provider.send('eth_sendRawTransaction', [raw]);
  } catch (error) {
    if (!/already known|known transaction/i.test(shortError(error))) throw fail(`Senden fehlgeschlagen: ${shortError(error)}`);
  }
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const receipt = await provider.getTransactionReceipt(hash).catch(() => null);
    if (receipt) {
      lock.settled(receipt.blockNumber, nonce);
      if (receipt.status !== 1) throw fail(`Transaktion fehlgeschlagen: ${hash}`);
      return receipt;
    }
    await sleep(1500);
  }
  throw fail(`Keine Bestätigung nach ${Math.round(timeoutMs / 60_000)} Minuten: ${hash}`);
}
