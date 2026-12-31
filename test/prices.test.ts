import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Contract, Interface, ZeroAddress, getAddress, makeError } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, FACTORY_ABI, V4_QUOTER_ABI, V4_STATE_VIEW_ABI } from '../src/abis.ts';
import { type MarketPrice, MarketPrices, marketPools } from '../src/market-price.ts';
import { NoConnectionError, isSilentService } from '../src/no-connection.ts';
import { PriceOracle, isStableSymbol, knownStables, movedAway, setStablePrice } from '../src/prices.ts';
import { listedTokens } from '../src/token-list.ts';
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
  pool(0x103, AERO_FACTORY, TKN, WETH, 100, 0.01, 10n ** 20n); // TKN only against WETH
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

/** A pool-less or thin token and what the oracle makes of it: pools by [token0, token1, price of token0 in token1, liquidity]. */
function small(pools: [string, string, number, bigint][], market?: MarketPrice, learned = Object.keys(TOKENS), held?: number[]) {
  const at = new Map(pools.map((pool, index) => [address(0x900 + index), pool]));
  let failing: boolean | string = false;
  const provider = {
    call: async (tx: { to: string; data: string }) => {
      const to = getAddress(tx.to);
      const parsed = iface.parseTransaction({ data: tx.data })!;
      const reply = (...values: unknown[]) => iface.encodeFunctionResult(parsed.fragment, values);
      if (failing === true || failing === parsed.name) throw new Error('connection reset');
      if (parsed.name === 'balanceOf' && held) return reply(BigInt(Math.round(held[[...at.keys()].indexOf(getAddress(parsed.args[0] as string))]! * 10 ** TOKENS[to]!.decimals)));
      // only the first pool has a usual key (all of them where their money is known)
      if (parsed.name === 'getPool') {
        const [a, b] = parsed.args as unknown as [string, string];
        if (held) return reply([...at].find(([, pool]) => new Set(pool.slice(0, 2)).has(getAddress(a)) && new Set(pool.slice(0, 2)).has(getAddress(b)))?.[0] ?? ZeroAddress);
        const [first] = at;
        return reply(first && new Set(first[1].slice(0, 2)).has(getAddress(a)) && new Set(first[1].slice(0, 2)).has(getAddress(b)) ? first[0] : ZeroAddress);
      }
      const pool = at.get(to)!;
      if (parsed.name === 'slot0') return reply(sqrtFor(pool[0], pool[1], pool[2]), 0n);
      if (parsed.name === 'liquidity') return reply(pool[3]);
      throw new Error(`unexpected ${parsed.name}`);
    },
  };
  const oracle = new PriceOracle(provider as never, undefined, 31337n, undefined, [{ factory: new Contract(UNI_FACTORY, FACTORY_ABI, provider as never), keys: async () => [500] }], market);
  oracle.learn(learned.map((where) => ({ address: where, ...TOKENS[where]! })));
  const know = (index: number) => {
    const [where, pool] = [...at][index]!;
    const [token0, token1] = BigInt(pool[0]) < BigInt(pool[1]) ? [pool[0], pool[1]] : [pool[1], pool[0]];
    oracle.learnPool({ address: where, token0, token1 });
  };
  return { oracle, know, at, fail: (value: boolean | string) => (failing = value) };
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

test('prices: pools added later are found without a restart, a silent DEX is asked again, a failed search keeps what is known', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const pools: [string, string, number, bigint][] = [];
  const { oracle, fail, at } = small(pools);
  assert.equal(await oracle.usd(WETH), undefined, 'noch kein Pool');
  at.set(address(0x900), [WETH, USDC, 3000, 10n ** 18n]);
  context.mock.timers.tick(61_000);
  assert.equal(await oracle.usd(WETH), undefined, 'nicht bei jedem Kurs neu gesucht');
  context.mock.timers.tick(5 * 60_000);
  close(await oracle.usd(WETH), 3000);
  // an hour later the pool is another one; the search for it fails once: the known one goes on
  fail('getPool');
  context.mock.timers.tick(61 * 60_000);
  close(await oracle.usd(WETH), 3000);
  fail(false);
  at.clear();
  at.set(address(0x901), [WETH, USDC, 3100, 10n ** 18n]);
  context.mock.timers.tick(6 * 60_000);
  close(await oracle.usd(WETH), 3100);
});

test('prices: a DEX that is silent at a later search keeps its pools, a small pool of another one does not make the price', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  // the little pool answers always, the deep one belongs to the DEX that will be silent
  const pools = new Map<string, [number, bigint]>([[address(0x900), [2500, 10n ** 15n]], [address(0xa00), [3000, 10n ** 19n]]]);
  const DEEP_FACTORY = address(0xfad);
  let silent = false;
  const provider = {
    call: async (tx: { to: string; data: string }) => {
      const to = getAddress(tx.to);
      const parsed = iface.parseTransaction({ data: tx.data })!;
      const reply = (...values: unknown[]) => iface.encodeFunctionResult(parsed.fragment, values);
      if (parsed.name === 'getPool') {
        if (to === DEEP_FACTORY && silent) throw new Error('connection reset');
        const pair = new Set([getAddress(parsed.args[0] as string), getAddress(parsed.args[1] as string)]);
        return reply(pair.has(WETH) && pair.has(USDC) ? address(to === DEEP_FACTORY ? 0xa00 : 0x900) : ZeroAddress);
      }
      const [price, liquidity] = pools.get(to)!;
      if (parsed.name === 'slot0') return reply(sqrtFor(WETH, USDC, price), 0n);
      return reply(liquidity);
    },
  };
  const source = (factory: string) => ({ factory: new Contract(factory, FACTORY_ABI, provider as never), keys: async () => [500] });
  const oracle = new PriceOracle(provider as never, undefined, 31337n, undefined, [source(UNI_FACTORY), source(DEEP_FACTORY)]);
  oracle.learn([WETH, USDC].map((where) => ({ address: where, ...TOKENS[where]! })));
  close(await oracle.usd(WETH), 3000);
  silent = true;
  context.mock.timers.tick(61 * 60_000);
  close(await oracle.usd(WETH), 3000);
  // back again: found anew, nothing twice
  silent = false;
  context.mock.timers.tick(6 * 60_000);
  close(await oracle.usd(WETH), 3000);
});

test('prices: "no price" does not outlive the stablecoin that was learned after it', async () => {
  const { oracle } = small([[WETH, USDC, 3000, 10n ** 18n]], undefined, [WETH]);
  assert.equal(await oracle.usd(WETH), undefined);
  // asked before, answered after
  const asked = oracle.usd(WETH);
  oracle.learn([{ address: USDC, ...TOKENS[USDC]! }]);
  await asked;
  close(await oracle.usd(WETH), 3000);
});

test("prices: the position's own pool counts, whatever its fee (USDC/kHYPE on Uniswap V4 of Ink, 0.25 %)", async () => {
  // no pool with a usual key; the pool of the position has another fee
  const { oracle, know } = small([[WETH, USDC, 3000, 10n ** 18n], [TKN, USDC, 66, 10n ** 18n], [X, TKN, 2, 10n ** 20n]]);
  assert.equal(await oracle.usd(TKN), undefined);
  know(1);
  close(await oracle.usd(TKN), 66); // at once, not after the minute "no price" is kept
  // a pool of two tokens neither of which is a stablecoin or wrapped ETH: over the price of the other one
  assert.equal(await oracle.usd(X), undefined);
  know(2);
  close(await oracle.usd(X), 132);
  // wrapped ETH with a thin pool and a pool against a token priced over wrapped ETH: no waiting for itself
  const loop = small([[WETH, USDC, 3000, 10n ** 12n], [WETH, TKN, 50, 10n ** 18n]]);
  loop.know(1);
  close(await loop.oracle.usd(WETH), 3000);
  close(await loop.oracle.usd(TKN), 60);
});

test('prices: the pool with the most money at its price, not the first stablecoin with any pool (LINK on Camelot, 2.2 times its price)', async () => {
  // TKN/USDC with next to nothing in it at 5 $, TKN/WETH deep at 0.01 WETH
  const { oracle, know } = small([[WETH, USDC, 3000, 10n ** 18n], [TKN, USDC, 5, 10n ** 9n], [TKN, WETH, 0.01, 10n ** 23n]]);
  know(1);
  know(2);
  close(await oracle.usd(TKN), 30);
});

test('prices: the market where the pools have no price or next to no money, never for price orders', async () => {
  const asked: string[] = [];
  let quote: { usd: number; liquidityUsd: number } | undefined = { usd: 7, liquidityUsd: 50_000 };
  const market: MarketPrice = async (token) => {
    asked.push(token);
    if (!quote) throw new Error('HTTP 429');
    return quote;
  };
  const none = small([[WETH, USDC, 3000, 10n ** 18n]], market);
  close(await none.oracle.usd(TKN), 7);
  assert.equal(await none.oracle.usd(TKN, 5_000), undefined, 'eine Preis-Order handelt nach den Pools');
  // thin: the market's price if it is another one, else the pool's (it is newer)
  const thin = small([[TKN, USDC, 5, 10n ** 15n]], market);
  close(await thin.oracle.usd(TKN), 7);
  quote = { usd: 5.1, liquidityUsd: 50_000 };
  close(await small([[TKN, USDC, 5, 10n ** 15n]], market).oracle.usd(TKN), 5);
  // deep at an absurd price: the market counts if real money stands behind it
  quote = { usd: 7, liquidityUsd: 50_000 };
  close(await small([[TKN, USDC, 168, 10n ** 18n]], market).oracle.usd(TKN), 7);
  close(await small([[TKN, USDC, 8, 10n ** 18n]], market).oracle.usd(TKN), 8);
  quote = { usd: 7, liquidityUsd: 2_000 };
  close(await small([[TKN, USDC, 168, 10n ** 18n]], market).oracle.usd(TKN), 168);
  // a market that does not answer changes nothing
  quote = undefined;
  close(await small([[TKN, USDC, 5, 10n ** 15n]], market).oracle.usd(TKN), 5);
  assert.equal(await small([], market).oracle.usd(TKN), undefined);
  // a forgotten pool with next to nothing in it is no price: not while the market is silent, not for a price order
  assert.equal(await small([[TKN, USDC, 5, 10n ** 9n]], market).oracle.usd(TKN), undefined);
  assert.equal(await small([[TKN, USDC, 5, 10n ** 9n]]).oracle.usd(TKN, 5_000), undefined);
  // who did not answer is told with it, and only where the price is missing for it
  const silent = new NoConnectionError('DexScreener antwortet nicht');
  const asks = async (oracle: PriceOracle) => [await oracle.usd(TKN), oracle.unanswered(TKN)];
  assert.deepEqual(await asks(small([], () => Promise.reject(silent)).oracle), [undefined, silent]);
  assert.deepEqual(await asks(small([[TKN, USDC, 5, 10n ** 9n]], () => Promise.reject(silent)).oracle), [undefined, silent]);
  assert.deepEqual((await asks(small([[TKN, USDC, 5, 10n ** 15n]], () => Promise.reject(silent)).oracle))[1], undefined);
  assert.deepEqual(await asks(small([], async () => undefined).oracle), [undefined, undefined]);
  assert.deepEqual(await asks(small([], () => Promise.reject(new Error('HTTP 400'))).oracle), [undefined, undefined], 'eine Absage');
  // a further DEX that is silent: its pools may have the price
  const further = small([]).oracle;
  const refused = Object.assign(new Error('zu viele Anfragen'), { code: 'SERVER_ERROR' });
  const other = { factory: new Contract(address(0x77), FACTORY_ABI), keys: () => Promise.reject(refused) };
  further.addSource(other);
  assert.deepEqual(await asks(further), [undefined, refused]);
  // unless the app holds a position in it
  const mine = small([[TKN, USDC, 5, 10n ** 9n]], market);
  mine.know(0);
  close(await mine.oracle.usd(TKN), 5);
  // stablecoins are never asked
  asked.length = 0;
  assert.equal(await none.oracle.usd(USDC), 1);
  assert.equal(asked.length, 0);
});

test("the market's price: DexScreener's best pool against a token the app knows; kept through a failure, then a pause", async () => {
  const KHYPE = '0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929';
  const INK_USDC = '0x2D270e6886d130D724215A266106e6832161EAEd';
  const pair = (other: string, priceUsd: string, usd: number) => ({
    dexId: 'uniswap',
    labels: ['v4'],
    baseToken: { address: KHYPE, symbol: 'kHYPE', name: 'Kraken Wrapped HYPE' },
    quoteToken: { address: other, symbol: 'Q', name: 'Q' },
    priceUsd,
    priceNative: priceUsd,
    liquidity: { usd, base: usd / 2 / Number(priceUsd), quote: usd / 2 },
    volume: { h24: 1_000 },
  });
  const urls: string[] = [];
  let answer: { status: number; body: string } = { status: 200, body: JSON.stringify([pair(address(0x77), '900', 9_000_000), pair(INK_USDC, '66.35', 181_049)]) };
  let time = 1_000_000;
  const market = new MarketPrices(async (url) => (urls.push(url), answer), () => time);
  const ink = market.on('57073')!;
  assert.deepEqual(await ink(KHYPE), { usd: 66.35, liquidityUsd: 181_049 });
  assert.match(urls[0]!, /^https:\/\/api\.dexscreener\.com\/token-pairs\/v1\/ink\/0xad09cd20/);
  await ink(KHYPE);
  assert.equal(urls.length, 1, 'eine Minute lang dieselbe Antwort');
  // no answer: the last price stays, and nobody is asked for a while
  time += 61_000;
  answer = { status: 429, body: '' };
  assert.equal((await ink(KHYPE))?.usd, 66.35);
  assert.equal(urls.length, 2);
  await assert.rejects(ink(address(0x78)), (error: Error) => /DexScreener/.test(error.message) && isSilentService(error));
  assert.equal(urls.length, 2, 'Pause');
  // after an hour without an answer there is no price any more
  time += 61 * 60_000;
  await assert.rejects(ink(KHYPE), (error: Error) => /429/.test(error.message) && isSilentService(error));
  // a page of somebody else in its place (the login of a hotel's network); a no of DexScreener stays one
  time += 61 * 60_000;
  answer = { status: 200, body: '<html>Bitte anmelden</html>' };
  await assert.rejects(ink(KHYPE), isSilentService);
  time += 61 * 60_000;
  answer = { status: 400, body: '' };
  await assert.rejects(ink(KHYPE), (error: Error) => /400/.test(error.message) && !isSilentService(error));
  // next to no money in the pool: no price
  time += 61 * 60_000;
  answer = { status: 200, body: JSON.stringify([pair(INK_USDC, '66.35', 500)]) };
  assert.equal(await ink(KHYPE), undefined);
  assert.equal(market.on('31337'), undefined);
});

test('the pools of a token: from the answer that has its price, the largest first, kept for ten minutes', async () => {
  const TOKEN = address(0x91);
  const [OTHER, ID] = [address(0x92), `0x${'ab'.repeat(32)}`];
  const pair = (pairAddress: string, base: string, quote: string, usd: unknown) => ({ pairAddress, baseToken: { address: base }, quoteToken: { address: quote }, priceUsd: '2', priceNative: '2', liquidity: usd === undefined ? undefined : { usd } });
  const urls: string[] = [];
  let answer = { status: 200, body: JSON.stringify([pair(address(0x93), TOKEN, OTHER, 5_000), pair(ID.toUpperCase().replace('0X', '0x'), OTHER, TOKEN, 90_000), pair('kaputt', TOKEN, OTHER, 1), pair(address(0x94), TOKEN, 'x', 1), pair(address(0x95), TOKEN, OTHER, undefined)]) };
  let time = 1_000_000;
  const market = new MarketPrices(async (url) => (urls.push(url), answer), () => time);
  const small = [TOKEN.toLowerCase(), OTHER.toLowerCase()];
  const expected = [
    { address: ID, tokens: [...small].reverse(), liquidityUsd: 90_000 },
    { address: address(0x93).toLowerCase(), tokens: small, liquidityUsd: 5_000 },
    { address: address(0x95).toLowerCase(), tokens: small, liquidityUsd: 0 },
  ];
  assert.deepEqual(await market.poolsOf('4663', TOKEN), expected);
  await market.poolsOf('4663', TOKEN);
  assert.equal(urls.length, 1);
  // a market that does not answer: what it said before
  time += 11 * 60_000;
  answer = { status: 429, body: '' };
  assert.equal(market.silentAbout('4663', OTHER), false, 'danach hat noch niemand gefragt');
  assert.deepEqual(await market.poolsOf('4663', TOKEN), expected);
  assert.deepEqual(await market.poolsOf('4663', OTHER), []);
  // … which is no "there are none" where nothing is known from before
  assert.deepEqual([TOKEN, OTHER, OTHER.toLowerCase()].map((token) => market.silentAbout('4663', token)), [false, true, true]);
  assert.deepEqual(await market.poolsOf('31337', TOKEN), []);
  assert.deepEqual(marketPools('kein JSON'), []);
  // one without a price is no pool of 0 $: the money in it says the app's directory
  const { pairs } = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-ohne-preis.json', import.meta.url), 'utf8'));
  assert.deepEqual([marketPools(pairs), marketPools([{ ...pairs[0], priceUsd: '1' }]).length], [[], 1]);
  assert.equal(marketPools([{ ...pairs[0], priceUsd: '1', pairCreatedAt: 1_792_000_000_000 }])[0]!.createdAt, 1_792_000_000_000);
});

test('the pools of a token of X Layer, which DexScreener does not know, from GeckoTerminal', async () => {
  const XENO = '0x69d144e18322b8e128c881f0947c76d4001fc9e9';
  const { gecko } = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8'));
  const urls: string[] = [];
  let answer: { status: number; body: string } = { status: 200, body: JSON.stringify(gecko) };
  let time = 1_000_000;
  const market = new MarketPrices(async (url) => (urls.push(url), answer), () => time);
  const [pools, again] = await Promise.all([market.poolsOf('196', XENO.toUpperCase().replace('0X', '0x')), market.poolsOf('196', XENO)]);
  assert.deepEqual(urls, [`https://api.geckoterminal.com/api/v2/networks/x-layer/tokens/${XENO}/pools?page=1`], 'zwei Fragen zugleich, eine Anfrage');
  assert.deepEqual(again, pools);
  assert.deepEqual(pools.map(({ address, liquidityUsd }) => [address.slice(0, 10), Math.round(liquidityUsd)]), [['0xddc86f4f', 89_263], ['0xea917435', 61_755], ['0x5a8e0ea8', 39_049], ['0xcecccec6', 715]]);
  // (the coin of the chain itself has address zero there, as DexScreener writes it elsewhere)
  assert.deepEqual([pools[0]!.tokens, pools[0]!.createdAt], [[XENO, `0x${'0'.repeat(40)}`], Date.parse('2026-12-27T16:00:39Z')]);
  // silent: what it said before, and asked again soon
  time += 10 * 60_000;
  answer = { status: 429, body: '' };
  assert.deepEqual(await market.poolsOf('196', XENO), pools);
  assert.equal(urls.length, 2);
  await market.poolsOf('196', XENO);
  assert.equal(urls.length, 2, 'sofort wieder gefragt');
  time += 31_000;
  answer = { status: 200, body: '{"data":[]}' };
  assert.deepEqual([await market.poolsOf('196', XENO), urls.length], [[], 3]);
  assert.equal(market.silentAbout('196', XENO), false, 'eine leere Antwort ist eine');
  // one it never told anything about: that stays unknown until it answers
  const other = address(0xc4);
  answer = { status: 503, body: '' };
  assert.deepEqual([await market.poolsOf('196', other), market.silentAbout('196', other)], [[], true]);
  time += 31_000;
  assert.deepEqual([await market.poolsOf('196', other), market.silentAbout('196', other)], [[], true]);
  time += 31_000;
  answer = { status: 200, body: '{"data":[]}' };
  assert.deepEqual([await market.poolsOf('196', other), market.silentAbout('196', other)], [[], false]);
  assert.equal(market.on('196'), undefined);
});

test('the pools of a token of Arbitrum: DexScreener lists none of Uniswap V4 there, GeckoTerminal adds them', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const FORA = '0x2f368d553f220e17357fbb20d0ff69bcb26e77db';
  const { arbitrum } = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8'));
  const V3 = `0x${'a3'.repeat(20)}`;
  const listed = JSON.stringify([{ chainId: 'arbitrum', pairAddress: V3, baseToken: { address: FORA }, quoteToken: { address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' }, priceUsd: '2.18', liquidity: { usd: 90_000, base: 20_000, quote: 45_000 } }]);
  const urls: string[] = [];
  let gecko: Promise<{ status: number; body: string }> = Promise.resolve({ status: 200, body: JSON.stringify(arbitrum) });
  let time = 1_000_000;
  const reader = () => new MarketPrices((url) => (urls.push(new URL(url).host), url.includes('geckoterminal') ? gecko : Promise.resolve({ status: 200, body: listed })), () => time);
  const market = reader();
  assert.deepEqual((await market.poolsOf('42161', FORA)).map(({ address, liquidityUsd }) => [address.slice(0, 10), Math.round(liquidityUsd)]), [['0x71743469', 580_497], [V3.slice(0, 10), 90_000], ['0xd12c8425', 2], ['0xb08e76e9', 0]]);
  assert.deepEqual([urls.sort(), market.silentAbout('42161', FORA)], [['api.dexscreener.com', 'api.geckoterminal.com'], false]);
  // everywhere else DexScreener lists them: nobody else is asked
  urls.length = 0;
  await market.poolsOf('8453', FORA);
  assert.deepEqual(urls, ['api.dexscreener.com']);
  // it takes its time: nobody waits long for it, and what comes later is there for the next question
  let answer!: (value: { status: number; body: string }) => void;
  gecko = new Promise((resolve) => (answer = resolve));
  const slow = reader();
  const first = slow.poolsOf('42161', FORA);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  t.mock.timers.tick(2_500);
  assert.deepEqual([(await first).map(({ address }) => address), slow.silentAbout('42161', FORA)], [[V3], true]);
  answer({ status: 200, body: JSON.stringify(arbitrum) });
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(slow.silentAbout('42161', FORA), false);
  assert.equal((await slow.poolsOf('42161', FORA)).length, 4);
  // silent, then: that is known of it, too
  gecko = Promise.resolve({ status: 429, body: '' });
  const mute = reader();
  assert.deepEqual([(await mute.poolsOf('42161', FORA)).length, mute.silentAbout('42161', FORA)], [1, true]);
  time += 31_000;
  gecko = Promise.resolve({ status: 200, body: JSON.stringify(arbitrum) });
  assert.deepEqual([(await mute.poolsOf('42161', FORA)).length, mute.silentAbout('42161', FORA)], [4, false]);
});

test('prices: a share of X Layer over the coin it trades against (xBTC), not over a little pool with a stablecoin', async () => {
  const XL_USDC = getAddress('0xb6ceceab302e2e4948951ee7843fc24e92933061');
  const XBTC = getAddress('0xb7c00000bcdeef966b20b3d884b98e64d2b06b4f');
  const SHARE = address(0xa1);
  Object.assign(TOKENS, { [XL_USDC]: { symbol: 'USDC', decimals: 6 }, [XBTC]: { symbol: 'xBTC', decimals: 8 }, [SHARE]: { symbol: 'wCRCLx', decimals: 18 } });
  const pools: Record<string, [string, string, number, bigint]> = {
    [address(0xb01)]: [SHARE, XL_USDC, 67, 10n ** 14n],
    [address(0xb02)]: [SHARE, XBTC, 0.001, 10n ** 16n],
    [address(0xb03)]: [XBTC, XL_USDC, 47_000, 10n ** 14n],
  };
  const provider = {
    call: async (tx: { to: string; data: string }) => {
      const to = getAddress(tx.to);
      const parsed = iface.parseTransaction({ data: tx.data })!;
      const reply = (...values: unknown[]) => iface.encodeFunctionResult(parsed.fragment, values);
      if (parsed.name === 'getPool') {
        const pair = [getAddress(parsed.args[0] as string), getAddress(parsed.args[1] as string)];
        return reply(Object.entries(pools).find(([, pool]) => pair.includes(pool[0]) && pair.includes(pool[1]))?.[0] ?? ZeroAddress);
      }
      if (parsed.name === 'slot0') return reply(sqrtFor(pools[to]![0], pools[to]![1], pools[to]![2]), 0n);
      if (parsed.name === 'liquidity') return reply(pools[to]![3]);
      throw new Error(`unexpected ${parsed.name}`);
    },
  };
  const on = (chainId: bigint) => {
    const oracle = new PriceOracle(provider as never, undefined, chainId, undefined, [{ factory: new Contract(UNI_FACTORY, FACTORY_ABI, provider as never), keys: async () => [500] }]);
    oracle.learn([XL_USDC, XBTC, SHARE].map((at) => ({ address: at, ...TOKENS[at]! })));
    return oracle;
  };
  close(await on(196n).usd(SHARE), 47);
  close(await on(196n).usd(XBTC), 47_000);
  close(await on(31337n).usd(SHARE), 67);
  // deep enough against the stablecoin: that pool counts
  pools[address(0xb01)]![3] = 10n ** 17n;
  close(await on(196n).usd(SHARE), 67);
});

test('prices: a stablecoin that lost its dollar counts with what it is worth, and its rate in another one is known', async () => {
  // USDC at 0.92 DAI, a deep pool; WETH 3,000 USDC
  const { oracle, know } = small([
    [USDC, DAI, 0.92, 10n ** 24n],
    [WETH, USDC, 3000, 10n ** 20n],
  ]);
  know(1);
  const rate = await oracle.stableRate(USDC);
  assert.equal(rate?.other, DAI);
  close(rate!.rate, 0.92);
  try {
    setStablePrice('31337', USDC.toLowerCase(), 0.9);
    assert.equal(await oracle.usd(USDC), 0.9);
    close(await oracle.usd(WETH), 2700);
    assert.equal(await oracle.usd(DAI), 1);
  } finally {
    setStablePrice('31337', USDC, undefined);
  }
  assert.equal(await oracle.usd(USDC), 1);
  // next to nothing in the pool says nothing
  assert.equal(await small([[USDC, DAI, 0.92, 10n ** 12n]]).oracle.stableRate(USDC), undefined);
});

test('prices: a pool that moved away from the kept prices; read again, but a price of the market stays', async () => {
  assert.ok(!movedAway(3000, 1, 3005) && movedAway(3000, 1, 2800) && movedAway(1, 3000, 1 / 2800));
  assert.ok(!movedAway(undefined, 1, 2800) && !movedAway(3000, 1, 0));
  const pools: [string, string, number, bigint][] = [[WETH, USDC, 3000, 10n ** 20n]];
  const { oracle } = small(pools);
  close(await oracle.usd(WETH), 3000);
  pools[0]![2] = 2800;
  close(await oracle.usd(WETH), 3000);
  const now = Date.now;
  try {
    Date.now = () => now() + 5_000;
    close(await oracle.again(WETH), 2800);
  } finally {
    Date.now = now;
  }
  const market = small([[TKN, USDC, 5, 10n ** 9n]], async () => ({ usd: 7, liquidityUsd: 900_000 }) as never);
  close(await market.oracle.usd(TKN), 7);
  close(await market.oracle.again(TKN), 7);
});

test('prices: a pool that looks deep with next to nothing in it does not make the price where the market is silent (KET on Avalanche)', async () => {
  const pools: [string, string, number, bigint][] = [
    [TKN, USDC, 10_210, 10n ** 16n], // 1.43 USDC in it, and a depth of about a million dollars
    [WETH, USDC, 3000, 10n ** 18n],
    [TKN, WETH, 0.00000005, 10n ** 23n], // the pool people trade in
  ];
  const silent: MarketPrice = async () => {
    throw new Error('DexScreener antwortet nicht');
  };
  for (const market of [undefined, silent, async () => undefined]) {
    const { oracle } = small(pools, market, undefined, [1.43, 900_000, 45]);
    close(await oracle.usd(TKN), 0.00015);
    // a price order asks the pools only, and gets the same
    close(await oracle.usd(TKN, 1_000), 0.00015);
  }
  // nothing in the other pool either: no price is better than that one
  assert.equal(await small(pools, silent, undefined, [1.43, 900_000, 0.01]).oracle.usd(TKN), undefined);
  // the market agrees with a little pool: nobody needs to look at its money
  close(await small([[TKN, USDC, 2, 10n ** 16n]], async () => ({ usd: 2.01, liquidityUsd: 5_000 }), undefined, [20]).oracle.usd(TKN), 2);
  // the app's own pool counts, whatever is in it; so does one whose money the chain does not tell
  const own = small([pools[0]!], silent, undefined, [1.43]);
  own.know(0);
  close(await own.oracle.usd(TKN), 10_210);
  const mute = small([pools[0]!], silent, undefined, [1.43]);
  mute.fail('balanceOf');
  close(await mute.oracle.usd(TKN), 10_210);
});

/** A chain with nothing but Uniswap V4: hook-less pools of 0.05 %, `pays`: so much of token 1 each can pay out (undefined: the quoter is silent). */
function v4Only(pools: { base: string; quote: string; price: number; liquidity: bigint; pays?: number }[], market?: MarketPrice) {
  const reads = new Interface([...ERC20_ABI, ...V4_STATE_VIEW_ABI, ...V4_QUOTER_ABI]);
  const at = new Map(pools.map((pool) => [poolIdOf(pairKey(pool.base, pool.quote, 500, 10)), pool]));
  const asked: { sells: string; amount: bigint }[] = [];
  const provider = {
    call: async (tx: { data: string }) => {
      const { name, args, fragment } = reads.parseTransaction({ data: tx.data })!;
      const reply = (...values: unknown[]) => reads.encodeFunctionResult(fragment, values);
      const pool = at.get(name === 'quoteExactOutputSingle' ? poolIdOf(pairKey(args[0].poolKey.currency0, args[0].poolKey.currency1, 500, 10)) : (args[0] as string));
      if (name === 'getSlot0') return reply(pool ? sqrtFor(pool.base, pool.quote, pool.price) : 0n, 0n, 0n, 500n);
      if (name === 'getLiquidity') return reply(pool!.liquidity);
      assert.equal(name, 'quoteExactOutputSingle');
      const { poolKey, zeroForOne, exactAmount } = args[0];
      const [sells, buys] = zeroForOne ? [poolKey.currency0, poolKey.currency1] : [poolKey.currency1, poolKey.currency0];
      assert.equal(buys, pool!.quote, 'gefragt ist das Geld, nicht der Token');
      asked.push({ sells, amount: exactAmount });
      if (pool!.pays === undefined) throw new Error('connection reset');
      // (what the quoter of V4 says of a pool without so much: UnexpectedRevertBytes around NotEnoughLiquidity)
      if (Number(exactAmount) > pool!.pays * 10 ** TOKENS[pool!.quote]!.decimals) throw makeError('execution reverted', 'CALL_EXCEPTION', { data: '0x6190b2b0' } as never);
      return reply(1n, 100_000n);
    },
  };
  const oracle = new PriceOracle(provider as never, undefined, 31337n, undefined, [{ v4: { stateView: STATE_VIEW, quoter: address(0xf5) } }], market);
  oracle.learn(Object.entries(TOKENS).map(([where, meta]) => ({ address: where, ...meta })));
  return { oracle, asked };
}

test('prices: a pool of Uniswap V4 that looks deep and can pay nothing out does not make the price (USDX on BNB Chain, 1 $ instead of 0.74)', async () => {
  const hollow = { base: TKN, quote: USDC, price: 1, liquidity: 10n ** 21n, pays: 0.08 };
  const deep = { base: WETH, quote: USDC, price: 3000, liquidity: 10n ** 18n, pays: 900_000 };
  const traded = { base: TKN, quote: WETH, price: 0.74 / 3000, liquidity: 10n ** 20n, pays: 0.5 };
  const { oracle, asked } = v4Only([hollow, deep, traded]);
  close(await oracle.usd(TKN), 0.74);
  // 100 $ of the other token are asked for: of USDC, then of WETH
  const [usdc, weth, ...more] = asked.filter(({ sells }) => sells === TKN).map(({ amount }) => amount);
  assert.equal(usdc, 100_000_000n);
  assert.ok(Math.abs(Number(weth) / 1e18 - 100 / 3000) < 1e-9, String(weth));
  assert.equal(more.length, 0);
  // no other pool: no price; a quoter that is silent changes nothing; neither does one where the market agrees
  assert.equal(await v4Only([hollow]).oracle.usd(TKN), undefined);
  close(await v4Only([{ ...hollow, pays: undefined }]).oracle.usd(TKN), 1);
  const agreed = v4Only([hollow], async () => ({ usd: 1.01, liquidityUsd: 5_000 }));
  close(await agreed.oracle.usd(TKN), 1);
  assert.equal(agreed.asked.length, 0);
  // the pool of a position of the app counts, whatever is in it
  const own = v4Only([hollow]);
  own.oracle.learnPool({ v4: poolIdOf(pairKey(TKN, USDC, 500, 10)), stateView: STATE_VIEW, token0: USDC, token1: TKN });
  close(await own.oracle.usd(TKN), 1);
});

test("prices: on Arc the chain's own coin is USDC, its pools say nothing of wrapped ETH", async () => {
  // the pool of the coin and USDC stands at 1 on the chain (31.12.2026, read there)
  const pool = poolIdOf(pairKey(ZeroAddress, '0x3600000000000000000000000000000000000000', 100, 1));
  const ethereum = poolIdOf(pairKey(ZeroAddress, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 500, 10));
  const read: string[] = [];
  const provider = {
    call: async (tx: { data: string }) => {
      const { name, args, fragment } = iface.parseTransaction({ data: tx.data })!;
      const reply = (...values: unknown[]) => iface.encodeFunctionResult(fragment, values);
      if (name === 'symbol') return reply('?');
      if (name === 'decimals') return reply(/^0x(36|a0b8)/i.test((tx as unknown as { to: string }).to) ? 6n : 18n);
      if (name === 'getLiquidity') return reply(10n ** 20n);
      read.push(args[0] as string);
      return reply(args[0] === pool ? 79231360513478140727896n : args[0] === ethereum ? BigInt(Math.round(Math.sqrt(3000 / 1e12) * 2 ** 96)) : 0n, 0n, 0n, 100n);
    },
  };
  const made = (chainId: bigint) => new PriceOracle(provider as never, undefined, chainId, undefined, [{ v4: { stateView: STATE_VIEW } }]);
  assert.equal(await made(5042n).usd('0x128cc466b61f542da60c70e3aa11c10e19b84edb'), undefined);
  assert.ok(read.length > 0 && !read.includes(pool), 'der Pool wird gar nicht erst gelesen');
  // where the coin is ETH its pools do count for wrapped ETH
  close(await made(1n).usd('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'), 3000);
});

test('prices: a stablecoin has no rate from a pool without money in it', async () => {
  const rate = (held: number) => small([[DAI, USDC, 0.5, 10n ** 20n]], undefined, undefined, [held]).oracle.stableRate(DAI);
  assert.equal(await rate(12), undefined);
  close((await rate(400_000))?.rate, 0.5);
});

test('prices: on the chains of the app a token is no dollar for its name alone', async () => {
  const fake = getAddress('0x5555555555555555555555555555555555555555');
  const made = (chainId: bigint) => new PriceOracle({} as never, undefined, chainId, undefined, [{ factory: {} as never, keys: async () => [500] }]);
  const base = made(8453n);
  base.learn([{ address: fake, symbol: 'USDC', decimals: 6 }]);
  assert.equal(base.isStable(fake), false);
  // one the lists know, besides the few built in, is a dollar
  const listed = listedTokens('8453').find((token) => isStableSymbol(token.symbol) && !knownStables('8453').includes(token.address))!;
  assert.equal(base.isStable(listed.address), false);
  base.learn([{ address: listed.address, symbol: listed.symbol, decimals: 18 }]);
  assert.equal(base.isStable(listed.address), true);
  // one they list by a dollar's name and call none: FRAX are the renamed shares FXS, worth a quarter of it
  const shares = listedTokens('1').find((token) => token.symbol === 'FRAX' && token.kind === 'crypto')!;
  const ethereum = made(1n);
  ethereum.learn([{ address: shares.address, symbol: 'FRAX', decimals: 18 }]);
  assert.equal(ethereum.isStable(shares.address), false);
  // test chains have tokens of their own: under a number of their own, and under Base's
  const own = made(31337n);
  own.learn([{ address: fake, symbol: 'USDC', decimals: 6 }]);
  assert.equal(own.isStable(fake), true);
  const local = made(8453n);
  local.useWrappedGas(getAddress('0x6666666666666666666666666666666666666666'));
  local.learn([{ address: fake, symbol: 'USDC', decimals: 6 }]);
  assert.equal(local.isStable(fake), true);
});
