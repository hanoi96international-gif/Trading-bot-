import assert from 'node:assert/strict';
import test from 'node:test';
import { type JsonRpcApiProvider, Transaction, type TransactionReceipt, Wallet, parseUnits, verifyTypedData } from 'ethers';
import { BlockGasError, Chain, SendLock } from '../src/chain.ts';
import { CORE_SEED, type CoreRequest, HyperBigBlocks } from '../src/hypercore-blocks.ts';
import { AGENT_TYPES, HYPE_SYSTEM_ADDRESS, L1_DOMAIN, actionHash } from '../src/hypercore.ts';

/** HyperEVM and HyperCore in memory: HyperCore checks every signature like the real one. */
function world(start: { role?: string; big?: boolean; hype?: bigint } = {}) {
  const wallet = new Wallet(Wallet.createRandom().privateKey);
  const state = {
    role: start.role ?? 'user',
    big: start.big ?? false,
    hype: start.hype ?? parseUnits('1', 18),
    actions: [] as boolean[],
    sent: [] as Transaction[],
    nonce: 0,
    /** Transactions of the wallet in the mempool. */
    waiting: 0,
    /** HyperEVM's RPC does not answer. */
    down: false,
    receipts: new Map<string, Partial<TransactionReceipt>>(),
  };
  const logs: { level: string; message: string }[] = [];
  const request: CoreRequest = async (call) => {
    const body = JSON.parse(call.body) as { type?: string; action: Record<string, unknown> & { usingBigBlocks: boolean }; nonce: number; signature: { r: string; s: string; v: number } };
    if (call.url.endsWith('/info')) {
      assert.equal(body.type, 'userRole');
      return { status: 200, body: JSON.stringify({ role: state.role }) };
    }
    const signer = verifyTypedData(L1_DOMAIN, AGENT_TYPES, { source: 'a', connectionId: actionHash(body.action, body.nonce) }, body.signature);
    assert.equal(signer, wallet.address);
    assert.equal(body.action.type, 'evmUserModify');
    if (state.role === 'missing') {
      return { status: 200, body: JSON.stringify({ status: 'err', response: `User or API Wallet ${signer.toLowerCase()} does not exist.` }) };
    }
    state.actions.push(body.action.usingBigBlocks);
    state.big = body.action.usingBigBlocks;
    return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'default' } }) };
  };
  const provider = {
    async send(method: string) {
      if (state.down) throw new Error('timeout');
      if (method === 'eth_usingBigBlocks') return state.big;
      if (method === 'eth_maxPriorityFeePerGas') return '0x1';
      throw new Error(`unexpected ${method}`);
    },
    async getBalance() {
      return state.hype;
    },
    async getTransactionCount(_address: string, tag: string) {
      return state.nonce + (tag === 'pending' ? state.waiting : 0);
    },
    async getBlock() {
      return { baseFeePerGas: 100n };
    },
    async getBlockNumber() {
      return 100;
    },
    // a position's withdrawal needs 4 million gas, a plain transfer 21,000
    async estimateGas(tx: { data?: string }) {
      return tx.data && tx.data.length > 2 ? 4_000_000n : 21_000n;
    },
    async broadcastTransaction(raw: string) {
      const tx = Transaction.from(raw);
      // a node refuses more gas than a block of the wallet holds
      assert.ok(tx.gasLimit <= (state.big ? 30_000_000n : 3_000_000n), `gas limit ${tx.gasLimit} on ${state.big ? 'big' : 'small'} blocks`);
      state.sent.push(tx);
      if (tx.to === HYPE_SYSTEM_ADDRESS) {
        state.role = 'user';
        state.hype -= tx.value;
      }
      state.nonce++;
      state.receipts.set(tx.hash!, { status: 1, blockNumber: 10 + state.sent.length, hash: tx.hash! });
    },
    async getTransactionReceipt(hash: string) {
      return state.receipts.get(hash) ?? null;
    },
    getRpcTransaction(tx: unknown) {
      return tx;
    },
  } as unknown as JsonRpcApiProvider;
  const lock = new SendLock();
  const blocks = new HyperBigBlocks({
    chainId: '999',
    address: wallet.address,
    signer: wallet,
    lock,
    request,
    log: (level, message) => logs.push({ level, message }),
    pollMs: 1,
  });
  const chain = new Chain(provider, wallet.connect(provider), 999n, () => undefined, 1, lock);
  chain.bigBlocks = blocks;
  return { wallet, state, logs, provider, blocks, chain };
}

const options = { label: 'Liquidität abziehen', onSigned: () => undefined, onBroadcastFailed: () => undefined };
const withdraw = { to: '0x0000000000000000000000000000000000000001', data: '0x12345678' };

test('a transaction larger than a small block: the wallet moves to the big blocks for it and back once it is mined', async () => {
  const { state, chain, logs, blocks } = world();
  const receipt = await chain.send(withdraw, options);
  assert.equal(receipt.status, 1);
  assert.deepEqual(state.actions, [true, false]);
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0]!.gasLimit, 5_220_000n); // 4 million with headroom, more than a small block holds
  assert.equal(state.big, false);
  assert.equal(blocks.movedByApp, false);
  assert.ok(logs.some((log) => /4\.000\.000 Gas.*große Blöcke eingeschaltet/.test(log.message)));
  assert.ok(logs.some((log) => /wieder kleine Blöcke/.test(log.message)));
});

test('a wallet already on the big blocks stays there (the user switched them on)', async () => {
  const { state, chain } = world({ big: true });
  await chain.send(withdraw, options);
  assert.deepEqual(state.actions, []);
  assert.equal(state.big, true);
});

test('HyperCore does not know the wallet: 0.1 HYPE go there first (with a notification), then the switch', async () => {
  const { state, chain, logs } = world({ role: 'missing' });
  await chain.send(withdraw, options);
  assert.equal(state.sent.length, 2);
  assert.equal(state.sent[0]!.to, HYPE_SYSTEM_ADDRESS);
  assert.equal(state.sent[0]!.value, CORE_SEED);
  assert.equal(state.sent[1]!.nonce, state.sent[0]!.nonce + 1);
  assert.deepEqual(state.actions, [true, false]);
  assert.ok(logs.some((log) => log.level === 'notify' && /0,1 HYPE nach HyperCore gesendet/.test(log.message)));
});

test('too little HYPE for the seed: the transaction is not sent and the message says what is missing', async () => {
  const { state, chain, logs } = world({ role: 'missing', hype: parseUnits('0.12', 18) });
  await assert.rejects(chain.send(withdraw, options), (error: unknown) => error instanceof BlockGasError);
  assert.equal(state.sent.length, 0);
  assert.deepEqual(state.actions, []);
  assert.ok(logs.some((log) => log.level === 'warn' && /nur 0,12 HYPE.*0,15 HYPE/.test(log.message)));
});

test('back to the small blocks only once no transaction of the wallet waits for a big block', async () => {
  const { state, blocks, provider } = world();
  assert.equal(await blocks.enable(4_000_000n, provider), true);
  assert.equal(blocks.movedByApp, true);
  state.waiting = 1;
  await blocks.release();
  assert.deepEqual(state.actions, [true]);
  assert.equal(blocks.movedByApp, true);
  state.waiting = 0;
  await blocks.release();
  assert.deepEqual(state.actions, [true, false]);
  assert.equal(blocks.movedByApp, false);
});

test('no answer from HyperEVM: the app keeps in mind that it has to switch back', async () => {
  const { state, blocks, provider } = world();
  await blocks.enable(4_000_000n, provider);
  state.down = true;
  await blocks.release();
  assert.equal(blocks.movedByApp, true);
  state.down = false;
  await blocks.release();
  assert.deepEqual(state.actions, [true, false]);
  assert.equal(blocks.movedByApp, false);
});

test('switched back by hand meanwhile: nothing more to do', async () => {
  const { state, blocks, provider } = world();
  await blocks.enable(4_000_000n, provider);
  state.big = false;
  await blocks.release();
  assert.deepEqual(state.actions, [true]);
  assert.equal(blocks.movedByApp, false);
});

test('what the app moved is remembered over a restart, and moved back by the next app', async () => {
  const stored = new Map<string, string>();
  const memory = { get: () => stored.get('k') === '1', set: (on: boolean) => (on ? stored.set('k', '1') : stored.delete('k')) };
  const first = world();
  const blocks = new HyperBigBlocks({ chainId: '999', address: first.wallet.address, signer: first.wallet, lock: new SendLock(), request: async () => ({ status: 500, body: '' }), log: () => undefined, memory });
  // HyperCore fails: nothing remembered
  assert.equal(await blocks.enable(4_000_000n, first.provider), false);
  assert.equal(stored.size, 0);
  first.state.big = true;
  memory.set(true);
  const again = new HyperBigBlocks({ chainId: '999', address: first.wallet.address, signer: first.wallet, lock: new SendLock(), request: async (call) => {
    const body = JSON.parse(call.body) as { action: { usingBigBlocks: boolean } };
    first.state.big = body.action.usingBigBlocks;
    first.state.actions.push(body.action.usingBigBlocks);
    return { status: 200, body: '{"status":"ok","response":{"type":"default"}}' };
  }, log: () => undefined, memory });
  assert.equal(again.movedByApp, true);
  await again.release(first.provider);
  assert.deepEqual(first.state.actions, [false]);
  assert.equal(stored.size, 0);
});
