import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  HL_MAIN_FUNDS,
  HL_PERP_FUNDS,
  HL_UNKNOWN_ISSUER,
  hlChange,
  hlFundingYearly,
  hlInfoRequest,
  hlTradeUrl,
  parsePerpDexs,
  parsePerpMarkets,
  parseSpotFunds,
  rankHlMarkets,
  spotTokenNames,
} from '../src/hyperliquid-funds.ts';
import { classify } from '../src/pools.ts';
import { RWA_KIND_NAMES, RWA_TOKENS, rwaKey, rwaLiveUrls, rwaTokenAt } from '../src/rwa.ts';

// real answers of api.hyperliquid.xyz (17.12.2026), cut to a few markets
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as unknown;
const spot = fixture('hl-spot.json');
const tokenNames = spotTokenNames(spot);
const xyz = parsePerpMarkets(fixture('hl-meta-xyz.json'), 'xyz', 'XYZ', tokenNames);
const para = parsePerpMarkets(fixture('hl-meta-para.json'), 'para', 'Paragon', tokenNames);
const vntl = parsePerpMarkets(fixture('hl-meta-vntl.json'), 'vntl', 'Ventuals', tokenNames);
const main = parsePerpMarkets(fixture('hl-meta-main.json'), '', 'Hyperliquid', tokenNames);
const spotFunds = parseSpotFunds(spot);
const all = [...xyz, ...para, ...vntl, ...main, ...spotFunds];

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

test('HIP-3 markets: indexes, ETFs, commodities; single stocks, currencies and pre-IPO stay out', () => {
  assert.deepEqual(
    xyz.map((market) => market.ticker).sort(),
    ['CL', 'DRAM', 'EWY', 'GOLD', 'H100', 'SOXS', 'SP500', 'TLT', 'TQQQ', 'VIX', 'XYZ100'],
    'ohne TSLA, EUR, OPENAI',
  );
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
  // Paragon: the crypto market and the yield of US bonds; not AVGO, not HYPE2
  assert.deepEqual(para.map((market) => market.ticker).sort(), ['10Y', 'BTCD', 'GDX', 'TOTAL2']);
  assert.equal(para.find((market) => market.ticker === 'TOTAL2')!.kind, 'index');
  assert.equal(para.find((market) => market.ticker === '10Y')!.type, 'rate');
  // Ventuals pays in USDH; its markets are delisted, SPACEX is no fund
  assert.deepEqual(vntl.map((market) => market.ticker).sort(), ['MAG7', 'SEMIS']);
  assert.ok(vntl.every((market) => market.collateral === 'USDH' && market.delisted));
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

test('spot tokens on HyperCore: by token id, the pair with the most volume, with the doubt about the issuer', () => {
  assert.deepEqual(spotFunds.map((market) => market.ticker).sort(), ['GLD', 'QQQ', 'SPY', 'SPYX', 'THBILL', 'XAUT0'], 'ohne NVDAX, PURR');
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
  // the search: names, tickers, the DEX, German words
  const words = (query: string) => rankHlMarkets(all, { group: 'all', query }).map((market) => market.ticker);
  assert.ok(words('S&P 500').includes('SP500'));
  assert.ok(words('S&P 500').includes('SPY'));
  assert.ok(!words('S&P 500').includes('GOLD'));
  assert.deepEqual(words('öl'), ['CL']);
  assert.deepEqual(words('paragon zins'), ['10Y']);
  assert.ok(words('korea').includes('EWY'));
  assert.ok(words('gehebelt').includes('TQQQ'));
  assert.deepEqual(words('nichts davon'), []);
});

test('the catalog: Tether Gold, the S&P 500 and Nasdaq xStocks and THBILL on HyperEVM, their pools count as funds', () => {
  const xaut = rwaTokenAt('999', '0xf4d9235269a96aadafc9adae454a0618ebe37949');
  assert.equal(xaut?.id, 'tether-gold-tokens');
  assert.equal(rwaTokenAt('999', '0xe7e553cd128f0011777323a0b44a7b96ea1cb540')?.id, 'sp500-xstock');
  assert.equal(rwaTokenAt('999', '0x4c1ae29c159838fc1b224636e28e086eb69101f7')?.id, 'nasdaq-xstock');
  const thbill = rwaTokenAt('999', '0xfdd22ce6d1f66bc0ec89b20bf16ccb6670f55a5a');
  assert.equal(thbill?.symbol, 'THBILL');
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
  // GeckoTerminal reads their prices (network "hyperevm")
  const hyperevm = rwaLiveUrls().filter((call) => call.chainId === '999');
  assert.equal(hyperevm.length, 1);
  assert.match(hyperevm[0]!.url, /networks\/hyperevm\/tokens\/multi\/.*0xf4d9235269a96aadafc9adae454a0618ebe37949/);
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
    let refused = false;
    const answer = (body: { type: string; dex?: string }): unknown => {
      if (body.type === 'spotMetaAndAssetCtxs') return spot;
      if (body.type === 'perpDexs') return [null, { name: 'xyz', fullName: 'XYZ' }, { name: 'para', fullName: 'Paragon' }];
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
        { type: 'metaAndAssetCtxs' },
        { type: 'metaAndAssetCtxs', dex: 'xyz' },
        { type: 'metaAndAssetCtxs', dex: 'para' },
      ],
    );
    assert.equal(most, 1, 'nie zwei Aufrufe zugleich');
    assert.ok(waits.includes(5_000), 'nach „zu viele Anfragen“ länger warten');
    assert.equal(waits.filter((ms) => ms === 300).length, 4, 'Pause zwischen den Aufrufen');
    const state = funds.state();
    assert.equal(state.error, undefined);
    assert.equal(state.loading, false);
    assert.ok(state.markets.some((market) => market.id === 'xyz:SP500' && market.collateral === 'USDC'));
    assert.ok(state.markets.some((market) => market.id === 'para:10Y' && market.dexName === 'Paragon'));
    assert.ok(state.markets.some((market) => market.id === 'PAXG'));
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
    // nothing answers: an error, the old data stays; asked again at once only with 0
    const broken = new HlFunds({ ...platform, request: async () => ({ status: 503, body: '' }) } as never, () => undefined, 300);
    await broken.refresh(0);
    assert.match(broken.state().error ?? '', /Märkte von Hyperliquid nicht geladen: HTTP 503/);
    assert.equal(broken.state().markets.length, state.markets.length);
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
