import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, id, zeroPadValue } from 'ethers';
import { TRANSFER_TOPIC } from '../src/chain.ts';
import { SOLANA_RELAY_ID } from '../src/chains.ts';
import { CSV_HEAD, Ledger, type LedgerHooks, NATIVE_TOKEN, UNNAMED, ledgerCsv, readEvmTransaction, tokenFlows } from '../src/app/ledger.ts';

const ME = '0x1111111111111111111111111111111111111111';
const POOL = '0x2222222222222222222222222222222222222222';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const HASH = `0x${'ab'.repeat(32)}`;
const pad = (address: string) => zeroPadValue(address, 32);
const uint = (value: bigint) => AbiCoder.defaultAbiCoder().encode(['uint256'], [value]);
const transfer = (token: string, from: string, to: string, value: bigint) => ({ address: token, topics: [TRANSFER_TOPIC, pad(from), pad(to)], data: uint(value) });

function memory() {
  const data = new Map<string, string>();
  return { data, get: (key: string) => data.get(key), set: (key: string, value: string) => void data.set(key, value), remove: (key: string) => void data.delete(key) };
}

function ledgerWith(over: Partial<LedgerHooks> = {}, start = Date.UTC(2026, 11, 20, 12)) {
  const storage = memory();
  const clock = { now: start };
  const hooks: LedgerHooks = {
    storage,
    read: async () => ({ flows: new Map([[USDC, -100_000_000n], [NATIVE_TOKEN, 30_000_000_000_000_000n]]), gas: 1_000_000_000_000_000n }),
    token: async () => ({ symbol: 'USDC', decimals: 6 }),
    usd: async (_chain, token) => (token === NATIVE_TOKEN ? 3000 : 1),
    now: () => clock.now,
    ...over,
  };
  return { storage, clock, hooks, ledger: new Ledger(hooks) };
}

test('tokenFlows: transfers in and out, WETH wraps, an NFT and strangers do not count', () => {
  const receipt = {
    logs: [
      transfer(USDC, ME, POOL, 100n),
      transfer(USDC, POOL, ME, 30n),
      transfer(USDC, POOL, POOL, 999n),
      { address: WETH, topics: [id('Deposit(address,uint256)'), pad(ME)], data: uint(5n) },
      // an NFT's Transfer has its number as a third topic
      { address: POOL, topics: [TRANSFER_TOPIC, pad(POOL), pad(ME), pad('0x01')], data: '0x' },
    ],
  };
  assert.deepEqual([...tokenFlows(receipt, ME)], [[USDC, -70n], [WETH, 5n]]);
});

test('tokenFlows: a wrapped coin that reports the wrap as a transfer too is counted once', () => {
  const nobody = `0x${'00'.repeat(20)}`;
  const receipt = { logs: [transfer(WETH, nobody, ME, 5n), { address: WETH, topics: [id('Deposit(address,uint256)'), pad(ME)], data: uint(5n) }] };
  assert.deepEqual([...tokenFlows(receipt, ME)], [[WETH, 5n]]);
});

test('readEvmTransaction: tokens, the gas coin without the fee, and the L1 fee', async () => {
  const answers: Record<string, unknown> = {
    eth_getTransactionReceipt: { status: '0x1', from: ME, blockNumber: '0x64', gasUsed: '0x5208', effectiveGasPrice: '0xa', l1Fee: '0x3e8', logs: [transfer(USDC, ME, POOL, 100n)] },
  };
  const balances: Record<string, bigint> = { '0x63': 1_000_000n, '0x64': 1_500_000n };
  const provider = { send: async (method: string, params: unknown[]) => (method === 'eth_getBalance' ? `0x${balances[String(params[1])]!.toString(16)}` : answers[method]) };
  const read = (await readEvmTransaction(provider, ME, HASH))!;
  assert.equal(read.gas, 211_000n);
  assert.deepEqual([...read.flows], [[USDC, -100n], [NATIVE_TOKEN, 711_000n]]);
});

test('readEvmTransaction: a failed transaction moved nothing, an unknown one is undefined, old balances are done without', async () => {
  const receipt = { status: '0x0', from: ME, blockNumber: '0x64', gasUsed: '0x2', effectiveGasPrice: '0x3', logs: [] };
  assert.deepEqual(await readEvmTransaction({ send: async () => receipt }, ME, HASH), { flows: new Map(), gas: 6n });
  assert.equal(await readEvmTransaction({ send: async () => null }, ME, HASH), undefined);
  const forgetful = {
    send: async (method: string) => {
      if (method === 'eth_getBalance') throw new Error('missing trie node');
      return method === 'eth_getTransactionByHash' ? { value: '0x7' } : { ...receipt, status: '0x1' };
    },
  };
  await assert.rejects(readEvmTransaction(forgetful, ME, HASH, 0), /missing trie node/);
  assert.equal((await readEvmTransaction(forgetful, ME, HASH, 3))!.flows.get(NATIVE_TOKEN), -7n);
});

test('the ledger reads a transaction after a moment, with its amounts and prices, once', async () => {
  const { ledger, clock, storage } = ledgerWith();
  ledger.track({ chainId: '8453', hash: HASH });
  ledger.track({ chainId: '8453', hash: HASH, kind: 'swap', title: 'USDC → ETH' });
  assert.equal(ledger.entries(0, Number.MAX_SAFE_INTEGER).length, 1);
  await ledger.work();
  assert.deepEqual(ledger.months(), []);
  clock.now += 10_000;
  await ledger.work();
  const [entry] = ledger.entries(0, Number.MAX_SAFE_INTEGER);
  assert.equal(entry!.kind, 'Tausch');
  assert.deepEqual(entry!.moves, [
    { token: USDC, symbol: 'USDC', amount: -100, usd: 1 },
    { token: NATIVE_TOKEN, symbol: 'ETH', amount: 0.03, usd: 3000 },
  ]);
  assert.deepEqual(entry!.gas, { symbol: 'ETH', amount: 0.001, usd: 3000 });
  // seen again: no second row; the queue is empty after a restart as well
  ledger.track({ chainId: '8453', hash: HASH, kind: 'swap', title: 'noch einmal' });
  assert.equal(new Ledger({ storage, read: async () => undefined, token: async () => undefined, usd: async () => undefined }).entries(0, Number.MAX_SAFE_INTEGER).length, 1);
});

test('a price that is missing right now is asked for again; a token without one ends up without', async () => {
  let usd: number | undefined;
  const { ledger, clock } = ledgerWith({ usd: async () => usd });
  ledger.track({ chainId: '8453', hash: HASH, kind: 'swap' });
  clock.now += 10_000;
  await ledger.work();
  assert.deepEqual(ledger.months(), [], 'waits for the price');
  usd = 7;
  clock.now += 30_000;
  await ledger.work();
  assert.deepEqual(ledger.entries(0, Number.MAX_SAFE_INTEGER)[0]!.moves.map((move) => move.usd), [7, 7]);

  usd = undefined;
  const other = `0x${'cd'.repeat(32)}`;
  ledger.track({ chainId: '8453', hash: other, kind: 'swap' });
  for (let i = 0; i < 5; i++) {
    clock.now += 30_000;
    await ledger.work();
  }
  const entry = ledger.entries(0, Number.MAX_SAFE_INTEGER).find((each) => each.hash === other)!;
  assert.deepEqual(entry.moves.map((move) => [move.symbol, move.usd]), [['USDC', undefined], ['ETH', undefined]]);
});

test('a missing price does not read the transaction again; a resting app asks nothing', async () => {
  let reads = 0;
  let resting = false;
  const { ledger, clock } = ledgerWith({
    usd: async () => undefined,
    resting: () => resting,
    read: async () => {
      reads++;
      return { flows: new Map([[USDC, -100_000_000n]]), gas: 1n };
    },
  });
  ledger.track({ chainId: '8453', hash: HASH, kind: 'swap' });
  resting = true;
  clock.now += 60_000;
  await ledger.work();
  assert.equal(reads, 0);
  resting = false;
  for (let i = 0; i < 5; i++) {
    clock.now += 30_000;
    await ledger.work();
  }
  assert.equal(reads, 1);
  assert.equal(ledger.months().length, 1);
});

test('a name that comes after the transaction was read still lands at it', async () => {
  const { ledger, clock } = ledgerWith();
  ledger.track({ chainId: '8453', hash: HASH });
  clock.now += 10_000;
  await ledger.work();
  assert.equal(ledger.entries(0, Number.MAX_SAFE_INTEGER)[0]!.kind, UNNAMED);
  ledger.track({ chainId: '8453', hash: HASH, kind: 'bridge', title: 'nach Arbitrum' });
  const [entry] = ledger.entries(0, Number.MAX_SAFE_INTEGER);
  assert.deepEqual([entry!.kind, entry!.title, entry!.moves.length], ['Bridge', 'nach Arbitrum', 2]);
});

test('without an answer it is asked again and kept without amounts in the end; one the chain never knew goes', async () => {
  let known = false;
  const { ledger, clock } = ledgerWith({
    read: async () => {
      if (known) throw new Error('kein Netz');
      return undefined;
    },
  });
  const run = async () => {
    for (let i = 0; i < 20; i++) {
      clock.now += 4 * 3_600_000;
      await ledger.work();
    }
  };
  ledger.track({ chainId: '8453', hash: HASH });
  await run();
  assert.equal(ledger.entries(0, Number.MAX_SAFE_INTEGER).length, 0);
  known = true;
  ledger.track({ chainId: '8453', hash: HASH, kind: 'send', title: '5 USDC' });
  await run();
  const [entry] = ledger.entries(0, Number.MAX_SAFE_INTEGER);
  assert.deepEqual([entry!.kind, entry!.moves], ['Gesendet', []]);
});

test('trades on HyperCore have no transaction hash and stay out', () => {
  const { ledger } = ledgerWith();
  ledger.track({ chainId: '999', hash: 'core-123', kind: 'swap' });
  assert.equal(ledger.entries(0, Number.MAX_SAFE_INTEGER).length, 0);
});

test('the table: German numbers, one row per token and fee, quotes and no formulas', () => {
  const at = new Date(2026, 11, 20, 9, 5, 7).getTime();
  const csv = ledgerCsv([
    {
      at,
      chainId: '8453',
      hash: HASH,
      kind: 'Tausch',
      title: '=1+1; "x"',
      moves: [{ token: USDC, symbol: 'USDC', amount: -1234.5, usd: 1.0001 }],
      gas: { symbol: 'ETH', amount: 0.0000012, usd: 3000 },
      eur: 1.067,
    },
    { at, chainId: SOLANA_RELAY_ID, hash: 'Sig', kind: 'Staken', title: '=HYPERLINK(1)', moves: [] },
  ]);
  assert.ok(csv.startsWith('\ufeff'));
  const rows = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(rows[0], CSV_HEAD.join(';'));
  assert.equal(rows[1], `20.12.2026;09:05:07;Base;Tausch;"\'=1+1; ""x""";USDC;-1234,5;1,0001;-1234,62;${USDC};${HASH};https://basescan.org/tx/${HASH};1,067`);
  assert.match(rows[2]!, /;Netzwerkgebühr;.*;ETH;-0,0000012;3000;0?-?0;;/);
  assert.match(rows[3]!, /;Solana;Staken;'=HYPERLINK\(1\);;;;;;Sig;https:\/\/solscan\.io\/tx\/Sig;$/);
});
