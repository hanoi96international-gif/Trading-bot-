import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Contract, Interface, ZeroAddress, getAddress } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, FACTORY_ABI, V4_STATE_VIEW_ABI } from '../src/abis.ts';
import { PriceOracle } from '../src/prices.ts';
import { pairKey, poolIdOf } from '../src/uniswap-v4.ts';

const address = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const WETH = address(0x10);
const USDC = address(0x20);
const DAI = address(0x30);
const TKN = address(0x40);
const X = address(0x50);
const AERO_FACTORY = address(0xf1);
const UNI_FACTORY = address(0xf2);
const BROKEN_FACTORY = address(0xf3);
const STATE_VIEW = address(0xf4);
const TOKENS: Record<string, { symbol: string; decimals: number }> = {
  [WETH]: { symbol: 'WETH', decimals: 18 },
  [USDC]: { symbol: 'USDC', decimals: 6 },
  [DAI]: { symbol: 'DAI', decimals: 18 },
  [TKN]: { symbol: 'TKN', decimals: 18 },
  [X]: { symbol: 'X', decimals: 8 },
};

/** sqrtPriceX96 of a pool where one whole `base` is worth `price` whole `quote`. */
function sqrtFor(base: string, quote: string, price: number): bigint {
  const [b, q] = [TOKENS[base]!.decimals, TOKENS[quote]!.decimals];
  const raw = BigInt(base) < BigInt(quote) ? price * 10 ** (q - b) : 10 ** (b - q) / price;
  return BigInt(Math.round(Math.sqrt(raw) * 2 ** 96));
}

const iface = new Interface([...FACTORY_ABI, ...COMMON_POOL_ABI, ...ERC20_ABI, ...V4_STATE_VIEW_ABI]);

/** A chain with Aero-style pools, a Uniswap V3 factory, a factory that does not answer and a V4 StateView. */
function chain() {
  const pools = new Map<string, { pair: [string, string]; key: number; sqrt: bigint; liquidity: bigint }>();
  const pool = (n: number, factory: string, base: string, quote: string, key: number, price: number, liquidity: bigint) =>
    pools.set(address(n), { pair: [base, quote], key, sqrt: sqrtFor(base, quote, price), liquidity, factory } as never);
  pool(0x101, AERO_FACTORY, WETH, USDC, 100, 3000, 10n ** 18n);
  pool(0x102, AERO_FACTORY, WETH, USDC, 1, 2000, 10n ** 15n); // less liquidity: not the price
  pool(0x103, AERO_FACTORY, TKN, WETH, 100, 0.01, 10n ** 18n); // TKN only against WETH
  pool(0x104, UNI_FACTORY, WETH, DAI, 500, 3100, 10n ** 20n); // DAI comes after USDC
  const v4Pool = poolIdOf(pairKey(X, USDC, 500, 10));
  const calls: string[] = [];
  let failFirstFactory = false;
  const provider = {
    call: async (tx: { to: string; data: string }) => {
      const to = getAddress(tx.to);
      const parsed = iface.parseTransaction({ data: tx.data })!;
      calls.push(`${parsed.name}@${to}`);
      const reply = (...values: unknown[]) => iface.encodeFunctionResult(parsed.fragment, values);
      if (parsed.name === 'tickSpacings') return reply([1n, 100n]);
      if (parsed.name === 'getPool') {
        if (to === BROKEN_FACTORY || (failFirstFactory && to === AERO_FACTORY)) throw new Error('connection reset');
        const [a, b, key] = parsed.args as unknown as [string, string, bigint];
        for (const [at, p] of pools) {
          const same = new Set([getAddress(a), getAddress(b)]);
          if ((p as never as { factory: string }).factory === to && same.has(p.pair[0]) && same.has(p.pair[1]) && Number(key) === p.key) return reply(at);
        }
        return reply(ZeroAddress);
      }
      if (parsed.name === 'slot0') return reply(pools.get(to)!.sqrt, 0n);
      if (parsed.name === 'liquidity') return reply(pools.get(to)!.liquidity);
      if (parsed.name === 'getSlot0') return reply(parsed.args[0] === v4Pool ? sqrtFor(X, USDC, 2) : 0n, 0n, 0n, 500n);
      if (parsed.name === 'getLiquidity') return reply(10n ** 12n);
      if (parsed.name === 'symbol') return reply(TOKENS[to]!.symbol);
      if (parsed.name === 'decimals') return reply(BigInt(TOKENS[to]!.decimals));
      throw new Error(`unexpected ${parsed.name}`);
    },
  };
  const oracle = new PriceOracle(provider as never, new Contract(AERO_FACTORY, FACTORY_ABI, provider as never), 31337n, undefined, [
    { factory: new Contract(UNI_FACTORY, FACTORY_ABI, provider as never), keys: async () => [100, 500, 3000] },
    { factory: new Contract(BROKEN_FACTORY, FACTORY_ABI, provider as never), keys: async () => [500] },
    { v4: { stateView: STATE_VIEW } },
  ]);
  oracle.learn(Object.entries(TOKENS).map(([at, meta]) => ({ address: at, ...meta })));
  return { oracle, calls, failFirst: (fail: boolean) => (failFirstFactory = fail) };
}

const close = (actual: number | undefined, expected: number) =>
  assert.ok(actual !== undefined && Math.abs(actual / expected - 1) < 1e-6, `${actual} statt ${expected}`);

test('prices: the pool with the most liquidity, the first stablecoin, the way over WETH, V4 pools', async () => {
  const { oracle, calls } = chain();
  assert.equal(await oracle.usd(USDC), 1);
  close(await oracle.usd(WETH), 3000); // USDC before DAI, the deep CL100 pool before the shallow CL1
  close(await oracle.usd(TKN), 30); // 0.01 WETH
  close(await oracle.usd(X), 2); // only in a V4 pool
  assert.equal(await oracle.usd(DAI), 1);
  // V3-style pools: token0 from the sorted pair, never asked
  assert.ok(!calls.some((call) => call.startsWith('token0')), 'kein token0()');
});

test('prices: asked together, every pool and token is read once; cached for a minute', async () => {
  const { oracle, calls } = chain();
  const [a, b, c] = await Promise.all([oracle.usd(TKN), oracle.usd(TKN), oracle.usd(WETH)]);
  close(a, 30);
  assert.equal(a, b);
  close(c, 3000);
  const count = (name: string) => calls.filter((call) => call === name).length;
  assert.equal(count(`tickSpacings@${AERO_FACTORY}`), 1, 'Tick-Spacings einmal');
  assert.equal(count(`slot0@${address(0x101)}`), 1, 'WETH/USDC einmal gelesen');
  assert.equal(count(`symbol@${TKN}`), 0, 'Token aus learn()');
  const before = calls.length;
  close(await oracle.usd(TKN), 30);
  assert.equal(calls.length, before, 'aus dem Zwischenspeicher');
});

test('prices: a further source that fails is left out, the first one must answer', async () => {
  const { oracle, failFirst } = chain();
  close(await oracle.usd(WETH), 3000); // BROKEN_FACTORY fails on every pair
  const second = chain();
  second.failFirst(true);
  await assert.rejects(second.oracle.usd(TKN), /connection reset/);
  second.failFirst(false);
  close(await second.oracle.usd(TKN), 30); // the failed search is not remembered
  failFirst(false);
});
