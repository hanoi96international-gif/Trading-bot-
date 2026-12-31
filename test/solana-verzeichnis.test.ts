import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type KeptAccount, type SolanaPoolSeen, type SolanaToken, judgeSolana, orcaPools, raydiumPools, screenedPairs, solanaDirectory } from '../scripts/solana-verzeichnis.ts';
import { plainName } from '../scripts/pool-scan/auswahl.ts';
import { METEORA_DLMM_PROGRAM, baseFeeRate, parseDlmmPair } from '../src/solana/meteora-dlmm.ts';
import { TOKEN_PROGRAM } from '../src/solana/programs.ts';
import { RAYDIUM_CLMM_PROGRAM } from '../src/solana/raydium-clmm.ts';
import { rwaTokenOnSolana } from '../src/rwa.ts';

const METEORA = JSON.parse(readFileSync(new URL('./fixtures/meteora-sol-usdc.json', import.meta.url), 'utf8')) as { pair: { address: string; data: string } };
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 31);
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const TGBP = '2zMqyX4AYCk6mgy5UZ2S7zUaLxwERhK5WjqDzkPPbSpW';
const COIN = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const NOBODY = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr';
const OTHER = '9n4nbM75f5Ui33ZbPYXn59EwSgE8CGsHtAeTH5YFeJ9E';
const POOL = '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm';

const tokens: Record<string, SolanaToken> = {
  [SOL]: { symbol: 'SOL', usd: 100, known: true },
  [USDC]: { symbol: 'USDC', usd: 1, known: true },
  [SPYX]: { symbol: 'SPYx', usd: 700, known: true, fund: true },
  [COIN]: { symbol: 'Bonk', usd: 0.00002, known: true },
  [NOBODY]: { symbol: 'IDLE', usd: 0.5, known: false, organicUsd1d: 5_000, since: NOW - 30 * DAY },
};
const seen = (more: Partial<SolanaPoolSeen> = {}): SolanaPoolSeen => ({
  dex: 'raydium',
  address: POOL,
  mintA: SOL,
  mintB: USDC,
  symbolA: 'WSOL',
  symbolB: 'USDC',
  feeRate: 2_500,
  tvlUsd: 7_777,
  volumeUsd1d: 9_000,
  held: [10, 500],
  ...more,
});
const judge = (more: Partial<SolanaPoolSeen> = {}, change: Record<string, Partial<SolanaToken>> = {}) =>
  judgeSolana(seen(more), (mint) => (tokens[mint] ? { ...tokens[mint], ...change[mint] } : undefined), NOW);

test('Solana: two tokens somebody vouches for need only money, counted at the prices of the market', () => {
  const verdict = judge({ feesUsd1d: 19, weekUsd: 8_000 })!;
  assert.ok(verdict.pool);
  assert.deepEqual(verdict.pool, { address: POOL, dex: 'raydium', fee: 2_500, tokens: [SOL, USDC], symbols: ['SOL', 'USDC'], tvlUsd: 1_500, volumeUsd1d: 9_000, feesUsd1d: 19, weekUsd: 8_000 });
  assert.deepEqual([verdict.fund, verdict.tvlUsd], [false, 1_500]);
  // nobody trades there: listed all the same, for the money lies there
  assert.ok(judge({ volumeUsd1d: 0 })!.pool);
  assert.equal(judge({ held: [5, 499] }), undefined, 'zu klein, nicht einmal gezählt');
  // the DEX's own count only where nobody knows a price (or what lies in the pool)
  assert.equal(judge({ held: undefined })!.tvlUsd, 7_777);
  assert.equal(judge({}, { [SOL]: { usd: undefined } })!.tvlUsd, 7_777);
  // a stock after a dividend: one in the wallet is ten in the pool
  assert.equal(judge({ mintA: SPYX, held: [1, 500] }, { [SPYX]: { factor: 10 } })!.tvlUsd, 7_500);
  // two tokens nobody knows are nobody's business
  assert.equal(judge({ mintB: NOBODY, held: [10, 9_000] }, { [SOL]: { known: false } }), undefined);
  assert.equal(judge({ mintB: OTHER, mintA: NOBODY }), undefined);
});

test('Solana: against a token nobody vouches for people have to trade, not programs, and longer than since yesterday', () => {
  const strange = (more: Partial<SolanaPoolSeen> = {}, change: Partial<SolanaToken> = {}) => judge({ mintB: NOBODY, symbolB: 'IDLE', held: [50, 20_000], volumeUsd1d: 2_000, ...more }, { [NOBODY]: change });
  assert.deepEqual([strange()!.pool?.symbols, strange()!.tvlUsd], [['SOL', 'IDLE'], 15_000]);
  const out = { out: 'unbekannter Token', tvlUsd: 5_000 };
  assert.deepEqual(strange({}, { organicUsd1d: 99 }), out, 'Programme handeln unter sich');
  assert.deepEqual(strange({}, { organicUsd1d: undefined }), out);
  assert.deepEqual(strange({}, { since: NOW - 2 * DAY }), out, 'von vorgestern');
  assert.deepEqual(strange({}, { since: undefined }), out);
  assert.deepEqual(strange({}, { suspect: true }), out);
  assert.deepEqual(strange({ volumeUsd1d: 999 }), out);
  assert.deepEqual(strange({ held: [50, 9_000] }), out, 'zusammen unter 10.000 $');
  assert.deepEqual(strange({ held: [50, 20_000] }, { usd: undefined }), out, 'niemand kennt den Kurs');
  // too little of the known token: counted from 1,000 $ on, below not
  assert.deepEqual(strange({ held: [20, 90_000] }), { out: 'unbekannter Token', tvlUsd: 2_000 });
  assert.equal(strange({ held: [9, 90_000] }), undefined);
  assert.equal(strange({ held: [4, 90_000] }), undefined);
  // a stock asks for less
  const stock = judge({ mintA: SPYX, symbolA: 'SPYx', mintB: NOBODY, held: [0.8, 2_000], volumeUsd1d: 150 })!;
  assert.ok(stock.pool);
  assert.deepEqual([stock.fund, stock.pool.tokens], [true, [SPYX, NOBODY]]);
  assert.equal(judge({ mintA: SPYX, mintB: NOBODY, held: [0.8, 2_000], volumeUsd1d: 90 }), undefined, 'unter 1.000 $ bekanntes Geld nicht gezählt');
});

test('Solana: a coin somebody else lists needs only money, however it is called', () => {
  const listed = (more: Partial<SolanaPoolSeen> = {}, change: Partial<SolanaToken> = {}) => judge({ mintB: NOBODY, symbolB: 'IDLE', held: [5, 1_000], volumeUsd1d: 0, ...more }, { [NOBODY]: { listed: true, organicUsd1d: 0, since: undefined, ...change } });
  assert.deepEqual([listed()!.pool?.symbols, listed()!.tvlUsd], [['SOL', 'IDLE'], 1_000], 'niemand handelt, niemand weiß, seit wann es ihn gibt');
  assert.equal(listed({ held: [4.99, 1_100] }), undefined, 'unter 500 $ des bekannten');
  assert.ok(listed({}, { symbol: 'XMR' })!.pool, 'an genau dieser Adresse gelistet');
  assert.equal(listed({ held: [20, 1_000] }, { suspect: true })!.out, 'unbekannter Token', 'Jupiter hält ihn für verdächtig');
  // no price of its own: the DEX's count, but no more than twice what lies against it
  assert.equal(listed({ tvlUsd: 1_300 }, { usd: undefined })!.tvlUsd, 1_000);
  assert.equal(listed({ tvlUsd: 5_000_000, held: [10, 1] }, { usd: undefined })!.tvlUsd, 2_000);
  assert.equal(listed({ tvlUsd: 900 }, { usd: undefined }), undefined);
  // mostly a price somebody made up
  assert.deepEqual(listed({ held: [10, 60_000] }), { out: 'Geld nur in unbekannten Token', tvlUsd: 1_000 });
  assert.ok(listed({ held: [10, 38_000] })!.pool);
});

test('Solana: a copy of a big coin, a stock or a currency is none of them, however much is traded', () => {
  for (const symbol of ['USDT', 'XMR', 'SPYx', 'nvdax', 'EURC', 'TSLAon', 'GOLD']) {
    assert.deepEqual(judge({ mintB: NOBODY, held: [50, 20_000], volumeUsd1d: 50_000 }, { [NOBODY]: { symbol } }), { out: 'Nachahmer', tvlUsd: 5_000 }, symbol);
  }
  assert.ok(judge({ mintB: NOBODY, held: [50, 20_000], volumeUsd1d: 50_000 }, { [NOBODY]: { symbol: 'SPYXYZ' } })!.pool);
  // also by the name the DEX has for it
  assert.equal(judge({ mintB: OTHER, symbolB: 'USDT', held: [50, 1] })!.out, 'Nachahmer');
  // … and one whose name is a line of advertising
  assert.equal(judge({ mintB: NOBODY, held: [50, 20_000], volumeUsd1d: 2_000 }, { [NOBODY]: { symbol: 'claim at x.com' } })!.out, 'ohne Namen');
  assert.equal(judge({ symbolA: ' ' }, { [SOL]: { symbol: undefined } })!.out, 'ohne Namen');
  // (the name of a token somebody vouches for may be long)
  assert.ok(judge({ symbolB: 'x' }, { [USDC]: { symbol: 'A name of more than 24 characters' } })!.pool);
});

test('Solana: what the app does not deposit into is named with its reason, for a fund also where it lies', () => {
  assert.deepEqual(judge({ splash: true, dex: 'orca' }), { out: 'keine Range', tvlUsd: 1_500 });
  // (Orca has not rated one of the tokens: the app knows both)
  assert.ok(judge({ unrated: true, dex: 'orca' })!.pool);
  assert.equal(judge({ feeRate: 40_000 })!.out, 'Gebühr zu hoch');
  assert.ok(judge({ feeRate: 30_000 })!.pool);
  assert.equal(judge({}, { [SOL]: { refused: true } })!.out, 'Token mit Abzug');
  // up to 3 % of a transfer: said on the pool, and Meteora's deposits by bins know no such thing
  assert.deepEqual(judge({}, { [USDC]: { keptBps: 300 } })!.pool!.transferBps, [0, 300]);
  assert.equal(judge({}, { [USDC]: { keptBps: 301 } })!.out, 'Token mit Abzug');
  assert.equal(judge({ dex: 'meteora', binStep: 10 }, { [USDC]: { keptBps: 1 } })!.out, 'Token mit Abzug');
  assert.equal(judge({ dex: 'meteora', binStep: 10 })!.pool!.binStep, 10);
  const fund = judge({ mintB: SPYX, symbolB: 'SPYx', held: [10, 2], splash: true, dex: 'orca' })!;
  assert.deepEqual(fund, { out: 'keine Range', tvlUsd: 2_400, other: { chainId: 'solana', address: POOL, venue: 'Orca', tokens: [SOL, SPYX], symbols: ['SOL', 'SPYx'], tvlUsd: 2_400, volumeUsd1d: 9_000, reason: 'keine Range' } });
});

test('Solana: a name is a token\'s name, not a web address or a paragraph', () => {
  assert.deepEqual(['IDLE', 'USD₮0', 'S&P 500', 'the 6900'].map(plainName), [true, true, true, true]);
  assert.deepEqual(['', '  ', 'https://x', 'visit t.me/abc', 'WIN.com', 'a'.repeat(25), 'X\nY', 'A\u202eB'].map(plainName), [false, false, false, false, false, false, false, false]);
});

const orcaRow = (address: string, tvl: number, more: object = {}) => ({
  address,
  feeRate: 400,
  protocolFeeRate: 1_300,
  tickSpacing: 4,
  poolType: 'whirlpool',
  tvlUsdc: String(tvl),
  tokenA: { address: SOL, symbol: 'SOL', decimals: 9, programId: TOKEN_PROGRAM },
  tokenB: { address: USDC, symbol: 'USDC', decimals: 6, programId: TOKEN_PROGRAM },
  tokenBalanceA: '20000000000',
  tokenBalanceB: '1000000000',
  stats: { '24h': { volume: '5000', yieldOverTvl: '0.001' }, '7d': { volume: '70000' } },
  hasWarning: false,
  ...more,
});
const raydiumRow = (id: string, tvl: number, more: object = {}) => ({
  programId: RAYDIUM_CLMM_PROGRAM,
  id,
  mintA: { address: SOL, symbol: 'WSOL', decimals: 9, programId: TOKEN_PROGRAM },
  mintB: { address: USDC, symbol: 'USDC', decimals: 6, programId: TOKEN_PROGRAM },
  mintAmountA: 10,
  mintAmountB: 500,
  feeRate: 0.0025,
  tvl,
  day: { volume: 700, volumeFee: 1.75, apr: 40, feeApr: 40 },
  week: { volume: 7_000 },
  config: { protocolFeeRate: 120_000, fundFeeRate: 40_000 },
  ...more,
});

test('Solana: the lists of Orca and Raydium are read to their end, a list that turns in circles is left', async () => {
  const asked: string[] = [];
  const orca = await orcaPools(async (url) => {
    asked.push(url);
    const next = new URL(url).searchParams.get('next');
    return { data: [orcaRow(next ? OTHER : POOL, next ? 200 : 9_000)], meta: { cursor: { next: next === 'b&c' ? 'b&c' : next ? 'b&c' : 'a' } } };
  });
  assert.deepEqual(orca.map(({ address }) => address), [POOL, OTHER]);
  assert.equal(asked.length, 3, 'die dritte Seite bringt nichts Neues');
  assert.ok(asked[2]!.endsWith('next=b%26c'), 'die Marke ist geschützt');
  assert.deepEqual([orca[0]!.held, orca[0]!.volumeUsd1d, orca[0]!.weekUsd], [[20, 1_000], 5_000, 10_000]);

  const pages: string[] = [];
  const raydium = await raydiumPools(async (url) => {
    const page = Number(new URL(url).searchParams.get('page'));
    pages.push(String(page));
    return { data: { data: [raydiumRow([POOL, OTHER, NOBODY, COIN][page - 1]!, [9_000, 150, 60, 50][page - 1]!)], hasNextPage: true } };
  });
  // (sorted by money: below 100 $ nothing can be worth 1,000)
  assert.deepEqual([pages.join(), raydium.length], ['1,2,3', 3]);
  assert.ok(Math.abs(raydium[0]!.feesUsd1d! - 1.75 * 0.84) < 1e-9);
  await assert.rejects(orcaPools(async () => ({ data: [] })), /Orca nennt keine Pools/);
  await assert.rejects(raydiumPools(async () => undefined), /Raydium nennt keine Pools/);
  // a DEX that breaks off in the middle has not said what else there is
  await assert.rejects(orcaPools(async (url) => { if (url.includes('next=')) throw new Error('HTTP 500'); return { data: [orcaRow(POOL, 9_000)], meta: { cursor: { next: 'a' } } }; }), /HTTP 500/);
});

test('Solana: DexScreener\'s pairs, without what is none', () => {
  const pair = { pairAddress: POOL, dexId: 'meteora', labels: ['DLMM'], baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, liquidity: { usd: 5_000, base: 3, quote: 2_900 }, volume: { h24: 40 }, pairCreatedAt: 1_700_000_000_000 };
  assert.deepEqual(screenedPairs([pair]), [{ address: POOL, dex: 'meteora', labels: ['DLMM'], tokens: [SPYX, USDC], symbols: ['SPYx', 'USDC'], held: [3, 2_900], tvlUsd: 5_000, volumeUsd1d: 40, createdAt: 1_700_000_000_000 }]);
  assert.deepEqual(screenedPairs([null, {}, { ...pair, pairAddress: '0x12' }, { ...pair, quoteToken: { address: SPYX } }, { ...pair, baseToken: { symbol: 'X' } }]), []);
  assert.equal(screenedPairs([{ ...pair, liquidity: { usd: 5_000 } }])[0]!.held, undefined);
  assert.deepEqual(screenedPairs({ pairs: [pair] }), []);
});

/** The services of a run, with what each of them was asked. */
function world(more: { verified?: object[]; found?: object[]; orca?: object[]; raydium?: object[]; pairs?: Record<string, object[]> } = {}) {
  const calls: string[] = [];
  const jup = (id: string, symbol: string, usdPrice: number, rest: object = {}) => ({ id, symbol, usdPrice, tokenProgram: TOKEN_PROGRAM, isVerified: true, ...rest });
  const verified = more.verified ?? [jup(SOL, 'SOL', 100), jup(USDC, 'USDC', 1), jup(SPYX, 'SPYx', 700, { tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' })];
  const get = async (url: string): Promise<unknown> => {
    calls.push(url);
    if (url.includes('orca.so')) return { data: more.orca ?? [orcaRow(POOL, 3_000)] };
    if (url.includes('raydium.io')) return { data: { data: more.raydium ?? [], hasNextPage: false } };
    throw new Error(url);
  };
  return {
    calls,
    jup,
    ask: (kept: Record<string, KeptAccount>, mints: readonly string[] = [SPYX], listed: readonly string[] = []) =>
      solanaDirectory({
        get: more.raydium ? get : async (url) => (url.includes('raydium.io') ? { data: { data: [raydiumRow(OTHER, 400, { mintAmountA: 1 })], hasNextPage: false } } : get(url)),
        screener: async (url) => {
          calls.push(url);
          return more.pairs?.[url.split('/').pop()!] ?? [];
        },
        jupiter: async (url) => {
          calls.push(url);
          return url.includes('/tag?') ? verified : (more.found ?? []);
        },
        mints,
        listed: new Set(listed),
        kept,
        now: NOW,
        say: () => undefined,
      }),
  };
}

test('Solana: the three DEXes together, each pool once, the funds\' ones marked and those of other DEXes named', async () => {
  assert.ok(rwaTokenOnSolana(SPYX), 'SPYx steht im Katalog der App');
  const dlmm = (address: string, usd: number, rest: object = {}) => ({ pairAddress: address, dexId: 'meteora', labels: ['DLMM'], baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, liquidity: { usd, base: 3, quote: 2_900 }, volume: { h24: 40 }, ...rest });
  // (a coin's pool at another DEX is nobody's question: there are thousands)
  const coin = dlmm('5AahUKUmnqGgGt7hGmCeR9iqyMzdAFM2tygqPS8yy7Cy', 90_000, { dexId: 'pumpswap', labels: [], baseToken: { address: SOL, symbol: 'SOL' }, liquidity: { usd: 90_000, base: 450, quote: 45_000 } });
  const AT = { meteora: 'HTvjzsfX3yU6BUodCjZ5vZkUrAxMDTrBs3CJaq43ashR', amm: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', splash: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', off: 'BVmtS5jS6S6rPT1zqGBNeSh9Y1pd1Ce7FGi9kWpE1LZk' };
  const { ask, calls } = world({
    orca: [orcaRow(POOL, 3_000)],
    raydium: [raydiumRow(OTHER, 9_000), raydiumRow(NOBODY, 900, { mintAmountA: 4 })],
    pairs: {
      [SPYX]: [dlmm(AT.meteora, 5_000), dlmm(AT.off, 5_000), dlmm(AT.amm, 8_000, { dexId: 'raydium', labels: ['CPMM'] }), dlmm(AT.splash, 6_000, { dexId: 'pumpswap', labels: [] }), dlmm(POOL, 9e9, { dexId: 'orca', labels: ['wp'] })],
      [SOL]: [coin],
    },
  });
  // (the pair's own order: USDC first; the other one is switched off)
  const kept: Record<string, KeptAccount> = { [AT.meteora]: { at: NOW - DAY, pair: { tokens: [USDC, SPYX], binStep: 10, fee: 1_000 } }, [AT.off]: { at: NOW - DAY }, [SPYX]: { at: NOW - DAY, factor: 1.5 } };
  const { pools, funds, others, out } = await ask(kept);
  assert.deepEqual(pools.map(({ address, dex, tvlUsd }) => [address, dex, tvlUsd]), [[POOL, 'orca', 3_000], [OTHER, 'raydium', 1_500], [AT.meteora, 'meteora', 2_900 + 3 * 1.5 * 700]]);
  assert.deepEqual(pools[2], { address: AT.meteora, dex: 'meteora', fee: 1_000, binStep: 10, tokens: [USDC, SPYX], symbols: ['USDC', 'SPYx'], tvlUsd: 6_050, volumeUsd1d: 40 });
  assert.deepEqual([...funds], [AT.meteora]);
  assert.deepEqual(others.map(({ address, venue, reason }) => [address, venue, reason]), [[AT.off, 'Meteora DLMM', 'keine Range'], [AT.amm, 'Raydium CPMM', 'keine Range'], [AT.splash, 'Pumpswap', 'anderer DEX']]);
  assert.deepEqual(out, []);
  // SOL, the dollars and the like are asked for too, each once
  assert.equal(new Set(calls.filter((url) => url.includes('dexscreener'))).size, calls.filter((url) => url.includes('dexscreener')).length);
  assert.ok(calls.some((url) => url.endsWith(SOL)) && calls.some((url) => url.endsWith(SPYX)));
});

test('Solana: Jupiter is asked for the unknown tokens of the pools worth it only, a hundred at a time', async () => {
  const strange = (address: string, mint: string, more: object = {}) => raydiumRow(address, 9_000, { mintB: { address: mint, symbol: 'IDLE', decimals: 6, programId: TOKEN_PROGRAM }, mintAmountA: 60, mintAmountB: 9_000, day: { volume: 5_000, volumeFee: 1 }, ...more });
  const known = { id: NOBODY, symbol: 'IDLE', usdPrice: 0.5, tokenProgram: TOKEN_PROGRAM, isVerified: false, stats24h: { buyOrganicVolume: 300, sellOrganicVolume: 200 }, firstPool: { createdAt: new Date(NOW - 9 * DAY).toISOString() } };
  const idle = strange(OTHER, COIN, { day: { volume: 900, volumeFee: 1 } });
  const { ask, calls } = world({ raydium: [strange(POOL, NOBODY), idle], orca: [orcaRow(SPYX, 3_000)], found: [known] });
  const { pools, out } = await ask({ [SPYX]: { at: NOW } });
  assert.deepEqual(calls.filter((url) => url.includes('/search?')), [`https://lite-api.jup.ag/tokens/v2/search?query=${NOBODY}`]);
  assert.deepEqual(pools.map(({ address, tvlUsd }) => [address, tvlUsd]), [[SPYX, 3_000], [POOL, 10_500]]);
  assert.deepEqual(out, [{ address: OTHER, reason: 'unbekannter Token', tvlUsd: 6_000 }], 'der andere wird gezählt');
  // programs trading among themselves
  const bots = world({ raydium: [strange(POOL, NOBODY)], found: [{ ...known, stats24h: {} }] });
  assert.deepEqual((await bots.ask({ [SPYX]: { at: NOW } })).out, [{ address: POOL, reason: 'unbekannter Token', tvlUsd: 6_000 }]);
  // one that is listed elsewhere is asked for though nobody trades it, unless next to nothing lies against it
  const quiet = { ...known, id: COIN, stats24h: {}, firstPool: undefined };
  const quietly = world({ raydium: [idle, strange(POOL, NOBODY, { day: { volume: 0, volumeFee: 0 }, mintAmountA: 0.4 })], found: [quiet] });
  const read = await quietly.ask({ [SPYX]: { at: NOW } }, [SPYX], [COIN, NOBODY]);
  assert.deepEqual(quietly.calls.filter((url) => url.includes('/search?')), [`https://lite-api.jup.ag/tokens/v2/search?query=${COIN}`]);
  assert.deepEqual(read.pools.map(({ address, tvlUsd, symbols }) => [address, tvlUsd, symbols[1]]), [[OTHER, 10_500, 'IDLE']]);
});

test('Solana: a service that is silent leaves the last directory in place', async () => {
  await assert.rejects(world({ verified: [] }).ask({}), /Jupiter/);
  await assert.rejects(world({ orca: [] }).ask({}), /Orca/);
  const { ask } = world();
  const failing = solanaDirectory({ get: async (url) => (url.includes('raydium.io') ? { data: { data: [raydiumRow(OTHER, 400)] } } : { data: [orcaRow(POOL, 3_000)] }), screener: async () => { throw new Error('HTTP 429'); }, jupiter: async () => [{ id: SOL, isVerified: true }], mints: [SPYX], listed: new Set(), kept: {}, now: NOW, say: () => undefined });
  await assert.rejects(failing, /DexScreener antwortet kaum/);
  assert.equal((await ask({ [SPYX]: { at: NOW } })).pools.length, 1);
});

/** The node, with these accounts; answers which it was asked for. */
function node(t: { after(done: () => void): void }, there: Record<string, { owner: string; data: [string, string] }> = {}): string[][] {
  const asked: string[][] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const keys = JSON.parse(init.body).params[0] as string[];
    asked.push(keys);
    return { json: async () => ({ result: { value: keys.map((key) => there[key] ?? null) } }) };
  }) as never;
  t.after(() => void (globalThis.fetch = real));
  return asked;
}

test('Solana: a pair of Meteora is what its account says, and one that is switched off is no place for money', async (t) => {
  const { address, data } = METEORA.pair;
  const bytes = Buffer.from(data, 'base64');
  const off = Buffer.from(bytes);
  off[82] = 1;
  const real = parseDlmmPair(address, new Uint8Array(bytes));
  const seenAs = (at: string) => ({ pairAddress: at, dexId: 'meteora', labels: ['DLMM'], baseToken: { address: real.mintY, symbol: 'Y' }, quoteToken: { address: real.mintX, symbol: 'X' }, liquidity: { usd: 5_000, base: 3_000, quote: 40 }, volume: { h24: 40 } });
  const account = (value: Buffer, owner = METEORA_DLMM_PROGRAM) => ({ owner, data: [value.toString('base64'), 'base64'] as [string, string] });
  node(t, { [address]: account(bytes), [OTHER]: account(off), [NOBODY]: account(bytes, TOKEN_PROGRAM) });
  const { ask } = world({ pairs: { [SPYX]: [seenAs(address), seenAs(OTHER), seenAs(NOBODY)] } });
  const kept: Record<string, KeptAccount> = {};
  await ask(kept);
  assert.deepEqual(kept[address], { at: NOW, pair: { tokens: [real.mintX, real.mintY], binStep: real.binStep, fee: Number(baseFeeRate(real)) / 1_000 } });
  assert.deepEqual([kept[OTHER], kept[NOBODY]], [{ at: NOW }, { at: NOW }]);
});

test('Solana: an account is read once in three days', async (t) => {
  const asked = node(t);
  const spy = [orcaRow(POOL, 3_000, { tokenA: { address: SPYX, symbol: 'SPYx', decimals: 8 }, tokenBalanceA: '300000000' })];
  const kept: Record<string, KeptAccount> = {};
  await world({ orca: spy }).ask(kept);
  assert.deepEqual([asked, kept], [[[SPYX]], { [SPYX]: { at: NOW } }]);
  await world({ orca: spy }).ask(kept);
  assert.equal(asked.length, 1);
  kept[SPYX] = { at: NOW - 3 * DAY - 1 };
  await world({ orca: spy }).ask(kept);
  assert.equal(asked.length, 2);
});

test('Solana: the pound of Tokenised counts as a currency though Jupiter has not checked it', async () => {
  const { ask } = world({ orca: [orcaRow(POOL, 3_000, { tokenA: { address: TGBP, symbol: 'tGBP', decimals: 9, programId: TOKEN_PROGRAM } })], found: [{ id: TGBP, symbol: 'tGBP', usdPrice: 1.27, tokenProgram: TOKEN_PROGRAM, isVerified: false }] });
  const { pools, funds } = await ask({ [SPYX]: { at: NOW } }, [TGBP]);
  assert.deepEqual([pools.map(({ symbols }) => symbols), [...funds]], [[['tGBP', 'USDC']], [POOL]]);
  assert.ok(Math.abs(pools[0]!.tvlUsd - (20 * 1.27 + 1_000)) < 1e-6);
});
