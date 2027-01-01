// The first Aerodrome (three factories on Base, each with a position manager of its own) and Velodrome, and Agni on Mantle:
// what the bot does there, and how the app finds which of the sets of contracts a position's number belongs to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, Wallet, ZeroAddress } from 'ethers';
import { AGNI_ADAPTER, type DexAdapter, UP_ADAPTER, dexAdapter, isV3Style } from '../src/dex-adapter.ts';
import { BOT_DEX_IDS, DEXES, DEX_IDS, type DexId, SHOWN_DEX_IDS, dexChainIds, dexContracts, dexInfo, firstSlipstream, isDexId, keyedByTickSpacing, setsOf, shownDex } from '../src/dexes.ts';
import { FEE_TIER_DEXES } from '../src/pool-check.ts';
import { DEX_PROJECTS, lpShare, parseKyberPools } from '../src/pool-sources.ts';
import { botDex, depositable, dexName, findPool } from '../src/pools.ts';
import { appDex } from '../src/screener.ts';
import { NotInWalletError, PositionGoneError, Rebalancer } from '../src/rebalancer.ts';
import { Engine, LogBuffer } from '../src/app/engine.ts';
import { PostRpcProvider, memoryStorage } from '../src/app/platform.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { GAUGE, POOL, walletChains } from './helpers/wallet-chain.ts';

const KEY = `0x${'22'.repeat(32)}`;
const ME = new Wallet(KEY).address;
const SOMEBODY = '0x00000000000000000000000000000000000000AA';
const BASE = '8453';
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const SETS: readonly DexId[] = ['aerodrome', 'aerodrome-2', 'aerodrome-3'];

const engineOn = (chains: ReturnType<typeof walletChains>) =>
  new Engine(KEY, {
    platform: { storage: memoryStorage(), post: chains.post, notify: () => undefined },
    settings: defaultSettings(),
    contracts: DEFAULT_CONTRACTS,
    log: new LogBuffer(memoryStorage() as never),
    sending: () => false,
  } as never);

test('das alte Aerodrome und Velodrome: die Aufrufe des ersten Slipstream, aber nichts zu staken', async () => {
  const [plain, spoken] = [{ ...UP_ADAPTER }, new Interface(UP_ADAPTER.positionManagerAbi)];
  const input = { token0: USDC, token1: WETH, key: 100, tickLower: -100, tickUpper: 100, amount0Desired: 5n, amount1Desired: 6n, amount0Min: 1n, amount1Min: 2n, recipient: ME, deadline: 9n };
  for (const id of [...SETS, 'velodrome'] as DexId[]) {
    const adapter: DexAdapter = dexAdapter(id);
    assert.ok(BOT_DEX_IDS.includes(id) && isDexId(id) && firstSlipstream(id) && keyedByTickSpacing(id) && isV3Style(id), id);
    assert.deepEqual([adapter.id, adapter.name, adapter.gauges, adapter.classicGauges, adapter.dynamicFee], [id, dexInfo(id).name, false, undefined, true], id);
    assert.deepEqual([dexInfo(id).gauges, dexInfo(id).gaugeReward, dexInfo(id).farming], [false, undefined, undefined], id);
    // its gauges pay nothing any more: none is named, and nobody is asked (a node that throws)
    assert.equal(await adapter.gaugeOf(POOL, new Proxy({}, { get: () => assert.fail('gefragt') }) as never), ZeroAddress);
    assert.equal(adapter.mintData(input), plain.mintData(input));
    assert.equal(spoken.parseTransaction({ data: adapter.mintData(input) })!.args[0].tickSpacing, 100n);
    // the fees go to the liquidity, staked or not; what the pool takes changes, so no fee tier says what it earned
    assert.equal(lpShare(id, 100, BASE), 1);
    assert.equal(FEE_TIER_DEXES.has(id), false);
  }
  assert.equal(firstSlipstream('aero') || firstSlipstream('up') || firstSlipstream(undefined), false);
  assert.equal(dexAdapter('aero').gauges, true, 'bei Aero selbst weiter');
  assert.deepEqual([...SETS, 'velodrome'].map((id) => dexChainIds(id as DexId)), [[BASE], [BASE], [BASE], ['10', '130', '57073']]);
  assert.equal(new Set(SETS.map((id) => dexContracts(id, BASE)!.positionManager)).size, 3, 'jede Generation ihr Position-Manager');
});

test('ein DEX mit mehreren Verträgen steht einmal da: der Name gehört zu allen', () => {
  assert.deepEqual(DEX_IDS.filter((id) => !SHOWN_DEX_IDS.includes(id)), ['aerodrome-2', 'aerodrome-3']);
  for (const id of SETS) assert.deepEqual([shownDex(id), setsOf(id), DEXES[id].name, DEXES[id].url], ['aerodrome', SETS, 'Aerodrome (alt)', 'https://aerodrome.finance']);
  for (const id of ['aero', 'uniswap-v3', 'velodrome', 'agni'] as const) assert.deepEqual([shownDex(id), setsOf(id)], [id, [id]]);
  assert.equal(new Set(SHOWN_DEX_IDS.map((id) => DEXES[id].name)).size, SHOWN_DEX_IDS.length, 'kein Name zweimal');
});

test('Agni (Mantle): PancakeSwap V3 mit dem ersten SwapRouter, ein Drittel der Gebühren behält das Protokoll', async () => {
  assert.equal(dexAdapter('agni'), AGNI_ADAPTER);
  assert.deepEqual([dexChainIds('agni'), keyedByTickSpacing('agni'), AGNI_ADAPTER.gauges, AGNI_ADAPTER.dynamicFee], [['5000'], false, false, undefined]);
  const tiers = { feeAmountTickSpacing: async (fee: bigint | number) => ([100, 500, 2500, 10000].includes(Number(fee)) ? 10n : 0n) };
  assert.deepEqual(await AGNI_ADAPTER.keys(tiers as never), [100, 500, 2500, 10000]);
  const data = AGNI_ADAPTER.swapData({ tokenIn: WETH, tokenOut: USDC, key: 500, recipient: ME, deadline: 99n, amountIn: 5n, amountOutMinimum: 4n });
  assert.equal(data.slice(0, 10), '0x414bf389', 'mit der Frist in den Parametern');
  assert.deepEqual([100, 500, 2500, 10000].map((fee) => lpShare('agni', fee, '5000')), [0.67, 0.66, 0.68, 0.68]);
  assert.equal(lpShare('pancake-v3', 100, '8453'), 0.88, 'PancakeSwap wie bisher');
  assert.ok(FEE_TIER_DEXES.has('agni') && appDex('agni', []));
  assert.equal(botDex({ project: 'agni-finance', chain: 'Mantle', poolMeta: '0.05%' }), 'agni');
  assert.equal(botDex({ project: 'agni-finance', chain: 'Base', poolMeta: '0.05%' }), undefined, 'dort gibt es keine Verträge');
});

test('KyberSwap nennt die Fabrik eines alten Aerodrome-Pools im Namen: jede die richtigen Verträge, gefunden über die Adresse', () => {
  // as KyberSwap answered on 31.12.2026 (WETH/USDC of the first factory), the same row under the names of the other two
  const row = (exchange: string, address: string) => ({
    address, earnFee: 705.066113, exchange, feeTier: 0.0169, volume: 4250715.228791, volume1d: 4250715.228791, volume7d: 27067193.659159, tvl: 1901507.618883,
    apr: 13.533952148779239, allApr: 13.533952148779239, allApr1d: 13.533952148779239, allApr7d: 12.1, lpApr: 13.533952148779239,
    tokens: [{ address: WETH, symbol: 'WETH' }, { address: USDC, symbol: 'USDC' }],
    chain: { id: 8453, name: 'base' },
  });
  const addresses = ['0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59', `0x${'2'.repeat(40)}`, `0x${'3'.repeat(40)}`] as const;
  const pools = parseKyberPools({ code: 0, data: { pools: [row('aerodromecl', addresses[0]), row('aerodromecl2', addresses[1]), row('aerodromecl3', addresses[2]), row('aerodrome', `0x${'4'.repeat(40)}`)] } });
  assert.deepEqual(pools.map(({ bot, address, dex }) => [bot, address, dex]), SETS.map((id, at) => [id, addresses[at], 'Aerodrome (alt)']));
  for (const pool of pools) {
    assert.ok(depositable(pool));
    assert.equal(DEX_PROJECTS[pool.bot!], pool.project);
    assert.equal(pool.tickSpacing, undefined, 'KyberSwap nennt ihn nicht');
    assert.equal(findPool(pools, { chainId: BASE, dex: pool.bot!, address: pool.address, tokens: pool.tokens! } as never), pool);
  }
  // DefiLlama names neither the pool nor the factory, and far too little of an APR: its entries are not for the bot
  assert.equal(botDex({ project: 'aerodrome-slipstream', chain: 'Base', poolMeta: 'CL100 - 0.05%' }), undefined);
  assert.equal(botDex({ project: 'velodrome-v3', chain: 'OP Mainnet', poolMeta: 'CL100' }), undefined);
  assert.deepEqual([dexName('aerodrome-slipstream'), dexName('velodrome-v3')], ['Aerodrome (alt)', 'Velodrome (alt)']);
});

test('die Suche fragt alle drei Position-Manager, jede Position kommt mit ihrem; schweigt die Chain, steht sie einmal da', async () => {
  const chains = walletChains(() => Date.now());
  const base = chains.on(BASE);
  base.positions.set('eins', { dex: 'aerodrome', owner: ME, liquidity: 9n, id: '7' });
  base.positions.set('drei', { dex: 'aerodrome-3', owner: ME, liquidity: 9n, id: '7' });
  base.positions.set('leer', { dex: 'aerodrome-2', owner: ME, liquidity: 0n, id: '8' });
  base.positions.set('fremd', { dex: 'aerodrome-2', owner: SOMEBODY, liquidity: 9n, id: '7' });
  const found = await engineOn(chains).findPositions('aerodrome');
  assert.deepEqual(found.found.map(({ dex, id, chainId, pair }) => [dex, id, chainId, pair]), [['aerodrome', '7', BASE, 'WETH/USDC'], ['aerodrome-3', '7', BASE, 'WETH/USDC']]);
  assert.deepEqual([found.failed, found.partial], [[], []]);
  base.silent = true;
  assert.deepEqual(await engineOn(chains).findPositions('aerodrome'), { found: [], failed: ['Base'], partial: [] });
  // the comparison with the wallet takes them in by itself, each with its own contracts
  base.silent = false;
  base.nonce = 3;
  const engine = engineOn(chains);
  // (a bot that only stands there: this test is about whose contracts it gets)
  const inside = engine as unknown as { createBot: (slot: { settings: { positionId: string } }) => unknown };
  const nothing = async () => undefined;
  inside.createBot = ({ settings: { positionId } }) => ({ currentTokenId: positionId, rebalanceOpen: false, userPending: false, init: nothing, refresh: nothing, tick: nothing, walletTokens: () => [], status: () => ({ tokenId: positionId, history: [], compound: { hours: 0, requested: false }, manualRequested: false }) });
  await engine.compare();
  assert.deepEqual(engine.status().slots.map(({ settings }) => [settings.dex, settings.positionId]).sort(), [['aerodrome', '7'], ['aerodrome-3', '7']]);
});

test('eine getippte Nummer: der Position-Manager, bei dem sie dieser Wallet gehört oder von ihr gestaked ist', async () => {
  const chains = walletChains(() => Date.now());
  const { positions } = chains.on(BASE);
  const engine = engineOn(chains);
  const setOf = (id: string, dex: DexId = 'aerodrome') => engine.setOf(BASE, id, dex);
  positions.set('a', { dex: 'aerodrome', owner: SOMEBODY, liquidity: 9n, id: '7' });
  positions.set('b', { dex: 'aerodrome-2', owner: ME, liquidity: 9n, id: '7' });
  assert.equal(await setOf('7'), 'aerodrome-2');
  // staked: the NFT is the gauge's, which knows whose it was
  positions.set('c', { dex: 'aerodrome', owner: SOMEBODY, liquidity: 9n, id: '9' });
  positions.set('d', { dex: 'aerodrome-3', owner: GAUGE, staker: ME, liquidity: 9n, id: '9' });
  assert.equal(await setOf('9'), 'aerodrome-3');
  // of others only: the first that knows it says so; unknown everywhere: the first
  positions.set('e', { dex: 'aerodrome-2', owner: SOMEBODY, liquidity: 9n, id: '11' });
  assert.deepEqual([await setOf('11'), await setOf('12')], ['aerodrome-2', 'aerodrome']);
  assert.equal(await engine.setOf('10', '7', 'velodrome'), 'velodrome');
  assert.equal(await setOf('7', 'uniswap-v3'), 'uniswap-v3');
  chains.on(BASE).silent = true;
  await assert.rejects(engineOn(chains).setOf(BASE, '7', 'aerodrome'), /antwortet gerade nicht|Keine Verbindung zu Base/);
});

test('eine Position im alten Gauge: Der Bot sagt, dass sie dort nichts verdient, nicht nur, dass sie nicht im Wallet liegt', async () => {
  const chains = walletChains(() => Date.now());
  chains.on(BASE).positions.set('5', { dex: 'aerodrome', owner: GAUGE, staker: ME, liquidity: 9n });
  const url = chains.urls(BASE)[0]!;
  const provider = new PostRpcProvider(url, chains.post, 8453n, { retryPauseMs: 1 });
  type Inside = { assertOwnership(position: object): Promise<void> };
  const bot = (dex: DexId, answers = provider) => new Rebalancer({ dex, compoundHours: 24, ...DEFAULT_CONTRACTS } as never, { chainId: 8453n, chainName: 'Base', provider: answers } as never, {} as never, {} as never, ME) as unknown as Inside;
  const at = (tokenId: bigint, mine = false) => ({ tokenId, pool: POOL, mine });
  const refused = async (run: Promise<void>, text: RegExp) => assert.rejects(run, (error) => error instanceof NotInWalletError && text.test(error.message));
  await refused(bot('aerodrome').assertOwnership(at(5n)), /^Position #5 liegt noch im alten Gauge\. Das zahlt seit dem 22\.10\.2026 nichts mehr, sie verdient dort nichts: Hole sie auf aerodrome\.finance heraus/);
  await refused(bot('velodrome').assertOwnership(at(5n)), /auf velodrome\.finance heraus/);
  await refused(bot('aerodrome').assertOwnership(at(6n)), /^Position #6 gehört nicht zur Wallet 0x/);
  await refused(bot('uniswap-v3').assertOwnership(at(5n)), /gehört nicht zur Wallet/);
  await bot('aerodrome').assertOwnership(at(5n, true));
  // a node that says nothing knows nothing of the gauge: no word about whose it is
  chains.on(BASE).silent = true;
  await assert.rejects(bot('aerodrome').assertOwnership(at(5n)), (error) => !(error instanceof NotInWalletError) && !(error instanceof PositionGoneError));
});
