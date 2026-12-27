// The pools the DEXes themselves name, and what the chain says lies in them: DexScreener leaves out the quiet ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, Interface, type Provider, makeError } from 'ethers';
import { PoolLookup } from '../src/app/pool-lookup.ts';
import { PoolPurse, factoryPools, geckoPoolsPath, partnersOn, readGeckoPools } from '../src/pool-factories.ts';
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
  const read = readGeckoPools(MANTLE, GECKO);
  assert.equal(read.size, 1);
  const { symbols, createdAt, ...numbers } = read.get(POOL)!;
  assert.deepEqual(numbers, { tvlUsd: 96808.1294, knownUsd: 96808.1294, volumeUsd1d: 12.5, gecko: true });
  assert.deepEqual([symbols.get(WSPYX), symbols.get(USDC), createdAt], ['wSPYx', 'USDC', Date.parse('2026-02-11T09:12:44Z')]);
  for (const broken of [undefined, {}, { data: 'x' }, { data: [{}] }]) assert.equal(readGeckoPools(MANTLE, broken).size, 0);
});

function lookup(listed: boolean, others: (chainId: string) => Verdict = () => ({ refused: 'andere Bauart' })) {
  const list = new Map<string, FinderPool>();
  const urls: string[] = [];
  const good = (chainId: string, address: string): Verdict => (chainId === MANTLE && address === POOL ? { pool: { chainId, address, dex: 'uniswap-v3', fee: 3_000, tokens: [USDC, WSPYX] } } : others(chainId));
  const looked = new PoolLookup(
    {
      request: async ({ url }) => {
        urls.push(url);
        // (DexScreener has the chain and the token, and names no pool)
        return { status: 200, body: JSON.stringify(url.includes('geckoterminal') ? GECKO : url.includes('/search') ? { pairs: null } : []) };
      },
    },
    { verify: async (chainId: string, address: string) => good(chainId, address), v4On: () => undefined, poolsOfPair: async (chainId: string, a: string, b: string) => (chainId === MANTLE && a === WSPYX && b === USDC ? [POOL] : []) } as unknown as PoolVerifier,
    { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(`${pool.chainId}:${pool.address}`, pool)) },
    () => undefined,
    { provider: () => chain(), usd: async (_chain, token) => (token === USDC ? 1 : 765), listed: () => listed },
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
