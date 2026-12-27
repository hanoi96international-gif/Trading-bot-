import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type TransactionReceipt, zeroPadValue, toBeHex } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { BlockGasError, SendLock, TRANSFER_TOPIC, describeError, fitGasLimit, forgetBigBlocks, isDefiniteRejection, isNoAnswer, mintedTokenId, nativeBalanceChange, netTokenFlow, usesBigBlocks } from '../src/chain.ts';

const WALLET = '0x1111111111111111111111111111111111111111';
const POOL = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x3333333333333333333333333333333333333333';
const NPM = '0x4444444444444444444444444444444444444444';
const OTHER = '0x5555555555555555555555555555555555555555';

const topic = (address: string) => zeroPadValue(address, 32);

function erc20Transfer(token: string, from: string, to: string, value: bigint) {
  return { address: token, topics: [TRANSFER_TOPIC, topic(from), topic(to)], data: zeroPadValue(toBeHex(value), 32) };
}

function receipt(logs: object[]): TransactionReceipt {
  return { logs } as unknown as TransactionReceipt;
}

test('netTokenFlow adds incoming and subtracts outgoing transfers of one token', () => {
  const r = receipt([
    erc20Transfer(TOKEN, POOL, WALLET, 500n),
    erc20Transfer(TOKEN, WALLET, POOL, 200n),
    erc20Transfer(OTHER, POOL, WALLET, 999n),
  ]);
  assert.equal(netTokenFlow(r, TOKEN, WALLET), 300n);
  assert.equal(netTokenFlow(r, OTHER, WALLET), 999n);
});

test('netTokenFlow can count only transfers from the pool (rewards are not part of the budget)', () => {
  const r = receipt([erc20Transfer(TOKEN, POOL, WALLET, 500n), erc20Transfer(TOKEN, OTHER, WALLET, 70n)]);
  assert.equal(netTokenFlow(r, TOKEN, WALLET, POOL), 500n);
  assert.equal(netTokenFlow(r, TOKEN, WALLET), 570n);
});

test('mintedTokenId finds the ERC-721 mint and ignores ERC-20 transfers', () => {
  const zero = '0x0000000000000000000000000000000000000000';
  const r = receipt([
    erc20Transfer(TOKEN, WALLET, POOL, 5n),
    { address: NPM, topics: [TRANSFER_TOPIC, topic(zero), topic(WALLET), zeroPadValue(toBeHex(77n), 32)], data: '0x' },
  ]);
  assert.equal(mintedTokenId(r, NPM, WALLET), 77n);
  assert.equal(mintedTokenId(receipt([]), NPM, WALLET), undefined);
});

/** The error ethers raises for eth_sendRawTransaction when the RPC answers like `answer`. */
async function sendRawError(answer: (id: number) => { status: number; body: string } | Error): Promise<unknown> {
  const provider = new PostRpcProvider(
    'https://rpc.test',
    async (_url, body) => {
      const result = answer(JSON.parse(body).id);
      if (result instanceof Error) throw result;
      return result;
    },
    8453n,
  );
  try {
    await provider.send('eth_sendRawTransaction', ['0x02']);
  } catch (error) {
    return error;
  } finally {
    provider.destroy();
  }
  throw new Error('kein Fehler');
}

const nodeSays = (message: string) => (id: number) => ({
  status: 200,
  body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } }),
});

test('isDefiniteRejection: refusals of the node allow signing again', async () => {
  for (const message of [
    'max fee per gas less than block base fee: address 0x1, maxFeePerGas: 1, baseFee: 2',
    'nonce too low: next nonce 5, tx nonce 4',
    'insufficient funds for gas * price + value',
    'replacement transaction underpriced',
    'intrinsic gas too low',
  ]) {
    assert.equal(isDefiniteRejection(await sendRawError(nodeSays(message))), true, message);
  }
});

test('isDefiniteRejection: without a clear refusal the transaction may have arrived', async () => {
  for (const message of ['request timed out', 'upstream connect error or disconnect', 'already known', 'internal error']) {
    assert.equal(isDefiniteRejection(await sendRawError(nodeSays(message))), false, message);
  }
  assert.equal(isDefiniteRejection(await sendRawError(() => ({ status: 502, body: 'Bad Gateway' }))), false, 'HTTP 502');
  assert.equal(isDefiniteRejection(await sendRawError(() => new Error('Zeitüberschreitung'))), false, 'Netzwerk weg');
  assert.equal(isDefiniteRejection(await sendRawError(() => ({ status: 200, body: '<html>' }))), false, 'kein JSON');
});

// HyperEVM's answers as seen on 18.12.2026 (rpc.hyperliquid.xyz and rpc.hypurrscan.io)
test('HyperEVM: "exceeds block gas limit" is a refusal the app names, "invalid block height" a node in trouble', async () => {
  const tooBig = await sendRawError(nodeSays('exceeds block gas limit'));
  assert.equal(isDefiniteRejection(tooBig), true);
  assert.equal(isNoAnswer(tooBig), false);
  // ethers says only "could not coalesce error"; the node's words come with it
  assert.match(describeError(tooBig), /could not coalesce error – exceeds block gas limit/);
  const behind = await sendRawError((id) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message: 'invalid block height: 54207211' } }) }));
  assert.equal(isDefiniteRejection(behind), false);
  assert.equal(isNoAnswer(behind), true, 'asked again, no failure');
  assert.match(describeError(behind), /invalid block height/);
});

test('fitGasLimit: never above what a block of HyperEVM holds; more than that cannot be sent', () => {
  // the withdrawal of an old Ramses position: 2.93 million gas, with the headroom 3.8 million (refused by the node)
  assert.equal(fitGasLimit('999', 2_934_533n, 3_834_892n), 3_000_000n);
  assert.equal(fitGasLimit('999', 200_000n, 280_000n), 280_000n);
  assert.throws(() => fitGasLimit('999', 3_100_000n, 4_050_000n), (error: unknown) => error instanceof BlockGasError && /fasst höchstens 3\.000\.000/.test(error.message));
  // chains whose blocks hold far more: the estimate with its headroom as before
  assert.equal(fitGasLimit('8453', 2_934_533n, 3_834_892n), 3_834_892n);
  // the refusal names the way out: the big blocks
  assert.throws(() => fitGasLimit('999', 3_100_000n, 4_050_000n), /Große Blöcke einschalten/);
});

test('fitGasLimit with the big blocks of HyperEVM: up to 30 million (ramses.xyz removed a position with 4.1 million)', () => {
  assert.equal(fitGasLimit('999', 3_418_215n, 4_111_858n, true), 4_111_858n);
  assert.equal(fitGasLimit('999', 29_000_000n, 37_700_000n, true), 30_000_000n);
  assert.throws(() => fitGasLimit('999', 31_000_000n, 40_000_000n, true), (error: unknown) => error instanceof BlockGasError && !/Große Blöcke/.test(error.message));
});

test('usesBigBlocks asks HyperEVM once in a while; other chains never', async () => {
  const asked: string[] = [];
  let answer: unknown = true;
  const provider = {
    send: async (method: string) => {
      asked.push(method);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  assert.equal(await usesBigBlocks(provider, '8453', WALLET), false);
  assert.deepEqual(asked, []);
  assert.equal(await usesBigBlocks(provider, '999', WALLET), true);
  answer = false;
  // the answer counts for a while
  assert.equal(await usesBigBlocks(provider, '999', WALLET), true);
  assert.equal(asked.length, 1);
  // after the switch the app asks again
  forgetBigBlocks('999', WALLET);
  assert.equal(await usesBigBlocks(provider, '999', WALLET), false);
  assert.deepEqual(asked, ['eth_usingBigBlocks', 'eth_usingBigBlocks']);
  // an RPC without the method (a test chain): small blocks
  forgetBigBlocks('999', OTHER);
  answer = new Error('method not found');
  assert.equal(await usesBigBlocks(provider, '999', OTHER), false);
});

test('nativeBalanceChange: ETH a transaction moved without its gas, only when the block holds just this transaction of the wallet', async () => {
  const balances: Record<number, bigint> = { 99: 10_000n, 100: 10_500n };
  let txs = [{ from: WALLET, hash: '0xaa' }, { from: OTHER, hash: '0xbb' }];
  const provider = {
    getBalance: async (_address: string, block?: number) => balances[block!]!,
    getBlock: async () => ({ prefetchedTransactions: txs }),
  };
  const tx = { blockNumber: 100, hash: '0xaa', fee: 30n };
  // received 530 wei, paid 30 for gas: the wallet holds 500 more
  assert.equal(await nativeBalanceChange(provider, WALLET, tx), 530n);
  balances[100] = 9_000n;
  assert.equal(await nativeBalanceChange(provider, WALLET, tx), -970n, 'a deposit with value: 970 went to the hook');
  // a second transaction of the wallet in the block: the change is not this one's alone
  txs = [{ from: WALLET, hash: '0xaa' }, { from: WALLET.toUpperCase().replace('0X', '0x'), hash: '0xcc' }];
  assert.equal(await nativeBalanceChange(provider, WALLET, tx), undefined);
  txs = [{ from: WALLET, hash: '0xcc' }];
  assert.equal(await nativeBalanceChange(provider, WALLET, tx), undefined, 'another transaction of the wallet');
  // a node without old balances: undefined, a node that does not answer: the error
  const old = { ...provider, getBalance: async () => { throw Object.assign(new Error('missing trie node'), { code: 'CALL_EXCEPTION' }); } };
  txs = [{ from: WALLET, hash: '0xaa' }];
  assert.equal(await nativeBalanceChange(old, WALLET, tx), undefined);
  const silent = { ...provider, getBalance: async () => { throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' }); } };
  await assert.rejects(nativeBalanceChange(silent, WALLET, tx));
});

test('readNow: the newest block, never one older than the wallet\'s last transaction', async () => {
  const lock = new SendLock();
  const asked: (number | 'latest')[] = [];
  const at = (known: number) => async (tag: number | 'latest') => {
    asked.push(tag);
    if (tag !== 'latest' && tag > known) throw new Error('header not found');
    return tag;
  };
  const node = (block: number | Error) => ({ getBlockNumber: async () => (block instanceof Error ? Promise.reject(block) : block) });
  assert.equal(await lock.readNow(node(120), at(120)), 'latest');
  lock.minBlock = 100;
  lock.minBlockAt = Date.now();
  // what the user sent away in block 118 is gone for the bot as well
  assert.equal(await lock.readNow(node(120), at(120)), 120);
  // another node answers, which is behind; one that never saw the transaction; none at all
  assert.equal(await lock.readNow(node(120), at(100)), 100);
  assert.equal(await lock.readNow(node(98), at(120)), 100);
  assert.equal(await lock.readNow(node(new Error('timeout')), at(120)), 100);
  assert.deepEqual(asked, ['latest', 120, 120, 100, 100, 100]);
  // a minute later the latest state again
  lock.minBlockAt = Date.now() - 61_000;
  assert.equal(await lock.readNow(node(120), at(120)), 'latest');
});
