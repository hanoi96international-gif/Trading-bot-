import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FOUND_MIN_USD, StockMarket, parseJupiterTokens, quietFunds, stockCalls, unlistedCoinbase } from '../src/app/stock-market.ts';
import { COINBASE_LAST_NUMBER, coinbaseTokenAddress } from '../src/coinbase-tokens.ts';
import { RWA_SOLANA, RWA_TOKENS, rwaKey, rwaTokenAt } from '../src/rwa.ts';
import { stockTokenAt, stockTokens } from '../src/stock-tokens.ts';
import { useDelay } from '../src/timers.ts';
import { listedToken } from '../src/token-list.ts';
import { tokenChain } from './helpers/token-chain.ts';

const file = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
// answers of DexScreener and Jupiter on 22.12.2026
const screener = JSON.parse(file('dexscreener-stocks.json')) as { tokens: any[]; amc: any[] };
const jupiter = file('jupiter-tokens.json');
const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const AMC = '0x05a3d1cd21d0c88145e82600e62e7e496e0f222b';
const RGTI = '0x284358abc07f9359f19f4b5b4ac91901be2597ba';
const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
/** A chain without any of the tokens. */
const EMPTY = { decimals: {}, balances: {} };

test('the calls of one reading: Jupiter first, 100 mints and 30 addresses a call, every stock once', () => {
  const found = [coinbaseTokenAddress(COINBASE_LAST_NUMBER + 1)];
  const calls = stockCalls(found);
  assert.ok(calls.length <= 30, `${calls.length} Aufrufe`);
  assert.equal(calls[0]!.chainId, RWA_SOLANA);
  const mints: string[] = [];
  const places: string[] = [];
  for (const { chainId, url, addresses } of calls) {
    if (chainId === RWA_SOLANA) {
      const asked = /^https:\/\/lite-api\.jup\.ag\/tokens\/v2\/search\?query=(.+)$/.exec(url)![1]!.split(',');
      assert.ok(asked.length <= 100);
      mints.push(...asked);
    } else if (addresses) {
      assert.match(url, /^https:\/\/api\.dexscreener\.com\/tokens\/v1\/[a-z]+\/0x[0-9a-f]{40}(,0x[0-9a-f]{40})*$/);
      assert.ok(url.endsWith(`/${addresses.join(',')}`) && addresses.length <= 30);
      places.push(...addresses.map((address) => rwaKey(chainId, address)));
    } else {
      // X Layer: DexScreener does not know it
      const match = /\/networks\/x-layer\/tokens\/multi\/([0-9a-fx,]+)\?include=top_pools$/.exec(url);
      assert.ok(match && chainId === '196', url);
      places.push(...match![1]!.split(',').map((address) => rwaKey(chainId, address)));
    }
  }
  const expected = stockTokens().flatMap((token) => token.chains.map((chain) => rwaKey(chain.chainId, chain.address)));
  assert.deepEqual([...places].sort(), [...expected, rwaKey('8453', found[0]!)].sort());
  assert.deepEqual([...mints].sort(), [...new Set([...stockTokens(), ...RWA_TOKENS].flatMap((token) => (token.solana ? [token.solana.address] : [])))].sort());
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
        const pairs = screener.tokens.filter((pair) => [pair.baseToken, pair.quoteToken].some((side) => url.includes(side.address.toLowerCase())));
        return { status: 200, body: JSON.stringify(pairs) };
      }
      if (url.endsWith(`/token-pairs/v1/robinhood/${AMC}`)) return { status: 200, body: JSON.stringify(screener.amc) };
      if (url.endsWith(`/token-pairs/v1/robinhood/${RGTI}`)) return { status: 200, body: JSON.stringify(screener.tokens.filter((pair) => pair.quoteToken.symbol === 'RGTI')) };
      return { status: 200, body: url.includes('geckoterminal') ? '{"data":[]}' : '[]' };
    },
  };
  return { platform: platform as never, store, calls };
}

const poolOf = (address: string): string => `0x${address.slice(-18)}${'0'.repeat(22)}`;
/** A pool of one of Coinbase's tokens on Base against USDC. */
const pairOf = (address: string, symbol: string, name: string, usd: number) => ({
  chainId: 'base',
  dexId: 'aero',
  pairAddress: poolOf(address),
  baseToken: { address, symbol, name },
  quoteToken: { address: USDC, symbol: 'USDC', name: 'USD Coin' },
  priceNative: '206.15',
  priceUsd: '206.15',
  liquidity: { usd, base: usd / 2 / 206.15, quote: usd / 2 },
  volume: { h24: 441.3 },
});

test('a reading: only pools that count, doubtful tokens asked alone, no liquidity where none is left; kept for an hour', async () => {
  useDelay(async () => undefined);
  try {
    const { platform, calls, store } = phone();
    let changes = 0;
    const chain = tokenChain(EMPTY);
    const market = new StockMarket(platform, () => changes++, 0, chain.call);
    await market.refresh();
    const { live, error, loading, updatedAt } = market.state();
    assert.equal(error, undefined);
    assert.equal(loading, false);
    assert.ok(updatedAt && changes >= 2);
    assert.equal(live.get(rwaKey(RWA_SOLANA, NVDAX))?.priceUsd, 135.25226540852967);
    assert.deepEqual(live.get(rwaKey('4663', NVDA)), { liquidityUsd: 1_385_198.16, priceUsd: 135.3, volumeUsd: 5_692_255.99 });
    assert.equal(live.get(rwaKey('4663', AMC))?.liquidityUsd, 104_017.82, 'der V3-Pool, nicht der gegen MEME');
    assert.deepEqual(live.get(rwaKey('4663', RGTI)), { liquidityUsd: 0 }, 'nur ein Köder-Pool');
    // asked alone: doubtful pools (AMC, RGTI) and listed stocks the answer has no pool of; there is none of those here
    const alone = calls.filter((url) => url.includes('/token-pairs/v1/'));
    assert.ok(alone.some((url) => url.endsWith(AMC)) && alone.some((url) => url.endsWith(RGTI)) && !alone.some((url) => url.endsWith(NVDA)));
    assert.ok(alone.length <= 60, `${alone.length} einzeln gefragt`);
    const asked = stockCalls().find((call) => call.chainId === '4663' && call.addresses?.includes(NVDA))!.addresses!;
    const other = asked.find((address) => ![NVDA, AMC, RGTI].includes(address))!;
    assert.deepEqual(live.get(rwaKey('4663', other)), { liquidityUsd: 0 });
    // an answer without any token says nothing about them
    const onBase = stockCalls().find((call) => call.chainId === '8453')!.addresses![0]!;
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
    assert.equal(again.state().updatedAt, updatedAt);
    assert.ok(store.get('stockMarket')!.length < 200_000);
  } finally {
    useDelay(undefined);
  }
});

test('a service that does not answer: what is known stays, an error only without any answer', async () => {
  useDelay(async () => undefined);
  try {
    let down = '';
    const { platform } = phone((url) => (down && url.includes(down) ? { status: 503, body: '' } : undefined));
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
    down = 'https://';
    await market.refresh(0);
    assert.match(market.state().error ?? '', /^Kurse der Aktien nicht geladen: HTTP 503\.$/);
    assert.equal(market.state().live.get(rwaKey('4663', NVDA))?.priceUsd, 135.3);
    // the tab asks at every drawing: not again within a minute
    down = '';
    await market.refresh(1);
    assert.match(market.state().error ?? '', /HTTP 503/);
    await market.refresh(0);
    assert.equal(market.state().error, undefined);
    // an app too old for the calls
    const old = new StockMarket({ storage: (platform as { storage: unknown }).storage } as never, () => undefined, 0);
    await old.refresh(0);
    await old.search(0);
    assert.equal(old.state().error, undefined);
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
