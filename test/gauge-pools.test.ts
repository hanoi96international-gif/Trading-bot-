// The pools with a gauge read from the chain (src/gauge-pools.ts): a fake chain behind Multicall3 with a factory, pools,
// gauges and the tapes of Metadex, the numbers the finder makes of them and how they join DefiLlama's entries.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, type Provider, getAddress } from 'ethers';
import { ChainPools } from '../src/app/chain-pools.ts';
import { type GaugeDexTarget, type MulticallFn, gaugeFinderPools, gaugePoolNumbers, newScanMemory, poolDepthGauge, priceTokens, readMany, scanGaugePools, tapeGrowth, tapeRows } from '../src/gauge-pools.ts';
import { mergePools } from '../src/pool-sources.ts';
import { type FinderPool, type GaugeAprs, rangeApr } from '../src/pools.ts';
import { sqrtPriceAtTick } from '../src/math.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';

const multicall = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const abi = new Interface([
  'function factory() view returns (address)',
  'function allPoolsLength() view returns (uint256)',
  'function allPools(uint256) view returns (address)',
  'function clPoolTape() view returns (address)',
  'function gauge() view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick)',
  'function liquidity() view returns (uint128)',
  'function stakedLiquidity() view returns (uint128)',
  'function fee() view returns (uint24)',
  'function unstakedFee() view returns (uint24)',
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function gaugeFactory() view returns (address)',
  'function clGaugeTape() view returns (address)',
  'function getPool(address, address, int24) view returns (address)',
]);
const gaugeTape = new Interface([
  'function observe(address gauge, uint48[] secondsAgo) view returns (tuple(uint112 cumulativeEffective, uint112 cumulativeCredited, uint32 blockTimestamp)[])',
]);
const poolTape = new Interface([
  'function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 secondsPerStakedLiquidityCumulativeX128, uint40 blockTimestamp, uint32 swapCount, int24 closeTick, uint160 secondsPerLiquidityCumulativeX128, uint48 volatilityCorrob, uint120 cumulativeVolume0, uint120 cumulativeVolume1, uint120 cumulativeFee0, uint120 cumulativeFee1, uint120 cumulativeMevVolume0, uint120 cumulativeMevVolume1, uint120 cumulativeMevFee0, uint120 cumulativeMevFee1)[])',
]);

const at = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const NPM = at(1);
const FACTORY = at(2);
const POOL_TAPE = at(3);
const GAUGE_FACTORY = at(4);
const GAUGE_TAPE = at(5);
const WETH = at(10);
const USDC = at(11);
const TKN = at(12);
const AERO = at(13);
const JUNK = at(14);
const NOBODY = at(15);
const E18 = 10n ** 18n;
const E6 = 10n ** 6n;
const NOW = 1_800_000_000;
const DAY = 86_400;

/** Tick of a price (token1 per token0 in whole tokens). */
const tickOf = (price: number, decimals0: number, decimals1: number) => Math.round(Math.log(price * 10 ** (decimals1 - decimals0)) / Math.log(1.0001));

interface FakePool {
  address: string;
  gauge?: string;
  token0: string;
  token1: string;
  spacing: number;
  tick: number;
  liquidity: bigint;
  staked: bigint;
  balance0: bigint;
  balance1: bigint;
  /** AERO per day (whole). */
  emissions?: bigint;
  fees?: [bigint, bigint];
  volume?: [bigint, bigint];
  /** Looks like a pool of the factory and is none of it. */
  foreign?: boolean;
}

const tokens: Record<string, { symbol: string; decimals: number }> = {
  [WETH]: { symbol: 'WETH', decimals: 18 },
  [USDC]: { symbol: 'USDC', decimals: 6 },
  [TKN]: { symbol: 'TKN', decimals: 18 },
  [AERO]: { symbol: 'AERO', decimals: 18 },
  [JUNK]: { symbol: 'JUNK', decimals: 18 },
  [NOBODY]: { symbol: 'NOBODY', decimals: 18 },
};

/** `past`: the liquidity (staked, all) of the first pool that lay at the price up to so many seconds ago, the newest first. */
function fakeChain(past: { seconds: number; staked: number; active: number }[] = []) {
  const pools: FakePool[] = [
    {
      // WETH/USDC CL100 at 2,000 $: 200,000 $ WETH and 200,000 $ USDC, 1,000 AERO a day, 2,000 $ fees a day
      address: at(20),
      gauge: at(30),
      token0: WETH,
      token1: USDC,
      spacing: 100,
      tick: tickOf(2000, 18, 6),
      liquidity: 10n ** 15n,
      staked: 6n * 10n ** 14n,
      balance0: 100n * E18,
      balance1: 200_000n * E6,
      emissions: 1000n,
      fees: [E18 / 2n, 1000n * E6],
      volume: [50n * E18, 100_000n * E6],
    },
    // no gauge: not read further
    { address: at(21), token0: WETH, token1: USDC, spacing: 1, tick: 0, liquidity: 0n, staked: 0n, balance0: 0n, balance1: 0n },
    {
      // TKN/WETH CL200 at 0.001 WETH (2 $): its price comes over WETH
      address: at(22),
      gauge: at(31),
      token0: TKN,
      token1: WETH,
      spacing: 200,
      tick: tickOf(0.001, 18, 18),
      liquidity: 10n ** 20n,
      staked: 10n ** 20n,
      balance0: 5000n * E18,
      balance1: 5n * E18,
      emissions: 100n,
      fees: [0n, 0n],
      volume: [0n, 0n],
    },
    {
      // AERO/USDC CL200 at 0.5 $: the price of the rewards
      address: at(23),
      gauge: at(32),
      token0: AERO,
      token1: USDC,
      spacing: 200,
      tick: tickOf(0.5, 18, 6),
      liquidity: 10n ** 18n,
      staked: 0n,
      balance0: 20_000n * E18,
      balance1: 10_000n * E6,
      emissions: 0n,
      fees: [0n, 0n],
      volume: [0n, 0n],
    },
    {
      // two tokens without a price: no numbers
      address: at(24),
      gauge: at(33),
      token0: JUNK,
      token1: NOBODY,
      spacing: 200,
      tick: 0,
      liquidity: 10n ** 18n,
      staked: 10n ** 18n,
      balance0: E18,
      balance1: E18,
      emissions: 10n,
    },
  ];
  const byAddress = new Map(pools.map((pool) => [pool.address, pool]));
  const byGauge = new Map(pools.filter((pool) => pool.gauge).map((pool) => [pool.gauge!, pool]));
  const calls: string[] = [];
  const answer = (to: string, data: string): string => {
    to = getAddress(to);
    if (to === GAUGE_TAPE) {
      const [gauge, ago] = gaugeTape.decodeFunctionData('observe', data) as unknown as [string, bigint[]];
      const pool = byGauge.get(getAddress(gauge))!;
      const perDay = (pool.emissions ?? 0n) * E18;
      return gaugeTape.encodeFunctionResult('observe', [
        ago.map((seconds) => [perDay * 10n - (perDay * seconds) / BigInt(DAY), 0n, NOW - Number(seconds)]),
      ]);
    }
    if (to === POOL_TAPE) {
      const [address, ago] = poolTape.decodeFunctionData('observe', data) as unknown as [string, bigint[]];
      const pool = byAddress.get(getAddress(address))!;
      const [fee0, fee1] = pool.fees ?? [0n, 0n];
      const [volume0, volume1] = pool.volume ?? [0n, 0n];
      const row = (seconds: bigint) => {
        const back = (perDay: bigint) => perDay * 10n - (perDay * seconds) / BigInt(DAY);
        // seconds per liquidity over all of the past, up to `seconds` ago
        const per = (field: 'staked' | 'active') => {
          if (pool !== pools[0]) return 0n;
          let [sum, from] = [0, 0];
          for (const part of past) {
            sum += Math.max(0, part.seconds - Math.max(from, Number(seconds))) / part[field];
            from = part.seconds;
          }
          return BigInt(Math.round(sum * 2 ** 128));
        };
        return [per('staked'), NOW - Number(seconds), 0, 0, per('active'), 0n, back(volume0), back(volume1), back(fee0), back(fee1), 0n, 0n, 0n, 0n];
      };
      return poolTape.encodeFunctionResult('observe', [ago.map(row)]);
    }
    const call = abi.parseTransaction({ data });
    if (!call) throw new Error('unknown call');
    calls.push(call.name);
    const result = (value: unknown) => abi.encodeFunctionResult(call.name, Array.isArray(value) ? value : [value]);
    if (to === NPM && call.name === 'factory') return result(FACTORY);
    if (to === FACTORY) {
      if (call.name === 'allPoolsLength') return result(pools.length);
      if (call.name === 'allPools') return result(pools[Number(call.args[0])]!.address);
      if (call.name === 'clPoolTape') return result(POOL_TAPE);
      if (call.name === 'getPool') return result(pools.find((pool) => !pool.foreign && pool.token0 === call.args[0] && pool.token1 === call.args[1] && BigInt(pool.spacing) === call.args[2])?.address ?? '0x0000000000000000000000000000000000000000');
    }
    if (to === GAUGE_FACTORY && call.name === 'clGaugeTape') return result(GAUGE_TAPE);
    if (byGauge.has(to) && call.name === 'gaugeFactory') return result(GAUGE_FACTORY);
    const pool = byAddress.get(to);
    if (pool) {
      switch (call.name) {
        case 'gauge':
          return result(pool.gauge ?? '0x0000000000000000000000000000000000000000');
        case 'token0':
          return result(pool.token0);
        case 'token1':
          return result(pool.token1);
        case 'tickSpacing':
          return result(pool.spacing);
        case 'slot0':
          return result([sqrtPriceX96AtTick(pool.tick), pool.tick]);
        case 'liquidity':
          return result(pool.liquidity);
        case 'stakedLiquidity':
          return result(pool.staked);
        case 'fee':
          return result(500);
        case 'unstakedFee':
          return result(100_000);
      }
    }
    const token = tokens[to];
    if (token) {
      if (call.name === 'symbol') return result(token.symbol);
      if (call.name === 'decimals') return result(token.decimals);
      if (call.name === 'balanceOf') {
        const holder = byAddress.get(getAddress(call.args[0] as string));
        if (!holder) return result(0n);
        return result(holder.token0 === to ? holder.balance0 : holder.token1 === to ? holder.balance1 : 0n);
      }
    }
    throw new Error(`no ${call.name} at ${to}`);
  };
  const call: MulticallFn = async (data) => {
    const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    const rows = list.map(([to, , callData]) => {
      try {
        return [true, answer(to, callData)];
      } catch {
        return [false, '0x'];
      }
    });
    return multicall.encodeFunctionResult('aggregate3', [rows]);
  };
  return { call, calls, pools, byAddress };
}

const target: GaugeDexTarget = { chainId: '8453', dex: 'aero', positionManager: NPM, rewardToken: AERO, stables: [USDC] };
const names = { chain: 'Base', project: 'aero-slipstream', reward: 'AERO', url: (address: string) => `https://app.aero.xyz/pools/8453-${address}` };

test('reads the pools with a gauge, their tokens and prices; what never changes only once', async () => {
  const chain = fakeChain();
  const memory = newScanMemory();
  const scan = await scanGaugePools(chain.call, target, memory, NOW * 1000);
  assert.equal(scan.poolCount, 5);
  assert.deepEqual(
    scan.pools.map((pool) => pool.address),
    [at(20), at(22), at(23), at(24)],
  );
  const price = (token: string) => scan.prices.get(token.toLowerCase());
  assert.equal(price(USDC), 1);
  assert.ok(Math.abs(price(WETH)! - 2000) < 1, `WETH ${price(WETH)}`);
  assert.ok(Math.abs(price(TKN)! - 2) < 0.01, `TKN ${price(TKN)}`);
  assert.ok(Math.abs(price(AERO)! - 0.5) < 0.001, `AERO ${price(AERO)}`);
  assert.equal(price(JUNK), undefined);
  const weth = scan.pools[0]!;
  assert.ok(Math.abs(weth.emissionsPerSecond! / 1e18 - 1000 / DAY) < 1e-9);
  assert.equal(weth.unstakedFee, 0.1);
  // the second reading asks only for what can change
  const first = chain.calls.length;
  chain.calls.length = 0;
  await scanGaugePools(chain.call, target, memory, NOW * 1000);
  for (const name of ['factory', 'allPools', 'token0', 'token1', 'tickSpacing', 'symbol', 'decimals']) {
    assert.ok(!chain.calls.includes(name), `${name} read again`);
  }
  assert.ok(chain.calls.length < first);
});

test('a few pools alone: only they are asked about, the same numbers, and none the factory does not know', async () => {
  const chain = fakeChain();
  const all = await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000);
  const memory = newScanMemory();
  chain.calls.length = 0;
  // (at(21) has no gauge)
  const few = await scanGaugePools(chain.call, target, memory, NOW * 1000, [at(22).toLowerCase(), at(21), at(22)]);
  assert.deepEqual(few.pools, all.pools.filter((pool) => pool.address === at(22)));
  assert.ok(!chain.calls.includes('allPools'), 'die Liste aller Pools ist nicht nötig');
  assert.equal(chain.calls.filter((name) => name === 'slot0').length, 1);
  assert.equal(memory.pools.size, 0, 'der große Durchgang liest sie weiter ganz');
  // a contract that answers like a pool, with a gauge of its own making
  const copy = { ...chain.pools[0]!, address: at(99), foreign: true };
  chain.byAddress.set(copy.address, copy);
  assert.deepEqual((await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000, [at(99)])).pools, []);
  // DEXes whose farms stand in a list of all of them
  await assert.rejects(scanGaugePools(chain.call, { ...target, voter: at(50) }, newScanMemory(), NOW * 1000, [at(22)]), /einzelne Pools/);
});

test('the chains one by one: each told as it is read, the pools on screen before them, AERO from the oracle', async () => {
  const chain = fakeChain();
  const seen: string[] = [];
  let destroyed = 0;
  // OP Mainnet: no pool there says what AERO costs
  const optimism: GaugeDexTarget = { ...target, chainId: '10' };
  const other = fakeChain();
  other.pools.splice(3, 1);
  const provider = (chainId: string) => ({ call: async ({ data }: { data: string }) => (seen.push(chainId), (chainId === '10' ? other : chain).call(data)), getBlockNumber: () => Promise.reject(new Error('alt')), destroy: () => void destroyed++ }) as unknown as Provider;
  const asked: string[] = [];
  const prices: Record<string, number> = { [AERO]: 0.5, [WETH]: 2000, [TKN]: 2 };
  const pools = new ChainPools(() => [target, optimism], provider, async (chainId, token) => (asked.push(`${chainId} ${token}`), chainId === '10' && getAddress(token) === AERO ? undefined : prices[getAddress(token)]));
  const few: FinderPool[] = [];
  await pools.few([{ bot: 'aero', chainId: '10', address: at(22) }, { bot: 'uniswap-v3', chainId: '8453', address: at(20) }, { bot: 'aero', chainId: '8453', address: 'x' }], (found) => few.push(...found));
  assert.deepEqual(few.map((pool) => [pool.chainId, pool.address]), [['10', at(22)]]);
  assert.deepEqual([...new Set(seen)], ['10'], 'Base wird dafür nicht gefragt');
  assert.ok(few[0]!.gauge!.rewardsUsdYear! > 0, 'mit dem Kurs von AERO');
  assert.equal(destroyed, 1);
  assert.ok(asked.includes(`8453 ${AERO}`));
  const told: FinderPool[][] = [];
  const { pools: all, failed } = await pools.read((found) => void told.push([...found]));
  assert.deepEqual(failed, []);
  assert.equal(told.length, 2, 'jede Chain für sich gemeldet');
  assert.deepEqual(told.flat().map((pool) => pool.id).sort(), all.map((pool) => pool.id).sort());
  const same = all.find((pool) => pool.chainId === '10' && pool.address === at(22))!;
  assert.ok(Math.abs(same.gauge!.rewardsUsdYear! / few[0]!.gauge!.rewardsUsdYear! - 1) < 0.01);
  // Base is silent: the others are there all the same
  const quiet = new ChainPools(() => [target, optimism], (chainId) => (chainId === '8453' ? ({ call: () => Promise.reject(new Error('stumm')), destroy: () => undefined } as unknown as Provider) : provider(chainId)));
  const rest = await quiet.read();
  assert.equal(rest.failed.length, 1);
  assert.ok(rest.pools.length > 0 && rest.pools.every((pool) => pool.chainId === '10'));
  // silent only later: its pools stay as they were
  let down = false;
  const later = new ChainPools(() => [target, optimism], (chainId) => (down && chainId === '8453' ? ({ call: () => Promise.reject(new Error('stumm')), destroy: () => undefined } as unknown as Provider) : provider(chainId)));
  const before = await later.read();
  down = true;
  const after = await later.read();
  assert.equal(after.failed.length, 1);
  assert.deepEqual(after.pools.map((pool) => pool.id).sort(), before.pools.map((pool) => pool.id).sort());
});

test('the tapes read by hand are what ethers reads, and no answer of them is none', () => {
  const big = (bits: number, n: number) => (1n << BigInt(bits)) - BigInt(n);
  const rows = Array.from({ length: 25 }, (_, n) => [big(160, n + 1), 1_800_000_000 - n, n, -n, big(160, 7 * n + 2), big(48, n + 1), big(120, n + 1), BigInt(n), big(120, 3 * n + 1), 5n * BigInt(n), 1n, 2n, 3n, 4n]);
  const data = poolTape.encodeFunctionResult('observe', [rows]);
  const [theirs] = poolTape.decodeFunctionResult('observe', data) as unknown as [bigint[][]];
  const bits = [160, 40, 32, 24, 160, 48, 120, 120, 120, 120, 120, 120, 120, 120];
  const ours = tapeRows(data, 14)!;
  assert.equal(ours.length, 25);
  ours.forEach((row, n) => bits.forEach((size, column) => column !== 3 && assert.equal(row(column, size), theirs[n]![column], `Zeile ${n}, Spalte ${column}`)));
  assert.equal(tapeRows(undefined, 14), undefined);
  assert.equal(tapeRows('0x', 14), undefined);
  assert.equal(tapeRows(data.slice(0, -64), 14), undefined, 'abgeschnitten');
  assert.equal(tapeRows(`0x${'0'.repeat(62)}40${data.slice(66)}`, 14), undefined, 'keine Liste');
  assert.deepEqual(tapeRows(poolTape.encodeFunctionResult('observe', [[]]), 14), []);
});

test('the numbers of a pool: TVL, rewards and fees of a year, volume, APR of the narrowest range', async () => {
  const chain = fakeChain();
  const scan = await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000);
  const numbers = gaugePoolNumbers(scan.pools[0]!, scan)!;
  assert.ok(Math.abs(numbers.tvlUsd - 400_000) < 300, `TVL ${numbers.tvlUsd}`);
  // 1,000 AERO a day at 0.5 $
  assert.ok(Math.abs(numbers.rewardsUsdYear! - 182_500) < 200, `rewards ${numbers.rewardsUsdYear}`);
  // 0.5 WETH and 1,000 USDC a day, less the 10 % of unstaked fees for the voters
  assert.ok(Math.abs(numbers.lpFeesUsdYear! - 2000 * 365 * 0.9) < 1000, `fees ${numbers.lpFeesUsdYear}`);
  // the tape counts both sides of a swap
  assert.ok(Math.abs(numbers.volumeUsdDay! - 100_000) < 100, `volume ${numbers.volumeUsdDay}`);
  // the staked liquidity over one tick spacing around the price, by hand
  const read = scan.pools[0]!;
  const low = Math.floor(read.tick / 100) * 100;
  const sqrtP = sqrtPriceAtTick(read.tick);
  const sqrtA = sqrtPriceAtTick(low);
  const sqrtB = sqrtPriceAtTick(low + 100);
  const unit = ((sqrtB - sqrtP) / (sqrtP * sqrtB) / 1e18) * 2000 + ((sqrtP - sqrtA) / 1e6) * 1;
  const expected = (numbers.rewardsUsdYear! / (6e14 * unit)) * 100;
  assert.ok(Math.abs(numbers.tickApr! / expected - 1) < 0.01, `tick ${numbers.tickApr} vs ${expected}`);
  // wider ranges need more money for the same liquidity (±0.5 % on CL100 with the price near a step's bound is
  // two steps around it, as the bot would make it: rangeFromPercent)
  const narrow = numbers.liquidityUsd(0.5);
  const wide = numbers.liquidityUsd(10);
  assert.ok(wide.staked > narrow.staked * 5, `${wide.staked} vs ${narrow.staked}`);
  assert.ok(Math.abs(narrow.active / narrow.staked - 1e15 / 6e14) < 1e-9);
});

test('the liquidity a new position meets: the mean of the last hour, 6 hours and the day, not the moment (Aero)', async () => {
  const H = 3_600;
  const read = async (past: { seconds: number; staked: number; active: number }[]) => (await scanGaugePools(fakeChain(past).call, target, newScanMemory(), NOW * 1000)).pools[0]!;
  // the managers of the large positions have just moved them away from the price: 6e14 staked now, 3e15 before
  const moved = await read([{ seconds: 24 * H, staked: 3e15, active: 5e15 }]);
  assert.ok(Math.abs(moved.usualStaked! / 3e15 - 1) < 1e-6 && Math.abs(moved.usualLiquidity! / 5e15 - 1) < 1e-6, `${moved.usualStaked} ${moved.usualLiquidity}`);
  // one hour of 1e15 after 23 of 3e15: harmonic in time, then over the three windows
  const mixed = await read([{ seconds: H, staked: 1e15, active: 5e15 }, { seconds: 24 * H, staked: 3e15, active: 5e15 }]);
  const six = 6 / (1 / 1e15 + 5 / 3e15);
  const day = 24 / (1 / 1e15 + 23 / 3e15);
  assert.ok(Math.abs(mixed.usualStaked! / (3 / (1 / 1e15 + 1 / six + 1 / day)) - 1) < 1e-6, String(mixed.usualStaked));
  // hardly anything there until just now: an eighth of what lies there now, at least
  assert.equal((await read([{ seconds: 24 * H, staked: 1e10, active: 1e15 }])).usualStaked, 6e14 / 8);
  // no tape of it: the moment's
  assert.equal((await read([])).usualStaked, undefined);
  // the finder's numbers reckon with it
  const scan = await scanGaugePools(fakeChain([{ seconds: 24 * H, staked: 3e15, active: 5e15 }]).call, target, newScanMemory(), NOW * 1000);
  const plain = await scanGaugePools(fakeChain().call, target, newScanMemory(), NOW * 1000);
  const [usual, moment] = [scan, plain].map((each) => gaugePoolNumbers(each.pools[0]!, each)!);
  assert.ok(Math.abs(moment!.liquidityUsd(3.5).staked / usual!.liquidityUsd(3.5).staked - 0.2) < 1e-6);
  assert.equal(usual!.tickApr, moment!.tickApr, 'die Zahl von aero.xyz bleibt die des Augenblicks');
});

test('"Ohne Staken" by what the pool booked: from its growth, or the tape hour by hour; not where all of it is staked', async () => {
  const H = 3_600;
  // 23 hours with 5e15 at the price, the last one with 1e15
  const chain = fakeChain([{ seconds: H, staked: 1e14, active: 1e15 }, { seconds: 24 * H, staked: 1e14, active: 5e15 }]);
  const scan = await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000);
  const growth = await tapeGrowth(chain.call, scan);
  assert.equal(growth.length, scan.pools.length);
  // the fees of a day in 24 even parts, less the voters' 10 %
  const part = (1000e6 * 0.9) / 24;
  assert.ok(Math.abs(growth[0]!.growth1 / (part / 1e15 + (23 * part) / 5e15) - 1) < 1e-6, String(growth[0]!.growth1));
  assert.deepEqual(growth.slice(1), [undefined, undefined, undefined], 'ohne Gebühren kein Band');
  assert.deepEqual(await tapeGrowth(chain.call, { pools: scan.pools }), [undefined, undefined, undefined, undefined]);
  scan.pools[0]!.growth = growth[0]!;
  const numbers = gaugePoolNumbers(scan.pools[0]!, scan)!;
  const usd = (growth[0]!.growth0 / 1e18) * 2000 + growth[0]!.growth1 / 1e6;
  const { active, bookedApr } = numbers.liquidityUsd(3.5);
  assert.ok(Math.abs(bookedApr! / (((usd * 365) / (active / scan.pools[0]!.usualLiquidity!)) * 100) - 1) < 1e-3, String(bookedApr));
  const entry = gaugeFinderPools(scan, names, 10_000)[0]!;
  assert.ok(entry.gauge!.ranges.every((range) => range.bookedApr! > 0));
  assert.ok(Math.abs(rangeApr(entry.gauge!, 3.5, 0.01, false)! / bookedApr! - 1) < 1e-3);
  // everything staked: nothing ever grew for the unstaked, but a new one would earn: the fees over the liquidity
  const full = { ...scan.pools[0]!, stakedLiquidity: scan.pools[0]!.liquidity, growth: { growth0: 0, growth1: 0 } };
  assert.equal(gaugePoolNumbers(full, scan)!.liquidityUsd(3.5).bookedApr, undefined);
});

test('finder entries: DefiLlama-like APR over the whole TVL, the APR by range on top', async () => {
  const chain = fakeChain();
  const scan = await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000);
  const pools = gaugeFinderPools(scan, names, 1000);
  // JUNK/NOBODY has no price
  assert.deepEqual(
    pools.map((pool) => pool.pair),
    ['WETH/USDC', 'TKN/WETH', 'AERO/USDC'],
  );
  const pool = pools[0]!;
  assert.equal(pool.id, `chain:8453:${at(20).toLowerCase()}`);
  assert.equal(pool.bot, 'aero');
  assert.equal(pool.tickSpacing, 100);
  assert.equal(pool.address, at(20));
  assert.deepEqual(pool.sources, ['chain']);
  assert.equal(pool.dex, 'Aero');
  // rewards 182,500 $ over 400,000 $; fees only for the 40 % unstaked: 657,000 $ × 0.4 over 400,000 $
  assert.ok(Math.abs(pool.apyReward! - 45.6) < 0.2, `reward ${pool.apyReward}`);
  assert.ok(Math.abs(pool.apyBase! - 65.7) < 0.3, `base ${pool.apyBase}`);
  assert.ok(Math.abs(pool.apy - pool.apyReward! - pool.apyBase!) < 0.01);
  const gauge = pool.gauge!;
  assert.equal(gauge.reward, 'AERO');
  assert.equal(gauge.stakedShare, 0.6);
  assert.deepEqual(
    gauge.ranges.map((range) => range.percent),
    [0.5, 1.5, 3.5, 10],
  );
  // a position of 1,000 $ gets its share next to the money already there
  const range = gauge.ranges[1]!;
  const apr = rangeApr(gauge, 1.5, 1000, true)!;
  assert.ok(Math.abs(apr - (gauge.rewardsUsdYear! / (range.stakedUsd + 1000)) * 100) < 1e-6);
  assert.ok(rangeApr(gauge, 0.5, 1000, true)! > apr);
  assert.ok(rangeApr(gauge, 10, 1000, true)! < apr);
  assert.ok(gauge.tick! > rangeApr(gauge, 0.5, 1000, true)!);
  // unstaked: the fees for a share of all the liquidity there
  assert.ok(Math.abs(rangeApr(gauge, 1.5, 1000, false)! - (gauge.feesUsdYear! / (range.activeUsd + 1000)) * 100) < 1e-6);
  // the pool without staked liquidity: no APR of the narrowest range (nothing staked there)
  assert.equal(pools[2]!.gauge!.stakedShare, 0);
  assert.equal(pools[2]!.gauge!.tick, undefined);
  assert.ok(pools[1]!.gauge!.tick! > 0);
});

test('rangeApr: the nearest width, scaled; a position alone gets all of it', () => {
  const gauge: GaugeAprs = {
    tick: 5000,
    rewardsUsdYear: 10_000,
    feesUsdYear: 2_000,
    ranges: [
      { percent: 0.5, stakedUsd: 0, activeUsd: 1000 },
      { percent: 1.5, stakedUsd: 0, activeUsd: 3000 },
    ],
    stakedShare: 0,
    reward: 'AERO',
  };
  // nobody staked: 10,000 $ a year for 1,000 $
  assert.equal(rangeApr(gauge, 1.5, 1000, true), 1000);
  // 3,000 $ of liquidity at ±1.5 %, 6,000 $ at ±3 %
  assert.equal(rangeApr(gauge, 1.5, 1000, false), 50);
  assert.ok(Math.abs(rangeApr(gauge, 3, 1000, false)! - (2000 / 7000) * 100) < 1e-9);
  assert.equal(rangeApr({ ...gauge, feesUsdYear: undefined }, 1.5, 1000, false), undefined);
  assert.equal(rangeApr(gauge, 0, 1000, true), undefined);
});

test('prices go from the stablecoins from pool to pool, not over thin pools', () => {
  const meta = new Map(Object.entries(tokens));
  const pool = (token0: string, token1: string, tick: number, balance0: bigint, balance1: bigint) => ({
    address: at(99),
    gauge: at(98),
    token0,
    token1,
    tickSpacing: 100,
    sqrtPriceX96: sqrtPriceX96AtTick(tick),
    tick,
    liquidity: 1n,
    stakedLiquidity: 0n,
    fee: 500,
    unstakedFee: 0,
    balance0,
    balance1,
  });
  // only 100 $ of USDC in the pool of TKN: no price; WETH over its deep pool
  const prices = priceTokens(
    [pool(WETH, USDC, tickOf(2000, 18, 6), 10n * E18, 20_000n * E6), pool(TKN, USDC, tickOf(5, 18, 6), 10n * E18, 100n * E6)],
    meta,
    [USDC],
  );
  assert.ok(Math.abs(prices.get(WETH.toLowerCase())! - 2000) < 1);
  assert.equal(prices.get(TKN.toLowerCase()), undefined);
});

test('readMany splits a batch the node refuses and leaves failed calls undefined', async () => {
  let largest = 0;
  const call: MulticallFn = async (data) => {
    const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    if (list.length > 60) throw new Error('out of gas');
    largest = Math.max(largest, list.length);
    return multicall.encodeFunctionResult('aggregate3', [list.map(([, , callData]) => (callData === '0x01' ? [false, '0x'] : [true, callData]))]);
  };
  const calls = Array.from({ length: 200 }, (_, index) => ({ to: NPM, data: index === 7 ? '0x01' : `0x${index.toString(16).padStart(4, '0')}` }));
  const results = await readMany(call, calls);
  assert.equal(results.length, 200);
  assert.equal(results[7], undefined);
  assert.equal(results[8], '0x0008');
  assert.equal(results[199], '0x00c7');
  assert.ok(largest <= 60);
  // a node that refuses even small batches: an error
  await assert.rejects(readMany(async () => Promise.reject(new Error('down')), calls.slice(0, 10)));
});

test('the pools read from the chain enrich DefiLlama\'s entry of the same pool and add the ones it lacks', async () => {
  const chain = fakeChain();
  const scan = await scanGaugePools(chain.call, target, newScanMemory(), NOW * 1000);
  const fromChain = gaugeFinderPools(scan, names, 1000);
  const llama: FinderPool = {
    id: 'llama-weth-usdc-100',
    chain: 'Base',
    chainId: '8453',
    project: 'aero-slipstream',
    dex: 'Aero',
    pair: 'WETH-USDC',
    tokens: [WETH, USDC],
    tickSpacing: 100,
    poolMeta: 'CL100 - dynamic fee',
    categories: ['crypto'],
    kind: 'ETH/USD',
    tvlUsd: 410_000,
    apy: 120,
    apyBase: 20,
    apyReward: 100,
    bot: 'aero',
    url: 'https://defillama.com/yields/pool/llama-weth-usdc-100',
  };
  // another tick spacing of the same pair stays apart
  const other: FinderPool = { ...llama, id: 'llama-weth-usdc-50', tickSpacing: 50, poolMeta: 'CL50 - dynamic fee' };
  const merged = mergePools([llama, other], [fromChain]);
  const entry = merged.find((pool) => pool.id === llama.id)!;
  // DefiLlama's fees stay, the rewards are the gauge's (far from DefiLlama's 100 % here)
  assert.deepEqual([entry.tvlUsd, entry.apyBase], [410_000, 20]);
  const paid = (entry.gauge!.rewardsUsdYear! / 410_000) * 100;
  assert.ok(paid > 0 && Math.abs(entry.apyReward! - paid) < 1e-9 && Math.abs(entry.apy - 20 - paid) < 1e-9, `${entry.apyReward} ${paid}`);
  assert.equal(entry.address, at(20));
  assert.ok(entry.gauge);
  assert.deepEqual(entry.sources, ['defillama', 'chain']);
  assert.equal(merged.find((pool) => pool.id === other.id)!.gauge, undefined);
  // TKN/WETH and AERO/USDC are not on DefiLlama: their own entries
  assert.deepEqual(
    merged.filter((pool) => pool.sources?.[0] === 'chain').map((pool) => pool.pair),
    ['TKN/WETH', 'AERO/USDC'],
  );
});

test('up.: the reward rate of the gauge until the end of its period', async () => {
  const rateAbi = new Interface(['function rewardRate() view returns (uint256)', 'function periodFinish() view returns (uint256)']);
  const chain = fakeChain();
  const call: MulticallFn = async (data) => {
    const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    const own = list.map(([to, , callData]) => {
      const parsed = rateAbi.parseTransaction({ data: callData });
      if (!parsed) return undefined;
      const gauge = getAddress(to);
      // the gauge of WETH/USDC pays until tomorrow, the one of TKN/WETH ended yesterday
      if (parsed.name === 'rewardRate') return rateAbi.encodeFunctionResult('rewardRate', [gauge === at(30) ? E18 : 5n * E18]);
      return rateAbi.encodeFunctionResult('periodFinish', [gauge === at(30) ? NOW + DAY : NOW - DAY]);
    });
    const inner = multicall.decodeFunctionResult('aggregate3', await chain.call(data))[0] as [boolean, string][];
    return multicall.encodeFunctionResult('aggregate3', [inner.map((row, index) => (own[index] ? [true, own[index]] : [row[0], row[1]]))]);
  };
  const scan = await scanGaugePools(call, { ...target, dex: 'up', classic: true }, newScanMemory(), NOW * 1000);
  const byAddress = new Map(scan.pools.map((pool) => [pool.address, pool]));
  assert.equal(byAddress.get(at(20))!.emissionsPerSecond, 1e18);
  assert.equal(byAddress.get(at(22))!.emissionsPerSecond, 0);
  // no tapes at the first Slipstream: no fees, no volume
  assert.equal(byAddress.get(at(20))!.fees0PerDay, undefined);
  const pools = gaugeFinderPools(scan, { ...names, project: 'up', reward: 'UP' }, 1000);
  const entry = pools.find((pool) => pool.address === at(20))!;
  assert.equal(entry.bot, 'up');
  assert.equal(entry.apyBase, undefined);
  assert.equal(entry.gauge!.feesUsdYear, undefined);
  assert.equal(entry.gauge!.reward, 'UP');
});

test('PancakeSwap: the CAKE farms of the MasterChef, their rate while the period runs, fees kept in the farm', async () => {
  const chefAbi = new Interface([
    'function poolLength() view returns (uint256)',
    'function poolInfo(uint256 pid) view returns (uint256 allocPoint, address v3Pool, address token0, address token1, uint24 fee, uint256 totalLiquidity, uint256 totalBoostLiquidity)',
    'function getLatestPeriodInfo(address pool) view returns (uint256 cakePerSecond, uint256 endTime)',
    'function lmPool() view returns (address)',
    'function lmLiquidity() view returns (uint128)',
    'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)',
  ]);
  const CHEF = at(40);
  const USDT = at(41);
  const WBNB = at(42);
  const CAKE = at(43);
  const meta: Record<string, { symbol: string; decimals: number }> = {
    [USDT]: { symbol: 'USDT', decimals: 18 },
    [WBNB]: { symbol: 'WBNB', decimals: 18 },
    [CAKE]: { symbol: 'Cake', decimals: 18 },
  };
  // pid 1: USDT/WBNB at 600 $ with 1 CAKE a second (×1e12), pid 2: no allocation points, pid 3: CAKE/USDT at 2 $,
  // period over
  const farms = [
    { pool: at(50), lm: at(60), alloc: 100n, token0: USDT, token1: WBNB, fee: 500, spacing: 10, price: 1 / 600, b0: 600_000n * E18, b1: 1000n * E18, rate: 10n ** 30n, end: NOW + 3600, liquidity: 10n ** 22n, lmLiquidity: 9n * 10n ** 21n },
    { pool: at(51), lm: at(61), alloc: 0n, token0: USDT, token1: WBNB, fee: 100, spacing: 1, price: 1 / 600, b0: 0n, b1: 0n, rate: 0n, end: 0, liquidity: 0n, lmLiquidity: 0n },
    { pool: at(52), lm: at(62), alloc: 50n, token0: CAKE, token1: USDT, fee: 2500, spacing: 50, price: 2, b0: 100_000n * E18, b1: 200_000n * E18, rate: 10n ** 30n, end: NOW - 1, liquidity: 10n ** 22n, lmLiquidity: 5n * 10n ** 21n },
  ];
  const byPool = new Map(farms.map((farm) => [farm.pool, farm]));
  const byLm = new Map(farms.map((farm) => [farm.lm, farm]));
  let requests = 0;
  const call: MulticallFn = async (data) => {
    requests++;
    const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    const rows = list.map(([rawTo, , callData]) => {
      const to = getAddress(rawTo);
      const parsed = chefAbi.parseTransaction({ data: callData }) ?? abi.parseTransaction({ data: callData });
      if (!parsed) return [false, '0x'];
      const farm = byPool.get(to);
      const answer = (iface: Interface, values: unknown[]) => [true, iface.encodeFunctionResult(parsed.name, values)];
      if (to === CHEF && parsed.name === 'poolLength') return answer(chefAbi, [farms.length]);
      if (to === CHEF && parsed.name === 'poolInfo') {
        const each = farms[Number(parsed.args[0]) - 1]!;
        return answer(chefAbi, [each.alloc, each.pool, each.token0, each.token1, each.fee, 0n, 0n]);
      }
      if (to === CHEF && parsed.name === 'getLatestPeriodInfo') {
        const each = byPool.get(getAddress(parsed.args[0] as string))!;
        return answer(chefAbi, [each.rate, each.end]);
      }
      if (farm && parsed.name === 'tickSpacing') return answer(abi, [farm.spacing]);
      if (farm && parsed.name === 'lmPool') return answer(chefAbi, [farm.lm]);
      if (farm && parsed.name === 'slot0') {
        const tick = tickOf(farm.price, 18, 18);
        // PancakeV3Pool: 34 % of a swap's fee to the protocol at 0.05 % (both directions), 32 % at 0.25 %; the third
        // farm answers like a pool without the protocol's word
        if (farm.fee === 2500) return answer(abi, [sqrtPriceX96AtTick(tick), tick]);
        return answer(chefAbi, [sqrtPriceX96AtTick(tick), tick, 0, 1, 1, 3400 + 3400 * 65536, true]);
      }
      if (farm && parsed.name === 'liquidity') return answer(abi, [farm.liquidity]);
      if (byLm.has(to) && parsed.name === 'lmLiquidity') return answer(chefAbi, [byLm.get(to)!.lmLiquidity]);
      if (meta[to] && parsed.name === 'symbol') return answer(abi, [meta[to]!.symbol]);
      if (meta[to] && parsed.name === 'decimals') return answer(abi, [meta[to]!.decimals]);
      if (meta[to] && parsed.name === 'balanceOf') {
        const each = byPool.get(getAddress(parsed.args[0] as string))!;
        return answer(abi, [to === each.token0 ? each.b0 : each.b1]);
      }
      return [false, '0x'];
    });
    return multicall.encodeFunctionResult('aggregate3', [rows]);
  };
  const chefTarget: GaugeDexTarget = { chainId: '56', dex: 'pancake-v3', positionManager: NPM, rewardToken: CAKE, masterChef: CHEF, stables: [USDT] };
  const memory = newScanMemory();
  const scan = await scanGaugePools(call, chefTarget, memory, NOW * 1000);
  assert.equal(scan.poolCount, 3);
  assert.deepEqual(scan.pools.map((pool) => pool.address), [at(50), at(52)], 'only farms with allocation points');
  const usdtWbnb = scan.pools[0]!;
  assert.equal(usdtWbnb.gauge, CHEF);
  assert.equal(usdtWbnb.emissionsPerSecond, 1e18, 'CAKE per second without the 12 extra decimals');
  assert.equal(usdtWbnb.stakedLiquidity, 9n * 10n ** 21n, 'the farmed liquidity of the liquidity mining pool');
  assert.equal(usdtWbnb.unstakedFee, 0);
  assert.equal(usdtWbnb.tickSpacing, 10);
  assert.equal(scan.pools[1]!.emissionsPerSecond, 0, 'period over');
  assert.equal(usdtWbnb.lpFeeShare, 0.66, 'the liquidity keeps 66 % of the fee');
  assert.equal(scan.pools[1]!.lpFeeShare, undefined, 'slot0 without the protocol word: not known');
  assert.ok(Math.abs(scan.prices.get(WBNB.toLowerCase())! - 600) < 1);
  assert.ok(Math.abs(scan.prices.get(CAKE.toLowerCase())! - 2) < 0.01, 'CAKE priced from its farm');
  const entries = gaugeFinderPools(scan, { chain: 'BSC', project: 'pancakeswap-amm-v3', reward: 'CAKE', url: (address) => address }, 1000);
  const entry = entries.find((pool) => pool.address === at(50))!;
  assert.equal(entry.bot, 'pancake-v3');
  assert.equal(entry.gauge!.farm, 'masterchef');
  assert.equal(entry.gauge!.reward, 'CAKE');
  assert.equal(entry.fee, 500, 'the fee tier tells the pool apart (the pill: 0,05 %)');
  assert.equal(entry.tickSpacing, 10);
  assert.equal(entry.gauge!.lpFeeShare, 0.66);
  // 1 CAKE a second at 2 $ over 1.2 million dollars of TVL
  assert.ok(Math.abs(entry.apyReward! - ((365 * 86400 * 2) / 1_200_000) * 100) < 0.5);
  assert.ok(rangeApr(entry.gauge!, 1.5, 1000, true)! > rangeApr(entry.gauge!, 10, 1000, true)!, 'narrower pays more');
  // the second reading asks for no tick spacing, LM pool or token again
  requests = 0;
  await scanGaugePools(call, chefTarget, memory, NOW * 1000);
  assert.equal(requests, 3, 'poolLength, poolInfo, the numbers');
  // the fees of another source join the chain's entry: APR and the fees of the range table
  const kyber = { ...entry, id: 'kyber', sources: ['kyberswap'], apy: 12, apyBase: 12, apyReward: undefined, gauge: undefined, feesUsd1d: 400 } as FinderPool;
  const merged = mergePools([], [entries, [kyber]]).find((pool) => pool.address === at(50))!;
  // the other source's fees of a day over the chain's TVL (the money the CAKE are counted on)
  const feeApr = Math.round(((400 * 365) / entry.tvlUsd) * 100 * 100) / 100;
  assert.equal(merged.apyBase, feeApr);
  assert.ok(Math.abs(merged.apy - (entry.apy + feeApr)) < 1e-9);
  assert.equal(merged.gauge!.feesUsdYear, 400 * 365);
  // a source without fees in dollars: its fee APR
  const plain = mergePools([], [entries, [{ ...kyber, feesUsd1d: undefined }]]).find((pool) => pool.address === at(50))!;
  assert.equal(plain.apyBase, 12);
});

test('a pool without a gauge: fees and rewards of a source shared by the liquidity at the price, by width', () => {
  // WETH (18) / USDC (6) at 3000 USDC per WETH, tick spacing 10, one unit of liquidity worth what the price says
  const tick = Math.round(Math.log(3000 * 1e-12) / Math.log(1.0001));
  const depth = {
    tick,
    sqrtPriceX96: sqrtPriceX96AtTick(tick),
    tickSpacing: 10,
    liquidity: 10n ** 17n,
    decimals0: 18,
    decimals1: 6,
    usd1: 1,
  };
  const pool = {
    id: 'p',
    chain: 'Base',
    project: 'uniswap-v3',
    dex: 'Uniswap V3',
    pair: 'WETH/USDC',
    categories: ['crypto'],
    kind: 'ETH/Stable',
    tvlUsd: 10_000_000,
    apy: 30,
    apyBase: 20,
    apyReward: 10,
    feesUsd1d: 5000,
    url: '',
  } as unknown as FinderPool;
  const gauge = poolDepthGauge(depth, pool, { symbol: 'PHAR', farm: false })!;
  assert.equal(gauge.plain, 'position');
  assert.equal(gauge.reward, 'PHAR');
  // the fees of a year as "Gebühren/Tag" shows them, the rewards as DefiLlama counts them on the TVL
  assert.equal(gauge.feesUsdYear, 5000 * 365);
  assert.equal(gauge.rewardsUsdYear, 1_000_000);
  // the liquidity at the price is worth more the wider the range, the same for rewards and fees
  const values = gauge.ranges.map((range) => range.activeUsd);
  assert.deepEqual([...values].sort((a, b) => a - b), values, values.join());
  for (const range of gauge.ranges) assert.equal(range.stakedUsd, range.activeUsd);
  // the price of WETH follows from the pool's price: over ±0.5 % each side holds about L·√P·0.0025 of USDC's value
  // (1e17 · √(3000e-12) · 0.0025 / 1e6 ≈ 13,700 $), both together about 27,400 $
  const narrow = gauge.ranges[0]!;
  assert.ok(narrow.activeUsd > 26_000 && narrow.activeUsd < 29_000, String(narrow.activeUsd));
  // narrower ranges earn more on 1000 $
  const fees = gauge.ranges.map((range) => rangeApr(gauge, range.percent, 1000, false)!);
  assert.ok(fees[0]! > fees[1]! && fees[1]! > fees[2]! && fees[2]! > fees[3]!, fees.join());
  assert.equal(fees[0], (5000 * 365) / (narrow.activeUsd + 1000) * 100);
  // without prices it cannot say anything; an Algebra farm names its rewards so
  assert.equal(poolDepthGauge({ ...depth, usd1: undefined }, pool, { farm: false }), undefined);
  assert.equal(poolDepthGauge(depth, { ...pool, apyReward: 0 }, { symbol: 'BLACK', farm: true })!.rewardsUsdYear, undefined);
  assert.equal(poolDepthGauge(depth, pool, { symbol: 'BLACK', farm: true })!.plain, 'farm');
});

test('Algebra farms: the listed pools of the factory with a running farm, rates while the reserve lasts, community fee off', async () => {
  const algebra = new Interface([
    'function pools(uint256) view returns (address)',
    'function poolByPair(address, address) view returns (address)',
    'function customPoolByPair(address deployer, address, address) view returns (address)',
    'function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)',
    'function plugin() view returns (address)',
    'function fee() view returns (uint16)',
    'function incentive() view returns (address)',
    'function rewardRates() view returns (uint128 rate0, uint128 rate1)',
    'function rewardReserves() view returns (uint128 reserve0, uint128 reserve1)',
    'function currentLiquidity() view returns (uint128)',
    'function deactivated() view returns (bool)',
  ]);
  const MANAGER = at(70);
  const ALGEBRA_FACTORY = at(71);
  const DEPLOYER = at(72);
  const USDT = at(73);
  const WAVAX = at(74);
  const BLACK = at(75);
  const meta: Record<string, { symbol: string; decimals: number }> = {
    [USDT]: { symbol: 'USDT', decimals: 6 },
    [WAVAX]: { symbol: 'WAVAX', decimals: 18 },
    [BLACK]: { symbol: 'BLACK', decimals: 18 },
  };
  // pool 80: WAVAX/USDT CL200 with a farm paying 1 BLACK a second plus 1 as bonus (the same token); 81: a farm without
  // reserve left; 82: no farm; 83: a classic pair (no tick spacing); 84: a pool of another deployer (not the factory's)
  const pools = [
    { address: at(80), plugin: at(90), farm: at(100), token0: WAVAX, token1: USDT, spacing: 200, price: 20, b0: 10_000n * E18, b1: 200_000n * E6, rates: [E18, E18], reserves: [E18, E18], community: 1000, farmed: 9n * 10n ** 15n },
    { address: at(81), plugin: at(91), farm: at(101), token0: BLACK, token1: USDT, spacing: 200, price: 0.01, b0: 1_000_000n * E18, b1: 10_000n * E6, rates: [E18, 0n], reserves: [0n, 0n], community: 500, farmed: 10n ** 15n },
    { address: at(82), plugin: at(92), farm: undefined, token0: WAVAX, token1: BLACK, spacing: 200, price: 2000, b0: 0n, b1: 0n, rates: [0n, 0n], reserves: [0n, 0n], community: 1000, farmed: 0n },
    { address: at(83), plugin: undefined, farm: undefined, token0: WAVAX, token1: USDT, spacing: 0, price: 20, b0: 0n, b1: 0n, rates: [0n, 0n], reserves: [0n, 0n], community: 0, farmed: 0n },
    { address: at(84), plugin: at(94), farm: at(104), token0: WAVAX, token1: USDT, spacing: 200, price: 20, b0: E18, b1: E6, rates: [E18, 0n], reserves: [E18, 0n], community: 0, farmed: 1n },
  ];
  const byAddress = new Map(pools.map((pool) => [pool.address, pool]));
  const byPlugin = new Map(pools.filter((pool) => pool.plugin).map((pool) => [pool.plugin!, pool]));
  const byFarm = new Map(pools.filter((pool) => pool.farm).map((pool) => [pool.farm!, pool]));
  let requests = 0;
  const call: MulticallFn = async (data) => {
    requests++;
    const [list] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    const rows = list.map(([rawTo, , callData]) => {
      const to = getAddress(rawTo);
      const parsed = algebra.parseTransaction({ data: callData }) ?? abi.parseTransaction({ data: callData });
      if (!parsed) return [false, '0x'];
      const answer = (iface: Interface, values: unknown[]) => [true, iface.encodeFunctionResult(parsed.name, values)];
      if (to === NPM && parsed.name === 'factory') return answer(abi, [ALGEBRA_FACTORY]);
      if (to === MANAGER && parsed.name === 'pools') {
        const index = Number(parsed.args[0]);
        return index < pools.length ? answer(algebra, [pools[index]!.address]) : [false, '0x'];
      }
      if (to === ALGEBRA_FACTORY && parsed.name === 'customPoolByPair') {
        assert.equal(getAddress(parsed.args[0] as string), DEPLOYER);
        const [a, b] = [getAddress(parsed.args[1] as string), getAddress(parsed.args[2] as string)];
        // the factory's pool of WAVAX/USDT is 80 (84 is someone else's), of BLACK/USDT 81, of WAVAX/BLACK 82
        const pool = a === BLACK || b === BLACK ? (a === WAVAX || b === WAVAX ? at(82) : at(81)) : at(80);
        return answer(algebra, [pool]);
      }
      const pool = byAddress.get(to);
      if (pool && parsed.name === 'token0') return answer(abi, [pool.token0]);
      if (pool && parsed.name === 'token1') return answer(abi, [pool.token1]);
      if (pool && parsed.name === 'tickSpacing') return pool.spacing ? answer(abi, [pool.spacing]) : [false, '0x'];
      if (pool && parsed.name === 'plugin') return answer(algebra, [pool.plugin ?? at(0)]);
      if (pool && parsed.name === 'globalState') {
        const tick = tickOf(pool.price, meta[pool.token0]!.decimals, meta[pool.token1]!.decimals);
        return answer(algebra, [sqrtPriceX96AtTick(tick), tick, 500, 0, pool.community, true]);
      }
      if (pool && parsed.name === 'fee') return answer(algebra, [500]);
      if (pool && parsed.name === 'liquidity') return answer(abi, [10n ** 16n]);
      const plugged = byPlugin.get(to);
      if (plugged && parsed.name === 'incentive') return answer(algebra, [plugged.farm ?? at(0)]);
      const farmed = byFarm.get(to);
      if (farmed && parsed.name === 'rewardRates') return answer(algebra, farmed.rates);
      if (farmed && parsed.name === 'rewardReserves') return answer(algebra, farmed.reserves);
      if (farmed && parsed.name === 'currentLiquidity') return answer(algebra, [farmed.farmed]);
      if (farmed && parsed.name === 'deactivated') return answer(algebra, [false]);
      if (meta[to] && parsed.name === 'symbol') return answer(abi, [meta[to]!.symbol]);
      if (meta[to] && parsed.name === 'decimals') return answer(abi, [meta[to]!.decimals]);
      if (meta[to] && parsed.name === 'balanceOf') {
        const each = byAddress.get(getAddress(parsed.args[0] as string))!;
        return answer(abi, [to === each.token0 ? each.b0 : each.b1]);
      }
      return [false, '0x'];
    });
    return multicall.encodeFunctionResult('aggregate3', [rows]);
  };
  const target: GaugeDexTarget = {
    chainId: '43114',
    dex: 'blackhole-clmm',
    positionManager: NPM,
    rewardToken: BLACK,
    algebraFarms: { address: MANAGER, kind: 'indexed', deployers: { 200: DEPLOYER }, bonusToken: BLACK },
    stables: [USDT],
  };
  const memory = newScanMemory();
  const scan = await scanGaugePools(call, target, memory, NOW * 1000);
  assert.equal(scan.poolCount, 5, 'all listed pools');
  assert.deepEqual(scan.pools.map((pool) => pool.address), [at(80), at(81)], 'only pools of the factory with a farm');
  const [first, second] = scan.pools;
  assert.equal(first!.emissionsPerSecond, 2e18, 'reward and bonus of the same token');
  assert.equal(first!.bonusPerSecond, undefined);
  assert.equal(first!.stakedLiquidity, 9n * 10n ** 15n, 'the farmed liquidity of the virtual pool');
  assert.equal(first!.lpFeeShare, 0, 'all fees to the voters');
  assert.equal(first!.unstakedFee, 1);
  assert.equal(second!.emissionsPerSecond, 0, 'no reserve left');
  assert.equal(second!.lpFeeShare, 0.5);
  assert.ok(Math.abs(scan.prices.get(WAVAX.toLowerCase())! - 20) < 0.1);
  const entries = gaugeFinderPools(scan, { chain: 'Avalanche', project: 'blackhole-clmm', reward: 'BLACK', url: (address) => address }, 1000);
  const entry = entries.find((pool) => pool.address === at(80))!;
  assert.equal(entry.gauge!.farm, 'algebra');
  assert.equal(entry.tickSpacing, 200);
  assert.equal(entry.fee, 500);
  assert.equal(entry.gauge!.stakedShare, 0.9);
  // 2 BLACK a second at the price of the second pool (0.01 $) over 400,000 $
  assert.ok(Math.abs(entry.apyReward! - ((365 * 86400 * 2 * 0.01) / 400_000) * 100) < 1, `apyReward ${entry.apyReward}`);
  assert.ok(rangeApr(entry.gauge!, 1.5, 1000, true)! > rangeApr(entry.gauge!, 10, 1000, true)!, 'narrower pays more');
  // DefiLlama's entry of the pool (by tick spacing: "CL - 200") gets the chain's farm, a pool it lacks comes on its own
  const llama = { ...entry, id: 'llama', sources: ['defillama'], address: undefined, gauge: undefined, fee: undefined } as FinderPool;
  const merged = mergePools([llama], [entries]);
  assert.equal(merged.length, entries.length);
  assert.equal(merged.find((pool) => pool.id === 'llama')!.gauge!.farm, 'algebra');
  assert.equal(merged.find((pool) => pool.id === 'llama')!.address, at(80));
  // the second reading: the list from where it ended, nothing static again
  requests = 0;
  await scanGaugePools(call, target, memory, NOW * 1000);
  assert.equal(requests, 4, 'next index of the list, plugins, farms, the numbers');
});
