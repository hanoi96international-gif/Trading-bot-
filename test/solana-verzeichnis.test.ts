import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type KeptAccount, PartlySilent, SOLANA_DEXES, type SolanaAsk, type SolanaToken, byrealPools, judgeSolana, meteoraPools, orcaPools, raydiumPools, screenedPairs, solanaDirectory, stayingOf } from '../scripts/solana-verzeichnis.ts';
import { plainName } from '../scripts/pool-scan/auswahl.ts';
import type { SolanaPoolOffer } from '../src/app/solana-positions.ts';
import type { OtherPool, PoolDirectory, SolanaDirectoryPool } from '../src/pool-directory.ts';
import { TOKEN_PROGRAM } from '../src/solana/programs.ts';
import { decodeBase64, encodeBase58, encodeBase64, publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import { clmmProgram, parseClmmPool } from '../src/solana/clmm-programs.ts';
import { RAYDIUM_CLMM_PROGRAM } from '../src/solana/raydium-clmm.ts';
import { rwaTokenOnSolana } from '../src/rwa.ts';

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
const seen = (more: Partial<SolanaPoolOffer> = {}): SolanaPoolOffer => ({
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
const judge = (more: Partial<SolanaPoolOffer> = {}, change: Record<string, Partial<SolanaToken>> = {}) =>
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
  const strange = (more: Partial<SolanaPoolOffer> = {}, change: Partial<SolanaToken> = {}) => judge({ mintB: NOBODY, symbolB: 'IDLE', held: [50, 20_000], volumeUsd1d: 2_000, ...more }, { [NOBODY]: change });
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
  const listed = (more: Partial<SolanaPoolOffer> = {}, change: Partial<SolanaToken> = {}) => judge({ mintB: NOBODY, symbolB: 'IDLE', held: [5, 1_000], volumeUsd1d: 0, ...more }, { [NOBODY]: { listed: true, organicUsd1d: 0, since: undefined, ...change } });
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

test('Solana: a pool nobody trades in that stands far from the market is one everybody left', () => {
  // (arc/USDC on Meteora, 31.12.2026: 7.8 million $ at 1.8 times the price, USD1/WLFI on Raydium 4.5 million at a sixteenth)
  const out = { out: 'Kurs neben dem Markt', tvlUsd: 1_500 };
  assert.deepEqual(judge({ rate: 210, volumeUsd1d: 0 }), out);
  assert.deepEqual(judge({ rate: 49, volumeUsd1d: 99 }), out);
  for (const real of [{ rate: 199, volumeUsd1d: 0 }, { rate: 51, volumeUsd1d: 0 }, { rate: 210, volumeUsd1d: 100 }, { rate: undefined, volumeUsd1d: 0 }]) assert.ok(judge(real)!.pool, JSON.stringify(real));
  assert.ok(judge({ rate: 210, volumeUsd1d: 0 }, { [SOL]: { usd: undefined } })!.pool, 'niemand kennt den Kurs');
  // a stock after a split: one of the pool is ten in the wallet, and Meteora says what the wallet shows
  const split = (rate: number, more: Partial<SolanaPoolOffer> = {}) => judge({ mintA: SPYX, symbolA: 'SPYx', held: [1, 500], volumeUsd1d: 0, rate, ...more }, { [SPYX]: { factor: 10 } })!.out;
  assert.deepEqual([split(7_000), split(700), split(700, { dex: 'meteora', binStep: 10, heldAsShown: true }), split(7_000, { dex: 'meteora', binStep: 10, heldAsShown: true })], [undefined, 'Kurs neben dem Markt', undefined, 'Kurs neben dem Markt']);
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

const meteoraRow = (address: string, tvl: number, more: object = {}) => ({
  address,
  token_x: { address: SOL, symbol: 'SOL', decimals: 9 },
  token_y: { address: USDC, symbol: 'USDC', decimals: 6 },
  token_x_amount: 10,
  token_y_amount: 500,
  created_at: 1_700_000_000_000,
  pool_config: { bin_step: 10, base_fee_pct: 0.1 },
  tvl,
  volume: { '24h': 40 },
  fees: { '24h': 0.05 },
  ...more,
});

test('Solana: the lists of the DEXes are read to their end, a list that turns in circles is left', async () => {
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
  // (Meteora says how many pages there are)
  const sheets: string[] = [];
  const meteora = await meteoraPools(async (url) => {
    const { searchParams } = new URL(url);
    sheets.push([searchParams.get('page'), searchParams.get('page_size'), searchParams.get('sort_by'), searchParams.get('filter_by')].join(' '));
    return { pages: 2, data: [meteoraRow(sheets.length === 1 ? POOL : OTHER, 9_000)] };
  });
  assert.deepEqual([sheets, meteora.map(({ address }) => address)], [['1 1000 tvl:desc tvl>100', '2 1000 tvl:desc tvl>100'], [POOL, OTHER]]);
  assert.equal((await meteoraPools(async () => ({ pages: 9, data: [meteoraRow(POOL, 9_000)] }))).length, 1, 'dieselbe Seite noch einmal: Schluss');
  await assert.rejects(meteoraPools(async () => ({ message: 'Too many requests' })), /Meteora nennt keine Pools/);
  await assert.rejects(orcaPools(async () => ({ data: [] })), /Orca nennt keine Pools/);
  await assert.rejects(raydiumPools(async () => undefined), /Raydium nennt keine Pools/);
  // a DEX that breaks off in the middle has not said what else there is
  await assert.rejects(orcaPools(async (url) => { if (url.includes('next=')) throw new Error('HTTP 500'); return { data: [orcaRow(POOL, 9_000)], meta: { cursor: { next: 'a' } } }; }), /HTTP 500/);
});

test('Solana: DexScreener\'s pairs, without what is none', () => {
  const pair = { pairAddress: POOL, dexId: 'meteora', labels: ['DLMM'], baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, priceUsd: '690', liquidity: { usd: 5_000, base: 3, quote: 2_900 }, volume: { h24: 40 }, pairCreatedAt: 1_700_000_000_000 };
  assert.deepEqual(screenedPairs([pair]), [{ address: POOL, dex: 'meteora', labels: ['DLMM'], tokens: [SPYX, USDC], symbols: ['SPYx', 'USDC'], held: [3, 2_900], tvlUsd: 5_000, volumeUsd1d: 40, createdAt: 1_700_000_000_000 }]);
  assert.deepEqual(screenedPairs([null, {}, { ...pair, pairAddress: '0x12' }, { ...pair, quoteToken: { address: SPYX } }, { ...pair, baseToken: { symbol: 'X' } }]), []);
  assert.equal(screenedPairs([{ ...pair, liquidity: { usd: 5_000 } }])[0]!.held, undefined);
  assert.deepEqual(screenedPairs({ pairs: [pair] }), []);
  assert.deepEqual([{ priceUsd: undefined }, { liquidity: { usd: 2.3e9, base: 3, quote: 2_900 } }].flatMap((more) => screenedPairs([{ ...pair, ...more }])), [], 'ohne Preis, mehr Geld als es gibt');
});

/** GeckoTerminal's answer for Byreal's pool. */
const traded = (usd: number) => ({ data: [{ attributes: { address: TINY.byreal, volume_usd: { h24: String(usd), h6: '0' } } }] as (object | null)[] });

/** The services of a run, with what each of them was asked. */
// Byreal's pools are read from the chain: SOL/USDC as it stood there. PancakeSwap writes a pool as Raydium does.
const real = JSON.parse(readFileSync(new URL('./fixtures/solana-byreal-pancake.json', import.meta.url), 'utf8')) as Record<'byrealPool' | 'pancakePool', { address: string; data: string }>;
const TINY = { byreal: real.byrealPool.address, pancake: real.pancakePool.address };
const pancakeRow = (id: string, tvl: number, more: object = {}) => raydiumRow(id, tvl, { programId: clmmProgram('pancake'), mintAmountA: 1, mintAmountB: 100, ...more });
/** The node for Byreal's pool: the pool itself as it is, its vaults with so many SOL and USDC. */
const vaultsWith = (sol: number, usdc: number) => {
  const pool = parseClmmPool('byreal', TINY.byreal, decodeBase64(real.byrealPool.data));
  const vault = (mint: string, amount: number): [string, string] => {
    const data = new Uint8Array(165);
    data.set(publicKeyBytes(mint), 0);
    data.set(publicKeyBytes(TINY.byreal), 32);
    data.set(u64Bytes(BigInt(amount)), 64);
    data[108] = 1;
    return [encodeBase64(data), 'base64'];
  };
  const there: Record<string, { owner: string; data: [string, string] }> = {
    [TINY.byreal]: { owner: clmmProgram('byreal'), data: [real.byrealPool.data, 'base64'] },
    [pool.vaultA]: { owner: TOKEN_PROGRAM, data: vault(pool.mintA, sol * 1e9) },
    [pool.vaultB]: { owner: TOKEN_PROGRAM, data: vault(pool.mintB, usdc * 1e6) },
  };
  return Object.assign(async (addresses: readonly string[]) => addresses.map((address) => there[address] ?? null), { there, pool });
};

function world(more: { verified?: object[]; found?: object[]; orca?: object[]; raydium?: object[]; meteora?: object[]; byreal?: [sol: number, usdc: number] | 'silent'; pancake?: object[]; pairs?: Record<string, object[]> } = {}) {
  const calls: string[] = [];
  const jup = (id: string, symbol: string, usdPrice: number, rest: object = {}) => ({ id, symbol, usdPrice, tokenProgram: TOKEN_PROGRAM, isVerified: true, ...rest });
  const verified = more.verified ?? [jup(SOL, 'SOL', 100), jup(USDC, 'USDC', 1), jup(SPYX, 'SPYx', 700, { tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' })];
  const get = async (url: string): Promise<unknown> => {
    calls.push(url);
    if (url.includes('orca.so')) return { data: more.orca ?? [orcaRow(POOL, 3_000)] };
    if (url.includes('raydium.io')) return { data: { data: more.raydium ?? [], hasNextPage: false } };
    if (url.includes('pancakeswap.com')) return { success: true, data: more.pancake ?? [pancakeRow(TINY.pancake, 200)], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } };
    // (one of next to nothing, where a test is not about them)
    if (url.includes('meteora.ag')) return { pages: 1, data: more.meteora ?? [meteoraRow('BVmtS5jS6S6rPT1zqGBNeSh9Y1pd1Ce7FGi9kWpE1LZk', 200, { token_x_amount: 1, token_y_amount: 100 })] };
    throw new Error(url);
  };
  return {
    calls,
    jup,
    ask: (kept: Record<string, KeptAccount>, mints: readonly string[] = [SPYX], listed: readonly string[] = [], own: Partial<SolanaAsk> = {}) =>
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
        gecko: async (url) => (calls.push(url), traded(12_500)),
        program: async () => (more.byreal === 'silent' ? [] : [{ address: TINY.byreal, data: decodeBase64(real.byrealPool.data) }]),
        read: Array.isArray(more.byreal) ? vaultsWith(...more.byreal) : vaultsWith(1, 100),
        wait: async () => undefined,
        ...own,
      }),
  };
}

test('Solana: the DEXes together, each pool once, the funds\' ones marked and those of other DEXes named', async () => {
  assert.ok(rwaTokenOnSolana(SPYX), 'SPYx steht im Katalog der App');
  const dlmm = (address: string, usd: number, rest: object = {}) => ({ pairAddress: address, dexId: 'meteora', labels: ['DLMM'], baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, priceUsd: '690', liquidity: { usd, base: 3, quote: 2_900 }, volume: { h24: 40 }, ...rest });
  // (a coin's pool at another DEX is nobody's question: there are thousands)
  const coin = dlmm('5AahUKUmnqGgGt7hGmCeR9iqyMzdAFM2tygqPS8yy7Cy', 90_000, { dexId: 'pumpswap', labels: [], baseToken: { address: SOL, symbol: 'SOL' }, liquidity: { usd: 90_000, base: 450, quote: 45_000 } });
  const AT = { meteora: 'HTvjzsfX3yU6BUodCjZ5vZkUrAxMDTrBs3CJaq43ashR', amm: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', splash: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', off: 'BVmtS5jS6S6rPT1zqGBNeSh9Y1pd1Ce7FGi9kWpE1LZk' };
  const { ask, calls } = world({
    orca: [orcaRow(POOL, 3_000)],
    raydium: [raydiumRow(OTHER, 9_000), raydiumRow(NOBODY, 900, { mintAmountA: 4 })],
    // (what it holds counted as wallets show it: 3 SPYx after the dividends, whose factor the account names)
    meteora: [meteoraRow(AT.meteora, 5_000, { token_x: { address: USDC, symbol: 'USDC' }, token_y: { address: SPYX, symbol: 'SPYx' }, token_x_amount: 2_900, token_y_amount: 3 })],
    pairs: {
      [SPYX]: [dlmm(AT.meteora, 5_000), dlmm(AT.off, 5_000), dlmm(AT.amm, 8_000, { dexId: 'raydium', labels: ['CPMM'] }), dlmm(AT.splash, 6_000, { dexId: 'pumpswap', labels: [] }), dlmm(POOL, 9e9, { dexId: 'orca', labels: ['wp'] })],
      [SOL]: [coin],
    },
  });
  // (Meteora's own list does not name the one that is switched off)
  const kept: Record<string, KeptAccount> = { [SPYX]: { at: NOW - DAY, factor: 1.5 } };
  const { pools, funds, others, out } = await ask(kept);
  assert.deepEqual(pools.map(({ address, dex, tvlUsd }) => [address, dex, tvlUsd]), [[POOL, 'orca', 3_000], [OTHER, 'raydium', 1_500], [AT.meteora, 'meteora', 2_900 + 3 * 700]]);
  assert.deepEqual(pools[2], { address: AT.meteora, dex: 'meteora', fee: 1_000, binStep: 10, tokens: [USDC, SPYX], symbols: ['USDC', 'SPYx'], tvlUsd: 5_000, volumeUsd1d: 40, feesUsd1d: 0.05, createdAt: 1_700_000_000_000 });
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

test('Solana: a DEX that is silent does not take the others with it; where nothing can be said the reading fails', async () => {
  const amm = { pairAddress: NOBODY, dexId: 'raydium', labels: ['CPMM'], baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, priceUsd: '690', liquidity: { usd: 8_000, base: 3, quote: 2_900 }, volume: { h24: 40 } };
  const kept = () => ({ [SPYX]: { at: NOW } });
  const here = { orca: [orcaRow(POOL, 3_000)], raydium: [raydiumRow(OTHER, 9_000)], pairs: { [SPYX]: [amm] } };
  const all = await world(here).ask(kept());
  assert.deepEqual([all.pools.map(({ address }) => address), all.others.map(({ venue }) => venue), all.silent], [[POOL, OTHER], ['Raydium CPMM'], []]);
  const withoutMeteora = await world({ ...here, meteora: [] }).ask(kept());
  assert.deepEqual([withoutMeteora.pools.map(({ address }) => address), withoutMeteora.silent], [[POOL, OTHER], ['meteora']]);
  // (whether the app can manage a pool of Raydium says Raydium's list alone: nothing is said of them then)
  const withoutRaydium = await world({ ...here, raydium: [] }).ask(kept());
  assert.deepEqual([withoutRaydium.pools.map(({ address }) => address), withoutRaydium.others, withoutRaydium.silent], [[POOL], [], ['raydium']]);
  assert.deepEqual((await world({ ...here, orca: [] }).ask(kept())).silent, ['orca']);
  await assert.rejects(world({ orca: [], raydium: [], meteora: [], pancake: [], byreal: 'silent' }).ask({}), /keine der Börsen antwortet/);
  await assert.rejects(world({ verified: [] }).ask({}), /Jupiter/);
  const { ask } = world();
  const failing = solanaDirectory({ get: async (url) => (url.includes('raydium.io') ? { data: { data: [raydiumRow(OTHER, 400)] } } : { data: [url.includes('meteora.ag') ? meteoraRow(NOBODY, 200) : orcaRow(POOL, 3_000)] }), screener: async () => { throw new Error('HTTP 429'); }, jupiter: async () => [{ id: SOL, isVerified: true }], gecko: async () => traded(0), program: async () => [], mints: [SPYX], listed: new Set(), kept: {}, now: NOW, say: () => undefined });
  await assert.rejects(failing, /DexScreener antwortet kaum/);
  assert.equal((await ask({ [SPYX]: { at: NOW } })).pools.length, 1);
});

test("Solana: Byreal's pools come from the chain, what was traded in them from GeckoTerminal", async () => {
  const read = vaultsWith(20, 1_500);
  const account = { address: TINY.byreal, data: decodeBase64(real.byrealPool.data) };
  const urls: string[] = [];
  const ask = (more: object = {}) => byrealPools({ gecko: async (url) => (urls.push(url), traded(12_500)), read, program: async () => [account, { address: POOL, data: new Uint8Array(1544) }], ...more });
  const [pool, ...others] = await ask();
  assert.equal(others.length, 0, 'ein Konto, das kein Pool ist');
  assert.deepEqual([pool!.dex, pool!.held, pool!.feeRate, pool!.volumeUsd1d], ['byreal', [20, 1_500], 261, 12_500]);
  assert.ok(Math.abs(pool!.feesUsd1d! - 12_500 * 0.000261 * 0.8) < 1e-9);
  assert.ok(pool!.rate! > 50 && pool!.rate! < 500, `SOL kostet ${pool!.rate} USDC`);
  assert.deepEqual(urls, [`https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/${TINY.byreal}`]);
  // nobody traded in it, as far as GeckoTerminal knows
  assert.equal((await ask({ gecko: async () => ({ data: [...traded(0).data, null] }) }))[0]!.volumeUsd1d, 0);
  // vaults nobody can read, or empty ones: no pool; and none at all is no answer, nor is one without what was traded
  const robbed = { ...read.there, [read.pool.vaultB]: { ...read.there[read.pool.vaultB]!, owner: SOL } };
  await assert.rejects(ask({ read: async (addresses: readonly string[]) => addresses.map((address) => robbed[address] ?? null) }), /Byreal nennt keine Pools/);
  await assert.rejects(ask({ read: vaultsWith(0, 0) }), /Byreal nennt keine Pools/);
  await assert.rejects(ask({ program: async () => [] }), /Byreal nennt keine Pools/);
  await assert.rejects(ask({ gecko: async () => ({ errors: [{ status: '429' }] }), wait: async () => undefined }), /GeckoTerminal kennt keinen Pool von Byreal: unerwartete Antwort/);
});

test("Solana: a refused question for what was traded at Byreal is asked again, and never takes the whole DEX along", async () => {
  // 31 pools, one more than GeckoTerminal names at once: the real one, each with an address and vaults of its own
  const { there, pool } = vaultsWith(20, 1_500);
  const data = decodeBase64(real.byrealPool.data);
  const name = (kind: number, number: number) => encodeBase58(Uint8Array.from({ length: 32 }, (_, at) => (at === 0 ? kind : at === 1 ? number : 7)));
  const put = (bytes: Uint8Array, old: string, now: string) => bytes.set(publicKeyBytes(now), Buffer.from(bytes).indexOf(publicKeyBytes(old)));
  const accounts: Record<string, { owner: string; data: [string, string] }> = {};
  const program = Array.from({ length: 31 }, (_, number) => {
    const [address, vaultA, vaultB] = [name(1, number), name(2, number), name(3, number)];
    const own = data.slice();
    put(own, pool.vaultA, vaultA);
    put(own, pool.vaultB, vaultB);
    for (const [vault, like] of [[vaultA, pool.vaultA], [vaultB, pool.vaultB]] as const) {
      const account = decodeBase64(there[like]!.data[0]);
      account.set(publicKeyBytes(address), 32);
      accounts[vault] = { owner: TOKEN_PROGRAM, data: [encodeBase64(account), 'base64'] };
    }
    return { address, data: own };
  });
  const run = async (refuse: (part: number, round: number) => boolean) => {
    const waits: number[] = [];
    const asked: number[] = [];
    const gecko = async (url: string) => {
      const named = url.split('/').pop()!.split(',');
      const part = named.length === 30 ? 0 : 1;
      asked.push(part);
      if (refuse(part, waits.length)) throw new Error('HTTP 429');
      return { data: named.map((address) => ({ attributes: { address, volume_usd: { h24: '100' } } })) };
    };
    const read = async (addresses: readonly string[]) => addresses.map((address) => accounts[address] ?? null);
    const pools = await byrealPools({ gecko, read, program: async () => program, wait: async (ms) => void waits.push(ms) }).catch((error: Error) => error);
    return { pools, waits, asked };
  };
  // refused twice: a minute later each time only what is missing
  const late = await run((part, round) => part === 0 && round < 2);
  assert.ok(Array.isArray(late.pools));
  assert.deepEqual([late.pools.length, late.pools.every(({ volumeUsd1d }) => volumeUsd1d === 100), late.waits, late.asked], [31, true, [60_000, 60_000], [0, 1, 0, 0]]);
  // refused to the end: the others stand, and it says how many are missing
  const part = await run((number) => number === 1);
  assert.ok(part.pools instanceof PartlySilent);
  assert.match(part.pools.message, /^1 von 31 Pools ohne Umsatz von GeckoTerminal: HTTP 429$/);
  assert.deepEqual([part.pools.pools.length, part.waits.length], [30, 7]);
  // … and the directory keeps the ones it had of them
  const { ask } = world();
  const reading = await ask({ [SPYX]: { at: NOW } }, [SPYX], [], { program: async () => program, read: async (addresses: readonly string[]) => addresses.map((address) => accounts[address] ?? null), gecko: async (url: string) => {
    const named = url.split('/').pop()!.split(',');
    if (named.length < 30) throw new Error('HTTP 429');
    return { data: named.map((address) => ({ attributes: { address, volume_usd: { h24: '100' } } })) };
  } });
  assert.deepEqual([reading.silent, reading.pools.filter(({ dex }) => dex === 'byreal').length], [['byreal'], 30]);
  const before = (address: string): SolanaDirectoryPool => ({ address, dex: 'byreal', fee: 261, tokens: [SOL, USDC], symbols: ['SOL', 'USDC'], tvlUsd: 5_000, volumeUsd1d: 10 });
  const last = { at: NOW - DAY / 4, onSolana: program.map(({ address }) => before(address)), others: [] } as unknown as PoolDirectory;
  const stays = stayingOf(last, reading.silent, { byreal: NOW - DAY / 4 }, NOW, reading.seen).pools.map(({ address }) => address);
  assert.equal(stays.length, 1, 'nur der, zu dem nichts gesagt wurde, und keiner zweimal');
  assert.ok(!reading.pools.some(({ address }) => address === stays[0]));
  assert.deepEqual(stayingOf(last, reading.silent, { byreal: NOW - DAY }, NOW, reading.seen).pools, [], 'und nur einen Tag lang');
});

test("Solana: PancakeSwap's list comes a hundred at a time, and its pages end where little lies", async () => {
  const answer = JSON.parse(readFileSync(new URL('./fixtures/solana-pancake-antworten.json', import.meta.url), 'utf8')).list;
  const urls: string[] = [];
  const poor = { ...answer, data: [{ ...answer.data[2], id: OTHER, tvl: 50 }] };
  const pools = await raydiumPools(async (url) => (urls.push(url), urls.length === 1 ? answer : poor), 'pancake');
  assert.equal(pools.length, 4);
  // (it answers "Internal Server Error" to more than a hundred)
  assert.deepEqual(urls.map((url) => [new URL(url).searchParams.get('pageSize'), new URL(url).searchParams.get('page')]), [['100', '1'], ['100', '2']]);
  urls.length = 0;
  await raydiumPools(async (url) => (urls.push(url), { ...answer, pagination: { ...answer.pagination, totalPages: 1 } }), 'pancake');
  assert.equal(urls.length, 1);
});

test('Solana: Byreal and PancakeSwap stand in the directory; a pool of theirs is never called one without a range', async () => {
  const pair = { pairAddress: NOBODY, dexId: 'pancakeswap', baseToken: { address: SPYX, symbol: 'SPYx' }, quoteToken: { address: USDC, symbol: 'USDC' }, priceUsd: '690', liquidity: { usd: 8_000, base: 3, quote: 2_900 }, volume: { h24: 900 } };
  const { ask } = world({ pancake: [pancakeRow(TINY.pancake, 4_000, { mintAmountA: 20, mintAmountB: 2_000 })], pairs: { [SPYX]: [pair] } });
  const { pools, others, silent } = await ask({ [SPYX]: { at: NOW } });
  assert.deepEqual(pools.map(({ address, dex, tvlUsd }) => [address, dex, tvlUsd]), [[POOL, 'orca', 3_000], [TINY.pancake, 'pancake', 4_000]], 'bei Byreal liegen wirklich nur 200 $');
  assert.deepEqual([others, silent], [[], []]);
});

test('Solana: the pools of a silent DEX stay those of the last run, for a day', () => {
  const pool = (address: string, dex: SolanaDirectoryPool['dex']): SolanaDirectoryPool => ({ address, dex, fee: 2_500, tokens: [SOL, USDC], symbols: ['SOL', 'USDC'], tvlUsd: 5_000, volumeUsd1d: 10 });
  const other = (venue: string, chainId = 'solana'): OtherPool => ({ chainId, address: POOL, venue, tokens: [SOL, USDC], symbols: ['SOL', 'USDC'], tvlUsd: 5_000, volumeUsd1d: 10, reason: 'keine Range' });
  const last = { at: NOW - DAY / 4, onSolana: [pool(POOL, 'orca'), pool(OTHER, 'raydium'), pool(NOBODY, 'meteora')], others: [other('Raydium CPMM'), other('Meteora DLMM'), other('Pumpswap'), other('Uniswap V2', '1')] } as unknown as PoolDirectory;
  const readAt = { orca: NOW - DAY / 4, raydium: NOW - DAY / 4, meteora: NOW - DAY / 4 };
  const kept = (silent: readonly SolanaDirectoryPool['dex'][], more: object = {}) => {
    const { pools, others } = stayingOf(last, silent, { ...readAt, ...more }, NOW);
    return [pools.map(({ dex }) => dex), others.map(({ venue }) => venue)];
  };
  assert.deepEqual(kept([]), [[], []]);
  assert.deepEqual(kept(['raydium']), [['raydium'], ['Raydium CPMM']]);
  assert.deepEqual(kept(['raydium', 'meteora'], { raydium: NOW - DAY }), [['meteora'], ['Meteora DLMM']], 'seit einem Tag stumm');
  // (nothing was read at all: those of the DEXes the app does not read stay as well)
  assert.deepEqual(kept(SOLANA_DEXES), [['orca', 'raydium', 'meteora'], ['Raydium CPMM', 'Meteora DLMM', 'Pumpswap']]);
  assert.deepEqual(kept(SOLANA_DEXES, { orca: 0, raydium: 0, meteora: 0 }), [[], []]);
  assert.deepEqual(stayingOf(undefined, SOLANA_DEXES, readAt, NOW), { pools: [], others: [] }, 'der erste Lauf');
  assert.deepEqual(stayingOf(last, ['orca'], {}, NOW).pools, [], 'nie gelesen');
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
