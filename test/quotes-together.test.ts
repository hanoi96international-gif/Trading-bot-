import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Contract, Interface, ZeroAddress, getAddress } from 'ethers';
import { PoolMap } from '../src/app/pool-map.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { DEXES, dexContracts } from '../src/dexes.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { isQuote } from '../src/quoters.ts';
import { SWAP_QUOTER_ADDRESS, quoteWithCode, swapQuoteCall } from '../src/swap-quoter.ts';
import { V4_QUOTER_ABI } from '../src/abis.ts';

const coder = AbiCoder.defaultAbiCoder();
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)']);
const ME = getAddress('0x00000000000000000000000000000000000000ee');
const [A, B, HOOK] = ['0x00000000000000000000000000000000000000a1', '0x00000000000000000000000000000000000000b2', '0x00000000000000000000000000000000000000c3'];
const V3 = dexContracts('uniswap-v3', '8453')!.quoter;
const V4 = dexContracts('uniswap-v4', '8453')!.quoter;
const v3 = new Interface(['function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 ticks, uint256 gas)']);
const v4 = new Interface([...V4_QUOTER_ABI]);
const v4Data = (hooks: string) => v4.encodeFunctionData('quoteExactInputSingle', [{ poolKey: { currency0: A, currency1: B, fee: 500, tickSpacing: 10, hooks }, zeroForOne: true, exactAmount: 5n, hookData: '0x' }]);

/**
 * A chain that answers every quote with its amount plus 1. `most`: calls it takes in one go (more: out of gas). `refuses`:
 * an amount whose quote reverts with these data.
 */
function chain({ most = 1000, refuses, behind = 0 }: { most?: number; refuses?: { amount: bigint; data: string }; behind?: number } = {}) {
  const asked: { method: string; to: string; from?: string; calls: number; override?: unknown; block: unknown }[] = [];
  let lag = behind;
  const answer = (to: string, data: string): { ok: boolean; data: string } => {
    if (to.toLowerCase() === MULTICALL3.toLowerCase()) return { ok: true, data: coder.encode(['uint256'], [data.startsWith('0x0f28c97d') ? BigInt(Math.floor(Date.now() / 1000)) : BigInt(100 - (lag > 0 ? lag-- : 0))]) };
    const amount = to === SWAP_QUOTER_ADDRESS ? BigInt(`0x${data.slice(-64)}`) : to === V4 ? 5n : (v3.decodeFunctionData('quoteExactInputSingle', data)[0].amountIn as bigint);
    if (refuses?.amount === amount) return { ok: false, data: refuses.data };
    return { ok: true, data: to === V3 ? v3.encodeFunctionResult('quoteExactInputSingle', [amount + 1n, 7n, 0, 0n]) : coder.encode(['uint256', 'uint160'], [amount + 1n, 7n]) };
  };
  const post = async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ to: string; data: string; from?: string }, unknown, unknown] };
    const reply = (rest: object) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, ...rest }) });
    if (method !== 'eth_call') return reply({ result: '0x2105' });
    const [tx, block, override] = params;
    const bundle = tx.to.toLowerCase() === MULTICALL3.toLowerCase() && tx.data.startsWith('0x82ad56cb');
    const calls = bundle ? (multicall.decodeFunctionData('aggregate3', tx.data)[0] as [string, boolean, string][]) : [];
    // (each bundle also asks the time of its block)
    const reads = calls.filter(([, , data]) => data !== '0x0f28c97d').length;
    asked.push({ method, to: getAddress(tx.to), from: tx.from && getAddress(tx.from), calls: bundle ? reads : 1, override, block });
    if (!bundle) {
      const one = answer(getAddress(tx.to), tx.data);
      return one.ok ? reply({ result: one.data }) : reply({ error: { code: 3, message: 'execution reverted', data: one.data } });
    }
    if (reads > most) return reply({ error: { code: -32000, message: 'out of gas: gas required exceeds: 50000000' } });
    return reply({ result: multicall.encodeFunctionResult('aggregate3', [calls.map(([to, , data]) => { const one = answer(getAddress(to), data); return [one.ok, one.data]; })]) });
  };
  return { post, asked };
}
const quote = (provider: PostRpcProvider, amount: bigint, from: string | undefined = ME) =>
  new Contract(V3, v3, provider).quoteExactInputSingle!.staticCall({ tokenIn: A, tokenOut: B, amountIn: amount, fee: 500, sqrtPriceLimitX96: 0n }, from ? { from } : {}).then((result: { amountOut: bigint }) => result.amountOut);

test('isQuote: the quoters of the DEXes, no hook of Uniswap V4, the app’s own only with its code; nothing else with a sender', () => {
  for (const dex of Object.values(DEXES)) for (const { quoter } of Object.values(dex.chains)) {
    if (quoter === SWAP_QUOTER_ADDRESS) continue;
    // (Fables' pools are Uniswap V4's, each with its hook)
    if (dex.id === 'uniswap-v4' || dex.id === 'fables') {
      assert.deepEqual([ZeroAddress, HOOK].map((hook) => isQuote(quoter, v4Data(hook), undefined)), [true, false], `${dex.name} ${quoter}`);
      continue;
    }
    assert.equal(isQuote(quoter.toLowerCase(), '0x1234', undefined), true, `${dex.name} ${quoter}`);
    assert.equal(isQuote(quoter, '0x1234', { [quoter]: { code: '0x' } }), false, 'with a state override of its own');
  }
  assert.equal(isQuote(V4, '0x', undefined), false);
  const [tx, , override] = swapQuoteCall(A, true, 5n, ME) as [{ to: string; data: string }, string, Record<string, { code: string }>];
  assert.equal(isQuote(tx.to, tx.data, override), true);
  assert.equal(isQuote(tx.to, tx.data, undefined), false);
  assert.equal(isQuote(tx.to, tx.data, { ...override, [A]: { balance: '0x1' } }), false);
  assert.equal(isQuote(tx.to, tx.data, { [tx.to]: { code: '0x60' } }), false);
  assert.equal(isQuote(tx.to, tx.data, { [tx.to]: { ...override[tx.to], balance: '0x1' } }), false);
  for (const { swapRouter, positionManager } of Object.values(DEXES['uniswap-v3'].chains)) {
    assert.equal(isQuote(swapRouter, '0x1234', undefined), false, 'a swap of the wallet');
    assert.equal(isQuote(positionManager, '0x1234', undefined), false);
  }
});

test('quotes started together go out ten in one call, with the wallet as the one who starts it; plain reads apart from them', async () => {
  const { post, asked } = chain();
  const provider = new PostRpcProvider('https://rpc.example', post, 8453n, { retryPauseMs: 1 });
  const amounts = Array.from({ length: 23 }, (_, index) => BigInt(index + 1));
  const [first, own, other] = await Promise.all([
    Promise.all(amounts.map((amount) => quote(provider, amount))),
    Promise.all([100n, 200n].map((amount) => quoteWithCode(provider, A, true, amount, ME))),
    Promise.all([30n, 40n].map((amount) => quote(provider, amount, B))),
    Promise.all([1n, 2n, 3n].map(() => provider.call({ to: MULTICALL3, data: '0x42cbb15c' }))),
  ]);
  assert.deepEqual(first, amounts.map((amount) => amount + 1n));
  assert.deepEqual(own.map(({ amountOut }) => amountOut), [101n, 201n]);
  assert.deepEqual(other, [31n, 41n]);
  assert.deepEqual(
    asked.map(({ to, from, calls, override }) => [to === MULTICALL3, from ?? '', calls, override ? Object.keys(override) : []]).sort((a, b) => String(a).localeCompare(String(b))),
    [
      [true, '', 3, []],
      [true, getAddress(B), 2, []],
      [true, ME, 10, []],
      [true, ME, 10, []],
      [true, ME, 2, [SWAP_QUOTER_ADDRESS]],
      [true, ME, 3, []],
    ].sort((a, b) => String(a).localeCompare(String(b))),
  );
  // a pool with a hook, and any other call of the wallet: on their own, from the wallet
  asked.length = 0;
  await Promise.all([1, 2].map(() => provider.call({ to: V4, data: v4Data(HOOK), from: ME })));
  await Promise.all([1, 2].map(() => provider.call({ to: V4, data: v4Data(ZeroAddress), from: ME })));
  assert.deepEqual(asked.map(({ to, from, calls }) => [to, from, calls]), [[getAddress(V4), ME, 1], [getAddress(V4), ME, 1], [MULTICALL3, ME, 2]]);
  provider.destroy();
});

test('too much gas for the node: the bundle goes in halves, not one by one; a refused quote keeps its reason', async () => {
  const { post, asked } = chain({ most: 3, refuses: { amount: 4n, data: '0x4e487b710000000000000000000000000000000000000000000000000000000000000011' } });
  const provider = new PostRpcProvider('https://rpc.example', post, 8453n, { retryPauseMs: 1 });
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, index) => quote(provider, BigInt(index + 1))));
  assert.deepEqual(results.map((result) => (result.status === 'fulfilled' ? result.value : (result.reason as { data: string }).data.slice(0, 10))), [2n, 3n, 4n, '0x4e487b71', 6n, 7n, 8n, 9n, 10n, 11n]);
  // 10 → 5 + 5 → 3 + 2 + 3 + 2
  assert.deepEqual(asked.map(({ calls }) => calls).sort((a, b) => b - a), [10, 5, 5, 3, 3, 2, 2]);
  provider.destroy();
});

test('right after a transaction of the wallet: a bundle of a node behind it is asked again, a quote that fails is asked alone as before', async () => {
  const { post, asked } = chain({ behind: 1, refuses: { amount: 2n, data: '0x' } });
  const provider = new PostRpcProvider('https://rpc.example', post, 57073n, { retryPauseMs: 1, ownTxBlock: () => 100 });
  const [good, bad] = await Promise.allSettled([quote(provider, 1n), quote(provider, 2n)]);
  assert.equal((good as PromiseFulfilledResult<bigint>).value, 2n);
  assert.equal(bad.status, 'rejected');
  const bundles = asked.filter(({ calls }) => calls > 1);
  assert.equal(bundles.length, 2, 'the first answer was a block too old');
  const alone = asked.filter(({ calls }) => calls === 1);
  assert.ok(alone.length >= 2 && alone.some(({ block }) => block === '0x64'), 'the refusal is checked at the block of the wallet’s transaction');
  provider.destroy();
});

test('the chain id of a backup node is asked once, however many requests wait for it', async () => {
  let ids = 0;
  const post = async (url: string, body: string) => {
    const { id, method } = JSON.parse(body) as { id: number; method: string };
    if (url.includes('a.example')) return { status: 429, body: '' };
    if (method === 'eth_chainId') ids++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: method === 'eth_chainId' ? '0x2105' : '0x1' }) };
  };
  const provider = new PostRpcProvider('https://a.example', post, 8453n, { fallbacks: ['https://b.example'], retryPauseMs: 1 });
  await Promise.all(Array.from({ length: 12 }, () => provider.send('eth_getBalance', [ME, 'latest'])));
  assert.equal(ids, 1);
  provider.destroy();
});

// ---------------------------------------------------------------- the pools of a pair

const POOL = getAddress('0x00000000000000000000000000000000000f0001');
const EMPTY = getAddress('0x00000000000000000000000000000000000f0002');
const FACTORY = getAddress('0x00000000000000000000000000000000000fac70');
const reads = new Interface(['function factory() view returns (address)', 'function getPool(address,address,uint24) view returns (address)', 'function liquidity() view returns (uint128)']);

/** A chain with Uniswap V3 alone: 0.05 % has a pool with money, 0.3 % an empty one. */
function pairs(state: { silent?: boolean; pool?: string } = {}) {
  const asked = new Map<string, number>();
  const provider = {
    async call(tx: { to: string; data: string }) {
      const name = reads.getFunction(tx.data.slice(0, 10))?.name ?? '?';
      asked.set(name, (asked.get(name) ?? 0) + 1);
      if (state.silent) throw Object.assign(new Error('nobody'), { code: 'NETWORK_ERROR' });
      if (name === 'factory') return coder.encode(['address'], [FACTORY]);
      if (name === 'getPool') {
        const fee = Number(reads.decodeFunctionData('getPool', tx.data)[2]);
        return coder.encode(['address'], [fee === 500 ? (state.pool ?? POOL) : fee === 3000 ? EMPTY : ZeroAddress]);
      }
      return coder.encode(['uint128'], [getAddress(tx.to) === EMPTY ? 0n : 5n]);
    },
    resolveName: async (name: string) => name,
    getNetwork: async () => ({ chainId: 8453n }),
  };
  let time = 0;
  const map = new PoolMap(provider as never, (dex) => (dex === 'uniswap-v3' ? '0x00000000000000000000000000000000000fff01' : ''), (read) => read(), () => time);
  return { map, asked, count: (name: string) => asked.get(name) ?? 0, later: (ms: number) => (time += ms), state };
}

test('PoolMap: the pools of a pair with money in them, kept for minutes in either direction, then read again', async () => {
  const { map, count, later } = pairs();
  const found = [{ dex: 'uniswap-v3', pool: POOL, key: 500 }];
  assert.deepEqual(await map.poolsOf(A, B), { pools: found, missed: [] });
  assert.equal(count('factory'), 1);
  const tiers = count('getPool');
  assert.ok(tiers >= 4);
  assert.equal(count('liquidity'), 2);
  assert.deepEqual((await map.poolsOf(B.toUpperCase().replace('0X', '0x'), A)).pools, found);
  assert.deepEqual([count('factory'), count('getPool'), count('liquidity')], [1, tiers, 2], 'nothing asked again');
  later(6 * 60_000);
  await map.poolsOf(A, B);
  assert.deepEqual([count('factory'), count('getPool'), count('liquidity')], [1, 2 * tiers, 4], 'the pools again, the factory not');
  later(60 * 60_000);
  await map.poolsOf(A, B);
  assert.equal(count('factory'), 2);
});

test('PoolMap: asked at once, one reading; a silent chain is told and nothing kept; a pair without a pool is asked for every time', async () => {
  const { map, count, state } = pairs({ silent: true });
  const [one, two] = await Promise.all([map.poolsOf(A, B), map.poolsOf(A, HOOK)]);
  assert.equal(count('factory'), 1);
  assert.deepEqual([one.pools, two.pools], [[], []]);
  assert.ok(one.missed.length === 1 && two.missed.length === 1, 'both callers hear that nobody answered');
  state.silent = false;
  assert.equal((await map.poolsOf(A, B)).pools.length, 1, 'the next offer finds it');
  state.pool = ZeroAddress;
  assert.deepEqual(await map.poolsOf(A, HOOK), { pools: [], missed: [] });
  state.pool = POOL;
  assert.equal((await map.poolsOf(A, HOOK)).pools.length, 1, 'a pool made a moment later');
  const before = count('getPool');
  await Promise.all([map.poolsOf(A, B), map.poolsOf(A, B)]);
  assert.equal(count('getPool'), before);
});

test('PoolMap: at most two hundred pairs are kept', async () => {
  const { map, count } = pairs();
  const token = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
  for (let n = 1; n <= 201; n++) await map.poolsOf(token(0x1000), token(n));
  const before = count('getPool');
  await map.poolsOf(token(0x1000), token(201));
  assert.equal(count('getPool'), before);
  await map.poolsOf(token(0x1000), token(1));
  assert.ok(count('getPool') > before, 'the oldest had gone');
});
