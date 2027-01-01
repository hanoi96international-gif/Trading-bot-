import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  HL_MAIN_FUNDS,
  HL_NEW_MARKET,
  HL_PERP_FUNDS,
  HL_SPOT_FUNDS,
  HL_STOCK_NAMES,
  HL_UNKNOWN_ISSUER,
  hlChange,
  hlFundingYearly,
  hlInfoRequest,
  hlTradeUrl,
  parseAnnotations,
  parsePerpDexs,
  parsePerpMarkets,
  parseSpotFunds,
  perpCoins,
  rankHlMarkets,
  spotTokenNames,
} from '../src/hyperliquid-funds.ts';
import { stockCalls } from '../src/app/stock-market.ts';
import { classify } from '../src/pools.ts';
import { RWA_KIND_NAMES, RWA_TOKENS, rwaKey, rwaTokenAt } from '../src/rwa.ts';
import { assetLogoUrl } from '../src/stock-tokens.ts';

// real answers of api.hyperliquid.xyz (17.12.2026; the descriptions and EntropyIO's markets of 22.12.2026), cut to a few
// markets
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as unknown;
const spot = fixture('hl-spot.json');
const tokenNames = spotTokenNames(spot);
const context = { annotations: parseAnnotations(fixture('hl-annotations.json')), coins: perpCoins(fixture('hl-meta-main.json')) };
const xyz = parsePerpMarkets(fixture('hl-meta-xyz.json'), 'xyz', 'XYZ', tokenNames, context);
const para = parsePerpMarkets(fixture('hl-meta-para.json'), 'para', 'Paragon', tokenNames, context);
const vntl = parsePerpMarkets(fixture('hl-meta-vntl.json'), 'vntl', 'Ventuals', tokenNames, context);
const io = parsePerpMarkets(fixture('hl-meta-io.json'), 'io', 'EntropyIO', tokenNames, context);
const main = parsePerpMarkets(fixture('hl-meta-main.json'), '', 'Hyperliquid', tokenNames, context);
const spotFunds = parseSpotFunds(spot);
const all = [...xyz, ...para, ...vntl, ...io, ...main, ...spotFunds];
const market = (id: string) => all.find((each) => each.id === id)!;

test('perp DEXes: the builder-deployed ones by name, without Hyperliquid’s own (null)', () => {
  const dexes = parsePerpDexs(fixture('hl-perp-dexs.json'));
  assert.deepEqual(
    dexes.map((dex) => dex.name),
    ['xyz', 'flx', 'vntl', 'hyna', 'km', 'abcd', 'cash', 'para', 'mkts', 'io'],
  );
  assert.equal(dexes.find((dex) => dex.name === 'para')?.fullName, 'Paragon');
  assert.throws(() => parsePerpDexs({ error: 'x' }), /unerwartete Antwort/);
  assert.deepEqual(parsePerpDexs([null, { name: '<script>' }, { name: 'ok', fullName: '' }]), [{ name: 'ok', fullName: 'ok' }]);
  assert.deepEqual(JSON.parse(hlInfoRequest({ type: 'metaAndAssetCtxs', dex: 'xyz' }).body), { type: 'metaAndAssetCtxs', dex: 'xyz' });
});

test('HIP-3 markets: stocks, indexes, ETFs, commodities, currencies, rates and companies before the listing; coins stay out', () => {
  assert.deepEqual(xyz.map((market) => market.ticker).sort(), [
    'CL', 'DRAM', 'EUR', 'EWY', 'GOLD', 'H100', 'OPENAI', 'SOXS', 'SP500', 'TLT', 'TQQQ', 'TSLA', 'VIX', 'XYZ100',
  ]);
  const sp500 = xyz.find((market) => market.ticker === 'SP500')!;
  assert.equal(sp500.id, 'xyz:SP500');
  assert.equal(sp500.name, 'S&P 500');
  assert.equal(sp500.kind, 'usa');
  assert.equal(sp500.type, 'index');
  assert.equal(sp500.venue, 'perp');
  assert.equal(sp500.dexName, 'XYZ');
  assert.equal(sp500.collateral, 'USDC');
  assert.equal(sp500.maxLeverage, 50);
  assert.equal(sp500.priceUsd, 7185.4);
  assert.ok(sp500.volumeUsd > 400e6);
  assert.ok(Math.abs(sp500.openInterestUsd! - 453_206_286) < 1_000, `${sp500.openInterestUsd}`);
  assert.equal(sp500.delisted, false);
  // funding of an hour → a year
  assert.ok(Math.abs(hlFundingYearly({ fundingHourly: 0.0000125 })! - 10.95) < 1e-9);
  assert.ok(hlChange(sp500)! > 0);
  assert.equal(hlChange({ priceUsd: 110, prevDayPx: 100 })!.toFixed(6), '10.000000');
  assert.equal(hlChange({ priceUsd: 110 }), undefined);
  // leveraged ETFs
  assert.equal(xyz.find((market) => market.ticker === 'TQQQ')!.leverage, 3);
  assert.equal(xyz.find((market) => market.ticker === 'SOXS')!.leverage, -3);
  assert.equal(xyz.find((market) => market.ticker === 'VIX')!.delisted, true);
  assert.equal(xyz.find((market) => market.ticker === 'GOLD')!.kind, 'gold');
  assert.equal(xyz.find((market) => market.ticker === 'CL')!.kind, 'energy');
  assert.equal(xyz.find((market) => market.ticker === 'TLT')!.kind, 'bonds');
  // Paragon: a stock, the crypto market and the yield of US bonds; not the coin HYPE2
  assert.deepEqual(para.map((market) => market.ticker).sort(), ['10Y', 'AVGO', 'BTCD', 'GDX', 'TOTAL2']);
  assert.equal(para.find((market) => market.ticker === 'TOTAL2')!.kind, 'index');
  assert.equal(para.find((market) => market.ticker === '10Y')!.type, 'rate');
  // Ventuals pays in USDH; its markets are delisted
  assert.deepEqual(vntl.map((market) => market.ticker).sort(), ['MAG7', 'SEMIS', 'SPACEX']);
  assert.ok(vntl.every((market) => market.collateral === 'USDH' && market.delisted));
  assert.equal(market('vntl:SPACEX').type, 'preipo');
  // EntropyIO: not the coin PRL ("PEARL"), not the SPAC nobody describes
  assert.deepEqual(io.map((market) => market.ticker).sort(), ['AMD', 'ANTH', 'NVDL', 'OAI', 'SKHX', 'TCNT', 'U']);
  // Hyperliquid's own DEX: PAXG only (its "SPX" is a meme coin, not the S&P 500)
  assert.deepEqual(main.map((market) => market.id), ['PAXG']);
  assert.equal(main[0]!.dex, '');
  assert.equal(main[0]!.kind, 'gold');
  // a market of another DEX in the answer does not count
  assert.deepEqual(parsePerpMarkets(fixture('hl-meta-xyz.json'), 'flx', 'Felix'), []);
  assert.throws(() => parsePerpMarkets({}, 'xyz', 'XYZ'), /unerwartete Antwort/);
  // the tables name real kinds only
  for (const [ticker, info] of Object.entries({ ...HL_PERP_FUNDS, ...HL_MAIN_FUNDS })) assert.ok(RWA_KIND_NAMES[info.kind], ticker);
});

test('what a market is called and what its price counts: the shown name, dollars, points, percent, a company’s value', () => {
  // the name of Hyperliquid's page only where it is another one
  assert.equal(market('xyz:EUR').label, 'EURUSD');
  assert.equal(market('io:SKHX').label, 'SKHYNIX');
  assert.equal(market('xyz:TSLA').label, undefined);
  assert.equal(market('xyz:TSLA').name, 'Tesla');
  assert.equal(market('io:TCNT').name, HL_STOCK_NAMES.TCNT);
  assert.equal(market('io:AMD').type, 'stock', 'ohne Beschreibung: eine bekannte Aktie');
  assert.deepEqual(
    Object.fromEntries(['xyz:TSLA', 'xyz:EWY', 'xyz:SP500', 'xyz:EUR', 'para:10Y', 'para:BTCD', 'para:TOTAL2', 'io:OAI', 'io:ANTH'].map((id) => [id, market(id).unit])),
    {
      'xyz:TSLA': undefined,
      'xyz:EWY': undefined,
      'xyz:SP500': 'points',
      'xyz:EUR': 'currency',
      'para:10Y': 'percent',
      'para:BTCD': 'percent',
      'para:TOTAL2': 'billions',
      'io:OAI': 'billions',
      'io:ANTH': 'billions',
    },
  );
  // Anthropic at EntropyIO is the whole company, elsewhere a share
  assert.match(market('io:ANTH').note!, /Wert der ganzen Firma/);
  assert.equal(market('io:ANTH').kind, 'stock');
  assert.equal(market('io:OAI').kind, 'preipo');
  const elsewhere = parsePerpMarkets([{ universe: [{ name: 'xyz:ANTH' }] }, [{ markPx: '137' }]], 'xyz', 'XYZ', tokenNames, context);
  assert.equal(elsewhere[0]!.unit, undefined);
  assert.equal(elsewhere[0]!.note, undefined);
  // logos of the tokenized shares, also where Hyperliquid has another ticker
  assert.equal(market('io:SKHX').asset, 'SKHY');
  assert.ok(assetLogoUrl('SKHY') && assetLogoUrl('tsla') === assetLogoUrl('TSLA') && assetLogoUrl('OPENAI'));
  assert.equal(assetLogoUrl('NICHTS'), undefined);
  assert.equal(assetLogoUrl(undefined), undefined);
});

test('markets the app does not know yet: by the category of their DEX, with a note; coins never', () => {
  const universe = ['NEWCO', 'NEWETF', 'NEWIDX', 'NEWFX', 'NEWOIL', 'NEWIPO', 'NEWCOIN', 'NOTHING', 'GAS', 'NVDA', 'U', 'constructor', 'JPY'];
  const about = (category: string, more = {}): unknown => ({ category, ...more });
  const annotations = parseAnnotations([
    ['xyz:NEWCO', about('stocks', { displayName: 'New Co', keywords: ['robots'] })],
    ['xyz:NEWETF', about('stocks', { keywords: ['space', 'ETF'] })],
    ['xyz:NEWIDX', about('indices')],
    ['xyz:NEWFX', about('FX')],
    ['xyz:NEWOIL', about('commodities')],
    ['xyz:NEWIPO', about('preipo')],
    ['xyz:NEWCOIN', about('crypto')],
    ['xyz:GAS', about('crypto')],
    ['xyz:JPY', about('fx', { displayName: 'USDJPY' })],
    // junk of a DEX does not break the reading
    ['xyz:NVDA', { category: 7, displayName: 'x'.repeat(400), keywords: 'nvidia' }],
    'junk',
    [5, {}],
  ]);
  assert.deepEqual(annotations.get('xyz:NVDA'), { category: '', keywords: [] });
  const body = [{ universe: universe.map((name) => ({ name: `xyz:${name}` })) }, universe.map(() => ({ markPx: '2' }))];
  const found = parsePerpMarkets(body, 'xyz', 'XYZ', tokenNames, { annotations, coins: new Set(['U', 'BTC']) });
  assert.deepEqual(
    found.map((each) => [each.ticker, each.type, each.kind, each.unit ?? 'usd', each.note === HL_NEW_MARKET]),
    [
      ['NEWCO', 'stock', 'stock', 'usd', true],
      ['NEWETF', 'etf', 'other', 'usd', true],
      ['NEWIDX', 'index', 'other', 'points', true],
      ['NEWFX', 'fx', 'other', 'currency', true],
      ['NEWOIL', 'commodity', 'commodities', 'usd', true],
      ['NEWIPO', 'preipo', 'preipo', 'usd', true],
      ['NVDA', 'stock', 'stock', 'usd', false],
      ['JPY', 'fx', 'other', 'yen', false],
    ],
    'NEWCOIN und GAS sind Coins, NOTHING kennt niemand, U ist ohne Beschreibung auch ein Coin',
  );
  assert.equal(found[0]!.name, 'New Co');
  assert.ok(rankHlMarkets(found, { group: 'all', query: 'robots' }).length === 1, 'die Stichworte der Börse findet die Suche');
  // the DEXes described nothing (the call failed): the tables still know the usual ones
  assert.deepEqual(parsePerpMarkets(body, 'xyz', 'XYZ', tokenNames).map((each) => each.ticker), ['GAS', 'NVDA', 'U', 'JPY']);
  assert.throws(() => parseAnnotations({ error: 'x' }), /unerwartete Antwort/);
  assert.deepEqual([...perpCoins({})], []);
  assert.ok(context.coins.has('SPX'));
});

test('spot tokens on HyperCore: by token id, the pair with the most volume, with the doubt about the issuer', () => {
  assert.deepEqual(spotFunds.map((market) => market.ticker).sort(), ['GLD', 'NVDAX', 'QQQ', 'SPY', 'SPYX', 'THBILL', 'XAUT0'], 'ohne PURR');
  const nvda = spotFunds.find((market) => market.ticker === 'NVDAX')!;
  assert.equal(nvda.kind, 'stock');
  assert.equal(nvda.type, 'stock');
  assert.equal(nvda.asset, 'NVDA', 'für das Logo');
  assert.equal(nvda.warning, undefined);
  for (const [id, fund] of Object.entries(HL_SPOT_FUNDS)) {
    assert.match(id, /^0x[0-9a-f]{32}$/);
    assert.ok(RWA_KIND_NAMES[fund.kind], id);
    if (fund.kind === 'stock') assert.ok(assetLogoUrl(fund.asset), `${fund.name}: Logo`);
  }
  const xaut = spotFunds.find((market) => market.ticker === 'XAUT0')!;
  assert.equal(xaut.id, '@182', 'USDC-Paar mit Volumen statt USDT0');
  assert.equal(xaut.quote, 'USDC');
  assert.equal(xaut.evmAddress, '0xf4d9235269a96aadafc9adae454a0618ebe37949');
  assert.equal(xaut.kind, 'gold');
  assert.equal(xaut.warning, undefined);
  assert.ok(xaut.volumeUsd > 100_000);
  const spy = spotFunds.find((market) => market.ticker === 'SPY')!;
  assert.equal(spy.warning, HL_UNKNOWN_ISSUER);
  assert.equal(spy.venue, 'spot');
  assert.equal(spy.dexName, 'HyperCore');
  assert.equal(hlTradeUrl(spy), 'https://app.hyperliquid.xyz/trade/SPY/USDC');
  assert.equal(hlTradeUrl(xyz.find((market) => market.ticker === 'SP500')!), 'https://app.hyperliquid.xyz/trade/xyz:SP500');
  assert.equal(hlTradeUrl(main[0]!), 'https://app.hyperliquid.xyz/trade/PAXG');
  // a token named like a fund but with another id is not one of them
  const fake = JSON.parse(JSON.stringify(spot)) as [{ tokens: { name: string; tokenId: string }[] }, unknown[]];
  for (const token of fake[0].tokens) if (token.name === 'SPY') token.tokenId = '0x00000000000000000000000000000001';
  assert.ok(!parseSpotFunds(fake).some((market) => market.ticker === 'SPY'));
  assert.equal(tokenNames.get(360), 'USDH');
  assert.throws(() => parseSpotFunds([{}]), /unerwartete Antwort/);
});

test('order and choice of the tab: group and search of the ETF tab, delisted markets hidden, most volume first', () => {
  const shown = rankHlMarkets(all, { group: 'all' });
  assert.ok(!shown.some((market) => market.delisted));
  for (let index = 1; index < shown.length; index++) assert.ok(shown[index - 1]!.volumeUsd >= shown[index]!.volumeUsd);
  assert.equal(shown[0]!.id, 'xyz:XYZ100');
  assert.equal(rankHlMarkets(all, { group: 'all', withDelisted: true }).length, all.length);
  const metals = rankHlMarkets(all, { group: 'metals' });
  assert.deepEqual(new Set(metals.map((market) => market.kind)), new Set(['gold']));
  assert.ok(metals.some((market) => market.id === 'PAXG') && metals.some((market) => market.venue === 'spot'));
  assert.deepEqual(rankHlMarkets(all, { group: 'commodities' }).map((market) => market.ticker).sort(), ['CL', 'GDX'], 'H100 ist eingestellt');
  assert.deepEqual(rankHlMarkets(all, { group: 'bonds' }).map((market) => market.ticker).sort(), ['10Y', 'THBILL', 'TLT']);
  // "Aktien": the stocks and the companies before their listing, as perps and as tokens
  assert.deepEqual(
    rankHlMarkets(all, { group: 'stocks' }).map((market) => market.id).sort(),
    ['@702', 'io:AMD', 'io:ANTH', 'io:OAI', 'io:SKHX', 'io:TCNT', 'io:U', 'para:AVGO', 'xyz:TSLA'],
    'ohne die eingestellten (OPENAI, SPACEX)',
  );
  // the search: names, tickers, the DEX, German words
  const words = (query: string) => rankHlMarkets(all, { group: 'all', query }).map((market) => market.ticker);
  assert.ok(words('S&P 500').includes('SP500'));
  assert.ok(words('S&P 500').includes('SPY'));
  assert.ok(!words('S&P 500').includes('GOLD'));
  assert.deepEqual(words('öl'), ['CL']);
  assert.deepEqual(words('paragon zins'), ['10Y']);
  assert.ok(words('korea').includes('EWY') && words('korea').includes('SKHX'));
  assert.deepEqual(words('nvidia').sort(), ['NVDAX', 'NVDL']);
  assert.deepEqual(words('währung'), ['EUR']);
  assert.deepEqual(words('skhynix'), ['SKHX'], 'der Name auf der Seite von Hyperliquid');
  assert.ok(words('gehebelt').includes('TQQQ'));
  assert.deepEqual(words('nichts davon'), []);
});

test('the catalog: Tether Gold, the S&P 500 and Nasdaq xStocks and THBILL on HyperEVM, their pools count as funds', () => {
  const xaut = rwaTokenAt('999', '0xf4d9235269a96aadafc9adae454a0618ebe37949');
  assert.equal(xaut?.id, 'tether-gold-tokens');
  assert.equal(rwaTokenAt('999', '0xe7e553cd128f0011777323a0b44a7b96ea1cb540')?.id, 'sp500-xstock');
  assert.equal(rwaTokenAt('999', '0x4c1ae29c159838fc1b224636e28e086eb69101f7')?.id, 'nasdaq-xstock');
  const thbill = rwaTokenAt('999', '0xfdd22ce6d1f66bc0ec89b20bf16ccb6670f55a5a');
  assert.equal(thbill?.symbol, 'thBILL');
  assert.equal(thbill?.kind, 'bonds');
  // the chains stay sorted by liquidity, every address once
  const seen = new Set<string>();
  for (const token of RWA_TOKENS) {
    for (let index = 1; index < token.chains.length; index++) assert.ok(token.chains[index - 1]!.liquidityUsd >= token.chains[index]!.liquidityUsd, token.id);
    for (const chain of token.chains) {
      const key = rwaKey(chain.chainId, chain.address);
      assert.ok(!seen.has(key), `${token.id}: ${key} doppelt`);
      seen.add(key);
    }
  }
  // DefiLlama's pools on HyperEVM: WHYPE/XAUT0 of Project X is a gold pool, USDC/WSPYX of Nest an ETF pool
  const whype = '0x5555555555555555555555555555555555555555';
  const usdc = '0xb88339cb7199b77e23db6e890353e22632ba630f';
  assert.deepEqual(classify('WHYPE-XAUT0', '999', [whype, xaut!.chains.find((chain) => chain.chainId === '999')!.address])?.categories, ['crypto', 'metal']);
  assert.deepEqual(classify('USDC-WSPYX', '999', [usdc, '0xe7e553cd128f0011777323a0b44a7b96ea1cb540'])?.categories, ['etf']);
  // DexScreener has their prices (its chain "hyperevm")
  const hyperevm = stockCalls().filter((call) => call.chainId === '999');
  assert.equal(hyperevm.length, 1);
  assert.match(hyperevm[0]!.url, /dexscreener\.com\/tokens\/v1\/hyperevm\/.*0xf4d9235269a96aadafc9adae454a0618ebe37949/);
});

test('the markets in the app: spot, the DEX list, each DEX one after the other; a DEX without an answer keeps its markets', async () => {
  const { HlFunds } = await import('../src/app/hl-funds.ts');
  const { useDelay } = await import('../src/timers.ts');
  const waits: number[] = [];
  useDelay(async (ms) => {
    waits.push(ms);
  });
  try {
    const store = new Map<string, string>();
    const bodies: string[] = [];
    let open = 0;
    let most = 0;
    let paraDown = false;
    let nothingDescribed = false;
    let refused = false;
    const answer = (body: { type: string; dex?: string }): unknown => {
      if (body.type === 'spotMetaAndAssetCtxs') return spot;
      if (body.type === 'perpDexs') return [null, { name: 'xyz', fullName: 'XYZ' }, { name: 'para', fullName: 'Paragon' }];
      if (body.type === 'perpConciseAnnotations') return nothingDescribed ? { error: 'x' } : fixture('hl-annotations.json');
      if (body.type === 'metaAndAssetCtxs' && body.dex === 'xyz') return fixture('hl-meta-xyz.json');
      if (body.type === 'metaAndAssetCtxs' && body.dex === 'para') return fixture('hl-meta-para.json');
      if (body.type === 'metaAndAssetCtxs' && body.dex === undefined) return fixture('hl-meta-main.json');
      throw new Error(`unbekannt: ${JSON.stringify(body)}`);
    };
    const platform = {
      storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
      request: async (call: { method: string; url: string; body?: string }) => {
        assert.equal(call.method, 'POST');
        assert.equal(call.url, 'https://api.hyperliquid.xyz/info');
        bodies.push(call.body!);
        open++;
        most = Math.max(most, open);
        await Promise.resolve();
        open--;
        const body = JSON.parse(call.body!) as { type: string; dex?: string };
        // the first call is refused once ("too many calls")
        if (!refused) {
          refused = true;
          return { status: 429, body: '' };
        }
        if (paraDown && body.dex === 'para') return { status: 500, body: '' };
        return { status: 200, body: JSON.stringify(answer(body)) };
      },
    };
    let changes = 0;
    const funds = new HlFunds(platform as never, () => changes++, 300);
    await funds.refresh();
    assert.deepEqual(
      bodies.map((body) => JSON.parse(body) as unknown),
      [
        { type: 'spotMetaAndAssetCtxs' },
        { type: 'spotMetaAndAssetCtxs' },
        { type: 'perpDexs' },
        { type: 'perpConciseAnnotations' },
        { type: 'metaAndAssetCtxs' },
        { type: 'metaAndAssetCtxs', dex: 'xyz' },
        { type: 'metaAndAssetCtxs', dex: 'para' },
      ],
    );
    assert.equal(most, 1, 'nie zwei Aufrufe zugleich');
    assert.ok(waits.includes(5_000), 'nach „zu viele Anfragen“ länger warten');
    assert.equal(waits.filter((ms) => ms === 300).length, 5, 'Pause zwischen den Aufrufen');
    const state = funds.state();
    assert.equal(state.error, undefined);
    assert.equal(state.loading, false);
    assert.ok(state.markets.some((market) => market.id === 'xyz:SP500' && market.collateral === 'USDC'));
    assert.ok(state.markets.some((market) => market.id === 'para:10Y' && market.dexName === 'Paragon'));
    assert.ok(state.markets.some((market) => market.id === 'PAXG'));
    assert.ok(state.markets.some((market) => market.id === 'xyz:EUR' && market.label === 'EURUSD'), 'mit dem Namen der Seite');
    assert.ok(state.markets.some((market) => market.venue === 'spot' && market.ticker === 'XAUT0'));
    assert.ok(changes >= 2 && funds.version >= 2);
    // younger than 15 minutes: not read again; a new start reads it from storage
    const calls = bodies.length;
    await funds.refresh();
    assert.equal(bodies.length, calls);
    const again = new HlFunds(platform as never, () => undefined, 300);
    assert.equal(again.state().markets.length, state.markets.length);
    // Paragon does not answer: its markets of the last reading stay, the others are new
    paraDown = true;
    await again.refresh(0);
    assert.equal(again.state().error, undefined);
    assert.ok(again.state().markets.some((market) => market.id === 'para:10Y'));
    assert.equal(again.state().markets.length, state.markets.length);
    // the descriptions do not come: no error, the tables know the markets
    nothingDescribed = true;
    await again.refresh(0);
    assert.equal(again.state().error, undefined);
    assert.ok(again.state().markets.some((market) => market.id === 'xyz:EUR' && market.type === 'fx' && market.label === undefined));
    assert.ok(again.state().markets.some((market) => market.id === 'xyz:TSLA' && market.type === 'stock'));
    // data an older app saved (another format) is not shown
    const saved = JSON.parse(store.get('hlFunds')!) as { format: number };
    const older = { get: () => JSON.stringify({ ...saved, format: saved.format - 1 }), set: () => undefined, remove: () => undefined };
    assert.equal(new HlFunds({ ...platform, storage: older } as never, () => undefined, 300).state().markets.length, 0);
    // nothing answers: an error, the old data stays; asked again at once only with 0
    const broken = new HlFunds({ ...platform, request: async () => ({ status: 503, body: '' }) } as never, () => undefined, 300);
    await broken.refresh(0);
    assert.match(broken.state().error ?? '', /Märkte von Hyperliquid nicht geladen: HTTP 503/);
    assert.equal(broken.state().markets.length, again.state().markets.length);
    let asked = 0;
    const empty = new HlFunds(
      { storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: async () => (asked++, { status: 503, body: '' }) } as never,
      () => undefined,
      300,
    );
    await empty.refresh();
    const first = asked;
    await empty.refresh();
    assert.equal(asked, first, 'nach einem Fehler erst nach einer Minute wieder');
    // an app without the call
    const old = new HlFunds({ storage: { get: () => undefined, set: () => undefined, remove: () => undefined } } as never, () => undefined, 300);
    await old.refresh();
    assert.match(old.state().error ?? '', /App aktualisieren/);
    assert.equal(old.state().supported, false);
  } finally {
    useDelay(undefined);
  }
});
