import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fundWords, fundsMeant, symbolAt, trustedToken } from '../src/fund-tokens.ts';
import { PoolFinder } from '../src/app/pool-finder.ts';
import { type LookupChains, PoolLookup } from '../src/app/pool-lookup.ts';
import type { SolanaPlace, SolanaPoolFound } from '../src/app/solana-positions.ts';
import { fairlyPriced, listedPool, pricedAs, screenedPool, withHeld } from '../src/pool-numbers.ts';
import type { PoolVerifier, Verdict } from '../src/pool-verify.ts';
import { type FinderPool, earnsText, paysRewards, rankPools } from '../src/pools.ts';
import { listedToken } from '../src/token-list.ts';

const USDG = '0xe343167631d89b6ffc58b88d6b7fb0228795491d';
const WSPYX = '0xe7e553cd128f0011777323a0b44a7b96ea1cb540';
const POOL = '0x06fb000fe9c6505eb3b2cdf52445d8c7d5690f47';
const FAKE = '0x1111111111111111111111111111111111111111';

const pair = (address: string, more: Record<string, unknown> = {}) => ({
  chainId: 'ink',
  pairAddress: address,
  baseToken: { address: WSPYX, symbol: 'wSPYx' },
  quoteToken: { address: USDG, symbol: 'USDG' },
  priceUsd: '690',
  liquidity: { usd: 75_000, base: 60 },
  volume: { h24: 200_000, h6: 40_000 },
  ...more,
});

function lookup(answers: (url: string) => unknown, verdict: (address: string) => Verdict = (address) => ({ pool: { chainId: '57073', address, dex: 'uniswap-v3', fee: 500, share: 0.75, tokens: [USDG, WSPYX] } }), chains?: LookupChains, now?: () => number) {
  const calls: string[] = [];
  const checked: string[] = [];
  const list = new Map<string, FinderPool>();
  const looked = new PoolLookup(
    {
      request: async ({ url }) => {
        calls.push(url);
        const body = answers(url);
        return body === undefined ? { status: 503, body: '' } : { status: 200, body: JSON.stringify(body) };
      },
    },
    { verify: async (_chain: string, address: string) => (checked.push(address), verdict(address)) } as unknown as PoolVerifier,
    { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(pool.id, pool)) },
    () => undefined,
    chains,
    now,
  );
  return { looked, calls, checked, list };
}

test('lookup: a search for a fund brings its pools the list lacks, each checked on its chain', async () => {
  const { looked, calls, checked, list } = lookup((url) => (url.includes('/token-pairs/v1/ink/') ? [pair(POOL), pair('0x02', { liquidity: { usd: 40, base: 0 } })] : []));
  await looked.search('wrapped SPY');
  assert.deepEqual([...list.keys()], [`57073:${POOL}`]);
  assert.deepEqual(looked.of('Wrapped spy '), { query: 'wrapped spy', running: false, added: 1 });
  assert.equal(looked.of('btc').added, 0);
  assert.deepEqual(checked, [POOL], 'kleine Pools werden nicht geprüft');
  assert.equal(calls.length, 24, 'die meistgehandelten Token zuerst, auf jeder Chain');
  // the same again: the other tokens it means, and nothing twice
  for (let turn = 0; turn < 4; turn++) {
    await looked.search('btc');
    await looked.search('spy');
  }
  assert.equal(new Set(calls).size, calls.length);
});

test('lookup: a copy of a fund with worthless money in it does not join', async () => {
  const { looked, checked } = lookup(() => [pair(POOL, { quoteToken: { address: FAKE, symbol: 'USDG' }, liquidity: { usd: 900_000, base: 0.1 } })]);
  await looked.ofTokens([{ chainId: '57073', address: WSPYX }]);
  assert.deepEqual(checked, []);
});

test('a pool of a stock and a coin nobody knows counts only at the price of the market', async () => {
  // (as on 27.12.2026: 0.12 of a share of Boeing against 7,000 "VV", "7,677 $")
  const junk = pair(POOL, { quoteToken: { address: FAKE, symbol: 'VV' }, priceUsd: '5570', priceNative: '6000', liquidity: { usd: 7_677, base: 0.1214, quote: 7_000 } });
  const honest = pair(POOL, { quoteToken: { address: FAKE, symbol: 'CAT' }, priceUsd: '700', priceNative: '6000', liquidity: { usd: 20_000, base: 14, quote: 90_000 } });
  const fair = (raw: unknown, usd?: number) => fairlyPriced('57073', screenedPool('57073', raw)!, () => usd);
  assert.deepEqual([fair(junk, 690), fair(junk), fair(honest, 690), fair(honest)], [false, false, true, false]);
  // both tokens known: nothing to compare
  assert.equal(fair(pair(POOL)), true);
  const chains = { provider: () => assert.fail('nicht gefragt'), usd: async () => 690, listed: () => true } as unknown as LookupChains;
  for (const [raw, joined] of [[junk, 0], [honest, 1]] as const) {
    const { looked } = lookup((url) => (url.includes('/search') ? { pairs: [raw] } : [raw]), (address) => ({ pool: { chainId: '57073', address, dex: 'uniswap-v3', fee: 500, share: 0.75, tokens: [FAKE, WSPYX] } }), chains);
    assert.equal(await looked.ofTokens([{ chainId: '57073', address: WSPYX }]), joined);
  }
  const pasted = lookup(() => ({ pairs: [junk] }), undefined, chains);
  await pasted.looked.search(WSPYX);
  assert.match(pasted.looked.of(WSPYX).note!, /nur Pools gegen Token, die niemand kennt/);
});

test('a pool of Uniswap V4 with the coin of the chain itself: the services name it by address zero, it costs what WETH does', async () => {
  // (as DexScreener answered on 31.12.2026: 169 such pools were missing, "Kurs nur aus diesem Pool")
  const [API3, WETH, ZERO] = ['0x0b38210ea11411557c13457D4dA7dC6ea731B88a', '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', `0x${'0'.repeat(40)}`];
  const id = '0x81a98ae40148e298c77bd43082c6baf2b69c2940e3815c6b56c11dd2c467b05f';
  const raw = {
    chainId: 'ethereum', dexId: 'uniswap', labels: ['v4'], pairAddress: id, priceNative: '0.00009270', priceUsd: '0.1521', volume: { h24: 8937.77, h6: 5199.45 }, liquidity: { base: 1966390, quote: 174.6075, usd: 585911.68 }, pairCreatedAt: 1765812551000,
    baseToken: { address: API3, name: 'API3', symbol: 'API3' }, quoteToken: { address: ZERO, name: 'Ether', symbol: 'ETH' },
  };
  const pool = screenedPool('1', raw)!;
  const market = (usd: number) => (token: string) => (token === WETH ? usd : undefined);
  assert.deepEqual([fairlyPriced('1', pool, market(1_640)), fairlyPriced('1', pool, market(700)), pricedAs('1', ZERO), pricedAs('1', API3)], [true, false, WETH, API3.toLowerCase()]);
  // what the chain counts goes by the same address
  assert.equal(withHeld('1', pool.numbers, new Map([[API3.toLowerCase(), 1_000], [ZERO, 10]])).knownUsd, (10 * 0.1521) / 0.0000927);
  // the app's own search for the token
  const chains = { provider: () => assert.fail('nicht gefragt'), usd: async (_chain: string, token: string) => market(1_640)(token), listed: () => true } as unknown as LookupChains;
  const { looked, list } = lookup(() => ({ pairs: [raw] }), (address) => ({ pool: { chainId: '1', address, dex: 'uniswap-v4', fee: 10_000, tickSpacing: 200, tokens: [ZERO, API3.toLowerCase()] } }), chains);
  await looked.search(API3);
  assert.deepEqual([looked.of(API3).note, [...list.values()].map(({ pair: name }) => name)], [undefined, ['ETH/API3']]);
  // … whose name is the chain's: DexScreener says "ETH" on Avalanche, too
  const listed = listedPool({ chainId: '43114', address: id, dex: 'uniswap-v4', fee: 500, tokens: [ZERO, API3.toLowerCase()] }, pool.numbers)!;
  assert.deepEqual(listed.symbols, ['AVAX', 'API3']);
});

test('a pool only the chain knows comes without names: those of the app\'s lists count, a token nobody knows keeps it out', () => {
  // (USDG/WDAY on Robinhood Chain, 31.12.2026: verified, 1,450 $ in it, and left out because no service had named WDAY)
  const [USDG, WDAY] = ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0x82da4646242e1d962e96e932269dc644c94a9caa'];
  const id = '0x7c0180436641abbad47b7aa1a2bb439a903b45a2022f3775ff972662a96f5852';
  const numbers = (symbols: [string, string][]) => ({ symbols: new Map(symbols), tvlUsd: 1_450, knownUsd: 1_450, volumeUsd1d: 0, gecko: true });
  const pool = (tokens: [string, string]) => ({ chainId: '4663', address: id, dex: 'uniswap-v4' as const, fee: 30_000, tickSpacing: 300, tokens });
  assert.deepEqual(listedPool(pool([USDG, WDAY]), numbers([[USDG, ''], [WDAY, '']]))!.symbols, ['USDG', 'WDAY']);
  assert.deepEqual(listedPool(pool([USDG, WDAY]), numbers([[USDG, 'Global Dollar']]))!.symbols, ['Global Dollar', 'WDAY'], 'was die Quelle sagt, geht vor');
  assert.equal(listedPool(pool([USDG, `0x${'ab'.repeat(20)}`]), numbers([[USDG, 'USDG']])), undefined);
  // most funds stand in the catalog only: the list of coins has those DexScreener traded a lot of
  const SPYX = '0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48';
  assert.deepEqual([listedToken('1', SPYX), symbolAt('1', SPYX), symbolAt('8453', SPYX)], [undefined, 'SPYx', undefined]);
});

test('the chain has the last word on the money in a pool, DexScreener on its trading and the prices', () => {
  // (GMEc/USDC on Aero, 27.12.2026: 323 $ at DexScreener, 210,203 $ in the pool)
  const { numbers: named, tokens } = screenedPool('57073', pair(POOL, { liquidity: { usd: 323, base: 0.2, quote: 160 }, volume: { h24: 300 }, priceUsd: '800', priceNative: '800' } ))!;
  const held = withHeld('57073', named, new Map([[tokens[0], 150], [tokens[1], 90_000]]));
  assert.deepEqual([held.tvlUsd, held.knownUsd, held.volumeUsd1d, held.symbols], [210_000, 210_000, 300, named.symbols]);
  assert.equal(withHeld('57073', { ...named, tvlUsd: 500_000 }, new Map([[tokens[0], 150], [tokens[1], 90_000]])).tvlUsd, 210_000, 'auch, wenn weniger darin liegt');
  // about the same, nothing in the pool's own contract, no price: as named
  assert.equal(withHeld('57073', named, new Map([[tokens[0], 0.25], [tokens[1], 180]])), named);
  assert.equal(withHeld('57073', named, new Map([[tokens[0], 0], [tokens[1], 0]])), named);
  // … but where that is all there is of it (the ticks of a pool of Uniswap V4), nothing means that everybody left
  const left = withHeld('57073', named, new Map([[tokens[0], 0], [tokens[1], 0]]), true);
  assert.deepEqual([left.tvlUsd, left.knownUsd, left.volumeUsd1d], [0, 0, 300]);
  assert.equal(withHeld('57073', named, new Map([[tokens[0], 0], [tokens[1], 300]]), true), named, 'nur eine Seite ist leer');
  // a coin nobody knows makes no pool richer than DexScreener says, only poorer
  const strange = `0x${'cd'.repeat(20)}`;
  const odd = { ...named, prices: new Map([[strange, 1], [tokens[1], 1]]) };
  assert.equal(withHeld('57073', odd, new Map([[strange, 1e12], [tokens[1], 5]])), odd);
  assert.equal(withHeld('57073', { ...odd, tvlUsd: 9_000 }, new Map([[strange, 10], [tokens[1], 5]])).knownUsd, 5);
  const unpriced = { ...named, prices: undefined };
  assert.equal(withHeld('57073', unpriced, new Map([[tokens[0], 150], [tokens[1], 90_000]])), unpriced);
  // … where the market has one, that counts; and it does where the pool's own is more than twice off
  const market = (usd: number) => (token: string) => (token === tokens[0] ? usd : 1);
  const at = (from: typeof named, usd: number) => withHeld('57073', from, new Map([[tokens[0], 150], [tokens[1], 90_000]]), false, market(usd));
  assert.deepEqual([at(unpriced, 600).tvlUsd, at(named, 390).tvlUsd, at(named, 410).tvlUsd, at(named, 1_590).tvlUsd, at(named, 1_610).tvlUsd], [180_000, 148_500, 210_000, 210_000, 331_500]);
  // (a coin nobody knows costs what its pool says: its maker may have named any price elsewhere)
  assert.equal(withHeld('57073', { ...odd, tvlUsd: 9_000 }, new Map([[strange, 10], [tokens[1], 5]]), false, () => 1_000).tvlUsd, 5_010);
});

test('where DexScreener has no price for a pool none of its numbers count: it names 10 % of the trading and no money', () => {
  // (USDT0/WETH on Mantle, 31.12.2026: 3.97 million $ in it, 446,206 $ a day)
  const [raw] = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-ohne-preis.json', import.meta.url), 'utf8')).pairs;
  const { address, tokens, numbers } = screenedPool('5000', raw)!;
  assert.equal(address, '0xa7c728c4be834ddaf5c49ee4ced678d8aff49de6');
  assert.deepEqual([numbers.unpriced, numbers.volumeUsd1d, numbers.tvlUsd, numbers.recent, numbers.prices], [true, 0, 0, undefined, undefined]);
  assert.deepEqual([...numbers.symbols], [[tokens[0], 'USDT0'], [tokens[1], 'WETH']]);
  // with a price it is the usual answer
  assert.equal('unpriced' in screenedPool('5000', { ...raw, priceUsd: '0.9968' })!.numbers, false);
  assert.equal(screenedPool('5000', { ...raw, priceUsd: '0.9968' })!.numbers.volumeUsd1d, 42_829.16);
});

test('lookup: a pasted pool joins the list, or the user hears why the bot cannot manage it', async () => {
  const good = lookup(() => ({ pairs: [pair(POOL)] }));
  await good.looked.search(POOL.toUpperCase().replace('0X', '0x'));
  assert.equal(good.list.size, 1);
  assert.deepEqual([good.looked.of(POOL).added, good.looked.of(POOL).note], [1, undefined]);
  const [found] = rankPools([...good.list.values()], { group: 'all', query: POOL });
  assert.equal(found?.pair, 'USDG/wSPYx');

  const old = lookup(() => ({ pairs: [pair(POOL)] }), () => ({ refused: 'V2' }));
  await old.looked.search(POOL);
  assert.match(old.looked.of(POOL).note!, /wSPYx\/USDG auf Ink kann der Bot nicht verwalten\. Es ist ein V2-Pool/);

  const elsewhere = lookup(() => ({ pairs: [pair(POOL, { chainId: 'elysium' })] }));
  await elsewhere.looked.search(POOL);
  assert.match(elsewhere.looked.of(POOL).note!, /nur auf elysium/);

  const nothing = lookup(() => ({ pairs: [] }));
  await nothing.looked.search(POOL);
  assert.match(nothing.looked.of(POOL).note!, /keinen Pool/);

  const silent = lookup(() => undefined);
  await silent.looked.search(POOL);
  assert.match(silent.looked.of(POOL).note!, /antwortet gerade nicht/);
});

test('lookup: a pasted token of X Layer, which DexScreener does not know: its pools come from GeckoTerminal', async () => {
  const XENO = '0x69d144e18322b8e128c881f0947c76d4001fc9e9';
  const { gecko } = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8')) as { gecko: { data: { attributes: { address: string } }[] } };
  const told: unknown[][] = [];
  const ask = async (screener: unknown, terminal: unknown | number) => {
    const list = new Map<string, FinderPool>();
    const looked = new PoolLookup(
      { request: async ({ url }) => {
        // (GeckoTerminal is asked for the chains whose V4 pools DexScreener does not list, too: a token it does not know is "404")
        const [, network, token] = /geckoterminal.*\/networks\/([\w-]+)\/tokens\/(0x\w+)\/pools/.exec(url) ?? [];
        if (network) assert.ok(token === XENO && ['x-layer', 'arbitrum', 'polygon_pos', 'optimism'].includes(network), url);
        const body = !network ? screener : network === 'x-layer' || terminal === 503 ? terminal : 404;
        return typeof body === 'number' || body === undefined ? { status: (body as number) ?? 503, body: '{"errors":[{"status":"404"}]}' } : { status: 200, body: JSON.stringify(body) };
      } },
      { verify: async (chainId: string, address: string, tokens: string[], createdAt: number) => (told.push([chainId, address, tokens, createdAt]), { pool: { chainId, address, dex: 'uniswap-v4', fee: 3_000, tickSpacing: 60, tokens } }) } as unknown as PoolVerifier,
      { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(pool.id, pool)) },
      () => undefined,
    );
    await looked.search(XENO);
    return { list, ...looked.of(XENO) };
  };
  const found = await ask({ pairs: [] }, gecko);
  assert.deepEqual([found.added, found.note, [...found.list.values()].map(({ pair: name, chainId }) => `${name} ${chainId}`).sort()], [3, undefined, ['XENO/OKB 196', 'XENO/USD₮0 196', 'XENO/USD₮0 196']]);
  assert.deepEqual(told[0], ['196', gecko.data[0]!.attributes.address, [XENO, `0x${'0'.repeat(40)}`], Date.parse('2026-12-27T16:00:39Z')], 'wann er entstand, führt zum Schlüssel');
  // DexScreener silent, too: what there is comes all the same
  assert.equal((await ask(undefined, gecko)).added, 3);
  assert.match((await ask(undefined, 404)).note!, /DexScreener antwortet gerade nicht/);
  assert.equal((await ask({ pairs: [] }, 404)).note, 'Unter dieser Adresse gibt es auf den Chains der App keinen Pool, den die App kennt.');
  assert.equal((await ask({ pairs: [] }, 503)).note, 'Bisher kein Pool gefunden, aber auf 4 Chains ließ sich gerade nicht alles nachsehen: Suche in ein paar Minuten noch einmal.');
});

test('lookup: a pasted token of Arbitrum: DexScreener lists no pool of Uniswap V4 there, GeckoTerminal does', async () => {
  const [FORA, USDC] = ['0x2f368d553f220e17357fbb20d0ff69bcb26e77db', '0xaf88d065e77c8cc2239327c5edb3a432268e5831'];
  const { arbitrum } = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8')) as { arbitrum: { data: { attributes: { address: string } }[] } };
  const [large] = arbitrum.data.map(({ attributes }) => attributes.address);
  const V3 = `0x${'a3'.repeat(20)}`;
  const listed = { chainId: 'arbitrum', dexId: 'uniswap', labels: ['v3'], pairAddress: V3, baseToken: { address: FORA, symbol: 'FORA' }, quoteToken: { address: USDC, symbol: 'USDC' }, priceUsd: '2.18', liquidity: { usd: 90_000, base: 20_000, quote: 45_000 }, volume: { h24: 1_000 } };
  const ask = async (screener: unknown[], silent: string[] = []) => {
    const list = new Map<string, FinderPool>();
    const checked: string[] = [];
    const looked = new PoolLookup(
      { request: async ({ url }) => {
        const network = /geckoterminal.*\/networks\/([\w-]+)\/tokens/.exec(url)?.[1];
        if (!network) return { status: 200, body: JSON.stringify({ pairs: screener }) };
        if (silent.includes(network)) return { status: 429, body: '' };
        return network === 'arbitrum' ? { status: 200, body: JSON.stringify(arbitrum) } : { status: 404, body: '{"errors":[{"status":"404"}]}' };
      } },
      { verify: async (chainId: string, address: string, tokens: string[]) => (checked.push(address), { pool: { chainId, address, dex: address.length === 66 ? 'uniswap-v4' : 'uniswap-v3', fee: 3_000, tickSpacing: 60, tokens } }) } as unknown as PoolVerifier,
      { has: (chainId, address) => list.has(`${chainId}:${address}`), add: (pools) => pools.forEach((pool) => list.set(pool.id, pool)) },
      () => undefined,
    );
    await looked.search(FORA);
    return { list, checked, ...looked.of(FORA) };
  };
  const only = await ask([]);
  assert.deepEqual([only.added, only.checked, [...only.list.values()].map(({ pair, chainId }) => `${pair} ${chainId}`)], [1, [large], ['FORA/USDC 42161']]);
  // beside one DexScreener does list; a pool both know counts once, with DexScreener's numbers
  const both = await ask([listed, { ...listed, labels: ['v4'], pairAddress: large }]);
  assert.deepEqual([both.added, [...both.checked].sort(), [...both.list.values()].map(({ tvlUsd }) => tvlUsd)], [2, [large, V3].sort(), [90_000, 90_000]]);
  assert.equal((await ask([], ['arbitrum', 'optimism'])).note, 'Bisher kein Pool gefunden, aber auf Arbitrum und OP Mainnet ließ sich gerade nicht alles nachsehen: Suche in ein paar Minuten noch einmal.');
});

const [SPYX, SOL] = ['XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', 'So11111111111111111111111111111111111111112'];
const METEORA_POOL = 'Ad36eQiYRSJEKdTjCYR1UhFBKkWWr9MUf3iG4zM5pwHB';
const solanaPool = (more: Partial<SolanaPoolFound['pool']> = {}, refused?: SolanaPoolFound['refused']): SolanaPoolFound => ({
  pool: { address: METEORA_POOL, dex: 'meteora', fee: 2_000, binStep: 20, tokens: [SPYX, SOL], symbols: ['SPYx', 'SOL'], tvlUsd: 60_000, volumeUsd1d: 149_000, feesUsd1d: 273, ...more },
  ...(refused ? { refused } : {}),
});

test('lookup: a pasted address of Solana, in its own letters: its pool joins the list, or the user hears what lies there', async () => {
  const asked: string[] = [];
  const chains = (place: Partial<SolanaPlace> | undefined) =>
    ({ solana: async (address: string) => (asked.push(address), place ? { kind: 'pool', pools: [], silent: [], ...place } : Promise.reject(new Error('HTTP 503'))) }) as unknown as LookupChains;
  const found = async (place: Partial<SolanaPlace> | undefined, screener: unknown = undefined, address = METEORA_POOL) => {
    const { looked, list, calls } = lookup(() => screener, undefined, chains(place));
    await looked.search(` ${address} `);
    return { state: looked.of(address), list, calls };
  };

  const one = await found({ dex: 'meteora', pools: [solanaPool()] });
  assert.deepEqual(asked, [METEORA_POOL], 'Groß und klein bleiben, wie sie sind');
  assert.deepEqual([one.state.added, one.state.note, one.state.running], [1, undefined, false]);
  assert.deepEqual(one.calls, [], 'DexScreener wird nicht gefragt');
  const entries = [...one.list.values()];
  assert.equal(rankPools(entries, { group: 'all', query: METEORA_POOL })[0]?.pair, 'SPYx/SOL', 'die Liste findet ihn unter seiner Adresse');
  assert.equal(rankPools(entries, { group: 'all', query: SPYX }).length, 1, 'und unter der seines Token');
  assert.equal(rankPools(entries, { group: 'all', query: 'Bztq1RwZmU4L7cCnkh5pVz4LnRZ2YUMBzQ5VC2ETg789' }).length, 0);

  const note = async (place: Partial<SolanaPlace> | undefined, screener?: unknown) => {
    const { state, list } = await found(place, screener);
    assert.deepEqual([state.added, list.size], [0, 0]);
    return state.note;
  };
  assert.equal(await note({ dex: 'orca', pools: [solanaPool({ dex: 'orca' }, 'keine Range')] }), 'SPYx/SOL (Orca, Solana) kann der Bot nicht verwalten. Jede Position gilt dort für alle Preise: Es gibt keine Range, die der Bot nachführen könnte.');
  assert.equal(await note({ dex: 'meteora', pools: [solanaPool({ tvlUsd: 99 })] }), 'In SPYx/SOL (Meteora, Solana) liegt kaum Geld.');
  assert.equal(await note({ dex: 'meteora', silent: ['meteora'] }), 'Der Pool liegt auf Solana, aber Meteora antwortet gerade nicht: Suche in ein paar Minuten noch einmal.');
  assert.equal(await note({ dex: 'raydium' }), 'Der Pool liegt auf Solana, aber einer seiner Token ist nicht lesbar.');
  assert.equal(await note({ kind: 'nothing' }), 'Unter dieser Adresse gibt es auf Solana weder einen Pool noch einen Token.');
  assert.equal(await note({ kind: 'account', dex: 'orca' }), 'Unter dieser Adresse liegt etwas von Orca, aber kein Pool. Eine Position fügst du unter „Positionen“ hinzu.');
  assert.equal(await note({ kind: 'account' }), 'Unter dieser Adresse liegt ein NFT und kein Pool. Eine Position fügst du unter „Positionen“ hinzu.');
  assert.equal(await note(undefined), 'Solana antwortet gerade nicht: Suche in ein paar Minuten noch einmal.');
  // pools of other programs, as DexScreener names them
  const { screener } = JSON.parse(readFileSync(new URL('./fixtures/solana-place.json', import.meta.url), 'utf8')) as { screener: { cpmm: { pairs: object[] }; none: unknown } };
  assert.match((await note({ kind: 'other' }, screener.cpmm))!, /^Memestonk\/SPYx \(Raydium CPMM, Solana\) kann der Bot nicht verwalten\. Jede Position gilt dort für alle Preise/);
  assert.match((await note({ kind: 'other' }, { pairs: [{ ...screener.cpmm.pairs[0], dexId: 'pumpswap', labels: undefined }] }))!, /\(Pumpswap, Solana\) kann der Bot nicht verwalten\. Er gehört zu einem DEX, den die App nicht verwaltet\.$/);
  assert.equal(await note({ kind: 'other' }, screener.none), 'Unter dieser Adresse liegt auf Solana kein Pool und kein Token, den die App kennt.');
  assert.match((await note({ kind: 'other' }))!, /DexScreener antwortet gerade nicht/);
});

test('lookup: a token of Solana brings its pools, and what is missing is said', async () => {
  const other = 'Bztq1RwZmU4L7cCnkh5pVz4LnRZ2YUMBzQ5VC2ETg789';
  const ask = async (pools: SolanaPoolFound[], silent: SolanaPlace['silent'] = []) => {
    const { looked, list } = lookup(() => undefined, undefined, { solana: async () => ({ kind: 'token', pools, silent }) } as unknown as LookupChains);
    await looked.search(SPYX);
    return { ...looked.of(SPYX), list };
  };
  const all = await ask([solanaPool(), solanaPool({ address: other, dex: 'orca' }), solanaPool({ address: SOL, tvlUsd: 900 }), solanaPool({ address: USDG }, 'Gebühr zu hoch')]);
  assert.deepEqual([all.added, all.note, [...all.list.keys()]], [2, undefined, [`solana:${METEORA_POOL}`, `solana:${other}`]]);
  assert.deepEqual([(await ask([solanaPool()], ['orca', 'raydium'])).added, (await ask([solanaPool()], ['orca', 'raydium'])).note], [1, 'Orca und Raydium antworten gerade nicht: Pools von dort können hier fehlen.']);
  assert.equal((await ask([], ['meteora'])).note, 'Meteora antwortet gerade nicht: Suche in ein paar Minuten noch einmal.');
  assert.equal((await ask([solanaPool({ tvlUsd: 900 })])).note, 'Dieser Token hat bei Orca, Raydium, Meteora, Byreal und PancakeSwap keinen Pool mit nennenswertem Geld.');
  assert.equal((await ask([solanaPool({}, 'Gebühr zu hoch')])).note, 'Keinen Pool dieses Tokens kann der Bot verwalten. Seine Gebühr liegt über 3 %. Solche Pools lässt die App aus, manche nehmen die Hälfte eines Tauschs.');
  assert.equal((await ask([solanaPool({}, 'Gebühr zu hoch'), solanaPool({ address: other }, 'keine Range')])).note, 'Keinen Pool dieses Tokens kann der Bot verwalten.');
});

test('lookup: a pool of Solana that is in the list is not asked for', async () => {
  const platform = { storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: async () => ({ status: 503, body: '' }) } as unknown as ConstructorParameters<typeof PoolFinder>[0];
  const finder = new PoolFinder(platform, () => undefined);
  let asked = 0;
  const looked = new PoolLookup({ request: async () => ({ status: 503, body: '' }) }, {} as PoolVerifier, finder, () => undefined, { solana: async () => (asked++, { kind: 'pool', dex: 'meteora', pools: [solanaPool()], silent: [] }) } as unknown as LookupChains);
  assert.equal(finder.has('solana', METEORA_POOL), false);
  await looked.search(METEORA_POOL);
  assert.deepEqual([asked, looked.of(METEORA_POOL).added, finder.has('solana', METEORA_POOL)], [1, 1, true]);
  assert.equal(finder.has('solana', METEORA_POOL.toLowerCase()), false, 'andere Buchstaben sind eine andere Adresse');
  await looked.search('');
  await looked.search(METEORA_POOL);
  assert.deepEqual([asked, looked.of(METEORA_POOL)], [1, { query: METEORA_POOL, running: false, added: 0 }]);
});

test('lookup: general words ask nobody', async () => {
  const { looked, calls } = lookup(() => []);
  for (const query of ['', 'eth', 'usdc', 'aktie', 'sp', undefined]) await looked.search(query);
  assert.deepEqual(calls, []);
});

test('funds are found by what they are, not only by their symbol', () => {
  assert.ok(fundsMeant('S&P 500').some((fund) => fund.address === WSPYX));
  assert.ok(fundsMeant('nvidia ink').every((fund) => fund.chainId === '57073') && fundsMeant('nvidia ink').length > 0);
  assert.match(fundWords('57073', [USDG, WSPYX]), /s&p 500/);
  assert.equal(fundWords('57073', [USDG]), '');
  assert.equal(trustedToken('57073', FAKE), false);
  const pool = { id: 'x', chain: 'Ink', chainId: '57073', project: 'uniswap-v3', dex: 'Uniswap V3', pair: 'USDG/wSPYx', kind: 'Aktie/USD', categories: ['stock'], tvlUsd: 1, apy: 1, tokens: [USDG, WSPYX] } as unknown as FinderPool;
  const wordsOf = (entry: FinderPool) => fundWords(entry.chainId, entry.tokens);
  for (const query of ['S&P 500', 'wrapped spy', 'spy ink', 's&p usdg']) assert.equal(rankPools([pool], { group: 'all', query, wordsOf }).length, 1, query);
  for (const query of ['nasdaq', 'spy base']) assert.equal(rankPools([pool], { group: 'all', query, wordsOf }).length, 0, query);
});

test('what a pool earns: fees alone, or a farming token too', () => {
  const pool = (more: Partial<FinderPool>) => ({ id: JSON.stringify(more), chain: 'Base', chainId: '8453', project: '', dex: '', pair: 'A/B', kind: 'Andere/Andere', categories: [], tvlUsd: 1, apy: 1, ...more }) as unknown as FinderPool;
  const fees = pool({ bot: 'uniswap-v3' });
  const aero = pool({ bot: 'aero', apyReward: 12 });
  const cake = pool({ bot: 'pancake-v3', apyReward: 3 });
  const merkl = pool({ bot: 'uniswap-v3', merkl: { apr: 4, symbols: ['INK'] } });
  const nova = pool({ bot: 'supernova-cl', narrowReward: 900 });
  const quiet = pool({ bot: 'aero', apyReward: 0 });
  assert.deepEqual([fees, aero, cake, merkl, nova, quiet].map(paysRewards), [false, true, true, true, true, false]);
  assert.deepEqual([fees, aero, cake, merkl].map(earnsText), ['nur Gebühren', 'Gebühren oder AERO', 'Gebühren + CAKE', 'Gebühren + INK']);
  const all = [fees, aero, cake, merkl, nova, quiet];
  assert.deepEqual(rankPools(all, { group: 'all', earns: 'fees' }).map((entry) => entry.id).sort(), [fees.id, quiet.id].sort());
  assert.equal(rankPools(all, { group: 'all', earns: 'rewards' }).length, 4);
  assert.equal(rankPools(all, { group: 'all' }).length, 6);
});

test('lookup: without an answer a drawn page waits before it asks again, a search does not', async () => {
  // (30.12.2026: offline the page of the funds asked with every drawing, and the phone never came to rest)
  let now = 1_000_000;
  let online = false;
  const { looked, calls, list } = lookup(() => (online ? [pair(POOL)] : undefined), undefined, undefined, () => now);
  const drawn = () => looked.ofTokens([{ chainId: '57073', address: WSPYX }]);
  for (let turn = 0; turn < 5; turn++) await drawn();
  assert.equal(calls.length, 1, 'jedes Zeichnen fragt wieder');
  now += 59_000;
  await drawn();
  assert.equal(calls.length, 1);
  online = true;
  now += 2_000;
  assert.equal(await drawn(), 1);
  assert.equal(calls.length, 2);
  assert.ok(list.size === 1);
  // what the user types asks at once, also right after a failure
  const typed = lookup(() => undefined, undefined, undefined, () => now);
  await typed.looked.ofTokens([{ chainId: '57073', address: WSPYX }]);
  await typed.looked.search('wrapped SPY');
  assert.ok(typed.calls.filter((url) => url.includes(WSPYX) && url.includes('/ink/')).length === 2, typed.calls.join(' '));
});
