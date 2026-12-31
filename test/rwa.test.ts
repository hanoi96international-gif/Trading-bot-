import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { dexscreenerPoolUrls, dexscreenerPools, parseDexscreenerPools, parseGeckoTopPools } from '../src/pool-sources.ts';
import { classify } from '../src/pools.ts';
import {
  type RwaPool,
  RWA_ISSUERS,
  RWA_KIND_NAMES,
  RWA_NETWORKS,
  RWA_SOLANA,
  RWA_TRADABLE_USD,
  hiddenIlliquid,
  inRwaGroup,
  parseRwaLive,
  rankRwa,
  rwaKey,
  rwaLiveUrls,
  rwaLogoUrl,
  rwaTokenAt,
  rwaTokenOnSolana,
} from '../src/rwa.ts';
import { RWA_TOKENS } from '../src/rwa-data.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/gecko-rwa-tokens.json', import.meta.url), 'utf8')) as unknown;
const PAXG_ETH = '0x45804880de22913dafe09f4980848ece6ecbaf78';
const XAUT_ETH = '0x68749665ff8d2d112fa859aa293f07a622782f38';
const PAXG_BASE = '0xe904aea5e1b110c9174728fa2effc8aed19e98ef';
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

test('MSCI World: only the genuine token of Ondo, none of the three that copy its name', () => {
  const world = RWA_TOKENS.filter((token) => token.ticker === 'URTH' || /msci world\b/i.test(token.name));
  assert.deepEqual(
    world.filter((token) => token.issuer === 'ondo').flatMap((token) => token.chains.map((chain) => `${chain.chainId}:${chain.address}`)).sort(),
    ['1:0x3be850ca398e9036a78981d4fbc0338303182f19', '56:0xdc8b42d2f2d0a6d4fb0663f8cf53df43f1fd9259'],
  );
  // the copies: two on Ethereum (one claims 212 million dollars), one on Robinhood Chain
  const copies = ['0x78a2822a', '0x9e96dba5', '0xa79d6ed7'];
  const all = [...RWA_TOKENS.flatMap((token) => token.chains.map((chain) => chain.address)), ...Object.values(TOKEN_LIST).flatMap((rows) => rows.map((row) => row[0]))];
  assert.deepEqual(all.filter((address) => copies.some((copy) => address.toLowerCase().startsWith(copy))), []);
});

test('the catalog: valid addresses on known chains, one token per address, most liquidity first', () => {
  assert.ok(RWA_TOKENS.length > 100);
  const seen = new Set<string>();
  for (const token of RWA_TOKENS) {
    assert.ok(RWA_KIND_NAMES[token.kind], `${token.id}: Art ${token.kind}`);
    assert.ok(RWA_ISSUERS[token.issuer], `${token.id}: Emittent ${token.issuer}`);
    assert.ok(token.chains.length > 0 || token.solana, `${token.id}: auf keiner Chain`);
    if (token.solana) {
      assert.match(token.solana.address, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, `${token.id}: Adresse auf Solana`);
      assert.ok(!seen.has(rwaKey(RWA_SOLANA, token.solana.address)), `${token.id}: Solana-Adresse doppelt`);
      seen.add(rwaKey(RWA_SOLANA, token.solana.address));
    }
    for (const [index, chain] of token.chains.entries()) {
      assert.match(chain.address, /^0x[0-9a-f]{40}$/, `${token.id}: Adresse klein geschrieben`);
      assert.ok(RWA_NETWORKS[chain.chainId], `${token.id}: Chain ${chain.chainId}`);
      const key = rwaKey(chain.chainId, chain.address);
      assert.ok(!seen.has(key), `${token.id}: Adresse doppelt`);
      seen.add(key);
      if (index > 0) assert.ok(token.chains[index - 1]!.liquidityUsd >= chain.liquidityUsd, `${token.id}: sortiert`);
    }
    if (token.image) assert.match(rwaLogoUrl(token)!, /^https:\/\/coin-images\.coingecko\.com\/coins\/images\/\d+\/small\//);
    else if (token.solanaIcon) assert.match(rwaLogoUrl(token)!, /^https:\/\/static\.datapi\.jup\.ag\/token-icons\/[0-9a-f]{64}\.\w+$/, token.id);
    else assert.equal(rwaLogoUrl(token), undefined);
  }
  // the big ones are in it
  assert.equal(rwaTokenAt('1', PAXG_ETH)?.symbol, 'PAXG');
  assert.equal(rwaTokenAt('1', XAUT_ETH.toUpperCase().replace('0X', '0x'))?.kind, 'gold', 'Groß- und Kleinschreibung egal');
  assert.equal(rwaTokenAt('8453', PAXG_BASE)?.issuer, 'paxos');
  assert.equal(rwaTokenAt('8453', USDC_BASE), undefined);
  assert.equal(rwaTokenAt(undefined, PAXG_ETH), undefined);
});

test('pools of tokenized metals, commodities and funds: by address only, never by the symbol', () => {
  assert.deepEqual(classify('PAXG-USDC', '8453', [PAXG_BASE, USDC_BASE]), { categories: ['metal'], kind: 'Gold/Stable' });
  // a token that only calls itself PAXG is no gold
  assert.deepEqual(classify('PAXG-USDC', '8453', ['0x1111111111111111111111111111111111111111', USDC_BASE]), {
    categories: ['crypto'],
    kind: 'Stable/Andere',
  });
  assert.deepEqual(classify('PAXG-USDC'), { categories: ['crypto'], kind: 'Stable/Andere' }, 'ohne Adressen kein Metall');
  // fund and oil on Robinhood Chain
  const spy = RWA_TOKENS.find((token) => token.symbol === 'SPY' && token.issuer === 'robinhood')!;
  const uso = RWA_TOKENS.find((token) => token.symbol === 'USO' && token.issuer === 'robinhood')!;
  const usdg = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
  assert.deepEqual(classify('SPY-USDG', '4663', [spy.chains[0]!.address, usdg]), { categories: ['etf'], kind: 'ETF/Stable' });
  assert.deepEqual(classify('USO-USDG', '4663', [uso.chains[0]!.address, usdg]), { categories: ['commodity'], kind: 'Öl/Stable' });
  // gold against ETH: both groups
  assert.deepEqual(classify('PAXG-WETH', '1', [PAXG_ETH, '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2']), {
    categories: ['crypto', 'metal'],
    kind: 'ETH/Gold',
  });
  // addresses in another number than the symbols: the categories still count
  assert.deepEqual(classify('PAXG-XAUT-USDC', '1', [PAXG_ETH, XAUT_ETH])?.categories, ['metal']);
});

test('GeckoTerminal: live price, liquidity and the most liquid pool of each token', () => {
  const live = parseRwaLive(fixture, '1');
  const paxg = live.get(rwaKey('1', PAXG_ETH))!;
  assert.ok(Math.abs(paxg.priceUsd! - 3628.56) < 0.01);
  assert.ok(Math.abs(paxg.liquidityUsd - 13_417_581.8) < 1);
  assert.ok(Math.abs(paxg.volumeUsd! - 6_991_335.3) < 1);
  assert.deepEqual(paxg.pool, {
    address: '0xc756bba710d45647715079ce50aa16aab36ded42',
    name: 'PAXG / XAUt 0.01%',
    dex: 'uniswap_v3',
    liquidityUsd: 5_920_142.2133,
  });
  assert.equal(live.get(rwaKey('1', XAUT_ETH))?.pool?.address, '0xc756bba710d45647715079ce50aa16aab36ded42');
  assert.throws(() => parseRwaLive({ errors: [] }, '1'), /unerwartete Antwort/);

  // the pool for the pool finder: Uniswap V3 on Ethereum, gold against gold, fee APR of a day, not trending
  const pools = parseGeckoTopPools(fixture, 'eth');
  assert.equal(pools.length, 1);
  const pool = pools[0]!;
  assert.equal(pool.id, '1:0xc756bba710d45647715079ce50aa16aab36ded42');
  assert.equal(pool.bot, 'uniswap-v3');
  assert.equal(pool.fee, 100);
  assert.deepEqual(pool.tokens, [PAXG_ETH, XAUT_ETH]);
  assert.deepEqual(pool.categories, ['metal']);
  assert.equal(pool.kind, 'Gold/Gold');
  assert.equal(pool.trending, undefined);
  // a quarter of the fee goes to Uniswap (0.01 %)
  assert.ok(Math.abs(pool.apy - ((4_011_680.28 * 100 * 0.75) / 1e6 / 5_920_142.2133) * 365 * 100) < 0.01);
  assert.deepEqual(parseGeckoTopPools({ data: [] }, 'eth'), [], 'ohne Pools nichts');
});

test('the calls for the live data: only tokens with liquidity, 30 a call, one network each', () => {
  const urls = rwaLiveUrls();
  assert.ok(urls.length > 0 && urls.length <= 15, `${urls.length} Aufrufe`);
  for (const { network, chainId, url } of urls) {
    assert.equal(RWA_NETWORKS[chainId], network);
    const match = /\/networks\/([a-z_-]+)\/tokens\/multi\/([0-9a-fx,]+)\?include=top_pools$/.exec(url);
    assert.ok(match, url);
    assert.equal(match![1], network);
    const addresses = match![2]!.split(',');
    assert.ok(addresses.length <= 30);
    for (const address of addresses) assert.ok((rwaTokenAt(chainId, address)?.chains.find((chain) => chain.address === address)?.liquidityUsd ?? 0) >= 1_000);
  }
  assert.ok(urls.some(({ url }) => url.includes(PAXG_ETH)));
});

test('the ETF list: groups, search, only tradable, order', () => {
  const none = new Map();
  const metals = rankRwa({ group: 'metals', tradableOnly: true }, none);
  assert.ok(metals.length > 3);
  assert.ok(metals.every((entry) => inRwaGroup(entry.token, 'metals') && (entry.liquidityUsd >= RWA_TRADABLE_USD || entry.solana?.traders)));
  assert.ok(metals.every((entry, index) => index === 0 || entry.liquidityUsd <= metals[index - 1]!.liquidityUsd), 'am meisten Liquidität zuerst');
  assert.ok(['PAXG', 'XAUt'].includes(metals[0]!.token.symbol), 'eines der beiden großen Gold-Token vorn');
  assert.ok(hiddenIlliquid({ group: 'metals', tradableOnly: true }, none) > 0);
  assert.equal(hiddenIlliquid({ group: 'metals' }, none), 0);
  // search: words of the kind, the ticker, the issuer, the address
  assert.ok(rankRwa({ group: 'all', query: 'gold paxos' }, none).some((entry) => entry.token.symbol === 'PAXG'));
  assert.ok(rankRwa({ group: 'all', query: 'S&P 500 robinhood' }, none).some((entry) => entry.token.symbol === 'SPY'));
  assert.deepEqual(
    rankRwa({ group: 'all', query: PAXG_BASE }, none).map((entry) => entry.token.symbol),
    ['PAXG'],
  );
  // a chain filter keeps only that chain's market
  const base = rankRwa({ group: 'metals', chain: '8453' }, none);
  assert.ok(base.every((entry) => entry.markets.every((market) => market.chainId === '8453')));
  // live data replaces the catalog's numbers and can change the order
  const live = new Map([[rwaKey('8453', PAXG_BASE), { liquidityUsd: 99_000_000, priceUsd: 3600 }]]);
  const first = rankRwa({ group: 'metals' }, live)[0]!;
  assert.equal(first.token.symbol, 'PAXG');
  assert.equal(first.markets[0]!.chainId, '8453');
  assert.equal(first.markets[0]!.live, true);
  assert.equal(first.markets[0]!.priceUsd, 3600);
  // by name, A first
  const byName = rankRwa({ group: 'metals', sort: 'name', ascending: true }, none).map((entry) => entry.token.symbol);
  assert.deepEqual(byName, [...byName].sort((a, b) => a.localeCompare(b)));
});

test('Solana in the ETF list: its liquidity counts, a token only there is listed too, the filter "Solana"', () => {
  const none = new Map();
  const MINT = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
  const token = (id: string, overrides: Partial<(typeof RWA_TOKENS)[number]>) => ({
    id,
    symbol: id.toUpperCase(),
    name: id,
    issuer: 'xstocks' as const,
    kind: 'usa' as const,
    chains: [{ chainId: '1', address: `0x${'ab'.repeat(20)}`, liquidityUsd: 50_000 }],
    ...overrides,
  });
  const tokens = [
    token('both', { solana: { address: MINT, liquidityUsd: 90_000 } }),
    token('only', { chains: [], solana: { address: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', liquidityUsd: 2_000_000 } }),
    token('evm', { chains: [{ chainId: '8453', address: `0x${'cd'.repeat(20)}`, liquidityUsd: 60_000 }] }),
  ];
  const ids = (filter: Parameters<typeof rankRwa>[0], live = none) => rankRwa(filter, live, undefined, tokens).map((entry) => entry.token.id);
  assert.deepEqual(ids({ group: 'all' }), ['only', 'both', 'evm']);
  assert.deepEqual(ids({ group: 'all', chain: RWA_SOLANA }), ['only', 'both']);
  assert.deepEqual(ids({ group: 'all', chain: '1' }), ['both']);
  // only the chain of the filter: there the token has its 50,000 $, not those of Solana
  assert.equal(rankRwa({ group: 'all', chain: '1' }, none, undefined, tokens)[0]!.liquidityUsd, 50_000);
  assert.deepEqual(ids({ group: 'all', query: 'solana' }), ['only', 'both']);
  assert.deepEqual(ids({ group: 'all', query: MINT }), ['both']);
  // the live numbers replace the catalog's there too
  const live = new Map([[rwaKey(RWA_SOLANA, MINT), { liquidityUsd: 3_000_000, priceUsd: 729, volumeUsd: 4_000 }]]);
  const first = rankRwa({ group: 'all' }, live, undefined, tokens)[0]!;
  assert.equal(first.token.id, 'both');
  assert.deepEqual(first.solana, { address: MINT, liquidityUsd: 3_000_000, priceUsd: 729, volumeUsd: 4_000, live: true });
  assert.equal(first.volumeUsd, 4_000);
  assert.equal(rwaTokenOnSolana(MINT)?.symbol, 'SPYx');
});

test('the live data in the app: one call after the other, a refused one again, kept for an hour', async () => {
  const { RwaMarket } = await import('../src/app/rwa-market.ts');
  const { useDelay } = await import('../src/timers.ts');
  const waits: number[] = [];
  useDelay(async (ms) => {
    waits.push(ms);
  });
  try {
    const store = new Map<string, string>();
    const calls: string[] = [];
    let open = 0;
    let most = 0;
    let refused = false;
    const platform = {
      storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
      request: async (call: { url: string }) => {
        calls.push(call.url);
        open++;
        most = Math.max(most, open);
        await Promise.resolve();
        open--;
        // the first call is refused once ("too many calls")
        if (!refused) {
          refused = true;
          return { status: 429, body: '' };
        }
        return { status: 200, body: call.url.includes('/networks/eth/') && call.url.includes(PAXG_ETH) ? JSON.stringify(fixture) : '{"data":[]}' };
      },
    };
    let changes = 0;
    // without pools of the catalog: only GeckoTerminal (DexScreener's part is the next test)
    const market = new RwaMarket(platform as never, () => changes++, 2_500, [], []);
    await market.refresh();
    const urls = rwaLiveUrls();
    assert.equal(calls.length, urls.length + 1, 'ein Aufruf zweimal');
    assert.equal(most, 1, 'nie zwei Aufrufe zugleich');
    assert.ok(waits.includes(20_000), 'nach „zu viele Anfragen“ länger warten');
    assert.equal(waits.filter((ms) => ms === 2_500).length, urls.length - 1, 'Pause zwischen den Aufrufen');
    const state = market.state();
    assert.equal(state.loading, false);
    assert.equal(state.error, undefined);
    assert.equal(state.done, urls.length);
    assert.ok(Math.abs(state.live.get(rwaKey('1', PAXG_ETH))!.priceUsd! - 3628.56) < 0.01);
    assert.equal(market.topPools().length, 1);
    assert.ok(changes > urls.length);
    // younger than an hour: not read again; a new start reads it from storage
    await market.refresh();
    assert.equal(calls.length, urls.length + 1);
    const again = new RwaMarket(platform as never, () => undefined, 2_500, [], []);
    assert.equal(again.state().live.size, state.live.size);
    assert.equal(again.topPools()[0]?.id, '1:0xc756bba710d45647715079ce50aa16aab36ded42');
    // nothing answers: an error, the old data stays
    const broken = new RwaMarket({ ...platform, request: async () => ({ status: 503, body: '' }) } as never, () => undefined, 2_500, [], []);
    await broken.refresh(0);
    assert.match(broken.state().error ?? '', /Kurse nicht geladen: HTTP 503/);
    assert.equal(broken.state().live.size, state.live.size);
  } finally {
    useDelay(undefined);
  }
});

test('Körbe der Index-Token: vollständig gelesen (die Anteile ergeben zusammen 100 %), mit dem Tag', () => {
  const baskets = RWA_TOKENS.filter((token) => token.basket);
  assert.ok(baskets.length >= 20);
  for (const { symbol, basket, basketAt } of baskets) {
    const sum = basket!.reduce((total, part) => total + part.share, 0);
    assert.ok(Math.abs(sum - 1) < 0.02, `${symbol}: ${sum}`);
    assert.match(basketAt ?? '', /^20\d\d-\d\d-\d\d$/, symbol);
  }
  // until 2.1.0 it showed 94 % BCH: a wrong price, and nothing compared the parts with the token's own
  const top = baskets.find((token) => token.symbol === 'CMC20')!.basket!;
  assert.deepEqual([top[0]!.symbol, top[1]!.symbol], ['BTC', 'ETH']);
});

test('Europa holds the UCITS funds too; the fund provider, the basket and an old ticker are found; yield and APR order', () => {
  const none = new Map();
  const token = (id: string, overrides: Partial<(typeof RWA_TOKENS)[number]>) => ({
    id,
    symbol: id.toUpperCase(),
    name: id,
    issuer: 'xstocks' as const,
    kind: 'usa' as const,
    chains: [{ chainId: '1', address: `0x${id.padStart(40, '0').slice(-40).replace(/[^0-9a-f]/g, 'a')}`, liquidityUsd: 50_000 }],
    ...overrides,
  });
  const tokens = [
    token('ewgx', { name: 'iShares MSCI Germany xStock', kind: 'europe', ticker: 'EWG', provider: 'iShares' }),
    token('bcspx', { name: 'Backed CSPX Core S&P 500', issuer: 'backed', kind: 'usa', ticker: 'CSPX', provider: 'iShares', ucits: true }),
    token('lcap', { name: 'CF Large Cap Index', issuer: 'reserve', kind: 'index', basket: [{ symbol: 'BTC', share: 0.6 }, { symbol: 'XRP', share: 0.1 }] }),
    token('arkb', { symbol: 'ARKB', name: '21Shares Bitcoin ETF (Dinari Tokenized ETF)', issuer: 'dinari', kind: 'crypto', ticker: 'TBIT', provider: '21Shares', formerly: 'ARKB' }),
    token('spy', { name: 'SPDR S&P 500 ETF Trust', issuer: 'robinhood', ticker: 'SPY', provider: 'SPDR' }),
  ];
  const symbols = (filter: Parameters<typeof rankRwa>[0], aprOf?: (t: (typeof tokens)[number]) => number | undefined) =>
    rankRwa(filter, none, undefined, tokens, aprOf as never).map((entry) => entry.token.id);
  assert.deepEqual(symbols({ group: 'europe' }).sort(), ['bcspx', 'ewgx']);
  assert.ok(inRwaGroup({ kind: 'usa', ucits: true }, 'europe'));
  assert.ok(!inRwaGroup({ kind: 'usa' }, 'europe'));
  assert.deepEqual(symbols({ group: 'all', provider: 'iShares' }).sort(), ['bcspx', 'ewgx']);
  assert.deepEqual(symbols({ group: 'all', query: 'xrp' }), ['lcap'], 'Korb über seine Teile');
  assert.deepEqual(symbols({ group: 'index' }), ['lcap']);
  assert.deepEqual(symbols({ group: 'all', query: 'arkb' }), ['arkb'], 'alter Ticker');
  assert.deepEqual(symbols({ group: 'all', query: 'tbit 21shares' }), ['arkb']);
  assert.deepEqual(symbols({ group: 'all', query: 'ucits' }), ['bcspx']);
  // only with a pool that earns, the best APR first
  const apr = (t: (typeof tokens)[number]) => ({ spy: 83, lcap: 13.5, ewgx: 0 })[t.id as 'spy'];
  assert.deepEqual(symbols({ group: 'all', withYield: true, sort: 'apr' }, apr), ['spy', 'lcap']);
  assert.deepEqual(symbols({ group: 'all', withYield: true, sort: 'apr', ascending: true }, apr), ['lcap', 'spy']);
  assert.equal(rankRwa({ group: 'all', withYield: true }, none, undefined, tokens).length, 0, 'ohne APR-Daten nichts mit Ertrag');
});

test('DexScreener: Pools des Katalogs mit APR aus der gespeicherten Gebühr', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-pairs.json', import.meta.url), 'utf8'));
  const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
  const GLD = '0xc9a981fee1f9dec688bb123ccdecc63d0debfc4e';
  const SPY = '0x117cc2133c37b721f49de2a7a74833232b3b4c0c';
  const catalog: RwaPool[] = [
    { chainId: '4663', address: '0x7a6a053eccf1446a2633e05aa6d40d09381997ec', dex: 'uniswap-v3', fee: 3000, tokens: [USDG, GLD] },
    { chainId: '4663', address: '0xfe2a80bb5618fd14984b92ca6d45bf5ba67443ddb1435e28b2e48df2fc1526cd', dex: 'uniswap-v4', fee: 500, tokens: [SPY, USDG] },
    // Aero comes from the chain source (rewards of staking), not from DexScreener
    { chainId: '4663', address: '0x4a9b7ccba4a3cd9ee604afa95d3dfa77d0d593e5', dex: 'aero', fee: 400, tickSpacing: 10, tokens: [SPY, USDG] },
  ];
  const screened = dexscreenerPools(catalog);
  assert.deepEqual(screened.map((pool) => pool.dex), ['uniswap-v3', 'uniswap-v4']);
  const urls = dexscreenerPoolUrls(screened);
  assert.equal(urls.length, 1);
  assert.match(urls[0]!.url, /^https:\/\/api\.dexscreener\.com\/latest\/dex\/pairs\/robinhood\/0x7a6a.*,0xfe2a/);
  const known = new Map(screened.map((pool) => [`${pool.chainId}:${pool.address}`, pool]));
  const pools = parseDexscreenerPools(fixture, '4663', known);
  // the Ramses pool of the answer is not in the catalog: left out
  assert.equal(pools.length, 2);
  const gld = pools.find((pool) => pool.bot === 'uniswap-v3')!;
  assert.equal(gld.pair, 'USDG/GLD', 'Symbole in der Reihenfolge der Token des Pools');
  assert.deepEqual(gld.tokens, [USDG, GLD]);
  assert.equal(gld.fee, 3000);
  assert.deepEqual(gld.sources, ['dexscreener']);
  assert.equal(gld.id, `4663:${catalog[0]!.address}`);
  // a sixth of the fee goes to Uniswap (0.3 %)
  const expected = ((152365.55 * 3000 * 5) / 6 / 1_000_000 / 1504611.79) * 365 * 100;
  assert.ok(Math.abs(gld.apy - expected) < 1e-9, `APR ${gld.apy}`);
  assert.ok(gld.categories.includes('metal'), 'GLD zählt als Edelmetall');
  assert.match(gld.url, /^https:\/\/dexscreener\.com\/robinhood\/0x7a6a/);
  const spy = pools.find((pool) => pool.bot === 'uniswap-v4')!;
  assert.equal(spy.address, catalog[1]!.address, 'V4: die Pool-Id');
  assert.equal(spy.pair, 'SPY/USDG');
  assert.throws(() => parseDexscreenerPools({}, '4663', known), /unerwartete Antwort/);
  assert.deepEqual(parseDexscreenerPools({ pairs: null }, '4663', known), [], 'keine Pools: nichts');
});

test('DexScreener in the app: its calls come first, the pool finder gets the pools at once; kept without an answer', async () => {
  const { RwaMarket } = await import('../src/app/rwa-market.ts');
  const { useDelay } = await import('../src/timers.ts');
  useDelay(async () => undefined);
  try {
    const answer = readFileSync(new URL('./fixtures/dexscreener-pairs.json', import.meta.url), 'utf8');
    const catalog: RwaPool[] = [
      {
        chainId: '4663',
        address: '0x7a6a053eccf1446a2633e05aa6d40d09381997ec',
        dex: 'uniswap-v3',
        fee: 3000,
        tokens: ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0xc9a981fee1f9dec688bb123ccdecc63d0debfc4e'],
      },
    ];
    const store = new Map<string, string>();
    const calls: string[] = [];
    let screenerUp = true;
    const platform = {
      storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
      request: async (call: { url: string }) => {
        calls.push(call.url);
        if (call.url.startsWith('https://api.dexscreener.com/')) return screenerUp ? { status: 200, body: answer } : { status: 503, body: '' };
        return { status: 200, body: '{"data":[]}' };
      },
    };
    const market = new RwaMarket(platform as never, () => undefined, 0, catalog, []);
    const seen: number[] = [];
    market.onLoaded(() => seen.push(market.topPools().length));
    await market.refresh();
    assert.match(calls[0]!, /^https:\/\/api\.dexscreener\.com\/latest\/dex\/pairs\/robinhood\/0x7a6a/);
    assert.equal(calls.length, rwaLiveUrls().length + 1);
    assert.deepEqual(seen, [1, 1], 'vor GeckoTerminal und am Ende');
    assert.equal(market.topPools()[0]?.pair, 'USDG/GLD');
    assert.equal(market.state().done, market.state().total);
    // DexScreener does not answer: its pools of the last reading stay
    screenerUp = false;
    await market.refresh(0);
    assert.equal(market.state().error, undefined, 'GeckoTerminal hat geantwortet');
    assert.equal(market.topPools()[0]?.pair, 'USDG/GLD');

    // an update of the app with more pools: read again at once, though the kept data is a few seconds old
    screenerUp = true;
    const more: RwaPool[] = [...catalog, { ...catalog[0]!, address: '0x00000000000000000000000000000000000000aa' }];
    calls.length = 0;
    const same = new RwaMarket(platform as never, () => undefined, 0, catalog, []);
    await same.refresh();
    assert.equal(calls.length, 0, 'derselbe Katalog: noch frisch');
    const updated = new RwaMarket(platform as never, () => undefined, 0, more, []);
    assert.equal(updated.topPools()[0]?.pair, 'USDG/GLD', 'bis dahin die gemerkten Pools');
    // the pool finder's reading: DexScreener at once, GeckoTerminal after the finder's own calls there
    let free = () => undefined as void;
    let reading = updated.refresh(undefined, new Promise<void>((resolve) => (free = resolve)));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(calls.map((url) => new URL(url).host), ['api.dexscreener.com'], 'GeckoTerminal wartet');
    assert.equal(updated.state().loading, false, 'beim Warten lädt nichts');
    free();
    await reading;
    assert.equal(calls.length, rwaLiveUrls().length + 1);
    calls.length = 0;
    await updated.refresh();
    await new RwaMarket(platform as never, () => undefined, 0, more, []).refresh();
    assert.equal(calls.length, 0, 'einmal gelesen reicht');
    // the tab "ETF" opened meanwhile: its prices do not wait
    reading = updated.refresh(0, new Promise(() => undefined));
    void updated.refresh();
    await reading;
    assert.equal(calls.length, rwaLiveUrls().length + 1);
    // no answer from DexScreener after an update: asked again at the next chance, not only after an hour
    screenerUp = false;
    const refused = new RwaMarket(platform as never, () => undefined, 0, catalog, []);
    await refused.refresh();
    calls.length = 0;
    await refused.refresh();
    assert.ok(calls.length > 0);
  } finally {
    useDelay(undefined);
  }
});

test('the wrapped xStocks on X Layer and Ink belong to the catalog xStock of the same fund', () => {
  const spy = rwaTokenAt('196', '0xe7e553cd128f0011777323a0b44a7b96ea1cb540');
  assert.equal(spy?.id, 'sp500-xstock');
  assert.equal(rwaTokenAt('57073', '0x4c1ae29c159838fc1b224636e28e086eb69101f7')?.id, 'nasdaq-xstock');
  // the most liquid chain first: the wrapped token on X Layer, no longer an xStock without a pool
  assert.equal(spy?.chains[0]?.chainId, '196');
  // found and shown by the name it has there
  assert.ok(rankRwa({ group: 'all', query: 'wspyx ink' }, new Map(), (id) => (id === '57073' ? 'Ink' : id)).some((entry) => entry.token.id === 'sp500-xstock'));
  assert.equal(spy?.chains.find((chain) => chain.chainId === '57073')?.symbol, 'wSPYx');
  assert.ok(rwaLiveUrls().some(({ network, url }) => network === 'x-layer' && url.includes('0xe7e553cd128f0011777323a0b44a7b96ea1cb540')));
});
