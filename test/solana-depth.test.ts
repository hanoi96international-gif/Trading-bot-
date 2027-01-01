// The finder's APR by range for Solana's pools: Orca's and Raydium's pools by their ticks, Meteora's pairs by their
// bins; the pairs found at the addresses the program gives them. Accounts captured from mainnet on 19.12.2026.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEPTH_FRESH_MS, RangeReader, depthReadable } from '../src/app/range-reader.ts';
import { ShutPoolError, SolanaPositions, parseOrcaPools } from '../src/app/solana-positions.ts';
import type { SolanaTokenInfo, SolanaTokens } from '../src/app/solana-wallet.ts';
import { type BinDepth, type PoolDepth, binDepthGauge, poolDepthGauge } from '../src/gauge-pools.ts';
import { isSilentService } from '../src/no-connection.ts';
import { checkedPool } from '../src/pool-check.ts';
import { type FinderPool, earningPools, emptyAtPrice, meteoraBinStep, rangeApr, staysOut } from '../src/pools.ts';
import { decodeBase64 } from '../src/solana/base.ts';
import {
  binLiquidity,
  binsForPercent,
  meteoraPairCandidates,
  meteoraPresetAddress,
  parseDlmmPair,
  parseDlmmPreset,
  presetBaseFee,
} from '../src/solana/meteora-dlmm.ts';
import { USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import type { RawAccount, SolanaRpc } from '../src/solana/rpc.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/solana-depth.json', import.meta.url), 'utf8')) as {
  meteora: { pair: string };
  raydium: { pool: string; feeRate: number; tvlUsd: number; mintA: string; mintB: string; symbolA: string; symbolB: string };
  accounts: Record<string, { owner: string; lamports: number; data: string }>;
};
const account = (address: string): RawAccount | undefined => {
  const entry = fixture.accounts[address];
  return entry ? { owner: entry.owner, lamports: BigInt(entry.lamports), data: decodeBase64(entry.data), executable: false } : undefined;
};
const SPYX_SOL = fixture.meteora.pair;
const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';

/** A node answering from the captured accounts, counting what it was asked. */
function fakeRpc(missing: readonly string[] = []) {
  const asked: string[] = [];
  const rpc = {
    accounts: async (addresses: string[]) => {
      asked.push(...addresses);
      return addresses.map((address) => (missing.includes(address) ? undefined : account(address)));
    },
  } as unknown as SolanaRpc;
  return { rpc, asked };
}

function fakeTokens(prices: Record<string, number>): SolanaTokens {
  return {
    info: async (mints: string[]) =>
      new Map(mints.filter((mint) => prices[mint] !== undefined).map((mint) => [mint, { mint, symbol: '', usdPrice: prices[mint] } as SolanaTokenInfo])),
    known: () => undefined,
    unchecked: () => false,
  } as unknown as SolanaTokens;
}

function memoryStorage() {
  const map = new Map<string, string>();
  return { map, get: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
}

function positionsWith(options: { tokens?: SolanaTokens; storage?: ReturnType<typeof memoryStorage>; api?: (url: string) => unknown; status?: number; missing?: string[]; byreal?: { address: string; data: Uint8Array }[] }) {
  const { rpc, asked } = fakeRpc(options.missing);
  if (options.byreal) Object.assign(rpc, { programAccounts: async () => options.byreal });
  const urls: string[] = [];
  const storage = options.storage ?? memoryStorage();
  const positions = new SolanaPositions({
    storage,
    requester: async (request) => {
      urls.push(request.url);
      const body = options.api?.(request.url);
      return body === undefined ? { status: options.status ?? 404, body: '' } : { status: 200, body: JSON.stringify(body) };
    },
    log: () => undefined,
    changed: () => undefined,
    rpc,
    tokens: options.tokens,
  });
  return { positions, asked, urls, storage };
}

const finderPool = (extra: Partial<FinderPool>): FinderPool =>
  ({
    id: 'p',
    chain: 'Solana',
    project: 'meteora-dlmm',
    dex: 'Meteora',
    pair: 'SPYx/SOL',
    tokens: [SPYX, WSOL_MINT],
    categories: ['etf'],
    kind: 'ETF',
    tvlUsd: 200_000,
    apy: 30,
    apyBase: 30,
    url: '',
    solana: 'meteora',
    ...extra,
  }) as FinderPool;

test('Meteora presets: bin step, base factor and index as the chain holds them', () => {
  const at = (index: number) => parseDlmmPreset(account(meteoraPresetAddress(index))!.data)!;
  assert.deepEqual(at(0), { index: 0, binStep: 1, baseFactor: 10_000, baseFeePowerFactor: 0 });
  assert.deepEqual(at(71), { index: 71, binStep: 20, baseFactor: 10_000, baseFeePowerFactor: 0 });
  assert.deepEqual(at(200), { index: 200, binStep: 400, baseFactor: 1_000, baseFeePowerFactor: 0 });
  // 0.2 % for bin step 20 with base factor 10000: in billionths
  assert.equal(presetBaseFee(at(71)), 2_000_000n);
  // a pair is no preset
  assert.equal(parseDlmmPreset(account(SPYX_SOL)!.data), undefined);
});

test('Meteora pairs at the addresses the program gives them: old pairs by bin step, newer ones by their preset', () => {
  // SOL/USDC bin step 1 (the largest pair, made before presets v2)
  assert.ok(meteoraPairCandidates(WSOL_MINT, USDC_MINT, 1, []).includes('HTvjzsfX3yU6BUodCjZ5vZkUrAxMDTrBs3CJaq43ashR'));
  // SPYx/SOL from preset 71, in either order of the mints; a preset of another bin step adds nothing
  const preset71 = { index: 71, binStep: 20, baseFactor: 10_000, baseFeePowerFactor: 0 };
  const other = { index: 0, binStep: 1, baseFactor: 10_000, baseFeePowerFactor: 0 };
  assert.ok(meteoraPairCandidates(SPYX, WSOL_MINT, 20, [preset71, other]).includes(SPYX_SOL));
  assert.ok(meteoraPairCandidates(WSOL_MINT, SPYX, 20, [preset71]).includes(SPYX_SOL));
  assert.equal(meteoraPairCandidates(SPYX, WSOL_MINT, 20, [other]).length, 1);
  assert.ok(!meteoraPairCandidates(SPYX, WSOL_MINT, 10, [preset71]).includes(SPYX_SOL));
  assert.equal(meteoraBinStep({ poolMeta: '0.2% - binStep 20' }), 20);
  assert.equal(meteoraBinStep({ poolMeta: 'Concentrated - 0.05%' }), undefined);
});

test('a bin holds its liquidity at its own price: x · price + y', () => {
  assert.equal(binLiquidity({ amountX: 0n, amountY: 500n, priceX64: 3n << 64n }), 500n);
  assert.equal(binLiquidity({ amountX: 100n, amountY: 0n, priceX64: 3n << 64n }), 300n);
  assert.equal(binLiquidity({ amountX: 100n, amountY: 50n, priceX64: 1n << 63n }), 100n);
});

test('APR by range of a Meteora pair: the bins the bot opens, at least 3 and at most 69', () => {
  const pool = finderPool({ feesUsd1d: 100 });
  const gauge = binDepthGauge({ binStep: 20, binUsd: 1_000 }, pool, { farm: false })!;
  assert.deepEqual(gauge.bins, { step: 20, counts: [5, 15, 35, 69] });
  assert.deepEqual(
    gauge.bins!.counts,
    [0.5, 1.5, 3.5, 10].map((percent) => 2 * binsForPercent(percent, 20).side + 1),
  );
  // the active bin and those below at full worth, each bin above a little less
  assert.ok(gauge.ranges[0]!.activeUsd < 5_000 && gauge.ranges[0]!.activeUsd > 4_980);
  const aprs = gauge.ranges.map((range) => rangeApr(gauge, range.percent, 1_000, false)!);
  assert.ok(aprs[0]! > aprs[1]! && aprs[1]! > aprs[2]! && aprs[2]! > aprs[3]!);
  // 36.500 $ fees a year next to 5 bins of 1.000 $ for 1.000 $
  assert.ok(Math.abs(aprs[0]! - (36_500 / (gauge.ranges[0]!.activeUsd + 1_000)) * 100) < 1e-9);
  assert.equal(gauge.plain, 'position');
  // a wide bin step: the narrow widths are all one bin each side
  const wide = binDepthGauge({ binStep: 400, binUsd: 1_000 }, pool, { farm: false })!;
  assert.deepEqual(wide.bins!.counts, [3, 3, 3, 5]);
  // nothing at the price: the card says so instead of a number
  assert.equal(emptyAtPrice(binDepthGauge({ binStep: 20, binUsd: 0 }, pool, { farm: false })!), true);
  assert.equal(emptyAtPrice(gauge), false);
  assert.equal(emptyAtPrice(binDepthGauge({ binStep: 20, binUsd: 0.001 }, { ...pool, tvlUsd: 1_000_000 }, { farm: false })!), true, 'ein paar Cent am Kurs von einer Million');
});

test('a Meteora pair read for the finder: found by its preset, the median of the bins at the price in dollars', async () => {
  const storage = memoryStorage();
  storage.set('meteoraPresets', JSON.stringify({ at: Date.now(), list: [[71, 20, 10_000, 0], [0, 1, 10_000, 0]] }));
  const { positions, asked, urls } = positionsWith({ storage, tokens: fakeTokens({ [WSOL_MINT]: 130 }) });
  const depth = (await positions.poolDepth('meteora', SPYX, WSOL_MINT, { feeRate: 2_000, tvlUsd: 200_000, binStep: 20 })) as BinDepth;
  assert.equal(depth.binStep, 20);
  const pair = parseDlmmPair(SPYX_SOL, account(SPYX_SOL)!.data);
  assert.ok(depth.binUsd > 0 && depth.binUsd < 2_000_000, `binUsd ${depth.binUsd}`);
  assert.ok(asked.includes(SPYX_SOL));
  assert.deepEqual(urls, [`https://dlmm.datapi.meteora.ag/pools/${SPYX_SOL}`], 'found without Jupiter; Meteora is asked for the fees of the day alone');
  assert.equal(depth.live, undefined);
  // what Meteora says its positions got in the last 24 hours (the part of the fee that moves with the market in it)
  const meteora = (JSON.parse(readFileSync(new URL('./fixtures/meteora-dlmm-pools.json', import.meta.url), 'utf8')) as { data: { address: string; fees: Record<string, number> }[] }).data.find((entry) => entry.address === SPYX_SOL)!;
  const paid = (await positionsWith({ storage, tokens: fakeTokens({ [WSOL_MINT]: 130 }), api: (url) => (url.endsWith(`/pools/${SPYX_SOL}`) ? meteora : undefined) }).positions.poolDepth('meteora', SPYX, WSOL_MINT, { feeRate: 2_000, binStep: 20 })) as BinDepth;
  assert.deepEqual(paid.live, { feesUsd1d: meteora.fees['24h'] });
  // the same dollars when only SPYx had a price (derived from the active bin's price)
  const solPerSpyx = 130; // any price: SOL from SPYx at the bin's price
  const price = Math.pow(1 + 20 / 10_000, pair.activeId) * 10 ** (8 - 9);
  const viaX = positionsWith({ storage, tokens: fakeTokens({ [SPYX]: solPerSpyx * price }) });
  const other = (await viaX.positions.poolDepth('meteora', WSOL_MINT, SPYX, { feeRate: 2_000, binStep: 20 })) as BinDepth;
  assert.ok(Math.abs(other.binUsd / depth.binUsd - 1) < 0.02, `${other.binUsd} ≈ ${depth.binUsd}`);
  // a bin step the pair does not have: not this pair
  await assert.rejects(() => positions.poolDepth('meteora', SPYX, WSOL_MINT, { feeRate: 2_000, binStep: 25 }), /nicht zu finden/);
});

test('Meteora presets read from the chain once and kept', async () => {
  const { positions, asked, storage } = positionsWith({ tokens: fakeTokens({ [WSOL_MINT]: 130 }) });
  await positions.poolDepth('meteora', SPYX, WSOL_MINT, { feeRate: 2_000, binStep: 20 });
  const kept = JSON.parse(storage.get('meteoraPresets')!) as { list: number[][] };
  // pages of 50 until a page has none: 0 in the first, 71 in the second, the third empty
  assert.deepEqual(kept.list, [[0, 1, 10_000, 0], [71, 20, 10_000, 0]]);
  assert.equal(asked.filter((address) => address === meteoraPresetAddress(140)).length, 1);
  assert.ok(!asked.includes(meteoraPresetAddress(200)));
  const before = asked.length;
  await positions.poolDepth('meteora', SPYX, WSOL_MINT, { feeRate: 2_000, binStep: 20 });
  assert.ok(!asked.slice(before).includes(meteoraPresetAddress(0)), 'second time from the store');
});

test("a Raydium pool read for the finder: its API names the pool, ticks and liquidity like Uniswap's", async () => {
  const r = fixture.raydium;
  const api = (url: string) =>
    url.startsWith('https://api-v3.raydium.io/pools/info/mint')
      ? {
          data: {
            data: [
              {
                programId: 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK',
                id: r.pool,
                mintA: { address: r.mintA, symbol: r.symbolA },
                mintB: { address: r.mintB, symbol: r.symbolB },
                feeRate: r.feeRate / 1_000_000,
                tvl: r.tvlUsd,
                config: { protocolFeeRate: 120_000, fundFeeRate: 40_000 },
                day: { volume: 1_000_000, volumeFee: 400 },
              },
            ],
          },
        }
      : url.startsWith('https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/') && gecko !== undefined
        ? { data: [{ attributes: { address: r.pool, volume_usd: { h6: '100000', h24: gecko } } }] }
        : undefined;
  let gecko: string | undefined;
  // without Jupiter's prices: USDC counts as a dollar
  const { positions } = positionsWith({ api });
  const depth = (await positions.poolDepth('raydium', WSOL_MINT, USDC_MINT, { feeRate: r.feeRate, tvlUsd: r.tvlUsd })) as PoolDepth;
  assert.equal(depth.decimals0, 9);
  assert.equal(depth.decimals1, 6);
  assert.equal(depth.usd1, 1);
  // the liquidity's 84 % of the day's fees; GeckoTerminal counts trades Raydium's own statistics miss
  const fees = async () => {
    const read = (await positionsWith({ api }).positions.poolDepth('raydium', WSOL_MINT, USDC_MINT, { feeRate: r.feeRate, tvlUsd: r.tvlUsd })) as PoolDepth;
    return Math.round(read.live!.feesUsd1d!);
  };
  assert.equal(await fees(), 336, 'GeckoTerminal antwortet nicht');
  gecko = '1300000';
  assert.equal(await fees(), 437);
  gecko = '900000';
  assert.equal(await fees(), 336, 'weniger als Raydium selbst');
  gecko = '2500000';
  assert.equal(await fees(), 336, 'mehr als das Doppelte: eine der beiden ist falsch');
  gecko = undefined;
  const root = Number(depth.sqrtPriceX96) / 2 ** 96;
  const solUsd = root * root * 10 ** (9 - 6);
  assert.ok(solUsd > 50 && solUsd < 1_000, `SOL ${solUsd} $`);
  // the tick and the price agree (Uniswap's ticks)
  assert.ok(Math.abs(Math.log(1.0001 ** depth.tick * 1e3 / solUsd)) < 0.001);
  const gauge = poolDepthGauge(depth, finderPool({ solana: 'raydium', pair: 'SOL/USDC', tokens: [WSOL_MINT, USDC_MINT], feesUsd1d: 1_000 }), { farm: false })!;
  assert.ok(gauge.ranges.every((range, i) => i === 0 || range.activeUsd > gauge.ranges[i - 1]!.activeUsd));
  // another fee than the finder's pool: no table for a pool that is not the card's
  await assert.rejects(() => positions.poolDepth('raydium', WSOL_MINT, USDC_MINT, { feeRate: 500, tvlUsd: r.tvlUsd }), /Gebühr/);
  // a TVL far from the card's: not the card's pool
  await assert.rejects(() => positions.poolDepth('raydium', WSOL_MINT, USDC_MINT, { feeRate: r.feeRate, tvlUsd: r.tvlUsd / 100 }), /TVL/);
});

test('the range reader reads Solana pools too, Meteora with its bins', async () => {
  const meteora = finderPool({ id: 'm', feesUsd1d: 50 });
  const orca = finderPool({ id: 'o', solana: 'orca', project: 'orca-dex', pair: 'SOL/USDC', tokens: [WSOL_MINT, USDC_MINT] });
  assert.ok(depthReadable(meteora) && depthReadable(orca));
  assert.ok(!depthReadable(finderPool({ id: 'x', tokens: [SPYX] })));
  const reader = new RangeReader(async (pool) => (pool.solana === 'meteora' ? { binStep: 20, binUsd: 2_000 } : Promise.reject(new Error('no'))), () => undefined);
  reader.want([meteora, orca]);
  await reader.settled();
  assert.deepEqual(reader.gauge(meteora)?.bins?.counts, [5, 15, 35, 69]);
  // the create dialog's width: ±5 % are 24 bins each side at a bin step of 0.2 %
  assert.deepEqual(reader.gauge(meteora, [5])?.bins?.counts, [49]);
  assert.equal(reader.gauge(orca), undefined);
});

/** The presets of the captured pair, as the app keeps them. */
function withPresets() {
  const storage = memoryStorage();
  storage.set('meteoraPresets', JSON.stringify({ at: Date.now(), list: [[71, 20, 10_000, 0], [0, 1, 10_000, 0]] }));
  return storage;
}

test("Meteora's pools of a pair when Jupiter knows no route: the finder's pool comes from the chain", async () => {
  // SQQQ/SOL on 22.12.2026: "NO_ROUTES_FOUND" (HTTP 400) was taken for "Meteora antwortet gerade nicht"
  const card = { feeRate: 2_000, tvlUsd: 140_000, binStep: 20 };
  const prices = fakeTokens({ [WSOL_MINT]: 130, [SPYX]: 1_600 });
  for (const status of [400, 429, 500]) {
    const { positions, urls } = positionsWith({ storage: withPresets(), tokens: prices, status });
    const offers = await positions.poolsForPair(SPYX, WSOL_MINT, 'meteora', card);
    assert.equal(offers.length, 1, `Jupiter antwortet ${status}`);
    assert.equal(offers[0]!.address, SPYX_SOL);
    assert.equal(offers[0]!.wanted, true);
    assert.equal(offers[0]!.binStep, 20);
    assert.equal(offers[0]!.feeRate, 2_000);
    // 28,4 SPYx and 670,6 SOL
    assert.ok(Math.abs(offers[0]!.tvlUsd / (28.397 * 1_600 + 670.57 * 130) - 1) < 0.01, String(offers[0]!.tvlUsd));
    assert.equal(urls.filter((url) => url.includes('/swap/v1/quote')).length, 2, 'beide Richtungen gefragt');
  }
  // without a bin step only Jupiter can name the pairs: no route is an answer, no answer an error of Jupiter's
  const none = positionsWith({ storage: withPresets(), tokens: prices, status: 400 });
  assert.deepEqual(await none.positions.poolsForPair(SPYX, WSOL_MINT, 'meteora', { tvlUsd: 140_000 }), []);
  const down = positionsWith({ storage: withPresets(), tokens: prices, status: 500 });
  await assert.rejects(() => down.positions.poolsForPair(SPYX, WSOL_MINT, 'meteora'), /Jupiter antwortet gerade nicht/);
  // the chain has none of this bin step: without Jupiter nobody knows about others of the pair
  await assert.rejects(() => down.positions.poolsForPair(SPYX, WSOL_MINT, 'meteora', { ...card, binStep: 1 }), (error: Error) => /Jupiter antwortet gerade nicht/.test(error.message) && isSilentService(error));
  // a route in only one direction is enough
  const one = positionsWith({
    storage: withPresets(),
    tokens: prices,
    status: 400,
    api: (url) => (url.includes(`inputMint=${WSOL_MINT}`) ? { routePlan: [{ swapInfo: { ammKey: SPYX_SOL } }] } : undefined),
  });
  const routed = await one.positions.poolsForPair(SPYX, WSOL_MINT, 'meteora');
  assert.deepEqual(routed.map((offer) => [offer.address, offer.wanted]), [[SPYX_SOL, undefined]]);
});

test('a Meteora pool that lost its money: shown with what is left, but no place to move to', async () => {
  const { positions } = positionsWith({ storage: withPresets(), tokens: fakeTokens({ [WSOL_MINT]: 0.13, [SPYX]: 1.6 }), status: 400 });
  // the same accounts at a thousandth of the prices: about 132 $ of 200.000 $
  const card = { feeRate: 2_000, tvlUsd: 200_000, binStep: 20 };
  const [offer] = await positions.poolsForPair(SPYX, WSOL_MINT, 'meteora', card);
  assert.ok(offer!.wanted && offer!.tvlUsd < 200, String(offer!.tvlUsd));
  const depth = (await positions.poolDepth('meteora', SPYX, WSOL_MINT, card)) as BinDepth;
  assert.ok(Math.abs(depth.heldUsd! / offer!.tvlUsd - 1) < 0.01, `${depth.heldUsd} ≈ ${offer!.tvlUsd}`);
  const checked = checkedPool(finderPool({ tvlUsd: 200_000, solana: 'meteora' }), { heldUsd: depth.heldUsd });
  assert.ok(checked.check?.emptied, 'als geleert erkannt');
  const gauge = binDepthGauge(depth, checked, { farm: false })!;
  const before = binDepthGauge(depth, finderPool({ tvlUsd: 200_000 }), { farm: false })!;
  assert.ok(gauge.feesUsdYear! < before.feesUsdYear! * 0.001, String(gauge.feesUsdYear));
  // a node that does not name the vaults is no empty pool
  const [spyxVault] = [parseDlmmPair(SPYX_SOL, account(SPYX_SOL)!.data).reserveX];
  const without = positionsWith({ storage: withPresets(), tokens: fakeTokens({ [WSOL_MINT]: 130, [SPYX]: 1_600 }), status: 400, missing: [spyxVault] });
  assert.equal(((await without.positions.poolDepth('meteora', SPYX, WSOL_MINT, card)) as BinDepth).heldUsd, undefined);
  await assert.rejects(() => positions.findPool('meteora', SPYX, WSOL_MINT, card), /Im Pool liegen nur noch 13\d,?\d* \$ statt 200\.000 \$/);
  // Jupiter refuses the call (too many in a row): SOL's price of before is enough
  const refused = { info: async () => Promise.reject(new Error('HTTP 429')), known: (mint: string) => (mint === WSOL_MINT ? { mint, symbol: 'SOL', usdPrice: 0.13 } : undefined) } as unknown as SolanaTokens;
  const kept = (await positionsWith({ storage: withPresets(), tokens: refused, status: 400 }).positions.poolDepth('meteora', SPYX, WSOL_MINT, card)) as BinDepth;
  assert.ok(kept.heldUsd! > 0 && kept.heldUsd! < 300, String(kept.heldUsd));
  // Jupiter without prices: what DefiLlama counted would only be found again, so nothing is said of it
  const blind = positionsWith({ storage: withPresets(), status: 400 });
  assert.equal(((await blind.positions.poolDepth('meteora', SPYX, WSOL_MINT, card)) as BinDepth).heldUsd, undefined);
  const [unknown] = await blind.positions.poolsForPair(SPYX, WSOL_MINT, 'meteora', card);
  assert.ok(unknown!.wanted && unknown!.unpriced, 'ohne Preis unbekannt, nicht leer');
  assert.equal(offer!.unpriced, undefined);
});

test("the price of a Solana pool against Jupiter's: the pool switcher stays out of one that is off", async () => {
  const pair = parseDlmmPair(SPYX_SOL, account(SPYX_SOL)!.data);
  const solPerSpyx = Math.pow(1 + 20 / 10_000, pair.activeId) * 10 ** (8 - 9);
  const card = { feeRate: 2_000, tvlUsd: 140_000, binStep: 20 };
  const at = (factor: number) => positionsWith({ storage: withPresets(), tokens: fakeTokens({ [WSOL_MINT]: 130, [SPYX]: 130 * solPerSpyx * factor }), status: 400 }).positions;
  assert.equal(await at(1).priceDoubt('meteora', SPYX_SOL), undefined);
  assert.equal(await at(1).findPool('meteora', SPYX, WSOL_MINT, card), SPYX_SOL);
  assert.match((await at(0.8).priceDoubt('meteora', SPYX_SOL))!.warning, /^Der Preis im Pool liegt etwa 2\d % über dem Marktpreis\. Was du hier einzahlst, /);
  await assert.rejects(() => at(0.8).findPool('meteora', SPYX, WSOL_MINT, card), /Der Preis im Pool liegt etwa 2\d % über dem Marktpreis\./);
  // no price of a token: nobody can say whether the pool's is right, so the position stays where it is
  const { positions } = positionsWith({ storage: withPresets(), tokens: fakeTokens({ [WSOL_MINT]: 130 }), status: 400 });
  assert.match((await positions.priceDoubt('meteora', SPYX_SOL))!.text, /^Den Marktkurs von \S+ kennt die App gerade nicht: Ob der Preis im Pool stimmt, kann sie nicht prüfen$/);
  await assert.rejects(() => positions.findPool('meteora', SPYX, WSOL_MINT, card), /Den Marktkurs von \S+ kennt die App gerade nicht: .* nicht prüfen\./);
  // Raydium's by its square root price: SOL at the pool's own price fits, at half of it it does not
  const r = fixture.raydium;
  const solUsd = ((await positionsWith({ storage: withPresets(), api: () => ({ data: { data: [{ programId: 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', id: r.pool, mintA: { address: r.mintA }, mintB: { address: r.mintB }, feeRate: r.feeRate / 1e6, tvl: r.tvlUsd }] } }) }).positions.poolDepth('raydium', WSOL_MINT, USDC_MINT, { feeRate: r.feeRate, tvlUsd: r.tvlUsd })) as PoolDepth);
  const price = (Number(solUsd.sqrtPriceX96) / 2 ** 96) ** 2 * 1e3;
  const ray = (usd: number, feeRate?: number) => positionsWith({ tokens: fakeTokens({ [WSOL_MINT]: usd }) }).positions.priceDoubt('raydium', r.pool, feeRate);
  assert.equal(await ray(price), undefined);
  assert.equal((await ray(price / 2))!.text, 'Der Preis im Pool liegt etwa 100 % über dem Marktpreis');
  // 2.5 % off: too much for a cheap pool, nothing to earn from in one that takes 1 %
  assert.equal((await ray(price / 1.025))!.text, 'Der Preis im Pool liegt etwa 2,5 % über dem Marktpreis');
  assert.equal(await ray(price / 1.025, 10_000), undefined);
});

test('the pools of a token: a DEX that does not answer is named, its pools are not said to be none', async () => {
  const orca = { data: [{ address: SPYX, feeRate: 10_000, tvlUsdc: '90000', tokenA: { address: WSOL_MINT, symbol: 'SOL' }, tokenB: { address: USDC_MINT, symbol: 'USDC' }, stats: { '24h': { yieldOverTvl: '0.001' } } }] };
  const [none, empty] = [{ data: { data: [] } }, { data: [] }];
  // (Byreal's are read from the chain all at once: one of other tokens)
  const { spyxPool } = JSON.parse(readFileSync(new URL('./fixtures/solana-byreal-pancake.json', import.meta.url), 'utf8')) as { spyxPool: { address: string; data: string } };
  const of = (orcaSays: unknown, raydiumSays: unknown, meteoraSays: unknown) =>
    positionsWith({ status: 503, byreal: [{ address: spyxPool.address, data: decodeBase64(spyxPool.data) }], api: (url) => (url.startsWith('https://api.orca.so/') ? orcaSays : url.startsWith('https://api-v3.raydium.io/') ? raydiumSays : url.includes('pancakeswap.com') ? empty : meteoraSays) }).positions.poolsFor(WSOL_MINT);
  assert.deepEqual((await of(orca, undefined, empty)).silent, ['raydium']);
  assert.deepEqual((await of(orca, undefined, empty)).pools.map((pool) => pool.address), [SPYX]);
  assert.deepEqual(await of(empty, undefined, empty), { pools: [], silent: ['raydium'] });
  assert.deepEqual(await of(undefined, none, undefined), { pools: [], silent: ['orca', 'meteora'] });
  assert.deepEqual(await of(empty, none, empty), { pools: [], silent: [] });
  await assert.rejects(positionsWith({ status: 503, api: () => undefined }).positions.poolsFor(WSOL_MINT), (error: Error) => /Orca, Raydium, Meteora, Byreal und PancakeSwap antworten gerade nicht/.test(error.message) && isSilentService(error));
});

test('a pool whose tokens Orca has not rated is one like the others: its warning is no word about the pool', async () => {
  const [a, b] = [WSOL_MINT, USDC_MINT];
  const offer = (address: string, tvl: number, hasWarning: boolean) => ({ address, feeRate: 10_000, protocolFeeRate: 1_300, tvlUsdc: String(tvl), hasWarning, tokenA: { address: a, symbol: 'SOL' }, tokenB: { address: b, symbol: 'USDC' } });
  const list = [offer(SPYX, 90_000, false), offer(SPYX_SOL, 20_500, true)];
  const { positions } = positionsWith({ api: (url) => (url.startsWith('https://api.orca.so/') ? { data: list } : undefined) });
  assert.deepEqual(parseOrcaPools({ data: list }).map((pool) => pool.unrated), [undefined, true]);
  assert.deepEqual((await positions.poolsForPair(a, b, 'orca')).map(({ address, unrated }) => [address, unrated]), [[SPYX, undefined], [SPYX_SOL, true]]);
  // (the account at this address is Meteora's: what its price is has a test of its own)
  positions.priceDoubt = async () => undefined;
  assert.equal(await positions.findPool('orca', a, b, { tvlUsd: 20_000 }), SPYX_SOL);
  assert.deepEqual((await positions.poolsFor(a)).pools.map((pool) => pool.address), [SPYX, SPYX_SOL]);
});

test('a pool the app puts no money into: the finder says why and offers no position, its card never says "not readable"', async () => {
  const [a, b] = [WSOL_MINT, USDC_MINT];
  const offer = (address: string, tvl: number, poolType: string) => ({
    address,
    feeRate: 10_000,
    protocolFeeRate: 1_300,
    tvlUsdc: String(tvl),
    poolType,
    tokenA: { address: a, symbol: 'SOL' },
    tokenB: { address: b, symbol: 'USDC' },
    stats: { '24h': { yieldOverTvl: '0.001' } },
  });
  // (two of the same fee: the finder's 20,000 $ are the one without a range)
  const list = [offer(SPYX, 90_000, 'whirlpool'), offer(SPYX_SOL, 20_500, 'splashpool')];
  const { positions } = positionsWith({ api: (url) => (url.startsWith('https://api.orca.so/') ? { data: list } : undefined) });
  const why = 'In einem Splash-Pool von Orca gilt jede Position für alle Preise: Eine Range gibt es dort nicht.';
  await assert.rejects(() => positions.poolDepth('orca', a, b, { tvlUsd: 20_000 }), (error: Error) => error instanceof ShutPoolError && error.message === `${why} Die App zahlt dort nicht ein.`);
  await assert.rejects(() => positions.findPool('orca', a, b, { tvlUsd: 20_000 }), ShutPoolError);
  await assert.rejects(() => positions.poolsForPair(a, b, 'orca', { tvlUsd: 20_000 }), ShutPoolError);
  // the others of the pair without it
  assert.deepEqual((await positions.poolsForPair(a, b, 'orca')).map((pool) => pool.address), [SPYX]);
  assert.deepEqual((await positions.poolsForPair(a, b, 'orca', { tvlUsd: 90_000 })).map((pool) => pool.address), [SPYX]);

  const card = finderPool({ id: 'o', solana: 'orca', project: 'orca-dex', dex: 'Orca', pair: 'GLDx/USDC', tokens: [a, b], tvlUsd: 20_000 });
  assert.equal(staysOut(card), false);
  let now = 1_000_000;
  let answers = true;
  const reader = new RangeReader(
    (pool) => (answers ? positions.poolDepth('orca', a, b, { tvlUsd: pool.tvlUsd }) : Promise.reject(new Error('keine Antwort'))),
    () => undefined,
    () => now,
  );
  reader.want([card]);
  await reader.settled();
  const [shown] = reader.checkedAll([card]);
  assert.equal(shown?.shut, why);
  assert.equal(reader.checkedAll([card])[0], shown, 'dieselbe Karte, nicht jedes Mal eine neue');
  assert.equal(reader.checked(shown!), shown);
  assert.equal(staysOut(shown!), true);
  assert.deepEqual(earningPools([shown!]), []);
  assert.equal(earningPools([card]).length, 1);
  // Orca is silent later: the reason stays, and nothing is drawn again
  const version = reader.version;
  answers = false;
  now += DEPTH_FRESH_MS;
  reader.want([card]);
  await reader.settled();
  assert.equal(reader.checked(card).shut, why);
  assert.equal(reader.version, version);
});

test('Orca\'s Splash pools know no range: the app offers none, neither from the finder nor for a pair', async () => {
  const [a, b] = [WSOL_MINT, USDC_MINT];
  const offer = (address: string, tvl: number, more: object) => ({
    address,
    feeRate: 10_000,
    protocolFeeRate: 1_300,
    tvlUsdc: String(tvl),
    tokenA: { address: a, symbol: 'SOL' },
    tokenB: { address: b, symbol: 'USDC' },
    stats: { '24h': { yieldOverTvl: '0.001' } },
    ...more,
  });
  // (told by its kind, and by the tick spacing its program knows no range from)
  const list = [offer(SPYX, 90_000, { poolType: 'whirlpool', tickSpacing: 64 }), offer(SPYX_SOL, 20_500, { poolType: 'splashpool', tickSpacing: 32_896 }), offer(a, 5_000, { tickSpacing: 32_896 })];
  assert.deepEqual(parseOrcaPools({ data: list }).map((pool) => pool.splash), [undefined, true, true]);
  const { positions } = positionsWith({ api: (url) => (url.startsWith('https://api.orca.so/') ? { data: list } : undefined) });
  const noRange = /^In einem Splash-Pool von Orca gilt jede Position für alle Preise: Eine Range gibt es dort nicht\. Die App zahlt dort nicht ein\.$/;
  const refused = (error: Error) => error instanceof ShutPoolError && noRange.test(error.message);
  await assert.rejects(() => positions.poolDepth('orca', a, b, { tvlUsd: 20_000 }), refused);
  await assert.rejects(() => positions.findPool('orca', a, b, { tvlUsd: 20_000 }), refused);
  await assert.rejects(() => positions.poolsForPair(a, b, 'orca', { address: SPYX_SOL }), refused);
  assert.deepEqual((await positions.poolsForPair(a, b, 'orca')).map((pool) => pool.address), [SPYX]);
  assert.deepEqual((await positions.poolsFor(a)).pools.map((pool) => pool.address), [SPYX]);
});
