// The Uniswap V4 pools the usual keys miss (another fee, a hook) and the tokens between two pools, as the market knows them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ZeroAddress, getAddress, makeError } from 'ethers';
import { type CreatePlan, type PoolInfo, TradeError, Trader, poolDoubt } from '../src/app/trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import type { MarketPool } from '../src/market-price.ts';
import { SOLD_OUT } from '../src/pool-health.ts';
import { knownStables, knownWeth } from '../src/prices.ts';
import { type HookFee, type PoolKey, type UniswapV4, pairKey, poolIdOf } from '../src/uniswap-v4.ts';

const CHAIN = '4663';
const USDG = getAddress(knownStables(CHAIN)[0]!);
const WETH = getAddress(knownWeth(CHAIN)!);
const NBIS = getAddress(`0x${'11'.repeat(20)}`);
const SPY = getAddress(`0x${'22'.repeat(20)}`);
const HOOK = getAddress(`0x${'33'.repeat(19)}cc`);

interface Inner {
  marketKeys(chainId: string, v4: UniswapV4, a: string, b: string, usual: readonly PoolKey[]): Promise<PoolKey[]>;
  marketBetween(chainId: string, a: string, b: string): Promise<string[]>;
  hookOf(chainId: string, legs: readonly unknown[]): Promise<HookFee | undefined>;
  v4(chainId: string): Promise<UniswapV4 | undefined>;
}

function makeTrader(pools: Record<string, MarketPool[]>, unknown: ReadonlySet<string> = new Set(), lookup?: PoolKey | ((...asked: unknown[]) => Promise<PoolKey | undefined>)) {
  const asked: string[] = [];
  const keys = new Map<string, PoolKey>();
  const trader = new Trader({} as WalletHome, {} as never, [], {
    marketPools: async (_chainId, token) => {
      asked.push(getAddress(token));
      const found = pools[getAddress(token)];
      if (!found) throw new Error('DexScreener antwortet nicht');
      return found;
    },
    v4KeyLookup: typeof lookup === 'function' ? lookup : async () => lookup,
  }) as unknown as Inner;
  const v4 = {
    // the native coin is booked as WETH
    bookToken: (address: string) => (address === ZeroAddress ? WETH : getAddress(address)),
    poolKey: async (id: string) => {
      const key = keys.get(id);
      if (!key || unknown.has(id)) throw new Error('Der PositionManager kennt den Pool nicht');
      return key;
    },
    hookFee: async (key: PoolKey) => (key.hooks === HOOK ? { hook: HOOK, lpPips: 3000, hookPips: 7000, totalPips: 10_000 } : undefined),
  } as unknown as UniswapV4;
  trader.v4 = async () => v4;
  const add = (key: PoolKey) => (keys.set(poolIdOf(key).toLowerCase(), key), poolIdOf(key).toLowerCase());
  return { trader, v4, add, asked };
}

const poolOf = (address: string, a: string, b: string, liquidityUsd: number): MarketPool => ({ address, tokens: [a.toLowerCase(), b.toLowerCase()], liquidityUsd });

test('market keys: V4 pools of the pair with another fee or a hook, none that is usual, small, of another pair or not to be read', async () => {
  const usual = pairKey(NBIS, USDG, 3000, 60, ZeroAddress);
  const odd = pairKey(NBIS, USDG, 7500, 75, ZeroAddress);
  const hooked = pairKey(NBIS, USDG, 3000, 60, HOOK);
  const small = pairKey(NBIS, USDG, 9100, 91, ZeroAddress);
  const other = pairKey(NBIS, SPY, 8000, 80, ZeroAddress);
  const lists: Record<string, MarketPool[]> = {};
  const world = makeTrader(lists);
  const id = Object.fromEntries(Object.entries({ usual, odd, hooked, small, other }).map(([name, key]) => [name, world.add(key)])) as Record<string, string>;
  lists[NBIS] = [
    poolOf(id.usual!, NBIS, USDG, 1e6),
    poolOf(id.other!, NBIS, SPY, 9e5),
    poolOf(id.hooked!, NBIS, USDG, 20_000),
    poolOf(id.odd!, USDG, NBIS, 80_000),
    poolOf(id.small!, NBIS, USDG, 900),
    poolOf(`0x${'44'.repeat(20)}`, NBIS, USDG, 5e6),
    poolOf(`0x${'55'.repeat(32)}`, NBIS, USDG, 5e6),
  ];
  assert.deepEqual(await world.trader.marketKeys(CHAIN, world.v4, USDG, NBIS, [usual]), [odd, hooked]);
  assert.deepEqual(world.asked, [NBIS], 'der Stablecoin hat Tausende Pools: nicht gefragt');
  // a market that does not answer is no error: the usual pools remain
  delete lists[NBIS];
  assert.deepEqual(await world.trader.marketKeys(CHAIN, world.v4, USDG, NBIS, [usual]), []);
});

test('market keys: a pool the PositionManager does not know comes from its creation, and only if its id fits', async () => {
  const native = pairKey(ZeroAddress, NBIS, 7500, 75, ZeroAddress);
  const id = poolIdOf(native).toLowerCase();
  const pools = { [NBIS]: [poolOf(id, NBIS, ZeroAddress, 50_000)] };
  const world = makeTrader(pools, new Set([id]), native);
  assert.deepEqual(await world.trader.marketKeys(CHAIN, world.v4, WETH, NBIS, []), [native], 'der Coin der Chain steht für WETH');
  const wrong = makeTrader(pools, new Set([id]), pairKey(ZeroAddress, NBIS, 7600, 75, ZeroAddress));
  assert.deepEqual(await wrong.trader.marketKeys(CHAIN, wrong.v4, WETH, NBIS, []), []);
});

test('market keys: the lookup hears what the market says of the pool, and an offer does not wait for it for long', async () => {
  const waited: number[] = [];
  const { useDelay } = await import('../src/timers.ts');
  useDelay(async (ms) => void waited.push(ms));
  try {
    const native = pairKey(ZeroAddress, NBIS, 7500, 75, HOOK);
    const pool = { ...poolOf(poolIdOf(native).toLowerCase(), NBIS, ZeroAddress, 50_000), createdAt: 1_798_387_239_000 };
    const told: unknown[][] = [];
    const slow = makeTrader({ [NBIS]: [pool] }, new Set(), (...asked) => (told.push(asked), new Promise(() => undefined)));
    assert.deepEqual(await slow.trader.marketKeys(CHAIN, slow.v4, WETH, NBIS, []), [], 'das Angebot wartet ohne Ende');
    assert.deepEqual([told, waited], [[[CHAIN, pool.address, pool.tokens, pool.createdAt]], [4_000]]);
  } finally {
    useDelay(undefined);
  }
});

test('market keys: a usual pool nobody knows the key of is worked out, also where the list writes the wrapped coin', async () => {
  // (Arc, X Layer, Ink: KyberSwap has no Uniswap V4 there, and the PositionManager none made by others)
  const native = pairKey(ZeroAddress, NBIS, 500, 10, ZeroAddress);
  const plain = pairKey(NBIS, USDG, 10_000, 200, ZeroAddress);
  const ids = [native, plain].map((key) => poolIdOf(key).toLowerCase());
  const world = makeTrader({ [NBIS]: [poolOf(ids[0]!, NBIS, WETH, 50_000), poolOf(ids[1]!, NBIS, USDG, 40_000)] });
  const v4 = Object.assign(world.v4, { weth: WETH });
  assert.deepEqual(await world.trader.marketKeys(CHAIN, v4, WETH, NBIS, []), [native]);
  assert.deepEqual(await world.trader.marketKeys(CHAIN, v4, USDG, NBIS, []), [plain]);
  // KyberSwap names the parts of an unusual one; the pool has the native coin, the list the wrapped one
  const odd = pairKey(ZeroAddress, NBIS, 7500, 75, ZeroAddress);
  const other = makeTrader({ [NBIS]: [poolOf(poolIdOf(odd).toLowerCase(), NBIS, WETH, 50_000)] }, new Set(), odd);
  assert.deepEqual(await other.trader.marketKeys(CHAIN, Object.assign(other.v4, { weth: WETH }), WETH, NBIS, []), [odd]);
});

test('between two pools: what the largest pools of the token trade against; the hook of a way is the dearest', async () => {
  const world = makeTrader({ [NBIS]: [poolOf(`0x${'44'.repeat(20)}`, NBIS, USDG, 2_000), poolOf(`0x${'45'.repeat(20)}`, SPY, NBIS, 60_000), poolOf(`0x${'46'.repeat(20)}`, NBIS, HOOK, 10), poolOf(`0x${'47'.repeat(20)}`, NBIS, ZeroAddress, 9_000)] });
  assert.deepEqual(await world.trader.marketBetween(CHAIN, USDG, NBIS), [SPY, USDG]);
  const plain = { v4Key: pairKey(SPY, USDG, 3000, 60, ZeroAddress) };
  assert.equal(await world.trader.hookOf(CHAIN, [plain, {}]), undefined);
  assert.equal((await world.trader.hookOf(CHAIN, [plain, { v4Key: pairKey(NBIS, SPY, 3000, 60, HOOK) }]))!.hookPips, 7000);
});

test('a node that refuses is asked again; still silent, it is not taken for "no such pool"', async () => {
  const key = pairKey(NBIS, USDG, 7500, 75, ZeroAddress);
  const busy = () => makeError('RPC antwortet mit HTTP 429', 'SERVER_ERROR', { request: undefined as never });
  let refused = 0;
  let asked = 0;
  const wallet = { requireEngine: () => ({ address: HOOK }), provider: () => ({ getCode: async () => '0x', call: async () => Promise.reject(makeError('kein Vertrag', 'CALL_EXCEPTION', { action: 'call', data: '0x', reason: null, transaction: {} as never, invocation: null, revert: null })) }) };
  const trader = new Trader(wallet as never, {} as never, [], { marketPools: async () => [poolOf(poolIdOf(key).toLowerCase(), NBIS, USDG, 50_000)] }) as unknown as Inner & {
    poolQuotes(chainId: string, a: string, b: string, amount: bigint, missed: unknown[]): Promise<{ quotes: { amountOut: bigint }[] }>;
  };
  trader.v4 = async () =>
    ({
      weth: WETH,
      bookToken: (address: string) => (address === ZeroAddress ? WETH : getAddress(address)),
      poolKey: async () => key,
      stateView: { getLiquidity: async (id: string) => (id === poolIdOf(key) ? 5n : 0n) },
      quote: async () => {
        asked++;
        if (refused-- > 0) throw busy();
        return { amountOut: 97n };
      },
    }) as unknown as UniswapV4;
  // refused once: the second answer counts
  refused = 1;
  const missed: unknown[] = [];
  assert.equal((await trader.poolQuotes(CHAIN, USDG, NBIS, 100n, missed)).quotes[0]?.amountOut, 97n);
  assert.deepEqual([asked, missed.length], [2, 0]);
  // refused twice: no pool found, but known to be no answer
  refused = 2;
  assert.deepEqual((await trader.poolQuotes(CHAIN, USDG, NBIS, 100n, missed)).quotes, []);
  assert.equal(missed.length, 1);
});

test('a pool somebody bought out takes no position, and the plan of one says what is wrong with its price', async () => {
  const wallet = { requireEngine: () => ({ address: WETH }), provider: () => ({}) } as unknown as WalletHome;
  const trader = new Trader(wallet, {} as never) as unknown as { poolInfo(target: unknown): Promise<PoolInfo>; locate(): Promise<unknown>; tokenRef(): Promise<never> };
  const target = { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDG], fee: 500 };
  trader.tokenRef = async () => {
    throw new Error('weiter gelesen');
  };
  // sUSDS/USDC on Base (31.12.2026): 3,526 USDC that belong to no range, the price at the end of the scale
  trader.locate = async () => ({ pool: WETH, sqrtPriceX96: 1_461_446_703_485_210_103_287_273_052_203_988_822_378_723_970_341n, address0: WETH, address1: USDG });
  await assert.rejects(trader.poolInfo(target), (error: Error) => error instanceof TradeError && error.message === SOLD_OUT);
  trader.locate = async () => ({ pool: WETH, sqrtPriceX96: 2n ** 96n, address0: WETH, address1: USDG });
  await assert.rejects(trader.poolInfo(target), /weiter gelesen/);
  const info = (more: Partial<PoolInfo>) => ({ price: 3_000, fee: 500, token0: { symbol: 'WETH' }, token1: { symbol: 'USDG' }, usd0: 3_000, usd1: 1, elsewhere: { usd0: 3_000, usd1: 1, silent: false }, ...more }) as PoolInfo;
  assert.equal(poolDoubt(info({})), undefined);
  assert.match(poolDoubt(info({ price: 3_600 }))!.text, /^Der Preis im Pool liegt etwa 20 % über dem Marktpreis$/);
  // against what the others say, not against the app's own price, which may be the one of this very pool
  assert.match(poolDoubt(info({ usd0: 3_600, price: 3_600 }))!.text, /^Der Preis im Pool liegt etwa 20 % über dem Marktpreis$/);
  assert.match(poolDoubt(info({ usd0: undefined, elsewhere: { usd1: 1, silent: false } }))!.text, /^Den Marktkurs von WETH kennt die App gerade nicht: /);
  const alone = poolDoubt(info({ elsewhere: { usd1: 1, silent: false } }))!;
  assert.deepEqual([alone.alone, alone.text.slice(0, 63)], [true, 'Außer diesem Pool nennt niemand einen brauchbaren Kurs von WETH']);
  // no answer is not "nobody else has a price"
  const mute = poolDoubt(info({ elsewhere: { usd1: 1, silent: true } }))!;
  assert.deepEqual([mute.alone, mute.text.slice(0, 49)], [undefined, 'Den Marktkurs von WETH kennt die App gerade nicht']);
  // what a hook takes of a swap counts like the fee: no arbitrage pays below that
  assert.equal(poolDoubt(info({ price: 3_200, hook: { hook: HOOK, lpPips: 3_000, hookPips: 57_000, totalPips: 60_000 } })), undefined);
});

test('the plan of a new position says it to a person and to a bot: the price is off the market, or nobody can tell', async () => {
  const engine = { address: WETH };
  const wallet = { requireEngine: () => engine, provider: () => ({ getBalance: async () => 10n ** 18n }), fees: async () => ({ maxFee: 1n }) } as unknown as WalletHome;
  const trader = new Trader(wallet, {} as never) as unknown as { planCreate(request: unknown): Promise<CreatePlan>; poolInfo(): Promise<PoolInfo>; heldBalance(): Promise<bigint>; planRatio(): Promise<undefined> };
  trader.heldBalance = async () => 10n ** 24n;
  trader.planRatio = async () => undefined;
  const plan = async (usd0: number | undefined, usd1: number | undefined, elsewhere: object = { usd0, usd1, silent: false }) => {
    const token = (symbol: string, address: string) => ({ symbol, address, decimals: 18 });
    const info = { chainId: '8453', dex: 'uniswap-v3', pool: HOOK, key: 500, fee: 500, tickSpacing: 10, tick: 0, sqrtPriceX96: 2n ** 96n, price: 1, balance0: 10n ** 24n, balance1: 10n ** 24n, token0: token('AAA', NBIS), token1: token('BBB', SPY), usd0, usd1, elsewhere } as unknown as PoolInfo;
    trader.poolInfo = async () => info;
    return await trader.planCreate({ info, amount0: '1', amount1: '1', rangePercent: 5, stake: false });
  };
  const fine = await plan(2, 2);
  assert.deepEqual([fine.priceDoubt, fine.warnings], [undefined, []]);
  const off = await plan(2, 3);
  assert.equal(off.priceDoubt, 'Der Preis im Pool liegt etwa 50 % über dem Marktpreis');
  assert.match(off.warnings[0]!, /^Der Preis im Pool liegt etwa 50 % über dem Marktpreis\. Was du hier einzahlst, tauschen andere /);
  const blind = await plan(2, undefined);
  assert.equal(blind.priceDoubt, 'Den Marktkurs von BBB kennt die App gerade nicht: Ob der Preis im Pool stimmt, kann sie nicht prüfen');
  assert.equal(blind.warnings.length, 1);
  // the only market of BBB: a bot reads it in the plan and leaves the pool alone, a person sees a line and no alarm
  const alone = await plan(2, 2, { usd0: 2, silent: false });
  assert.equal(alone.priceDoubt, 'Außer diesem Pool nennt niemand einen brauchbaren Kurs von BBB: Ob sein Preis stimmt, kann die App nicht prüfen');
  assert.deepEqual([alone.warnings, alone.lines.at(-1)], [[], `${alone.priceDoubt}.`]);
});

test('read ahead: the pools of a pair and of the tokens between are asked for once, without an amount, and a failure is forgotten', async () => {
  const world = makeTrader({ [NBIS]: [poolOf(`0x${'45'.repeat(20)}`, SPY, NBIS, 60_000)] });
  const pairs: string[] = [];
  const priced: string[] = [];
  const name = (token: string) => ({ [USDG]: 'USDG', [WETH]: 'WETH', [NBIS]: 'NBIS', [SPY]: 'SPY' })[getAddress(token)] ?? token;
  let down = false;
  let fees = 0;
  const trader = world.trader as unknown as {
    wallet: unknown;
    wrappedGas: unknown;
    tokenRef: unknown;
    usd: unknown;
    poolMap: unknown;
    readAhead(chainId: string, a: string | undefined, b: string | undefined): Promise<void>;
  };
  trader.wallet = { provider: () => ({}), fees: async () => void fees++, oracle: async () => ({ stableAddresses: () => [USDG] }) };
  trader.wrappedGas = async () => {
    if (down) throw makeError('RPC antwortet mit HTTP 429', 'SERVER_ERROR', { request: undefined as never });
    return { address: WETH, symbol: 'WETH', decimals: 18 };
  };
  trader.tokenRef = async (_chain: string, address: string) => ({ address: getAddress(address), symbol: name(address), decimals: 18 });
  trader.usd = async (_chain: string, address: string) => void priced.push(name(address));
  trader.poolMap = () => ({ poolsOf: async (a: string, b: string) => (pairs.push(`${name(a)}/${name(b)}`), { pools: [], missed: [] }) });

  // a silent node: nothing comes of it, and nothing is thrown either
  down = true;
  await trader.readAhead(CHAIN, undefined, NBIS);
  assert.deepEqual([pairs, fees], [[], 0]);
  // and the next time it is asked again: the coin of the chain stands for its wrapped one
  down = false;
  await trader.readAhead(CHAIN, undefined, NBIS);
  assert.deepEqual([...pairs].sort(), ['SPY/NBIS', 'USDG/NBIS', 'WETH/NBIS', 'WETH/SPY', 'WETH/USDG']);
  assert.deepEqual([[...new Set(priced)].sort(), fees], [['NBIS', 'WETH'], 1]);
  // read a moment ago: not again
  await trader.readAhead(CHAIN, undefined, NBIS);
  assert.equal(pairs.length, 5);
  // twice the same token is no pair
  await trader.readAhead(CHAIN, WETH, undefined);
  assert.equal(pairs.length, 5);
});

test('read ahead: where others offer swaps, only the pools of the pair itself', async () => {
  const pairs: string[] = [];
  const supports = { id: 'kyber', name: 'KyberSwap', supports: () => true };
  const trader = new Trader({} as WalletHome, {} as never, [supports as never], { marketPools: async () => [] }) as unknown as Record<string, unknown> & {
    readAhead(chainId: string, a: string | undefined, b: string | undefined): Promise<void>;
  };
  Object.assign(trader, {
    v4: async () => undefined,
    wallet: { provider: () => ({}), fees: async () => undefined, oracle: async () => ({ stableAddresses: () => [USDG] }) },
    wrappedGas: async () => ({ address: WETH, symbol: 'WETH', decimals: 18 }),
    tokenRef: async (_chain: string, address: string) => ({ address: getAddress(address), symbol: '?', decimals: 18 }),
    usd: async () => undefined,
    poolMap: () => ({ poolsOf: async (a: string, b: string) => (pairs.push([a, b].join()), { pools: [], missed: [] }) }),
  });
  await trader.readAhead('8453', USDG, NBIS);
  assert.deepEqual(pairs, [[USDG, NBIS].join()]);
  // (read a moment ago, however the address is written)
  assert.notEqual(USDG, USDG.toLowerCase());
  await trader.readAhead('8453', USDG.toLowerCase(), NBIS);
  assert.equal(pairs.length, 1);
});
