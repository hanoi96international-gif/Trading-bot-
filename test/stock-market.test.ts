import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FOUND_MIN_USD, StockMarket, parseGeckoTokens, parseJupiterTokens, quietFunds, stockCalls, unlistedCoinbase } from '../src/app/stock-market.ts';
import { COINBASE_LAST_NUMBER, coinbaseTokenAddress } from '../src/coinbase-tokens.ts';
import type { FinderPool } from '../src/pools.ts';
import { type RwaLive, RWA_SOLANA, RWA_TOKENS, rwaKey, rwaTokenAt } from '../src/rwa.ts';
import { stockTokenAt, stockTokens } from '../src/stock-tokens.ts';
import { useDelay } from '../src/timers.ts';
import { listedToken } from '../src/token-list.ts';
import { tokenChain } from './helpers/token-chain.ts';
import { withClock } from './helpers/wallet-chain.ts';

const file = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
// answers of DexScreener and Jupiter on 22.12.2026
const screener = JSON.parse(file('dexscreener-stocks.json')) as { tokens: any[]; amc: any[] };
const jupiter = file('jupiter-tokens.json');
const gecko = file('gecko-rwa-tokens.json');
const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const AMC = '0x05a3d1cd21d0c88145e82600e62e7e496e0f222b';
const RGTI = '0x284358abc07f9359f19f4b5b4ac91901be2597ba';
const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const PAXG = '0x45804880de22913dafe09f4980848ece6ecbaf78';
/** A chain without any of the tokens. */
const EMPTY = { decimals: {}, balances: {} };

test('the calls of one reading: Jupiter first, then those for the tokens with the most money; every stock and traded fund once', () => {
  const found = coinbaseTokenAddress(COINBASE_LAST_NUMBER + 1);
  const quiet = quietFunds().get('1')![0]!;
  const calls = stockCalls(new Map([['8453', [found]], ['1', [quiet]]]));
  assert.ok(calls.length <= 40, `${calls.length} Aufrufe`);
  const money = new Map([...stockTokens(), ...RWA_TOKENS].flatMap(({ chains }) => chains.map(({ chainId, address, liquidityUsd }) => [rwaKey(chainId, address), liquidityUsd] as const)));
  const mints: string[] = [];
  const places: string[] = [];
  const first: number[] = [];
  for (const { service, chainId, url, addresses, alone } of calls) {
    assert.equal(alone, undefined);
    if (service === 'jupiter') {
      assert.equal(chainId, RWA_SOLANA);
      assert.equal(url, `https://lite-api.jup.ag/tokens/v2/search?query=${addresses.join(',')}`);
      assert.ok(addresses.length <= 100 && !places.length, 'zuerst');
      mints.push(...addresses);
      continue;
    }
    // X Layer alone DexScreener does not know
    if (chainId === '196') assert.equal(url, `https://api.geckoterminal.com/api/v2/networks/x-layer/tokens/multi/${addresses.join(',')}`);
    else assert.match(url, new RegExp(`^https://api\\.dexscreener\\.com/tokens/v1/[a-z]+/${addresses.join(',')}$`));
    assert.equal(service, chainId === '196' ? 'geckoterminal' : 'dexscreener');
    assert.ok(addresses.length <= 30);
    for (const address of addresses) assert.match(address, /^0x[0-9a-f]{40}$/);
    const usd = addresses.map((address) => money.get(rwaKey(chainId, address)) ?? 0);
    assert.deepEqual(usd, [...usd].sort((a, b) => b - a), 'die mit dem meisten Geld zuerst');
    first.push(usd[0]!);
    places.push(...addresses.map((address) => rwaKey(chainId, address)));
  }
  assert.deepEqual(first, [...first].sort((a, b) => b - a), 'der Aufruf mit dem meisten Geld zuerst');
  assert.equal(first[0], Math.max(...money.values()));
  // the funds from 1,000 $ on, on X Layer all of them (they fit into the calls for the stocks there)
  const funds = RWA_TOKENS.flatMap(({ chains }) => chains.filter(({ chainId, liquidityUsd }) => liquidityUsd >= 1_000 || chainId === '196'));
  const expected = [...stockTokens().flatMap(({ chains }) => chains), ...funds].map(({ chainId, address }) => rwaKey(chainId, address));
  assert.ok(expected.includes(rwaKey('1', PAXG)));
  assert.deepEqual([...places].sort(), [...expected, rwaKey('8453', found), rwaKey('1', quiet)].sort());
  assert.deepEqual([...mints].sort(), [...new Set([...stockTokens(), ...RWA_TOKENS].flatMap((token) => (token.solana ? [token.solana.address] : [])))].sort());
  // only some of them wanted
  const some = stockCalls(undefined, (key) => key === rwaKey('1', PAXG) || key === rwaKey(RWA_SOLANA, NVDAX));
  assert.deepEqual(some.map(({ service, addresses }) => [service, addresses]), [['jupiter', [NVDAX]], ['dexscreener', [PAXG]]]);
  assert.deepEqual(stockCalls(undefined, () => false), []);
});

test('GeckoTerminal: price, liquidity over all pools and volume of each token', () => {
  const live = parseGeckoTokens(JSON.parse(gecko), '1');
  const paxg = live.get(rwaKey('1', PAXG))!;
  assert.ok(Math.abs(paxg.priceUsd! - 3628.56) < 0.01);
  assert.ok(Math.abs(paxg.liquidityUsd - 13_417_581.8) < 1);
  assert.ok(Math.abs(paxg.volumeUsd! - 6_991_335.3) < 1);
  // no price, or one that is none; an entry without an address
  const token = (attributes: object) => ({ data: [{ attributes: { address: PAXG, ...attributes } }, null, { attributes: { address: 'PAXG' } }] });
  for (const price_usd of [null, '', '0', 'NaN']) assert.deepEqual([...parseGeckoTokens(token({ price_usd, total_reserve_in_usd: '5.5' }), '196')], [[rwaKey('196', PAXG), { liquidityUsd: 5.5 }]]);
  assert.throws(() => parseGeckoTokens({ errors: [] }, '196'), /unerwartete Antwort/);
});

test('Coinbase\'s numbers neither list holds', () => {
  const unlisted = unlistedCoinbase(COINBASE_LAST_NUMBER);
  assert.ok(unlisted.length > 400 && unlisted.length < COINBASE_LAST_NUMBER);
  for (const address of unlisted) assert.ok(!rwaTokenAt('8453', address) && !stockTokenAt('8453', address));
  assert.ok(!unlisted.includes(coinbaseTokenAddress(1)), 'NVDAc steht in der Liste');
});

test('Jupiter: price, liquidity over all pools, volume of both directions', () => {
  const live = parseJupiterTokens(JSON.parse(jupiter));
  assert.equal(live.size, 2);
  assert.deepEqual(live.get(rwaKey(RWA_SOLANA, NVDAX)), {
    liquidityUsd: 2228266.101205878,
    priceUsd: 135.25226540852967,
    volumeUsd: 4480789.514338046 + 4916081.235712185,
  });
  assert.deepEqual(parseJupiterTokens([{ id: 'x' }, { name: 'ohne Adresse' }]).get(rwaKey(RWA_SOLANA, 'x')), { liquidityUsd: 0 });
  assert.throws(() => parseJupiterTokens({ error: 'x' }), /unerwartete Antwort/);
});

const poolOf = (address: string): string => `0x${address.slice(-18)}${'0'.repeat(22)}`;
/** A pool of a token against its chain's dollar, on Aero on Base and on Uniswap on Robinhood Chain. */
const pairOf = (address: string, symbol: string, name: string, usd: number, chain: 'base' | 'robinhood' = 'base') => ({
  chainId: chain,
  ...(chain === 'base' ? { dexId: 'aero' } : { dexId: 'uniswap', labels: ['v3'] }),
  pairAddress: poolOf(address),
  baseToken: { address, symbol, name },
  quoteToken: chain === 'base' ? { address: USDC, symbol: 'USDC', name: 'USD Coin' } : { address: USDG, symbol: 'USDG', name: 'Global Dollar' },
  priceNative: '206.15',
  priceUsd: '206.15',
  liquidity: { usd, base: usd / 2 / 206.15, quote: usd / 2 },
  volume: { h24: 441.3 },
});

/** What the lists say lies in the pools of a token on Robinhood Chain, the richest first. */
const ROBINHOOD = new Map(
  [...stockTokens(), ...RWA_TOKENS]
    .flatMap(({ chains }) => chains.filter(({ chainId }) => chainId === '4663').map(({ address, liquidityUsd }) => [address, liquidityUsd] as const))
    .sort((a, b) => b[1] - a[1]),
);
/** A listed one DexScreener has no pool of (any more). */
const GONE = [...ROBINHOOD.keys()].find((address) => ![NVDA, AMC, RGTI].includes(address))!;

const QUIET = new Set([...quietFunds()].flatMap(([chainId, addresses]) => addresses.map((address) => rwaKey(chainId, address))));
/** A call for the funds without a pool alone. */
const isQuiet = (url: string): boolean => /\/tokens\/v1\//.test(url) && url.split('/').at(-1)!.split(',').every((address) => [...QUIET].some((key) => key.endsWith(`:${address}`)));

/** The phone with the services behind it; `answer` may replace an answer. */
function phone(answer: (url: string) => { status: number; body: string } | undefined = () => undefined) {
  const store = new Map<string, string>();
  const calls: string[] = [];
  const platform = {
    storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    request: async ({ url }: { url: string }) => {
      calls.push(url);
      const own = answer(url);
      if (own) return own;
      if (url.startsWith('https://lite-api.jup.ag/')) return { status: 200, body: url.includes(NVDAX) ? jupiter : '[]' };
      if (url.includes('/tokens/v1/robinhood/')) {
        const asked = url.split('/').at(-1)!.split(',');
        const known = screener.tokens.filter((pair) => [pair.baseToken, pair.quoteToken].some((side) => asked.includes(side.address.toLowerCase())));
        const others = asked.filter((address) => ![NVDA, AMC, RGTI, GONE].includes(address) && ROBINHOOD.has(address));
        return { status: 200, body: JSON.stringify([...known, ...others.map((address) => pairOf(address, 'X', 'X', ROBINHOOD.get(address)!, 'robinhood'))]) };
      }
      if (url.endsWith(`/token-pairs/v1/robinhood/${AMC}`)) return { status: 200, body: JSON.stringify(screener.amc) };
      if (url.endsWith(`/token-pairs/v1/robinhood/${RGTI}`)) return { status: 200, body: JSON.stringify(screener.tokens.filter((pair) => pair.quoteToken.symbol === 'RGTI')) };
      return { status: 200, body: url.includes('geckoterminal') ? '{"data":[]}' : '[]' };
    },
  };
  return { platform: platform as never, store, calls };
}

test('a reading: only pools that count, doubtful tokens asked alone, no liquidity where none is left; kept for an hour', async () => {
  useDelay(async () => undefined);
  try {
    const { platform, calls, store } = phone();
    let changes = 0;
    const chain = tokenChain(EMPTY);
    const market = new StockMarket(platform, () => changes++, 0, chain.call);
    await market.refresh();
    const { live, error, loading, readAt } = market.state();
    assert.equal(error, undefined);
    assert.equal(loading, false);
    assert.ok(readAt.get('dexscreener') && readAt.get('jupiter') === readAt.get('dexscreener') && changes >= 2);
    assert.equal(live.get(rwaKey(RWA_SOLANA, NVDAX))?.priceUsd, 135.25226540852967);
    assert.deepEqual(live.get(rwaKey('4663', NVDA)), { liquidityUsd: 1_385_198.16, priceUsd: 135.3, volumeUsd: 5_692_255.99 });
    assert.equal(live.get(rwaKey('4663', AMC))?.liquidityUsd, 104_017.82, 'der V3-Pool, nicht der gegen MEME');
    assert.deepEqual(live.get(rwaKey('4663', RGTI)), { liquidityUsd: 0 }, 'nur ein Köder-Pool');
    // asked alone: those with a doubtful pool, and a listed one the answer has no pool of
    const alone = calls.filter((url) => url.includes('/token-pairs/v1/')).map((url) => url.split('/').at(-1)!);
    assert.deepEqual([...alone].sort(), [AMC, RGTI, GONE].sort());
    assert.deepEqual(live.get(rwaKey('4663', GONE)), { liquidityUsd: 0 });
    // an answer without any token says nothing about them
    const onBase = stockCalls().find((call) => call.chainId === '8453')!.addresses[0]!;
    assert.equal(live.has(rwaKey('8453', onBase)), false);
    await market.search();
    await market.askQuiet();
    const after = calls.length;
    await market.refresh();
    await market.search();
    await market.askQuiet();
    assert.equal(calls.length, after, 'jünger als eine Stunde, gesucht vor weniger als einem Tag');
    const again = new StockMarket(platform, () => undefined, 0);
    assert.deepEqual([...again.state().live], [...market.state().live]);
    assert.deepEqual([...again.state().readAt], [...readAt]);
    assert.ok(store.get('stockMarket')!.length < 200_000);
  } finally {
    useDelay(undefined);
  }
});

test('a service that does not answer: what is known stays, and the tab says which one is silent', async () => {
  useDelay(async () => undefined);
  try {
    let down = '';
    const { platform, calls } = phone((url) => (down && url.includes(down) ? { status: 503, body: '' } : undefined));
    const market = new StockMarket(platform, () => undefined, 0);
    await market.refresh();
    // all pools of AMC cannot be read: the number of the first answer counts, and RGTI keeps the last one
    down = '/token-pairs/';
    await market.refresh(0);
    // (unless it is less than half of what the token list or the last reading knows: then the last number stays)
    const [first, last] = [1821.2043 * 3.65 * 10, 104_017.82];
    const amc = first < Math.max(listedToken('4663', AMC)!.liquidityUsd, last) / 2 ? last : first;
    assert.ok(Math.abs(market.state().live.get(rwaKey('4663', AMC))!.liquidityUsd - amc) < 1e-6);
    assert.deepEqual(market.state().live.get(rwaKey('4663', RGTI)), { liquidityUsd: 0 });
    assert.equal(market.state().error, undefined);
    // one of the two: its name; each is tried three times, not for every call of the reading
    down = 'jup.ag';
    await market.refresh(0);
    assert.equal(market.state().error, 'Kurse nicht geladen (Jupiter: HTTP 503).');
    down = 'https://';
    calls.length = 0;
    await market.refresh(0);
    assert.equal(market.state().error, 'Kurse nicht geladen (DexScreener: HTTP 503 · Jupiter: HTTP 503).');
    assert.equal(market.state().live.get(rwaKey('4663', NVDA))?.priceUsd, 135.3);
    const tries = (service: string) => calls.filter((url) => url.includes(service)).length;
    assert.deepEqual(['jup.ag', 'dexscreener.com', 'geckoterminal.com'].map(tries), [3, 3, stockCalls().filter(({ service }) => service === 'geckoterminal').length]);
    // the tab asks at every drawing: not again within a minute
    down = '';
    await market.refresh();
    assert.match(market.state().error ?? '', /HTTP 503/);
    await market.refresh(0);
    assert.equal(market.state().error, undefined);
    // an app too old for the calls says so
    const old = new StockMarket({ storage: (platform as { storage: unknown }).storage } as never, () => undefined, 0);
    await old.refresh(0);
    await old.search(0);
    assert.match(old.state().error ?? '', /^Diese App-Version kann die Kurse noch nicht laden/);
    assert.equal(old.state().supported, false);
  } finally {
    useDelay(undefined);
  }
});

test('what nobody answered for is asked for again a minute later, by itself and alone; after a start of the app all of it', async () => {
  useDelay(async () => undefined);
  try {
    await withClock(Date.UTC(2026, 11, 31, 12), async (clock) => {
      let down = '/robinhood/';
      const { platform, calls, store } = phone((url) => (down && url.includes(down) ? { status: 429, body: '' } : undefined));
      const market = new StockMarket(platform, () => undefined, 0, tokenChain(EMPTY).call);
      await market.refresh();
      await market.search();
      await market.askQuiet();
      const began = clock.now;
      const times = () => ['dexscreener', 'jupiter'].map((service) => market.state().readAt.get(service as 'jupiter'));
      assert.deepEqual(times(), [began, began]);
      assert.equal(market.state().error, undefined, 'DexScreener hat auf anderen Chains geantwortet');
      const unread = stockCalls().filter(({ chainId }) => chainId === '4663').flatMap(({ addresses }) => addresses).length;
      assert.equal(market.state().missing, unread);
      assert.equal(market.state().live.has(rwaKey('4663', NVDA)), false);
      calls.length = 0;
      clock.now += 59_000;
      await market.refresh();
      assert.equal(calls.length, 0);
      clock.now += 1_000;
      const version = market.version;
      await market.refresh();
      assert.ok(calls.length && calls.every((url) => url.includes('/robinhood/')), calls.join());
      assert.ok(market.version > version);
      assert.deepEqual([market.state().missing, market.state().error, ...times()], [unread, undefined, began, began], 'die wenigen sagen nichts über den Dienst');
      // (started anew meanwhile: everything is read again, though the last reading is young)
      const restarted = new StockMarket({ ...(platform as object), storage: { get: (key: string) => store.get(key), set: () => undefined } } as never, () => undefined, 0, tokenChain(EMPTY).call);
      calls.length = 0;
      await restarted.refresh();
      assert.ok(calls.some((url) => url.includes('jup.ag')) && calls.some((url) => url.includes('/ethereum/')));
      assert.equal(restarted.state().readAt.get('jupiter'), clock.now);
      // … and when it answers, nothing is asked for any more within the hour
      down = '';
      clock.now += 60_000;
      await market.refresh();
      assert.equal(market.state().live.get(rwaKey('4663', NVDA))?.priceUsd, 135.3);
      assert.deepEqual(times(), [began, began], 'der Stand der übrigen Kurse');
      await market.search();
      await market.askQuiet();
      calls.length = 0;
      clock.now += 60_000;
      await market.refresh();
      assert.equal(calls.length, 0);
      assert.equal(market.state().missing, 0);
      assert.equal('open' in JSON.parse(store.get('stockMarket')!), false);
      const again = new StockMarket(platform, () => undefined, 0, tokenChain(EMPTY).call);
      await again.refresh();
      // (on the other chains the answers here name no token at all)
      assert.equal(calls.filter((url) => url.includes('/robinhood/')).length, 0, 'nach einem Neustart ebenso');
      calls.length = 0;
      clock.now = began + 60 * 60_000;
      await market.refresh();
      assert.equal(calls.filter((url) => url.includes('/tokens/')).length, stockCalls().length, 'nach einer Stunde alles');
    });
  } finally {
    useDelay(undefined);
  }
});

test('the prices of a service that stopped answering keep their time, also after a start of the app', async () => {
  useDelay(async () => undefined);
  try {
    await withClock(Date.UTC(2026, 11, 31, 12), async (clock) => {
      let down = '';
      const { platform, store } = phone((url) => (down && url.includes(down) ? { status: 503, body: '' } : undefined));
      const market = new StockMarket(platform, () => undefined, 0);
      const times = (of = market) => [of.state().readAt.get('dexscreener'), of.state().readAt.get('jupiter')];
      const first = clock.now;
      await market.refresh();
      down = 'dexscreener.com';
      clock.now += 60 * 60_000;
      await market.refresh();
      const second = clock.now;
      assert.deepEqual(times(), [first, second]);
      assert.deepEqual(times(new StockMarket(platform, () => undefined, 0)), [first, second]);
      // back again: what it left open is read a minute later, and is of then
      down = '';
      clock.now += 60_000;
      await market.refresh();
      assert.deepEqual(times(), [clock.now, second]);
      // saved by a version of the app without the times: all of the last reading; damaged ones are none
      const saved = JSON.parse(store.get('stockMarket')!);
      const from = (readAt: unknown) => times(new StockMarket({ storage: { get: () => JSON.stringify({ ...saved, readAt }) } } as never, () => undefined, 0));
      assert.deepEqual(from(undefined), [saved.updatedAt, saved.updatedAt]);
      assert.deepEqual(from([['jupiter', '12'], null, ['dexscreener', 7]]), [7, undefined]);
    });
  } finally {
    useDelay(undefined);
  }
});

test('each answer is shown at once, and the money of all pools comes from the directory', async () => {
  useDelay(async () => undefined);
  try {
    const pool = { id: 'p', pair: 'NVDA/USDG', tvlUsd: 1_400_000 } as FinderPool;
    // two funds without a pool in the catalog: DexScreener names one of the first from the start, one of the second later
    const [quiet, later] = quietFunds().get('4663')! as [string, string];
    let counted: ReadonlyMap<string, RwaLive> = new Map();
    const { platform, calls } = phone((url) => {
      const pairs = [...(url.includes(quiet) ? [pairOf(quiet, 'FND', 'Fonds', 50_000, 'robinhood')] : []), ...(counted.size && url.includes(later) ? [pairOf(later, 'LTR', 'Später', 5_000, 'robinhood')] : [])];
      return pairs.length && url.includes('/tokens/v1/robinhood/') ? { status: 200, body: JSON.stringify(pairs) } : undefined;
    });
    const seen: { done: number; total: number; prices: number; inTurn?: boolean }[] = [];
    const market: StockMarket = new StockMarket(
      platform,
      (inTurn) => {
        const { done, total, live } = market.state();
        seen.push({ done, total, prices: [...live.values()].filter(({ priceUsd }) => priceUsd !== undefined).length, inTurn });
      },
      0,
      undefined,
      () => counted,
    );
    await market.refresh();
    await market.search();
    await market.askQuiet();
    // the start and the end at once, what comes in between when the page has time for it
    const during = seen.slice(1, seen.findIndex(({ inTurn }, index) => index > 0 && !inTurn));
    assert.deepEqual([seen[0]!.inTurn, seen[0]!.done, seen[0]!.prices], [undefined, 0, 0]);
    assert.deepEqual(during.map(({ done }) => done), during.map((_, index) => index + 1));
    assert.ok(during.every(({ done, total, prices }, index) => done <= total && prices >= (during[index - 1]?.prices ?? 0)));
    assert.ok(new Set(during.map(({ prices }) => prices)).size > 3, 'nicht alles erst am Ende');
    assert.equal(during.at(-1)!.total, calls.filter((url) => !url.includes('/base/') || stockCalls().some((call) => call.url === url)).filter((url) => !isQuiet(url)).length);
    assert.equal(market.state().live.get(rwaKey('4663', NVDA))?.liquidityUsd, 1_385_198.16, 'ohne Verzeichnis der größte Pool');
    // the directory comes: its sums stand beside the prices, without a new reading
    counted = new Map([
      [rwaKey('4663', NVDA), { liquidityUsd: 9_000_000, volumeUsd: 7_000_000, pool }],
      // the two funds: DexScreener names the largest pool of the first, one with far too little in it of the second
      [rwaKey('4663', quiet), { liquidityUsd: 60_000, volumeUsd: 5, pool: { ...pool, tvlUsd: 60_000 } }],
      [rwaKey('4663', later), { liquidityUsd: 70_000, volumeUsd: 0, pool: { ...pool, tvlUsd: 70_000 } }],
      [rwaKey('4663', GONE), { liquidityUsd: 80_000, volumeUsd: 0, pool: { ...pool, tvlUsd: 80_000 } }],
    ]);
    const { live } = market.state();
    assert.deepEqual(live.get(rwaKey('4663', NVDA)), { priceUsd: 135.3, liquidityUsd: 9_000_000, volumeUsd: 7_000_000, pool });
    assert.equal(market.state().live, live, 'nicht bei jedem Zeichnen neu gerechnet');
    calls.length = 0;
    await market.refresh(0);
    await market.askQuiet(0);
    // nine millions in all pools, but the largest holds as much as the named one: not asked alone
    assert.ok(!calls.some((url) => url.endsWith(`/token-pairs/v1/robinhood/${NVDA}`)));
    assert.ok(calls.some((url) => url.endsWith(`/token-pairs/v1/robinhood/${GONE}`)));
    assert.equal(calls.filter((url) => url.includes(quiet)).length, 1, 'jetzt mit den anderen gelesen');
    assert.equal(calls.filter((url) => url.includes(later)).length, 2, 'das Verzeichnis kennt einen Pool mit viel mehr Geld: einzeln nachgefragt');
    assert.equal(calls.filter(isQuiet).length, 0, 'das Verzeichnis kennt die Fonds ohne Pool');
    assert.deepEqual(market.state().live.get(rwaKey('4663', quiet)), { priceUsd: 206.15, liquidityUsd: 60_000, volumeUsd: 5, pool: { ...pool, tvlUsd: 60_000 } });
  } finally {
    useDelay(undefined);
  }
});

test('Coinbase\'s new tokens: found on Base, shown with live numbers, looked for once a day, kept without an answer', async () => {
  useDelay(async () => undefined);
  try {
    const NEW = coinbaseTokenAddress(COINBASE_LAST_NUMBER + 2);
    const TINY = coinbaseTokenAddress(COINBASE_LAST_NUMBER + 1);
    let down = false;
    let liquidity = 211_116;
    const { platform, calls, store } = phone((url) => {
      if (!url.includes('/base/')) return undefined;
      if (down) return { status: 503, body: '' };
      const pairs = [pairOf(NEW, 'ZZZc', 'Zett, Inc.', liquidity), pairOf(TINY, 'YYYc', 'Ypsilon, Inc.', FOUND_MIN_USD - 1)];
      return { status: 200, body: JSON.stringify(pairs.filter((pair) => url.includes(pair.baseToken.address))) };
    });
    const base = tokenChain({ ...EMPTY, made: [1, 2, 3].map((more) => coinbaseTokenAddress(COINBASE_LAST_NUMBER + more)) });
    const market = new StockMarket(platform, () => undefined, 0, base.call);
    await market.refresh();
    await market.search();
    assert.deepEqual(market.state().found, [
      { id: 'aktie-coinbase-zzz', symbol: 'ZZZc', name: 'Zett, Inc.', issuer: 'coinbase', kind: 'stock', ticker: 'ZZZ', fromChain: true, chains: [{ chainId: '8453', address: NEW, liquidityUsd: 211_116 }] },
    ]);
    assert.deepEqual(market.state().live.get(rwaKey('8453', NEW)), { liquidityUsd: 211_116, priceUsd: 206.15, volumeUsd: 441.3 });
    // the next reading asks for it like for a listed stock; no new search within a day
    liquidity = 300_000;
    calls.length = 0;
    await market.refresh(0);
    assert.equal(calls.filter((url) => url.includes(NEW)).length, 1);
    assert.equal(market.state().live.get(rwaKey('8453', NEW))?.liquidityUsd, 300_000);
    // kept between starts, and by a search a day later without an answer of DexScreener or of Base
    const saved = JSON.parse(store.get('stockMarket')!) as { searchedAt: number; lastNumber: number };
    assert.equal(saved.lastNumber, COINBASE_LAST_NUMBER + 3);
    store.set('stockMarket', JSON.stringify({ ...saved, searchedAt: saved.searchedAt - 25 * 60 * 60_000 }));
    const again = new StockMarket(platform, () => undefined, 0, async () => {
      throw new Error('kein Netz');
    });
    assert.deepEqual(again.state().found.map((token) => token.symbol), ['ZZZc']);
    down = true;
    await again.search();
    assert.deepEqual(again.state().found.map((token) => token.symbol), ['ZZZc']);
    assert.equal((JSON.parse(store.get('stockMarket')!) as typeof saved).lastNumber, COINBASE_LAST_NUMBER + 3, 'die zuletzt bekannte Nummer bleibt');
    // the search was not complete: the next one does not wait a day
    down = false;
    liquidity = 500;
    await again.search();
    assert.deepEqual(again.state().found, [], 'nicht mehr gehandelt');
    calls.length = 0;
    await again.search();
    assert.equal(calls.length, 0);
  } finally {
    useDelay(undefined);
  }
});

test('the answer for many tokens names one pool of each, not always the best: with far too little in it all are asked for', async () => {
  useDelay(async () => undefined);
  try {
    // HOODc on 22.12.2026: 14,990 $ in the named pool, 312,319 $ in the one on Aero
    const hood = stockTokens().find((token) => token.symbol === 'HOODc')!.chains.find((chain) => chain.chainId === '8453')!;
    const nvda = stockTokens().find((token) => token.symbol === 'NVDAc')!.chains.find((chain) => chain.chainId === '8453')!;
    let all = [pairOf(hood.address, 'HOODc', 'Robinhood Markets, Inc.', 14_990), pairOf(hood.address, 'HOODc', 'Robinhood Markets, Inc.', 312_319)];
    let answers = true;
    const { platform, calls } = phone((url) => {
      if (!url.includes('/base/')) return url.includes('dexscreener') ? { status: 200, body: '[]' } : undefined;
      if (url.includes('/token-pairs/')) return answers ? { status: 200, body: JSON.stringify(url.endsWith(hood.address) ? all : []) } : { status: 429, body: '' };
      return { status: 200, body: JSON.stringify([all[0], pairOf(nvda.address, 'NVDAc', 'NVIDIA Corporation', nvda.liquidityUsd * 0.6)]) };
    });
    const market = new StockMarket(platform, () => undefined, 0);
    await market.refresh();
    const liquidity = () => market.state().live.get(rwaKey('8453', hood.address))?.liquidityUsd;
    assert.equal(liquidity(), 312_319);
    assert.equal(market.state().live.get(rwaKey('8453', nvda.address))?.liquidityUsd, nvda.liquidityUsd * 0.6);
    assert.ok(!calls.some((url) => url.includes('/token-pairs/') && url.endsWith(nvda.address)), 'mehr als die Hälfte: nicht nachgefragt');
    // no answer about all pools: the number of the last reading stays, not the one of the small pool
    answers = false;
    await market.refresh(0);
    assert.equal(liquidity(), 312_319);
    // the large pool is gone: so it is
    answers = true;
    all = all.slice(0, 1);
    await market.refresh(0);
    assert.equal(liquidity(), 14_990);
  } finally {
    useDelay(undefined);
  }
});

test('a doubtful token is asked for alone where its money puts it: the top of the list does not wait for all others', async () => {
  useDelay(async () => undefined);
  try {
    // XAUt on 1 January 2027: the third card of the tab had its price after 14 seconds, when the last call was through
    const onEthereum = stockCalls().filter(({ service, chainId }) => service === 'dexscreener' && chainId === '1');
    const top = onEthereum[0]!.addresses[0]!;
    const { platform, calls } = phone((url) => {
      if (!url.includes('dexscreener')) return undefined;
      // (each answer names its first token alone, with little money: all others with money are doubtful too)
      const [first] = url.split('/').at(-1)!.split(',');
      return { status: 200, body: JSON.stringify([pairOf(first!, 'XAUt', 'Tether Gold', url.includes('/token-pairs/') ? 90_000_000 : 1_500)]) };
    });
    await new StockMarket(platform, () => undefined, 0).refresh();
    const asked = calls.filter((url) => url.includes('dexscreener'));
    const alone = asked.findIndex((url) => url.includes('/token-pairs/') && url.endsWith(top));
    const named = asked.findIndex((url) => url.includes('/tokens/v1/') && url.includes(top));
    assert.ok(alone > named && alone - named <= 3, `${alone - named} Anfragen nach der ersten`);
    assert.ok(alone < asked.length - 10, 'nicht erst am Ende');
    // (here hundreds are doubtful: no more than 60 of them are asked for alone, so that a pass comes to its end)
    assert.equal(asked.filter((url) => url.includes('/token-pairs/')).length, 60);
  } finally {
    useDelay(undefined);
  }
});

test('the calls go by the money of today where the directory knows it', () => {
  const calls = stockCalls().filter(({ service, chainId }) => service === 'dexscreener' && chainId === '1');
  const late = calls.at(-1)!.addresses.at(-1)!;
  const held = stockCalls(undefined, undefined, (key) => (key === rwaKey('1', late) ? 1e9 : 0)).find(({ service }) => service === 'dexscreener')!;
  assert.deepEqual([held.chainId, held.addresses[0]], ['1', late]);
});

test('what the pools on Base hold comes from the chain: a token DexScreener names too little for is found', async () => {
  useDelay(async () => undefined);
  try {
    const NEW = coinbaseTokenAddress(COINBASE_LAST_NUMBER + 1);
    // SNOWc's pool on 22.12.2026: 526 $ at DexScreener, 210,000 $ in the pool
    const { platform } = phone((url) => (url.includes('/base/') ? { status: 200, body: JSON.stringify(url.includes(NEW) ? [pairOf(NEW, 'ZZZc', 'Zett, Inc.', 526)] : []) } : undefined));
    const pool = poolOf(NEW);
    const base = tokenChain({
      decimals: { [NEW]: 8, [USDC.toLowerCase()]: 6 },
      balances: { [`${NEW} ${pool}`]: 50_000_000_000n, [`${USDC.toLowerCase()} ${pool}`]: 107_000_000_000n },
      made: [NEW],
    });
    const market = new StockMarket(platform, () => undefined, 0, base.call);
    await market.refresh();
    assert.equal(base.asked() > 0, true);
    assert.equal(market.state().live.get(rwaKey('4663', NVDA))?.liquidityUsd, 1_385_198.16, 'nur auf Base');
    await market.search();
    const usd = 500 * 206.15 + 107_000;
    assert.deepEqual(market.state().found.map(({ symbol, chains }) => [symbol, chains[0]!.liquidityUsd]), [['ZZZc', usd]]);
    assert.equal(market.state().live.get(rwaKey('8453', NEW))?.liquidityUsd, usd);
    // without the chain: too little to be listed; it is asked once, not again for every answer
    let asked = 0;
    const without = new StockMarket({ ...(platform as object), storage: { get: () => undefined, set: () => undefined, remove: () => undefined } } as never, () => undefined, 0, async () => {
      asked++;
      throw new Error('kein Netz');
    });
    await without.search();
    assert.deepEqual(without.state().found, []);
    assert.equal(asked, 1, 'nur nach der höchsten Nummer: der neue Token ist unbekannt');
  } finally {
    useDelay(undefined);
  }
});

test('a fund without a pool in the catalog: asked for once a day, with its first pool read like a stock', async () => {
  useDelay(async () => undefined);
  try {
    const quiet = quietFunds();
    const all = [...quiet.values()].flat();
    assert.ok(all.length > 300 && [...quiet.keys()].every((chainId) => chainId !== '196'), 'X Layer kennt DexScreener nicht');
    for (const [chainId, addresses] of quiet) for (const address of addresses) assert.ok(rwaTokenAt(chainId, address)!.chains.find((chain) => chain.chainId === chainId && chain.address === address)!.liquidityUsd < 1_000);
    const fund = quiet.get('8453')![0]!;
    const other = quiet.get('8453')![1]!;
    let liquidity = 92_173;
    let down = false;
    const { platform, calls, store } = phone((url) => {
      if (!url.includes('/base/')) return undefined;
      if (down) return { status: 503, body: '' };
      const pairs = [pairOf(fund, 'FND', 'Fonds', liquidity), pairOf(other, 'ANDER', 'Anderer Fonds', FOUND_MIN_USD - 1)];
      return { status: 200, body: JSON.stringify(pairs.filter((pair) => url.includes(pair.baseToken.address))) };
    });
    const market = new StockMarket(platform, () => undefined, 0, tokenChain(EMPTY).call);
    down = true;
    // a reading asks for them once it is done
    await market.refresh();
    await market.search();
    await market.askQuiet();
    assert.equal(market.state().live.has(rwaKey('8453', fund)), false);
    assert.equal('quietAt' in JSON.parse(store.get('stockMarket')!), false, 'nicht vollständig: nicht erst morgen wieder');
    calls.length = 0;
    down = false;
    await market.askQuiet();
    assert.deepEqual(market.state().live.get(rwaKey('8453', fund)), { liquidityUsd: 92_173, priceUsd: 206.15, volumeUsd: 441.3 });
    assert.equal(market.state().live.has(rwaKey('8453', other)), false, 'zu wenig: der Fonds bleibt ohne Pool');
    // each once, no more than 30 a call
    const asked = calls.filter((url) => url.includes('/tokens/v1/robinhood/')).flatMap((url) => url.split('/').at(-1)!.split(','));
    assert.equal(new Set(asked).size, quiet.get('4663')!.length);
    calls.length = 0;
    await market.askQuiet();
    assert.equal(calls.length, 0, 'einmal am Tag');
    // from now on every hour, also after a new start of the app
    liquidity = 120_000;
    const again = new StockMarket(platform, () => undefined, 0, tokenChain(EMPTY).call);
    await again.refresh(0);
    assert.equal(calls.filter((url) => url.includes(fund)).length, 1);
    assert.equal(calls.filter((url) => url.includes(other)).length, 0);
    assert.equal(again.state().live.get(rwaKey('8453', fund))?.liquidityUsd, 120_000);
  } finally {
    useDelay(undefined);
  }
});
