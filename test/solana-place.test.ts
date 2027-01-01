// The pools of a token or a pair on Solana as the DEXes name them, and what lies at an address there (the
// search of the pool finder). Answers and accounts were captured on 31.12.2026 (test/fixtures/solana-place.json), those of
// Byreal and PancakeSwap a day later (solana-byreal-pancake.json, solana-pancake-antworten.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SolanaPositions, parseRaydiumPools } from '../src/app/solana-positions.ts';
import type { SolanaTokenInfo, SolanaTokens } from '../src/app/solana-wallet.ts';
import { NoConnectionError } from '../src/no-connection.ts';
import type { SolanaDirectoryPool } from '../src/pool-directory.ts';
import { decodeBase64, encodeBase64, publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import type { ClmmPool } from '../src/solana/clmm.ts';
import { clmmProgram, parseClmmPool } from '../src/solana/clmm-programs.ts';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import type { RawAccount, SolanaRpc } from '../src/solana/rpc.ts';
import { WHIRLPOOL_PROGRAM } from '../src/solana/whirlpool.ts';

type Accounts = { accounts: Record<string, { owner: string; lamports: number; data: string }> };
const read = <T>(name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as T;
const place = read<
  Accounts & {
    one: Record<'orca' | 'raydium' | 'meteora' | 'raydiumUnknown', any>;
    of: { orca: any; raydium: any; meteoraX: { data: any[] }; meteoraY: { data: any[] } };
    jupiter: { id: string; symbol: string; decimals: number; usdPrice: number }[];
  }
>('solana-place');
const accounts = { ...read<Accounts>('solana-depth').accounts, ...place.accounts };

const [SPYX, STONK, TQQQX] = ['XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx', 'XsjQP3iMAaQ3kQScQKthQpx9ALRbjKAjQtHg6TFomoc'];
const ORCA_POOL = place.one.orca.data.address as string;
const RAYDIUM_POOL = place.one.raydium.data[0].id as string;
const METEORA_POOL = place.one.meteora.address as string;
/** One of Orca's Splash pools, without a range. */
const TQQQX_POOL = place.of.orca.data[2].address as string;
const CPMM_POOL = '5rswd5tRfA1fq63q8kQphKvF6WKjCpJ4VjgL9cubojss';

const raw = (entry: { owner: string; lamports: number; data: string }): RawAccount => ({ owner: entry.owner, lamports: BigInt(entry.lamports), data: decodeBase64(entry.data), executable: false }) as unknown as RawAccount;

// Byreal's pool of SPYx against USDC as it stands on the chain; its vaults hold 30 SPYx and 20,000 USDC here
const spyx = read<Record<'spyxPool' | 'spyxConfig' | 'byrealPool', { address: string; owner: string; lamports: string; data: string }>>('solana-byreal-pancake');
const BYREAL_POOL = spyx.spyxPool.address;
/** PancakeSwap's answers as they came: its pool of SPYx against USDC holds 1,646 $. GeckoTerminal's of Byreal's. */
const answers = read<Record<'list' | 'mint' | 'one' | 'none', { data: { id: string }[] }> & { gecko: object }>('solana-pancake-antworten');
const PANCAKE_POOL = answers.one.data[0]!.id;
const vault = (mint: string, amount: bigint): string => {
  const data = new Uint8Array(165);
  data.set(publicKeyBytes(mint), 0);
  data.set(u64Bytes(amount), 64);
  data[108] = 1;
  return encodeBase64(data);
};
const HELD = { [SPYX]: 30, [USDC_MINT]: 20_000, [WSOL_MINT]: 100 } as Record<string, number>;
// (and its pool of SOL against USDC, which a search for SPYx must not bring)
const [byreal, foreign] = [spyx.spyxPool, spyx.byrealPool].map(({ address, data }) => parseClmmPool('byreal', address, decodeBase64(data))) as [ClmmPool, ClmmPool];
for (const [address, mint, decimals] of [byreal, foreign].flatMap((pool) => [[pool.vaultA, pool.mintA, pool.decimalsA!], [pool.vaultB, pool.mintB, pool.decimalsB!]] as const)) accounts[address] = { owner: TOKEN_PROGRAM, lamports: 2_039_280, data: vault(mint, BigInt(HELD[mint]! * 10 ** decimals)) };
for (const { address, owner, lamports, data } of [spyx.spyxPool, spyx.byrealPool]) accounts[address] = { owner, lamports: Number(lamports), data };

/** The DEXes as they answered; `undefined`: not known there (404). */
function dexes(url: string): unknown {
  const { pathname, searchParams, host } = new URL(url);
  const last = pathname.split('/').at(-1)!;
  if (host === 'api.orca.so') return last === ORCA_POOL ? place.one.orca : last === 'pools' ? place.of.orca : undefined;
  if (host === 'api-v3.raydium.io') return last === 'ids' ? (searchParams.get('ids') === RAYDIUM_POOL ? place.one.raydium : place.one.raydiumUnknown) : place.of.raydium;
  // (GeckoTerminal says what was traded in Byreal's pools)
  if (host === 'api.geckoterminal.com') return pathname.includes('/pools/multi/') ? answers.gecko : undefined;
  if (host === 'sol-explorer.pancakeswap.com') return last === 'ids' ? (searchParams.get('ids') === PANCAKE_POOL ? answers.one : answers.none) : answers.mint;
  if (host !== 'dlmm.datapi.meteora.ag') return undefined;
  if (last !== 'pools') return last === METEORA_POOL ? place.one.meteora : undefined;
  const wanted = searchParams.get('filter_by')!.split(' && ').map((part) => part.split('=') as ['token_x' | 'token_y', string]);
  const all = [...place.of.meteoraX.data, ...place.of.meteoraY.data];
  return { data: all.filter((entry) => wanted.every(([side, mint]) => entry[side].address === mint)) };
}

function world(options: { api?: (url: string) => unknown; silent?: string[]; more?: Record<string, RawAccount>; prices?: Record<string, number>; unchecked?: string[]; chainSilent?: boolean; listed?: SolanaDirectoryPool[] } = {}) {
  const urls: string[] = [];
  const asked: string[] = [];
  const known = (mint: string): SolanaTokenInfo | undefined => {
    const token = place.jupiter.find(({ id }) => id === mint);
    return token && ({ mint, symbol: token.symbol, name: token.symbol, decimals: token.decimals, usdPrice: options.prices?.[mint] ?? token.usdPrice, verified: !options.unchecked?.includes(mint) } as SolanaTokenInfo);
  };
  const tokens = {
    info: async (mints: string[]) => new Map(mints.flatMap((mint) => (known(mint) ? [[mint, known(mint)!] as const] : []))),
    known,
    unchecked: (mint: string) => (known(mint) ? !known(mint)!.verified : undefined),
  } as unknown as SolanaTokens;
  const rpc = {
    accounts: async (addresses: string[]) => {
      if (options.chainSilent) throw new NoConnectionError('HTTP 503');
      return addresses.map((address) => options.more?.[address] ?? (accounts[address] && raw(accounts[address]!)));
    },
    // ("byreal" among the silent: no node tells all accounts of its program, as in a browser)
    programAccounts: async (program: string) => {
      asked.push(program);
      if (options.chainSilent || options.silent?.includes('byreal')) throw new NoConnectionError('access forbidden');
      return program === clmmProgram('byreal') ? [spyx.byrealPool, spyx.spyxPool].map(({ address, data }) => ({ address, data: decodeBase64(data) })) : [];
    },
  } as unknown as SolanaRpc;
  const kept = new Map<string, string>();
  const positions = new SolanaPositions({
    storage: { get: (key) => kept.get(key), set: (key, value) => void kept.set(key, value), remove: (key) => void kept.delete(key) },
    requester: async ({ url }) => {
      urls.push(url);
      if (options.silent?.some((host) => url.includes(host))) return { status: 503, body: '' };
      const body = options.api ? options.api(url) : dexes(url);
      return body === undefined ? { status: 404, body: '' } : { status: 200, body: JSON.stringify(body) };
    },
    log: () => undefined,
    changed: () => undefined,
    rpc,
    tokens,
    ...(options.listed ? { listed: (dex) => options.listed!.filter((pool) => pool.dex === dex) } : {}),
  });
  return { positions, urls, asked };
}

const near = (value: number, wanted: number, part = 0.02) => assert.ok(Math.abs(value / wanted - 1) < part, `${value} statt ${wanted}`);

test('the pools of a token on Solana: those of all the DEXes, each worth what lies in it', async () => {
  const { positions, urls } = world();
  const { pools, silent } = await positions.poolsFor(SPYX);
  assert.deepEqual(silent, []);
  assert.deepEqual(new Set(pools.map(({ dex }) => dex)), new Set(['orca', 'raydium', 'meteora', 'byreal', 'pancake']));
  // (what lies in Byreal's pool and its price says the chain, what was traded there GeckoTerminal)
  near(pools.find(({ dex }) => dex === 'byreal')!.tvlUsd, 20_000 + 30 * 729 * 1.0098);
  assert.deepEqual(pools.filter(({ dex }) => dex === 'byreal').map(({ address }) => address), [BYREAL_POOL], 'nur die des Tokens');
  assert.deepEqual(pools.map(({ tvlUsd }) => tvlUsd), pools.map(({ tvlUsd }) => tvlUsd).sort((a, b) => b - a), 'die größten zuerst');
  assert.ok(pools.every(({ tvlUsd }) => tvlUsd >= 1_000));
  // Meteora puts the token in either place: both are asked for
  assert.equal(urls.filter((url) => url.includes('meteora')).length, 2);
  assert.ok(pools.some(({ dex, mintB }) => dex === 'meteora' && mintB === SPYX) && pools.some(({ dex, mintA }) => dex === 'meteora' && mintA === SPYX));
  // Meteora names what lies there with the factor of a scaled token in it: not counted twice (its own count: 60,634 $)
  // (that of SPYx is 1.0098)
  near(pools.find(({ address }) => address === METEORA_POOL)!.tvlUsd, 60_634, 0.005);
  // the pool without a range is not offered, but the search by address counts it: Orca has TQQQx at half its worth
  // (53,661 $), DexScreener named 72,293 $ at the same moment
  assert.ok(!pools.some(({ address }) => address === TQQQX_POOL));
  near((await positions.placeAt(SPYX)).pools.find(({ pool }) => pool.address === TQQQX_POOL)!.pool.tvlUsd, 72_293);
  // the APR is of the money that is there: at half the price of SPYx the same fees are more of it
  const cheap = (await world({ prices: { [SPYX]: 364.48 } }).positions.poolsFor(SPYX)).pools.find(({ address }) => address === METEORA_POOL)!;
  const full = pools.find(({ address }) => address === METEORA_POOL)!;
  assert.ok(cheap.tvlUsd < full.tvlUsd * 0.7);
  near(cheap.apr! * cheap.tvlUsd, full.apr! * full.tvlUsd, 1e-9);
});

test('a token nobody vouches for counts at most as much as lies against it', async () => {
  // (somebody names any price for his own coin: 6 million STONK at a dollar each)
  const { pools } = await world({ unchecked: [STONK], prices: { [STONK]: 1 } }).positions.poolsFor(SPYX);
  const pool = pools.find(({ address }) => address.startsWith('7a8xxA'))!;
  near(pool.tvlUsd, 2 * 833.24 * 729 * 1.0098);
  // vouched for, its price is what it is
  near((await world({ prices: { [STONK]: 1 } }).positions.poolsFor(SPYX)).pools.find(({ address }) => address.startsWith('7a8xxA'))!.tvlUsd, 833.24 * 729 * 1.0098 + 6_150_091);
});

test('the pools of a token: DEXes that are silent are named, and an error is one only where all are', async () => {
  const [orca, raydium, meteora, byreals, pancake] = ['api.orca.so', 'api-v3.raydium.io', 'dlmm.datapi.meteora.ag', 'byreal', 'sol-explorer.pancakeswap.com'];
  const of = (...silent: string[]) => world({ silent }).positions.poolsFor(SPYX);
  assert.deepEqual((await of(orca)).silent, ['orca']);
  assert.deepEqual((await of(raydium, meteora)).silent, ['raydium', 'meteora']);
  assert.deepEqual((await of(byreals, pancake)).silent, ['byreal', 'pancake']);
  assert.ok((await of(raydium, meteora, byreals, pancake)).pools.every(({ dex }) => dex === 'orca'));
  await assert.rejects(of(orca, raydium, meteora, byreals, pancake), /Orca, Raydium, Meteora, Byreal und PancakeSwap antworten gerade nicht/);
  // an answer without a list is none
  const odd = world({ api: (url) => (url.includes(meteora) ? { message: 'busy' } : dexes(url)) });
  assert.deepEqual((await odd.positions.poolsFor(SPYX)).silent, ['meteora']);
  // without prices the DEXes' own count stays
  const { pools } = await world({ chainSilent: true }).positions.poolsFor(SPYX);
  assert.equal(pools.find(({ address }) => address === METEORA_POOL)!.tvlUsd, place.of.meteoraX.data[0].tvl);
});

test("Meteora's pools of a pair come from its own list, the finder's one first, asked for by its address where it is not among them", async () => {
  const { positions, urls } = world();
  const pools = await positions.poolsForPair(WSOL_MINT, SPYX, 'meteora', { feeRate: 2_000, binStep: 20, tvlUsd: 60_000 });
  assert.deepEqual(pools.map(({ address, wanted }) => [address, wanted]), [[METEORA_POOL, true], [place.of.meteoraX.data[3].address, undefined]]);
  assert.equal(pools[0]!.feesUsd1d, place.of.meteoraX.data[0].fees['24h'], 'was die Positionen bekamen');
  assert.ok(!urls.some((url) => url.includes('jup.ag')), 'niemand wird nach Routen gefragt');
  // not among the pair's largest
  const without = world({ api: (url) => (url.includes('filter_by') ? { data: [] } : dexes(url)) });
  const [named] = await without.positions.poolsForPair(WSOL_MINT, SPYX, 'meteora', { address: METEORA_POOL, binStep: 20 });
  assert.deepEqual([named!.address, named!.wanted, named!.feesUsd1d], [METEORA_POOL, true, place.one.meteora.fees['24h']]);
  const orca = world({ api: (url) => (url.includes('tokensBothOf') ? { data: [] } : dexes(url)) });
  assert.deepEqual((await orca.positions.poolsForPair(SPYX, USDC_MINT, 'orca', { address: ORCA_POOL })).map(({ address, wanted }) => [address, wanted]), [[ORCA_POOL, true]]);
  // neither list nor address: the chain knows it all the same
  const chain = world({ api: (url) => (url.includes('filter_by') ? { data: [] } : undefined) });
  assert.equal((await chain.positions.poolsForPair(WSOL_MINT, SPYX, 'meteora', { address: METEORA_POOL, binStep: 20 }))[0]!.address, METEORA_POOL);
});

test('what lies at an address: a pool of each DEX, with its numbers', async () => {
  const { positions } = world();
  const orca = await positions.placeAt(ORCA_POOL);
  assert.deepEqual([orca.kind, orca.dex, orca.silent, orca.pools.length], ['pool', 'orca', [], 1]);
  const [{ pool, refused }] = orca.pools as [(typeof orca.pools)[0]];
  assert.equal(refused, undefined);
  assert.deepEqual([pool.address, pool.dex, pool.fee, pool.symbols, pool.tokens], [ORCA_POOL, 'orca', place.one.orca.data.feeRate, ['SPYx', 'USDC'], [SPYX, USDC_MINT]]);
  near(pool.tvlUsd, 246_282);
  near(pool.volumeUsd1d, 24_253);

  const raydium = (await positions.placeAt(RAYDIUM_POOL)).pools[0]!.pool;
  assert.deepEqual([raydium.dex, raydium.fee, raydium.symbols], ['raydium', 400, ['SOL', 'USDC']]);
  assert.ok(raydium.tvlUsd > 1e6 && raydium.volumeUsd1d > 1e6);

  const meteora = (await positions.placeAt(METEORA_POOL)).pools[0]!.pool;
  assert.deepEqual([meteora.dex, meteora.fee, meteora.binStep, meteora.symbols], ['meteora', 2_000, 20, ['SPYx', 'SOL']]);
  assert.equal(meteora.feesUsd1d, place.one.meteora.fees['24h']);
});

test('what lies at an address: a token with its pools, an NFT, something of a DEX, another program, nothing', async () => {
  const token = await world().positions.placeAt(SPYX);
  assert.equal(token.kind, 'token');
  assert.ok(new Set(token.pools.map(({ pool }) => pool.dex)).size === 5);
  assert.deepEqual(token.pools.filter(({ refused }) => refused).map(({ pool, refused }) => [pool.address, refused]), [[TQQQX_POOL, 'keine Range']]);

  const usdc = raw(accounts[USDC_MINT]!);
  const nft = Uint8Array.from(usdc.data);
  new DataView(nft.buffer).setBigUint64(36, 1n, true);
  nft[44] = 0;
  const [NFT, POSITION, WALLET] = ['4AFAkCSkSNmra64irggEFd8ZtF4WCtFe51qVaFFNBL2D', 'B7PifWoGLaLC74EyFbzznvCcjgAQZQTYhUqefbsk4bRs', '7eMnzvi48Nbz2yRaQrCWqfQ7awPNPfV3AboaejktyGMD'];
  const { positions, urls } = world({
    more: { [NFT]: { ...usdc, data: nft }, [POSITION]: { ...usdc, owner: WHIRLPOOL_PROGRAM, data: new Uint8Array(216) }, [WALLET]: { ...usdc, owner: '11111111111111111111111111111111', data: new Uint8Array(0) } },
  });
  assert.deepEqual(await positions.placeAt(NFT), { kind: 'account', pools: [], silent: [] });
  assert.deepEqual(await positions.placeAt(POSITION), { kind: 'account', dex: 'orca', pools: [], silent: [] });
  // a pool of each of the two DEXes the app came to know last, with what its own DEX says of it
  const { kind, dex, pools } = await world().positions.placeAt(BYREAL_POOL);
  assert.deepEqual([kind, dex, pools.map(({ pool, refused }) => [pool.address, pool.fee, pool.volumeUsd1d, refused])], ['pool', 'byreal', [[BYREAL_POOL, 80, 361_089.478028889, undefined]]]);
  near(pools[0]!.pool.tvlUsd, 20_000 + 30 * 729 * 1.0098);
  // two pieces that cannot be divided are a token
  const pieces = Uint8Array.from(nft);
  new DataView(pieces.buffer).setBigUint64(36, 2n, true);
  assert.equal((await world({ more: { [NFT]: { ...usdc, data: pieces } }, api: () => ({ data: [] }) }).positions.placeAt(NFT)).kind, 'token');
  assert.equal((await positions.placeAt(CPMM_POOL)).kind, 'other');
  assert.equal((await positions.placeAt(WALLET)).kind, 'other');
  // an account that holds a token is none (the reserve of a Meteora pool, 165 bytes or marked as such by Token-2022)
  assert.equal((await positions.placeAt('5XoJsr7bMCboe2gw1h57AGGn8A5K84RR8xhJw8dkeYXR')).kind, 'other');
  assert.equal((await positions.placeAt('A5QSRFrHbedEoRFQnD4LqBUsucfh8r7QCT7wLff84oh5')).kind, 'other');
  assert.equal((await positions.placeAt('9SMp4yLKGtW9TnLimfVPkDARsyNSfJw43WMke4r7KoZj')).kind, 'nothing');
  assert.deepEqual(urls, [], 'dafür wird kein Dienst gefragt');
  await assert.rejects(world({ chainSilent: true }).positions.placeAt(SPYX), NoConnectionError);
});

test('a pool whose DEX is silent is not said to be empty, one its DEX does not name yet is read from the chain', async () => {
  const silent = await world({ silent: ['dlmm.datapi.meteora.ag'] }).positions.placeAt(METEORA_POOL);
  assert.deepEqual(silent, { kind: 'pool', dex: 'meteora', pools: [], silent: ['meteora'] });
  const { pools } = await world({ api: () => undefined }).positions.placeAt(METEORA_POOL);
  const { pool, refused } = pools[0]!;
  assert.deepEqual([pool.fee, pool.binStep, pool.symbols, pool.volumeUsd1d, refused], [2_000, 20, ['SPYx', 'SOL'], 0, undefined]);
  // (its accounts are of 19.12.2026: 28.4 SPYx and 670.6 SOL)
  near(pool.tvlUsd, 28.4 * 1.0098 * 729 + 670.6 * 61.27);
  // an answer about another pool is none
  const other = await world({ api: (url) => (url.endsWith(METEORA_POOL) ? place.of.meteoraX.data[1] : dexes(url)) }).positions.placeAt(METEORA_POOL);
  assert.deepEqual(other.pools.map((found) => [found.pool.address, found.pool.symbols]), [[METEORA_POOL, ['SPYx', 'SOL']]]);
});

test('what the app puts no money into on Solana, with the reason', async () => {
  const change = (more: object, dex: 'orca' | 'meteora' = 'orca') =>
    world({ api: (url) => (url.endsWith(ORCA_POOL) ? { data: { ...place.one.orca.data, ...more } } : url.endsWith(METEORA_POOL) ? { ...place.one.meteora, ...more } : dexes(url)) }).positions.placeAt(dex === 'orca' ? ORCA_POOL : METEORA_POOL);
  assert.equal((await change({ feeRate: 30_000 })).pools[0]!.refused, undefined);
  assert.equal((await change({ feeRate: 30_001 })).pools[0]!.refused, 'Gebühr zu hoch');
  assert.equal((await change({ poolType: 'splashpool' })).pools[0]!.refused, 'keine Range');
  // a token that keeps a part of every transfer: up to 3 % at Orca and Raydium, none at Meteora
  const keeps = (bps: number): RawAccount => {
    const data = new Uint8Array(166 + 4 + 108);
    data.set(raw(accounts[USDC_MINT]!).data.slice(0, 82));
    data[165] = 1;
    const view = new DataView(data.buffer);
    view.setUint16(166, 1, true);
    view.setUint16(168, 108, true);
    view.setUint16(170 + 88, bps, true);
    view.setUint16(170 + 106, bps, true);
    return { ...raw(accounts[USDC_MINT]!), owner: TOKEN_2022_PROGRAM, data };
  };
  const taking = async (bps: number, pool: string) => (await world({ more: { [USDC_MINT]: keeps(bps), [WSOL_MINT]: keeps(bps) } }).positions.placeAt(pool)).pools[0]!;
  const some = await taking(50, ORCA_POOL);
  assert.deepEqual([some.refused, some.pool.transferBps], [undefined, [0, 50]]);
  assert.equal((await taking(301, ORCA_POOL)).refused, 'Token mit Abzug');
  assert.equal((await taking(50, METEORA_POOL)).refused, 'Token mit Abzug');
  assert.equal(raw(accounts[USDC_MINT]!).owner, TOKEN_PROGRAM);
});

test('a token the chain has no account for takes its own pools from the list, not the others', async () => {
  const { positions } = world({ more: { [TQQQX]: { ...raw(accounts[USDC_MINT]!), data: new Uint8Array(0) } } });
  const { pools } = await positions.placeAt(SPYX);
  assert.ok(pools.length > 5 && !pools.some(({ pool }) => pool.tokens.includes(TQQQX)));
  // the button "Pools auf Solana" goes by the DEX's own count there
  const gone = world({ more: { [WSOL_MINT]: { ...raw(accounts[USDC_MINT]!), data: new Uint8Array(0) } } });
  assert.equal((await gone.positions.poolsFor(SPYX)).pools.find(({ address }) => address === METEORA_POOL)!.tvlUsd, place.of.meteoraX.data[0].tvl);
});

test("Byreal: its pools come from the chain, asked once in a while; what was traded says the directory, else GeckoTerminal", async () => {
  const { positions, asked, urls } = world();
  const [pool] = await positions.poolsForPair(SPYX, USDC_MINT, 'byreal');
  assert.deepEqual([pool!.address, pool!.symbolA, pool!.symbolB, pool!.feeRate, Math.round(pool!.volumeUsd1d!)], [BYREAL_POOL, 'SPYx', 'USDC', 80, 361_089]);
  // (its fee is 0.008 %, its liquidity gets 80 % of it)
  near(pool!.feesUsd1d!, 361_089 * 0.00008 * 0.8, 1e-5);
  near(pool!.apr!, (pool!.feesUsd1d! / pool!.tvlUsd) * 36_500, 1e-9);
  await positions.poolsFor(SPYX);
  assert.deepEqual(asked, [clmmProgram('byreal')], 'nicht für jede Suche neu');
  assert.ok(!urls.some((url) => url.includes('byreal')), 'der Server von Byreal wird nicht gefragt');
  const listed: SolanaDirectoryPool[] = [{ address: BYREAL_POOL, dex: 'byreal', fee: 80, tokens: [SPYX, USDC_MINT], symbols: ['SPYx', 'USDC'], tvlUsd: 1, volumeUsd1d: 200_000, weekUsd: 190_000 }];
  const known = world({ listed });
  const [same] = await known.positions.poolsForPair(SPYX, USDC_MINT, 'byreal');
  assert.deepEqual([same!.volumeUsd1d, same!.weekUsd, known.urls.some((url) => url.includes('/multi/'))], [200_000, 190_000, false]);
  // in a browser no node tells the accounts of a program: the directory's pools are read then
  const web = world({ silent: ['byreal'], listed });
  assert.deepEqual((await web.positions.poolsFor(SPYX)).silent, []);
  assert.deepEqual((await web.positions.poolsForPair(SPYX, USDC_MINT, 'byreal')).map(({ address }) => address), [BYREAL_POOL]);
  // nobody says what was traded: no APR rather than one of 0
  const [quiet] = await world({ silent: ['geckoterminal.com'] }).positions.poolsForPair(SPYX, USDC_MINT, 'byreal');
  assert.deepEqual([quiet!.volumeUsd1d, quiet!.apr], [undefined, undefined]);
  // (a failure is not kept)
  let down = true;
  const again = world({ silent: ['byreal'] });
  await assert.rejects(again.positions.poolsForPair(SPYX, USDC_MINT, 'byreal'), /Byreal antwortet gerade nicht/);
  Object.assign((again.positions as unknown as { hooks: { rpc: object } }).hooks.rpc, { programAccounts: async () => (down = false, [{ address: BYREAL_POOL, data: decodeBase64(spyx.spyxPool.data) }]) });
  assert.equal((await again.positions.poolsForPair(SPYX, USDC_MINT, 'byreal')).length, 1);
  assert.equal(down, false);
});

test('a fee of Byreal that moves with the market counts as it was in the mean: what stays fixed of it says nothing', async () => {
  const hour = 3_600;
  const now = Math.floor(Date.now() / 1000 / hour) * hour;
  const ohlcv_list = Array.from({ length: 200 }, (_, i) => [now - i * hour, 100, 101, 99, 100 + (i % 2), 50_000]);
  const api = (url: string) => (url.includes('/ohlcv/') ? { data: { attributes: { ohlcv_list } } } : undefined);
  const apr = async (address: string) => (await world({ api }).positions.rangesOf('byreal', address, 1_000))?.rows.map((row) => row.apr)[0];
  assert.ok((await apr(BYREAL_POOL))! > 0);
  // SOL/USDC: 0.0001 % stay, traders paid 0.026 % in the mean
  assert.ok((await apr(foreign.address))! > 0);
  assert.equal(foreign.feeRate, 261);
});

test('a pool the finder names by its address is that one, whatever its fee has become since', async () => {
  const { positions } = world();
  (positions as unknown as { priceDoubt: unknown }).priceDoubt = async () => undefined;
  assert.equal(await positions.findPool('byreal', SPYX, USDC_MINT, { address: BYREAL_POOL, feeRate: 79 }), BYREAL_POOL);
  await assert.rejects(positions.findPool('byreal', SPYX, USDC_MINT, { feeRate: 79 }), /Kein Pool dieser Gebühr bei Byreal/);
});

test("PancakeSwap's pools: its own form, so many of A for one of B, and coins their makers named after a dollar", async () => {
  const pools = parseRaydiumPools(answers.list);
  assert.deepEqual(pools.map(({ dex, symbolA, symbolB, feeRate }) => [dex, symbolA, symbolB, feeRate]), [['pancake', 'YLDSC', 'USDT', 100], ['pancake', 'USDC', 'USDT', 100], ['pancake', 'SOL', 'USDC', 100]]);
  const sol = pools[2]!;
  assert.ok(sol.rate! > 50 && sol.rate! < 70, `SOL kostet ${sol.rate} USDC`);
  near(sol.held![0] * sol.rate! + sol.held![1], sol.tvlUsd, 0.001);
  near(sol.feesUsd1d!, sol.volumeUsd1d! * 0.0001 * 0.84, 1e-9);
  // 6 million of a coin of somebody's own against 3 cents are worth 6 cents
  const fake = pools[0]!;
  assert.ok(fake.tvlUsd > 5_000_000 && fake.held![1] < 1);
  const { positions } = world({ api: (url) => (url.includes('pancakeswap.com') ? answers.list : { data: [] }), prices: {} });
  const { pools: shown } = await positions.poolsFor(USDC_MINT);
  assert.ok(!shown.some(({ address }) => address === fake.address));
  assert.deepEqual((await world().positions.placeAt(PANCAKE_POOL)).kind, 'nothing', 'das Konto gibt es in dieser Chain nicht');
});

test('PancakeSwap lets no other website ask its server: the web app reads the pools of the directory on the chain', async () => {
  const real = read<Record<'pancakePool' | 'pancakeConfig', { address: string; owner: string; lamports: string; data: string }>>('solana-byreal-pancake');
  const pool = parseClmmPool('pancake', real.pancakePool.address, decodeBase64(real.pancakePool.data));
  const account = ({ owner, lamports, data }: { owner: string; lamports: string; data: string }) => raw({ owner, lamports: Number(lamports), data });
  const holds = (mint: string, amount: bigint) => raw({ owner: TOKEN_PROGRAM, lamports: 2_039_280, data: vault(mint, amount) });
  const more = { [pool.address]: account(real.pancakePool), [pool.config]: account(real.pancakeConfig), [pool.vaultA]: holds(pool.mintA, 100n * 10n ** 9n), [pool.vaultB]: holds(pool.mintB, 20_000n * 10n ** 6n) };
  const listed: SolanaDirectoryPool[] = [{ address: pool.address, dex: 'pancake', fee: 100, tokens: [WSOL_MINT, USDC_MINT], symbols: ['SOL', 'USDC'], tvlUsd: 1, volumeUsd1d: 3_855_203 }];
  const web = world({ silent: ['pancakeswap.com'], listed, more });
  const [found, ...others] = await web.positions.poolsForPair(WSOL_MINT, USDC_MINT, 'pancake');
  assert.equal(others.length, 0);
  assert.deepEqual([found!.address, found!.dex, found!.symbolA, found!.symbolB, found!.feeRate, found!.volumeUsd1d, found!.held], [pool.address, 'pancake', 'SOL', 'USDC', 100, 3_855_203, [100, 20_000]]);
  // (its liquidity gets 84 % of the fees)
  near(found!.feesUsd1d!, 3_855_203 * 0.0001 * 0.84, 1e-6);
  assert.ok(found!.tvlUsd > 25_000 && found!.apr! > 0);
  // none of SPYx among them: that is an answer. Without a directory there is none
  const spyxThere = await web.positions.poolsFor(SPYX);
  assert.deepEqual([spyxThere.silent, spyxThere.pools.filter(({ dex }) => dex === 'pancake')], [[], []]);
  assert.deepEqual((await world({ silent: ['pancakeswap.com'] }).positions.poolsFor(SPYX)).silent, ['pancake']);
  // at its address
  const { positions } = world({ silent: ['pancakeswap.com'], more });
  const there = await positions.placeAt(pool.address);
  assert.deepEqual([there.kind, (there as { pools: { pool: { address: string } }[] }).pools.map((entry) => entry.pool.address)], ['pool', [pool.address]]);
});
