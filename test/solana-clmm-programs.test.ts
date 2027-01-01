import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isSolanaDex, SOLANA_DEX_IDS, SOLANA_DEX_NAMES, solanaDex, solanaDexNames } from '../src/pools.ts';
import { dexLogoUrl } from '../src/app/logos.ts';
import { SOLANA_DEXES, accountsText, poolUrl } from '../src/app/solana-positions-ui.ts';
import { programName } from '../src/app/solana-dapp-wallet.ts';
import { decodeBase64, encodeBase58 } from '../src/solana/base.ts';
import type { ClmmDex } from '../src/solana/clmm.ts';
import { CLMM_DEXES, clmmDexOf, clmmPositionAddress, clmmProgram, growthOfArray, parseClmmPool, positionCandidates, rangeAccounts, tickArrayOf } from '../src/solana/clmm-programs.ts';
import { parseRaydiumFeeRate, raydiumTickArrayAddress } from '../src/solana/raydium-clmm.ts';
import { orcaTickArrayAddress } from '../src/solana/whirlpool.ts';

type Fixture = { address: string; owner: string; lamports: string; data: string };
const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const real = read('solana-byreal-pancake') as Record<'byrealPool' | 'byrealConfig' | 'byrealArray' | 'spyxPool' | 'spyxConfig' | 'pancakePool' | 'pancakeConfig', Fixture>;
const data = (account: Fixture) => decodeBase64(account.data);
const raydium = { pool: read('solana-raydium-pool') as Fixture, position: read('solana-raydium-position') as Fixture };
const orca = { pool: read('solana-orca-pool') as Fixture, position: read('solana-orca-position') as Fixture };
const pools: Record<ClmmDex, Fixture> = { orca: orca.pool, raydium: raydium.pool, byreal: real.byrealPool, pancake: real.pancakePool };
/** The NFT of a position stands at byte 9 (Raydium) or 40 (Orca) of its account. */
const nftOf = (position: Fixture, at: number) => encodeBase58(data(position).subarray(at, at + 32));
const poolOf = (dex: ClmmDex) => parseClmmPool(dex, pools[dex].address, data(pools[dex]));

test('Solana: each DEX by its program, its pools read from real accounts', () => {
  for (const dex of CLMM_DEXES) {
    assert.equal(pools[dex].owner, clmmProgram(dex));
    assert.equal(clmmDexOf(clmmProgram(dex)), dex);
    const pool = poolOf(dex);
    assert.equal(pool.dex, dex);
    assert.ok(pool.liquidity > 0n && pool.sqrtPrice > 0n && pool.tickSpacing > 0);
  }
  assert.equal(clmmDexOf('11111111111111111111111111111111'), undefined);
  assert.equal(new Set(CLMM_DEXES.map(clmmProgram)).size, CLMM_DEXES.length);
  // SOL/USDC on Byreal and PancakeSwap: the fee stands in the pool's config
  assert.deepEqual([real.byrealConfig, real.pancakeConfig].map((config) => parseRaydiumFeeRate(data(config)) > 0), [true, true]);
  // (a pool of Byreal's may have a fee of its own instead: SPYx/USDC takes 0.008 %, its config says 0.2 %)
  const spyx = parseClmmPool('byreal', real.spyxPool.address, data(real.spyxPool));
  assert.deepEqual([spyx.config, spyx.feeRate, parseRaydiumFeeRate(data(real.spyxConfig))], [real.spyxConfig.address, 80, 2_000]);
  assert.deepEqual([poolOf('pancake').feeRate, poolOf('raydium').feeRate], [undefined, undefined]);
  // (that of SOL/USDC moves with the market: it counts as it was in the mean, 0.026 %; no other DEX has such a thing)
  assert.deepEqual([poolOf('byreal'), spyx, poolOf('pancake'), poolOf('raydium')].map(({ feeRate, movingFee }) => [feeRate, movingFee]), [[261, true], [80, undefined], [undefined, undefined], [undefined, undefined]]);
  assert.deepEqual([poolOf('byreal').config, poolOf('pancake').config], [real.byrealConfig.address, real.pancakeConfig.address]);
});

test('Solana: whose position an NFT stands for says the program that owns the account', () => {
  const mint = nftOf(raydium.position, 9);
  const other = nftOf(orca.position, 40);
  const { addresses, read: found } = positionCandidates([other, mint]);
  assert.equal(addresses.length, 2 * CLMM_DEXES.length);
  assert.equal(new Set(addresses).size, addresses.length, 'jeder DEX eine eigene Adresse');
  assert.equal(addresses[CLMM_DEXES.length + CLMM_DEXES.indexOf('raydium')], raydium.position.address);
  // the same account under each program of Raydium's kind
  for (const dex of ['raydium', 'byreal', 'pancake'] as const) {
    const accounts = addresses.map((address) => (address === clmmPositionAddress(dex, mint) ? { owner: clmmProgram(dex), data: data(raydium.position) } : undefined));
    assert.equal(found(accounts, 0), undefined);
    assert.deepEqual([found(accounts, 1)?.dex, found(accounts, 1)?.mint, found(accounts, 1)?.address], [dex, mint, clmmPositionAddress(dex, mint)]);
  }
  // an account of somebody else at that address is no position
  assert.equal(found(addresses.map(() => ({ owner: '11111111111111111111111111111111', data: data(raydium.position) })), 1), undefined);
  const orcas = addresses.map((address) => (address === orca.position.address ? { owner: clmmProgram('orca'), data: data(orca.position) } : undefined));
  assert.equal(found(orcas, 0)?.dex, 'orca');
});

test('Solana: the rent of a range counts the accounts each program makes', () => {
  const sizes = (dex: ClmmDex, arrays: 1 | 2) => {
    const pool = poolOf(dex);
    const per = dex === 'orca' ? 88 : 60;
    const start = Math.floor(pool.tickCurrent / (per * pool.tickSpacing)) * per * pool.tickSpacing;
    const upper = start + (arrays === 1 ? 3 : per + 3) * pool.tickSpacing;
    const needed = rangeAccounts(pool, start, upper);
    assert.equal(tickArrayOf(pool, start + per * pool.tickSpacing - 1), dex === 'orca' ? orcaTickArrayAddress(pool.address, start) : raydiumTickArrayAddress(dex, pool.address, start), 'so viele Ticks hat ein Array');
    assert.deepEqual(needed.slice(0, arrays).map(({ address }) => address), [...new Set([tickArrayOf(pool, start), tickArrayOf(pool, upper)])]);
    return needed.map(({ bytes }) => bytes);
  };
  assert.deepEqual([sizes('orca', 1), sizes('orca', 2)], [[9_988], [9_988, 9_988]]);
  assert.deepEqual([sizes('raydium', 1), sizes('raydium', 2)], [[10_240], [10_240, 10_240]]);
  // (an array of Byreal's has room for the ticks in use only)
  assert.deepEqual([sizes('byreal', 1), sizes('byreal', 2)], [[216 + 2 * 168], [216 + 168, 216 + 168]]);
  // (and PancakeSwap keeps an account of every range)
  assert.deepEqual([sizes('pancake', 1), sizes('pancake', 2)], [[10_240, 225], [10_240, 10_240, 225]]);
});

test("Solana: one of Byreal's arrays grows for the ticks nobody has used yet, no other does", () => {
  const array = data(real.byrealArray);
  const view = new DataView(array.buffer, array.byteOffset);
  const first = view.getInt32(40, true);
  const { tickSpacing } = poolOf('byreal');
  const used = Array.from({ length: 60 }, (_, place) => place).filter((place) => array[48 + place] !== 0);
  assert.equal(array.length, 216 + used.length * 168, 'das echte Konto hat Platz für seine Ticks und nicht mehr');
  assert.equal(used.length, 1);
  const tick = (place: number) => first + place * tickSpacing;
  const free = [0, 1, 2].map((more) => (used[0]! + 1 + more) % 60);
  assert.equal(growthOfArray(array, [tick(used[0]!)], tickSpacing), 0);
  assert.equal(growthOfArray(array, [tick(used[0]!), tick(free[0]!)], tickSpacing), 168);
  assert.equal(growthOfArray(array, free.slice(0, 2).map(tick), tickSpacing), 336);
  assert.equal(growthOfArray(array, [first - tickSpacing, first + 60 * tickSpacing], tickSpacing), 0, 'Ticks eines anderen Arrays');
  assert.equal(growthOfArray(data(real.byrealPool), [0], 1), 0, 'kein Array, das wächst');
});

test('Solana: every DEX has its name, logo, page and card', () => {
  assert.equal(solanaDexNames('oder'), 'Orca, Raydium, Meteora, Byreal oder PancakeSwap');
  assert.equal(solanaDexNames('und', ['orca', 'byreal']), 'Orca und Byreal');
  assert.equal(solanaDexNames('und', ['pancake']), 'PancakeSwap');
  assert.deepEqual([isSolanaDex('byreal'), isSolanaDex('pancake-v3'), isSolanaDex(undefined)], [true, false, false]);
  const pool = pools.byreal.address;
  for (const dex of SOLANA_DEX_IDS) {
    assert.match(dexLogoUrl(SOLANA_DEX_NAMES[dex]) ?? '', /^(data:|logo)/, dex);
    // (Byreal's address for a single pool is not known: its front page)
    assert.match(poolUrl({ dex, pool }), dex === 'byreal' ? /^https:\/\/www\.byreal\.io$/ : new RegExp(`^https://.*${pool}$`));
    assert.ok(SOLANA_DEXES[dex].text.includes(SOLANA_DEX_NAMES[dex]));
  }
  for (const dex of CLMM_DEXES) assert.ok(programName(clmmProgram(dex)).startsWith(SOLANA_DEX_NAMES[dex]), dex);
  assert.deepEqual((['orca', 'meteora', 'pancake'] as const).flatMap((dex) => [accountsText(dex, 1), accountsText(dex, 2)]), ['1 Tick-Array', '2 Tick-Arrays', '1 Bin-Array', '2 Bin-Arrays', '1 Konto', '2 Konten']);
  assert.equal(new Set(SOLANA_DEX_IDS.map((dex) => poolUrl({ dex, pool }))).size, SOLANA_DEX_IDS.length);
  const entry = (project: string) => solanaDex({ chain: 'Solana', project });
  assert.deepEqual([entry('byreal'), entry('pancakeswap-solana'), entry('pancakeswap-amm-v3')], ['byreal', 'pancake', undefined]);
});
