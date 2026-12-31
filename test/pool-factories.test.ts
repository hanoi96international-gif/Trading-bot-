// The pools the DEXes themselves name, and what the chain says lies in them: DexScreener leaves out the quiet ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AbiCoder, Interface, type Provider, makeError } from 'ethers';
import { PoolLookup } from '../src/app/pool-lookup.ts';
import { CHAINS } from '../src/chains.ts';
import { currencyCoins } from '../src/currencies.ts';
import { CURRENCY_TOKENS } from '../src/currency-data.ts';
import { trustedToken } from '../src/fund-tokens.ts';
import { amountsForLiquidity } from '../src/math.ts';
import { BESIDE_WORDS, PoolPurse, factoryPools, geckoDexPath, geckoPoolsPath, everyToken, partnersOn, readGeckoPools, v4Held, v4Numbers } from '../src/pool-factories.ts';
import type { PoolVerifier, Verdict } from '../src/pool-verify.ts';
import type { FinderPool } from '../src/pools.ts';
import { keysForPair, poolIdOf } from '../src/uniswap-v4.ts';

const MANTLE = '5000';
const INK = '57073';
const WSPYX = '0xc88fcd8b874fdb3256e8b55b3decb8c24eab4c02';
const USDC = '0x09bc4e0d864854c6afb6eb9a9cdf58ac190d0df9';
const POOL = '0x373f7a2b95f28f38500eb70652e12038cca3bab8';
const EMPTY = `0x${'2'.repeat(40)}`;
const MUTE = `0x${'3'.repeat(40)}`;
const coder = AbiCoder.defaultAbiCoder();
const calls = new Interface(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
const PRICE = 763.3;

/** Mantle's pool wSPYx/USDC: `algebra` names its price in globalState() instead of slot0(). */
function chain({ algebra = false, usdc = 54_380_715_678n, price = PRICE } = {}): Provider {
  const revert = () => {
    throw makeError('execution reverted', 'CALL_EXCEPTION', { action: 'call', data: '0x', reason: null, transaction: { to: null, data: '0x' }, invocation: null, revert: null } as never);
  };
  // USDC (6) is token0, wSPYx (18) token1: units of wSPYx for a unit of USDC
  const sqrt = BigInt(Math.floor(Math.sqrt(1e12 / price) * 2 ** 48)) * 2n ** 48n;
  return {
    call: async ({ to, data }: { to: string; data: string }) => {
      const token = to.toLowerCase();
      if (data === (algebra ? '0xe76c01e4' : '0x3850c7bd')) return coder.encode(['uint160', 'int24'], [sqrt, 0]);
      const call = calls.parseTransaction({ data });
      if (call?.name === 'decimals') return coder.encode(['uint8'], [token === USDC ? 6 : 18]);
      if (call?.name === 'symbol') return coder.encode(['string'], [token === USDC ? 'USDC' : 'wSPYx']);
      if (call?.name !== 'balanceOf') return revert();
      const holder = String(call.args[0]).toLowerCase();
      if (holder === MUTE) throw makeError('timeout', 'TIMEOUT', { operation: 'x', reason: 'x' } as never);
      return coder.encode(['uint256'], [holder === EMPTY ? 0n : token === USDC ? usdc : 71_241_583_412_976_710_000n]);
    },
    resolveName: async (name: string) => name,
  } as unknown as Provider;
}

test('the chain says what lies in a pool nobody trades in', async () => {
  for (const algebra of [false, true]) {
    const purse = new PoolPurse(chain({ algebra }), MANTLE, async (token) => (token === USDC ? 1 : 765));
    const numbers = (await purse.look(POOL, [WSPYX, USDC]))!;
    assert.ok(Math.abs(numbers.tvlUsd - (54_380.7 + 71.2416 * PRICE)) < 5, String(numbers.tvlUsd));
    assert.equal(numbers.knownUsd, numbers.tvlUsd, 'beide Token sind bekannt');
    assert.deepEqual([numbers.volumeUsd1d, numbers.symbols.get(WSPYX), numbers.symbols.get(USDC)], [0, 'wSPYx', 'USDC']);
    assert.deepEqual([...(await purse.amounts(POOL, [WSPYX, USDC]))].map(([token, amount]) => [token, Math.round(amount * 100) / 100]), [[WSPYX, 71.24], [USDC, 54_380.72]]);
    await assert.rejects(purse.amounts(MUTE, [WSPYX, USDC]));
    assert.equal(await purse.look(EMPTY, [WSPYX, USDC]), undefined);
    await assert.rejects(purse.look(MUTE, [WSPYX, USDC]), 'keine Antwort ist nicht „leer“');
  }
});

test('a pool cannot make itself rich with a price of its own', async () => {
  // one cent on the other side, a share for a million dollars
  const odd = chain({ usdc: 10_000n, price: 1_000_000 });
  assert.ok((await new PoolPurse(odd, MANTLE, async (token) => (token === USDC ? 1 : 765)).look(POOL, [WSPYX, USDC]))!.tvlUsd < 60_000, 'höchstens der Marktkurs');
  assert.ok((await new PoolPurse(odd, MANTLE, async (token) => (token === USDC ? 1 : undefined)).look(POOL, [WSPYX, USDC]))!.tvlUsd < 1, 'ohne Marktkurs höchstens so viel wie die andere Seite');
  assert.equal(await new PoolPurse(odd, MANTLE, async () => undefined).look(POOL, [WSPYX, USDC]), undefined);
});

test('what lies in a pool of a coin that only calls itself a dollar counts, but not as known money', async () => {
  const [USDT, USDX] = ['0x55d398326f99059ff775485246999027b3197955', '0x69633de1d26d6fbe7cf47b96bc12c410d50618d8'];
  const cents = (value: number) => Math.round(value * 100) / 100;
  // 71.24 of each, a USDX at 0.74 $ (in so small a pool the first of the two counts at most what lies against it)
  const purse = new PoolPurse(chain({ price: 1e12 * 0.74 }), '56', async (token) => (token === USDX ? 0.74 : 1));
  const [besideIt, ofIt] = [(await purse.look(POOL, [USDT, USDX]))!, (await purse.look(POOL, [USDX, USDT]))!];
  assert.deepEqual([besideIt, ofIt].map(({ tvlUsd, knownUsd }) => [cents(tvlUsd), cents(knownUsd)]), [[105.44, 52.72], [123.96, 71.24]]);
  const answer = (base: string, quote: string) => readGeckoPools('56', { data: [{ attributes: { address: POOL, name: 'A / B 0.3%', reserve_in_usd: '49255636', volume_usd: { h24: '1' } }, relationships: { base_token: { data: { id: `bsc_${base}` } }, quote_token: { data: { id: `bsc_${quote}` } } } }] }).get(POOL)!.knownUsd;
  assert.deepEqual([answer(USDT, USDX), answer(USDT, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c')], [0, 49_255_636]);
});

test('a pool whose partner nobody prices counts by the fund in it', async () => {
  const unpriced = (await new PoolPurse(chain(), MANTLE, async (token) => (token === WSPYX ? 765 : undefined)).look(POOL, [WSPYX, USDC]))!;
  const usual = (await new PoolPurse(chain(), MANTLE, async (token) => (token === USDC ? 1 : 765)).look(POOL, [WSPYX, USDC]))!;
  // the fund's side counts, the other at most as much as it
  assert.ok(unpriced.tvlUsd > 50_000 && unpriced.tvlUsd <= 2 * 72 * 765, String(unpriced.tvlUsd));
  assert.ok(unpriced.knownUsd > 50_000 && unpriced.tvlUsd < usual.tvlUsd * 1.1);
});

test('partners: the dollars and the own coin of every chain with funds, also where no source names a pool', () => {
  for (const chainId of ['1', '56', '8453', '4663', '196', '5000', '57073', '999']) {
    const partners = partnersOn(chainId);
    assert.ok(partners.length >= 2 && partners.length <= 16 && new Set(partners).size === partners.length, chainId);
  }
  assert.ok(partnersOn(MANTLE).includes(USDC));
  // USDT is what most funds on BNB Chain and many on Ethereum are paired with
  assert.ok(partnersOn('56').includes('0x55d398326f99059ff775485246999027b3197955') && partnersOn('1').includes('0xdac17f958d2ee523a2206206994597c13d831ec7'));
  assert.ok(partnersOn(MANTLE, [WSPYX.toUpperCase().replace('0X', '0x')]).includes(WSPYX));
});

test('every token the app knows on a chain: main coins, list and funds, each once', () => {
  const all = everyToken(MANTLE);
  assert.equal(new Set(all).size, all.length);
  for (const token of [WSPYX, ...partnersOn(MANTLE)]) assert.ok(all.includes(token), token);
  assert.deepEqual(everyToken('31337'), []);
  // (147 of the 253 coins of the currencies were missing: their money counted as nothing when the lists of the DEXes were read)
  for (const { id } of CHAINS) {
    const known = everyToken(id);
    assert.deepEqual(known.filter((token) => !trustedToken(id, token)), [], `${id}: nur Token, die die App als echt kennt`);
    assert.deepEqual(currencyCoins(id).filter((token) => !known.includes(token)), [], `${id}: alle Währungen`);
  }
  assert.ok(everyToken('8453').includes(CURRENCY_TOKENS.CHF!['8453']![0]!));
});

test('the factories name the pools of a pair, Uniswap V4 those with liquidity', async () => {
  const id = poolIdOf(keysForPair(WSPYX, USDC, undefined)[0]!).toLowerCase();
  const verifier = {
    v4On: () => ({ stateView: { getLiquidity: async (asked: string) => (asked.toLowerCase() === id ? 5n : 0n) } }),
    poolsOfPair: async (_chain: string, a: string, b: string) => {
      if (b === MUTE) throw new Error('HTTP 429');
      return a === WSPYX && b === USDC ? [POOL] : [];
    },
  } as unknown as PoolVerifier;
  const { pools, silent } = await factoryPools(verifier, MANTLE, [WSPYX], [USDC, WSPYX, MUTE], 40, [1]);
  assert.deepEqual([...pools].sort(), [[POOL, [WSPYX, USDC]], [id, [WSPYX, USDC]]].sort());
  assert.equal(silent, 1);
  // a node that was only too busy for a moment is asked again
  let calls = 0;
  const busy = {
    v4On: () => undefined,
    poolsOfPair: async () => {
      if (++calls < 3) throw new Error('HTTP 429');
      return [POOL];
    },
  } as unknown as PoolVerifier;
  assert.deepEqual(await factoryPools(busy, MANTLE, [WSPYX], [USDC], 40, [1, 1]), { pools: new Map([[POOL, [WSPYX, USDC]]]), silent: 0 });
  assert.equal(calls, 3);
});

// (an answer of GeckoTerminal of 27.12.2026, shortened)
const GECKO = {
  data: [
    {
      id: `mantle_${POOL}`,
      type: 'pool',
      attributes: { address: POOL, name: 'wSPYx / USDC 0.3%', pool_created_at: '2026-02-11T09:12:44Z', reserve_in_usd: '96808.1294', volume_usd: { m5: '0.0', h24: '12.5' } },
      relationships: { base_token: { data: { id: `mantle_${WSPYX}`, type: 'token' } }, quote_token: { data: { id: `mantle_${USDC}`, type: 'token' } } },
    },
    { id: 'mantle_x', attributes: null },
  ],
};

test('GeckoTerminal tells what was traded in a quiet pool', () => {
  assert.equal(geckoPoolsPath(MANTLE, [POOL, EMPTY]), `/networks/mantle/pools/multi/${POOL},${EMPTY}`);
  assert.equal(geckoPoolsPath('12345', [POOL]), undefined);
  assert.equal(geckoDexPath('137', 'uniswap-v4-polygon', 3), '/networks/polygon_pos/dexes/uniswap-v4-polygon/pools?page=3&sort=h24_volume_usd_desc');
  const read = readGeckoPools(MANTLE, GECKO);
  assert.equal(read.size, 1);
  const { symbols, createdAt, ...numbers } = read.get(POOL)!;
  assert.deepEqual(numbers, { tvlUsd: 96808.1294, knownUsd: 96808.1294, volumeUsd1d: 12.5, gecko: true });
  assert.deepEqual([symbols.get(WSPYX), symbols.get(USDC), createdAt], ['wSPYx', 'USDC', Date.parse('2026-02-11T09:12:44Z')]);
  for (const broken of [undefined, {}, { data: 'x' }, { data: [{}] }]) assert.equal(readGeckoPools(MANTLE, broken).size, 0);
  // it does not say which of the two tokens the money lies in: beside one nobody knows none of it is known (31.12.2026: a
  // billion pieces of false gold against a little PAXG, "3.85 billion $"), and more than any pool holds is no number at all
  const [entry] = GECKO.data as [any, ...unknown[]];
  const strange = { ...entry, relationships: { ...entry.relationships, base_token: { data: { id: `mantle_0x${'ab'.repeat(20)}`, type: 'token' } } } };
  const known = readGeckoPools(MANTLE, { data: [strange] }).get(POOL)!;
  assert.deepEqual([known.tvlUsd, known.knownUsd], [96808.1294, 0]);
  const worth = (reserve_in_usd: string) => readGeckoPools(MANTLE, { data: [{ ...entry, attributes: { ...entry.attributes, reserve_in_usd } }] }).size;
  assert.deepEqual([worth('999999999'), worth('1000000001')], [1, 0]);
});

function lookup(listed: boolean, others: (chainId: string) => Verdict = () => ({ refused: 'andere Bauart' }), there = POOL, named: readonly unknown[] = [], provider = chain) {
  const list = new Map<string, FinderPool>();
  const urls: string[] = [];
  const good = (chainId: string, address: string): Verdict => (chainId === MANTLE && address === there ? { pool: { chainId, address, dex: 'uniswap-v3', fee: 3_000, tokens: [USDC, WSPYX] } } : others(chainId));
  const looked = new PoolLookup(
    {
      request: async ({ url }) => {
        urls.push(url);
        // (DexScreener has the chain and the token, and names no pool unless told to; the token is none of X Layer's)
        if (/geckoterminal.*\/tokens\//.test(url)) return { status: 404, body: '{"errors":[{"status":"404","title":"Not Found"}]}' };
        return { status: 200, body: JSON.stringify(url.includes('geckoterminal') ? GECKO : url.includes('/search') ? { pairs: named.length ? named : null } : url.includes('/mantle/') ? named : []) };
      },
    },
    { verify: async (chainId: string, address: string) => good(chainId, address), v4On: () => undefined, poolsOfPair: async (chainId: string, a: string, b: string) => (chainId === MANTLE && a === WSPYX && b === USDC ? [POOL] : []) } as unknown as PoolVerifier,
    { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(`${pool.chainId}:${pool.address}`, pool)) },
    () => undefined,
    { provider: () => provider(), usd: async (_chain, token) => (token === USDC ? 1 : 765), listed: () => listed },
  );
  return { looked, list, urls };
}

test('lookup: a pasted pool DexScreener does not know is found on its chain', async () => {
  const { looked, list } = lookup(true);
  await looked.search(POOL);
  const pool = list.get(`${MANTLE}:${POOL}`)!;
  assert.deepEqual([looked.of(POOL).added, looked.of(POOL).note, pool.volumeUsd1d], [1, undefined, 12.5]);
  assert.ok(pool.tvlUsd > 100_000 && pool.pair === 'USDC/wSPYx', JSON.stringify(pool));
  await looked.search(EMPTY);
  assert.match(looked.of(EMPTY).note!, /keinen Pool/);
});

test('lookup: a pool DexScreener names without a price counts by what lies in it', async () => {
  // (an answer of 31.12.2026 for 3.97 million $ on Mantle, with the tokens of this test)
  const answer = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-ohne-preis.json', import.meta.url), 'utf8')).pairs[0];
  const bare = { ...answer, pairAddress: POOL, baseToken: { address: WSPYX, symbol: 'wSPYx' }, quoteToken: { address: USDC, symbol: 'USDC' } };
  const good = () => ({ refused: 'andere Bauart' }) as Verdict;
  for (const search of [(looked: PoolLookup) => looked.search(POOL), (looked: PoolLookup) => looked.search(WSPYX), (looked: PoolLookup) => looked.ofTokens([{ chainId: MANTLE, address: WSPYX }])]) {
    const { looked, list } = lookup(true, good, POOL, [bare]);
    await search(looked);
    const pool = list.get(`${MANTLE}:${POOL}`)!;
    assert.ok(pool.tvlUsd > 100_000, JSON.stringify(pool));
    // (of the trading DexScreener has only the hours with a price: GeckoTerminal's counts)
    assert.equal(pool.volumeUsd1d, 12.5);
  }
  // its neighbours with a price keep DexScreener's numbers
  const priced = { ...bare, pairAddress: EMPTY, priceUsd: '765', liquidity: { usd: 5_000, base: 3, quote: 2_700 }, volume: { h24: 90 } };
  const both = lookup(true, good, EMPTY, [bare, priced]);
  await both.looked.ofTokens([{ chainId: MANTLE, address: WSPYX }]);
  assert.deepEqual([...both.list.values()].map(({ address, tvlUsd, volumeUsd1d }) => [address, tvlUsd, volumeUsd1d]), [[EMPTY, 5_000, 90]]);
  // nothing in it, or no word of the chain: no pool of 0 $ in the list
  const empty = lookup(true, good, EMPTY, [{ ...bare, pairAddress: EMPTY }]);
  await empty.looked.search(EMPTY);
  assert.deepEqual([empty.list.size, empty.looked.of(EMPTY).note], [0, 'In wSPYx/USDC auf Mantle liegt kaum Geld.']);
  const mute = lookup(true, good, MUTE, [{ ...bare, pairAddress: MUTE }]);
  await mute.looked.search(MUTE);
  assert.deepEqual([mute.list.size, mute.looked.of(MUTE).note], [0, 'Wie viel Geld in wSPYx/USDC auf Mantle liegt, sagt die Chain gerade nicht: Suche in ein paar Minuten noch einmal.']);
  // … and the token does not count as looked up: the next search asks again
  for (const [address, times] of [[MUTE, 2], [EMPTY, 1]] as const) {
    const { looked, urls } = lookup(true, good, address, [{ ...bare, pairAddress: address }]);
    for (let turn = 0; turn < 2; turn++) assert.equal(await looked.ofTokens([{ chainId: MANTLE, address: WSPYX }], true), 0);
    assert.equal(urls.length, times, address);
  }
});

test('lookup: a chain that does not say what lies in a pool is no pool without money', async () => {
  const noted = async (address: string) => {
    const { looked, list } = lookup(true, () => ({ refused: 'andere Bauart' }), address);
    await looked.search(address);
    assert.equal(list.size, 0);
    return looked.of(address).note!;
  };
  assert.match(await noted(MUTE), /liegt auf Mantle\. Wie viel Geld darin liegt, sagt die Chain gerade nicht/);
  assert.match(await noted(EMPTY), /liegt auf Mantle, es liegt aber kaum Geld darin\./);
});

test('lookup: a chain that does not answer is named, a pool the bot cannot manage gets its reason', async () => {
  const said = async (others: (chainId: string) => Verdict, address = EMPTY) => {
    const { looked } = lookup(true, others);
    await looked.search(address);
    return looked.of(address).note!;
  };
  assert.match(await said((chainId) => ({ refused: chainId === INK ? 'stumm' : 'andere Bauart' })), /^Bisher kein Pool gefunden, aber Ink antwortet gerade nicht/);
  assert.match(await said((chainId) => ({ refused: chainId === INK || chainId === MANTLE ? 'stumm' : 'andere Bauart' })), /aber (Ink und Mantle|Mantle und Ink) antworten gerade nicht/);
  assert.match(await said(() => ({ refused: 'stumm' })), /aber \d+ Chains antworten gerade nicht/);
  assert.match(await said((chainId) => ({ refused: chainId === INK ? 'V2' : 'stumm' })), /^Den Pool auf Ink kann der Bot nicht verwalten\. Es ist ein V2-Pool/);
  // a Uniswap V4 id nobody has: "another DEX" means only that Uniswap V4 does not know it
  assert.match(await said(() => ({ refused: 'anderer DEX' }), `0x${'34'.repeat(32)}`), /keinen Pool/);
});

test('lookup: without the directory the app asks the factories itself, with it that is done', async () => {
  const alone = lookup(false);
  assert.equal(await alone.looked.ofTokens([{ chainId: MANTLE, address: WSPYX }, { chainId: INK, address: WSPYX }]), 1);
  assert.deepEqual([...alone.list.keys()], [`${MANTLE}:${POOL}`]);
  assert.equal(await alone.looked.ofTokens([{ chainId: MANTLE, address: WSPYX }]), 0, 'erst nach einer Weile wieder');
  const listed = lookup(true);
  assert.equal(await listed.looked.ofTokens([{ chainId: MANTLE, address: WSPYX }]), 0);
});

const ID = `0x${'ab'.repeat(32)}`;
const VIEW = `0x${'7'.repeat(40)}`;
const NATIVE = `0x${'0'.repeat(40)}`;
/** USDC on Ethereum. */
const DOLLAR = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const view = new Interface(['function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)', 'function getLiquidity(bytes32) view returns (uint128)', 'function getTickBitmap(bytes32, int16) view returns (uint256)', 'function getTickLiquidity(bytes32, int24) view returns (uint128, int128)']);
// ETH/USDC around 3,000 $: one narrow, one wide, one over (nearly) every price
const [spacing, tick] = [10, -196_257];
const root = 1.0001 ** (tick / 2);
const POSITIONS = [[-196_300, -196_200, 9n * 10n ** 15n], [-202_000, -190_000, 4n * 10n ** 14n], [-887_270, 887_270, 10n ** 14n]] as const;

/** The StateView of a Uniswap V4 pool `ID` of these positions: lower tick, upper tick, liquidity. */
function v4Chain(read = { calls: 0, silent: false }) {
  return (positions: readonly (readonly [number, number, bigint])[]): Provider => {
    const net = new Map<number, bigint>();
    for (const [low, high, liquidity] of positions) for (const [at, change] of [[low, liquidity], [high, -liquidity]] as const) net.set(at, (net.get(at) ?? 0n) + change);
    return {
      call: async ({ to, data }: { to: string; data: string }) => {
        read.calls++;
        if (read.silent) throw makeError('timeout', 'TIMEOUT', { operation: 'x', reason: 'x' } as never);
        const named = calls.parseTransaction({ data });
        if (named) return named.name === 'decimals' ? coder.encode(['uint8'], [[USDC, DOLLAR].includes(to.toLowerCase()) ? 6 : 18]) : coder.encode(['string'], ['USDC']);
        const { name, args } = view.parseTransaction({ data })!;
        assert.equal(args[0], ID);
        if (name === 'getSlot0') return coder.encode(['uint160', 'int24', 'uint24', 'uint24'], [BigInt(Math.floor(root * 2 ** 80)) * 2n ** 16n, tick, 0, 500]);
        if (name === 'getLiquidity') return coder.encode(['uint128'], [positions.reduce((sum, [low, high, liquidity]) => (low <= tick && tick < high ? sum + liquidity : sum), 0n)]);
        if (name === 'getTickBitmap') return coder.encode(['uint256'], [[...net.keys()].reduce((map, at) => (Math.floor(at / spacing / 256) === Number(args[1]) ? map | (1n << BigInt(at / spacing - 256 * Number(args[1]))) : map), 0n)]);
        return coder.encode(['uint128', 'int128'], [1n, net.get(Number(args[1])) ?? 0n]);
      },
      resolveName: async (name: string) => name,
    } as unknown as Provider;
  };
}

test('Uniswap V4: what lies in a pool comes from its ticks, for its pools share one contract', async () => {
  const read = { calls: 0, silent: false };
  const poolOf = v4Chain(read);
  const [most0, most1] = POSITIONS.map(([low, high, liquidity]) => amountsForLiquidity(Number(liquidity), root, 1.0001 ** (low / 2), 1.0001 ** (high / 2))).reduce(([a, b], { amount0, amount1 }) => [a + amount0, b + amount1], [0, 0] as [number, number]);
  const held = (await v4Held(VIEW, poolOf(POSITIONS), ID, spacing))!;
  assert.ok(Math.abs(held.held0 / most0 - 1) < 1e-6 && Math.abs(held.held1 / most1 - 1) < 1e-6, `${held.held0} ${most0} ${held.held1} ${most1}`);
  const purse = (provider: Provider) => new PoolPurse(provider, MANTLE, async (token) => (token === USDC ? 1 : 1e12 * root * root));
  const numbers = (await purse(poolOf(POSITIONS)).lookV4(VIEW, ID, [USDC, NATIVE], spacing))!;
  const usd = (most0 / 1e18) * 1e12 * root * root + most1 / 1e6;
  assert.ok(Math.abs(numbers.tvlUsd / usd - 1) < 1e-6, `${numbers.tvlUsd} statt ${usd}`);
  assert.deepEqual([numbers.volumeUsd1d, numbers.symbols.get(USDC), numbers.symbols.get(NATIVE)], [0, 'USDC', 'MNT'], 'die Münze der Chain hat keinen Vertrag');
  // money beside the price earns nothing; a pool that cannot hold much is not read any further
  const above: [number, number, bigint] = [-196_200, -196_100, 10n ** 15n];
  assert.equal(await v4Held(VIEW, poolOf([above]), ID, spacing), undefined);
  // the card of a pool asks for that money as well, to tell one everybody left from one with money at another price
  const beside = (positions: Parameters<typeof poolOf>[0]) => v4Held(VIEW, poolOf(positions), ID, spacing, { beside: BESIDE_WORDS });
  const [low, high] = [1.0001 ** (above[0] / 2), 1.0001 ** (above[1] / 2)];
  const apart = (await beside([above, [-202_000, -200_000, 10n ** 14n]]))!;
  assert.ok(Math.abs(apart.held0 / amountsForLiquidity(Number(above[2]), root, low, high).amount0 - 1) < 1e-6 && Math.abs(apart.held1 / amountsForLiquidity(1e14, root, 1.0001 ** -101_000, 1.0001 ** -100_000).amount1 - 1) < 1e-6);
  const nothing = (await beside([]))!;
  assert.deepEqual([nothing.held0, nothing.held1], [0, 0]);
  assert.deepEqual(await beside(POSITIONS), held, 'mit Geld am Kurs dieselbe Zählung');
  read.calls = 0;
  const crumbs = (await purse(poolOf([[-196_300, -196_200, 10n ** 9n]])).lookV4(VIEW, ID, [USDC, NATIVE], spacing))!;
  assert.deepEqual([crumbs.tvlUsd, crumbs.knownUsd], [0, 0], 'fast nichts zählt als nichts');
  assert.ok(read.calls <= 4, `${read.calls} Fragen`);
  assert.equal((await purse(poolOf([above])).lookV4(VIEW, ID, [USDC, NATIVE], spacing))!.tvlUsd, 0, 'alles neben dem Kurs');
  // nobody can count it: no tick spacing, or no price of either token
  assert.equal(await purse(poolOf(POSITIONS)).lookV4(VIEW, ID, [USDC, NATIVE], async () => undefined), undefined);
  assert.equal(await new PoolPurse(poolOf(POSITIONS), MANTLE, async () => undefined).lookV4(VIEW, ID, [USDC, NATIVE], spacing), undefined);
  read.silent = true;
  await assert.rejects(purse(poolOf(POSITIONS)).lookV4(VIEW, ID, [USDC, NATIVE], spacing), 'keine Antwort ist nicht „leer“');
});

test('Uniswap V4: a pool no source knows is counted by its ticks, also without its key', async () => {
  const provider = v4Chain()(POSITIONS);
  const purse = new PoolPurse(provider, '1', async (token) => (token === USDC ? 1 : 1e12 * root * root));
  const asked: string[] = [];
  const verifier = (key?: number) => ({ v4On: () => ({ poolKey: async (id: string) => { asked.push(id); if (!key) throw new Error('kein Eintrag'); return { tickSpacing: key }; } }) }) as unknown as PoolVerifier;
  const full = (await v4Numbers(verifier(spacing), purse, '1', ID, [NATIVE, USDC]))!;
  assert.deepEqual([full.tvlUsd, asked], [(await purse.lookV4(VIEW, ID, [NATIVE, USDC], spacing))!.tvlUsd, [ID]]);
  assert.equal((await v4Numbers(verifier(), purse, '1', ID, [NATIVE, USDC], spacing))!.tvlUsd, full.tvlUsd, 'die bekannte Schrittweite reicht');
  assert.equal(await v4Numbers(verifier(), purse, '1', ID, [NATIVE, USDC]), undefined, 'ohne Schrittweite keine geratene Zahl');
  // the log of its creation knows it: looked for last, and not at all for a pool that cannot hold enough
  const crumbs = new PoolPurse(v4Chain()([[-196_300, -196_200, 10n ** 9n]]), '1', async (token) => (token === USDC ? 1 : 1e12 * root * root));
  let searched = 0;
  const search = async () => (searched++, spacing);
  assert.equal((await v4Numbers(verifier(), purse, '1', ID, [NATIVE, USDC], undefined, search))!.tvlUsd, full.tvlUsd);
  await v4Numbers(verifier(spacing), purse, '1', ID, [NATIVE, USDC], undefined, search);
  assert.equal(searched, 1);
  assert.equal((await v4Numbers(verifier(), crumbs, '1', ID, [NATIVE, USDC], undefined, search))!.tvlUsd, 0);
  assert.equal(searched, 1);
  assert.equal(await v4Numbers({ v4On: () => undefined }, purse, '1', ID, [NATIVE, USDC], spacing), undefined, 'eine Chain ohne Uniswap V4');
});

test("lookup: what lies in a pool of Uniswap V4 its ticks say, not GeckoTerminal, whose word counts only where nobody can count it", async () => {
  const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  // (as DexScreener names a pool it has no price for)
  const bare = { chainId: 'ethereum', dexId: 'uniswap', labels: ['v4'], pairAddress: ID, priceNative: '3000', baseToken: { address: NATIVE, symbol: 'ETH' }, quoteToken: { address: DOLLAR, symbol: 'USDC' } };
  const lookOf = (positions: readonly (readonly [number, number, bigint])[], { silent = false, key = true, gecko = true, named = false } = {}) => {
    const list = new Map<string, FinderPool>();
    const asked: string[] = [];
    const read = { calls: 0, silent };
    const said = { data: [{ id: `eth_${ID}`, attributes: { address: ID, name: 'ETH / USDC', reserve_in_usd: '3846109794'.slice(0, 9), volume_usd: { h24: '640' } }, relationships: { base_token: { data: { id: `eth_${NATIVE}` } }, quote_token: { data: { id: `eth_${DOLLAR}` } } } }] };
    const looked = new PoolLookup(
      { request: async ({ url }) => (asked.push(url), /geckoterminal.*\/tokens\//.test(url)) ? { status: 404, body: '{"errors":[{"status":"404","title":"Not Found"}]}' } : ({ status: 200, body: JSON.stringify(url.includes('geckoterminal') ? (gecko ? said : { data: [] }) : !named ? { pairs: null } : url.includes('/search') ? { pairs: [bare] } : [bare]) }) },
      {
        verify: async (chainId: string, address: string): Promise<Verdict> => (chainId === '1' ? { pool: { chainId, address, dex: 'uniswap-v4', fee: 500, tickSpacing: spacing, tokens: [NATIVE, DOLLAR] } } : { refused: 'anderer DEX' }),
        v4On: () => ({ poolKey: async () => { if (!key) throw new Error('kein Eintrag'); return { tickSpacing: spacing }; } }),
        poolsOfPair: async () => [],
      } as unknown as PoolVerifier,
      { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(`${pool.chainId}:${pool.address}`, pool)) },
      () => undefined,
      { provider: () => v4Chain(read)(positions), usd: async (_chain, token) => (token.toLowerCase() === DOLLAR ? 1 : token.toLowerCase() === WETH ? 3_000 : undefined), listed: () => true },
    );
    return { looked, asked, there: () => list.get(`1:${ID}`) };
  };
  const found = async (...world: Parameters<typeof lookOf>) => {
    const { looked, there } = lookOf(...world);
    await looked.search(ID);
    const pool = there();
    return [pool && Math.round(pool.tvlUsd), pool?.volumeUsd1d, looked.of(ID).note];
  };
  const [money, traded] = await found(POSITIONS);
  assert.ok(Number(money) > 1_000 && Number(money) < 100e6, `${money} $, nicht 385 Mio. $`);
  assert.equal(traded, 640, 'gehandelt, wie es GeckoTerminal sagt');
  assert.deepEqual(await found([]), [undefined, undefined, 'Der Pool liegt auf Ethereum, am Kurs liegt dort aber kaum Geld.']);
  assert.deepEqual(await found(POSITIONS, { silent: true, gecko: false }), [undefined, undefined, 'Der Pool liegt auf Ethereum. Wie viel Geld darin liegt, sagt die Chain gerade nicht: Suche in ein paar Minuten noch einmal.']);
  for (const nobody of [{ silent: true }, { key: false }]) assert.deepEqual(await found(POSITIONS, nobody), [384_610_979, 640, undefined], JSON.stringify(nobody));
  // a few hundred dollars are no pool to offer, whoever names it (DexScreener without a price for it, or nobody)
  const few = [[-196_300, -196_200, 18n * 10n ** 14n]] as const;
  assert.deepEqual(await found(few), [undefined, undefined, 'Der Pool liegt auf Ethereum, am Kurs liegt dort aber kaum Geld.']);
  assert.deepEqual(await found(few, { named: true }), [undefined, undefined, 'In ETH/USDC auf Ethereum liegt kaum Geld.']);
  // a silent chain is no reason to ask for the token again where GeckoTerminal has said what lies in its pool
  for (const [gecko, times, there] of [[true, 1, true], [false, 2, false]] as const) {
    const world = lookOf(POSITIONS, { silent: true, gecko, named: true });
    for (let turn = 0; turn < 2; turn++) await world.looked.ofTokens([{ chainId: '1', address: DOLLAR }], true);
    assert.deepEqual([world.asked.filter((url) => url.includes('/token-pairs/')).length, world.there() !== undefined], [times, there]);
  }
});
