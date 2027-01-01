// What the app writes and reads by hand instead of with ethers (src/light-read.ts, src/address-hash.ts, the plain calls of
// PostRpcProvider, the id of a Uniswap V4 pool): the same questions, answers and errors as ethers has.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Contract, Interface, JsonRpcProvider, type TransactionRequest, getAddress, hexlify, keccak256, randomBytes } from 'ethers';
import { rememberAddressHashes } from '../src/address-hash.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { isDefinite } from '../src/apr.ts';
import { balanceOf, v3Pool, v3PoolOf, v4Liquidity, v4SqrtPrice } from '../src/light-read.ts';
import { poolIdOf } from '../src/uniswap-v4.ts';

const A = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const B = '0x4200000000000000000000000000000000000006';
const POOL = '0xd0b53D9277642d899DF5C87A3966A349A798F224';
const ID = `0x${'5d'.repeat(32)}`;
const abi = new Interface([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 a, uint16 b, uint16 c, uint8 d, bool e)',
  'function fee() view returns (uint24)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);
const factories = [new Interface(['function getPool(address, address, uint24) view returns (address)']), new Interface(['function getPool(address, address, int24) view returns (address)'])];
const view = new Interface(['function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)', 'function getLiquidity(bytes32) view returns (uint128)']);
const values: Record<string, unknown[]> = {
  slot0: [2n ** 160n - 1n, -887272, 1, 2, 3, 4, true],
  fee: [2 ** 24 - 1],
  liquidity: [2n ** 128n - 1n],
  token0: [B],
  token1: [A],
  tickSpacing: [-1],
  feeGrowthGlobal0X128: [2n ** 256n - 1n],
  feeGrowthGlobal1X128: [0n],
  balanceOf: [2n ** 255n + 1n],
  getPool: [POOL],
  getSlot0: [2n ** 159n + 5n, -3, 1, 3000],
  getLiquidity: [12345678901234567890n],
};

/** A chain that answers from `values`, or always with `answer`. */
function chain(answer?: string) {
  const asked: TransactionRequest[] = [];
  const all = [abi, ...factories, view];
  return {
    asked,
    call: async (tx: TransactionRequest) => {
      asked.push(tx);
      if (answer !== undefined) return answer;
      const known = all.find((each) => each.getFunction(String(tx.data).slice(0, 10)))!;
      const name = known.getFunction(String(tx.data).slice(0, 10))!.name;
      return known.encodeFunctionResult(name, values[name]!);
    },
  };
}
const provider = (answer?: string) => chain(answer) as unknown as JsonRpcProvider & { asked: TransactionRequest[] };

test('a pool, a pair, a balance and a V4 pool: asked and read as ethers does it', async () => {
  const [light, heavy] = [provider(), provider()];
  const [ours, theirs] = [v3Pool(POOL, light), new Contract(POOL, abi, heavy)];
  for (const name of ['fee', 'liquidity', 'token0', 'token1', 'tickSpacing', 'feeGrowthGlobal0X128', 'feeGrowthGlobal1X128'] as const) assert.equal(await ours[name]!(), await theirs[name]!(), name);
  const [slot, other] = [await ours.slot0(), await theirs.slot0!()];
  assert.deepEqual([slot.sqrtPriceX96, slot.tick], [other.sqrtPriceX96, other.tick]);
  await ours.liquidity({ blockTag: 77 });
  await theirs.liquidity!({ blockTag: 77 });
  for (const factory of factories) {
    for (const key of [500, -60]) {
      if (key < 0 && factory === factories[0]) continue;
      assert.equal(await v3PoolOf(new Contract(B, factory, light), A, B, key), await new Contract(B, factory, heavy).getPool!(A, B, key));
    }
  }
  assert.equal(await balanceOf(light, A, POOL), await new Contract(A, abi, heavy).balanceOf!(POOL));
  assert.equal(await v4SqrtPrice(new Contract(B, view, light), ID), (await new Contract(B, view, heavy).getSlot0!(ID)).sqrtPriceX96);
  assert.equal(await v4Liquidity(new Contract(B, view, light), ID), await new Contract(B, view, heavy).getLiquidity!(ID));
  const plain = (list: TransactionRequest[]) => list.map(({ to, data, blockTag }) => [String(to).toLowerCase(), data, blockTag]);
  assert.deepEqual(plain(light.asked), plain(heavy.asked));
});

test('what is no answer of such a contract is refused, and counts as said by the contract', async () => {
  for (const answer of ['0x', '0x1234']) {
    const silent = provider(answer);
    for (const ask of [() => v3Pool(POOL, silent).slot0(), () => v3Pool(POOL, silent).fee(), () => v3PoolOf(new Contract(B, factories[0]!, silent), A, B, 500), () => balanceOf(silent, A, POOL)]) {
      await assert.rejects(ask, (error) => (error as { code?: string }).code === 'BAD_DATA' && isDefinite(error));
    }
  }
  // (an address with something before it)
  await assert.rejects(v3Pool(POOL, provider(`0x${'f'.repeat(64)}`)).token0(), /could not decode/);
  await assert.rejects(balanceOf(provider(), A, 'vitalik.eth'), /Keine Adresse/);
  // the node's own errors come through as they are
  const broken = { call: () => Promise.reject(new Error('HTTP 503')) } as unknown as JsonRpcProvider;
  await assert.rejects(v3Pool(POOL, broken).fee(), /HTTP 503/);
});

test('the id of a Uniswap V4 pool, also with a negative number and the coin of the chain', () => {
  const coder = AbiCoder.defaultAbiCoder();
  for (const key of [
    { currency0: '0x0000000000000000000000000000000000000000', currency1: A, fee: 500, tickSpacing: 10, hooks: '0x0000000000000000000000000000000000000000' },
    { currency0: B, currency1: A, fee: 0x800000, tickSpacing: -5, hooks: POOL },
  ]) assert.equal(poolIdOf(key), keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks])));
});

test('a plain call goes to the node with the words ethers would send, everything else by way of ethers', async () => {
  const sent: unknown[] = [];
  let answer: unknown = '0xABcd';
  const post = async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown };
    if (method === 'eth_call') sent.push((params as unknown[]).map((each) => (typeof each === 'object' ? Object.entries(each!).sort() : each)));
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result: method === 'eth_chainId' ? '0x2105' : answer }) };
  };
  const ours = new PostRpcProvider('https://knoten.test', post, 8453n);
  const lower = A.toLowerCase();
  const calls: TransactionRequest[] = [
    { to: lower, data: '0x1234' },
    { to: lower, data: '0x1234', from: B, blockTag: 'latest' },
    { to: lower, data: '0x1234', blockTag: 20_000_000 },
    { to: lower, data: '0x1234', blockTag: 0 },
    { to: lower, data: '0x1234', blockTag: '0x1f' },
    { to: lower, data: '0x1234', value: 5n },
    { to: lower, data: '0x1234', blockTag: 'pending' },
  ];
  for (const tx of calls) {
    sent.length = 0;
    assert.equal(String(await ours.call(tx)).toLowerCase(), '0xabcd');
    const mine = [...sent];
    assert.equal(mine.length, 1);
    sent.length = 0;
    await Object.getPrototypeOf(PostRpcProvider.prototype).call.call(ours, tx);
    assert.deepEqual(mine, sent, JSON.stringify(tx, (_key, value) => (typeof value === 'bigint' ? String(value) : value)));
  }
  for (answer of [null, '0x123', 'kein Hex', 7]) await assert.rejects(ours.call(calls[0]!), /./, String(answer));
  await assert.rejects(ours.call({ to: '0x12', data: '0x' }));
  ours.destroy();
});

test('the hashes behind the capital letters of addresses are remembered, those of everything else are not touched', () => {
  const addresses = Array.from({ length: 50 }, () => hexlify(randomBytes(20)));
  const texts = Array.from({ length: 50 }, (_, n) => randomBytes(n === 7 ? 40 : n));
  const before = { addresses: addresses.map((each) => getAddress(each)), texts: texts.map((each) => keccak256(each)) };
  rememberAddressHashes();
  for (let time = 0; time < 3; time++) {
    assert.deepEqual(addresses.map((each) => getAddress(each)), before.addresses);
    assert.deepEqual(texts.map((each) => keccak256(each)), before.texts);
  }
  assert.throws(() => getAddress(`${A.slice(0, -1)}4`), /bad address checksum/);
});
