import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Contract, Interface, ZeroAddress } from 'ethers';
import { INTEGRAL_POSITION_MANAGER_ABI, INTEGRAL_ROUTER_ABI } from '../src/abis.ts';
import { BLACKHOLE_ADAPTER, SUPERNOVA_ADAPTER, UNKNOWN_KEY, dexAdapter } from '../src/dex-adapter.ts';
import { BOT_DEX_IDS, dexChainIds, dexContracts, dexInfo, farmingDex, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import { keyLabel } from '../src/app/trader.ts';
import { type FinderPool, botDex, finderPools, rangeApr } from '../src/pools.ts';
import { poolDepthGauge, unitValue } from '../src/gauge-pools.ts';
import { SWAP_QUOTER_ADDRESS } from '../src/swap-quoter.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { sqrtPriceX96ToNumber } from '../src/math.ts';

const ME = '0x00000000000000000000000000000000000000aa';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const NOVA = '0x00Da8466B296E382E5Da2Bf20962D0cB87200c78';
const CL10 = '0x1C798614ef4C6A8F8a1aaB25785714933E59E963';
const CL200 = '0x42F5Ecd6497d42E093dE05BEC73E33CeB82493Da';

test('Supernova (Ethereum): Algebra Integral like Blackhole, a deployer per tick spacing, NOVA by farming', async () => {
  assert.equal(dexAdapter('supernova-cl'), SUPERNOVA_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('supernova-cl'));
  assert.deepEqual(dexChainIds('supernova-cl'), ['1']);
  assert.ok(farmingDex('supernova-cl') && keyedByTickSpacing('supernova-cl') && !onePoolPerPair('supernova-cl'));
  const info = dexInfo('supernova-cl');
  assert.equal(info.farming, 'NOVA');
  assert.equal(info.url, 'https://supernova.xyz');
  const contracts = dexContracts('supernova-cl', '1')!;
  assert.equal(contracts.positionManager, '0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa');
  assert.equal(contracts.swapRouter, '0x72D63A5B080e1B89cC93F9B9F50cbfA5e291c8ac');
  assert.equal(contracts.rewardToken, NOVA);
  assert.equal(contracts.bonusRewardToken, NOVA, 'the farms pay NOVA as reward and bonus (key: NOVA, NOVA, pool, nonce)');
  assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS, 'no quoter on the chain');
  assert.ok(!SUPERNOVA_ADAPTER.gauges && SUPERNOVA_ADAPTER.dynamicFee && !SUPERNOVA_ADAPTER.onePoolPerPair);
  assert.deepEqual(await SUPERNOVA_ADAPTER.keys({} as never), [1, 10, 50, 200]);
  assert.equal(SUPERNOVA_ADAPTER.positionKey({ deployer: CL10 } as never), 10);
  assert.equal(SUPERNOVA_ADAPTER.positionKey({ deployer: CL200.toLowerCase() } as never), 200);
  assert.equal(SUPERNOVA_ADAPTER.positionKey({ deployer: ZeroAddress } as never), UNKNOWN_KEY, 'no default pools');
  assert.equal(keyLabel('supernova-cl', 10), 'CL10');
  // a pool by its deployer: customPoolByPair, never poolByPair
  const asked: unknown[][] = [];
  const factory = {
    customPoolByPair: async (...args: unknown[]) => {
      asked.push(args);
      return '0xDE758DB54c1b4a87B06b34B30EF0a710Dc35388F';
    },
    poolByPair: async () => assert.fail('no default pools'),
  };
  assert.equal(await SUPERNOVA_ADAPTER.poolOf(factory as never, WETH, USDT, 10), '0xDE758DB54c1b4a87B06b34B30EF0a710Dc35388F');
  assert.deepEqual(asked, [[CL10, WETH, USDT]]);
  assert.equal(await SUPERNOVA_ADAPTER.poolOf(factory as never, WETH, USDT, 60), ZeroAddress, 'no deployer for this tick spacing');
  // mint and swap with the pool's deployer (selectors seen in the deployed position manager and router)
  const mintInput = { token0: WETH, token1: USDT, key: 10, tickLower: -202_670, tickUpper: -202_640, amount0Desired: 5n, amount1Desired: 6n, amount0Min: 1n, amount1Min: 2n, recipient: ME, deadline: 7n };
  const mint = new Interface(INTEGRAL_POSITION_MANAGER_ABI).parseTransaction({ data: SUPERNOVA_ADAPTER.mintData(mintInput) })!;
  assert.equal(mint.selector, '0xfe3f3be7');
  assert.equal(mint.args[0].deployer, CL10);
  const swap = new Interface(INTEGRAL_ROUTER_ABI).parseTransaction({
    data: SUPERNOVA_ADAPTER.swapData({ tokenIn: NOVA, tokenOut: USDT, key: 200, recipient: ME, deadline: 9n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.selector, '0x1679c792');
  assert.equal(swap.args[0].deployer, CL200);
  // Blackhole keeps its own deployers
  assert.equal(BLACKHOLE_ADAPTER.positionKey({ deployer: CL10 } as never), UNKNOWN_KEY);
  // quotes through the own quoter (no quoter on the chain), as at KittenSwap
  const iface = new Interface(['function quote(address pool, bool zeroForOne, uint256 amountIn) returns (uint256 amountOut, uint160 sqrtPriceX96After)']);
  const calls: unknown[][] = [];
  const runner = {
    send: async (method: string, params: unknown[]) => {
      assert.equal(method, 'eth_call');
      calls.push(params);
      return iface.encodeFunctionResult('quote', [1_566_752_784n, 3130105465543450401091585n]);
    },
  };
  const POOL = '0xDE758DB54c1b4a87B06b34B30EF0a710Dc35388F';
  const result = await SUPERNOVA_ADAPTER.quote(new Contract(contracts.quoter, [], runner as never), { pool: POOL, tokenIn: WETH, tokenOut: USDT, key: 10, amountIn: 10n ** 18n }, ME);
  assert.deepEqual(result, { amountOut: 1_566_752_784n, sqrtPriceX96After: 3130105465543450401091585n });
  const [tx, , override] = calls[0] as [{ to: string; data: string }, string, Record<string, { code: string }>];
  assert.equal(tx.to, SWAP_QUOTER_ADDRESS);
  assert.ok(override[SWAP_QUOTER_ADDRESS]!.code.length > 100);
  assert.deepEqual([...iface.decodeFunctionData('quote', tx.data)], [POOL, true, 10n ** 18n]);
});

test('Supernova in the finder: DefiLlama counts the rewards over one tick spacing, the app over the TVL', () => {
  assert.equal(botDex({ project: 'supernova-cl', chain: 'Ethereum', poolMeta: 'CL - 10', apyReward: 33_045 }), 'supernova-cl');
  assert.equal(botDex({ project: 'supernova-cl', chain: 'Ethereum', poolMeta: 'CL - 10', apyReward: 0 }), undefined, 'only the farms');
  // a real row of DefiLlama (19.12.2026, WETH/USDT CL10)
  const [pool] = finderPools([
    {
      pool: '759c68e5-1dea-4915-b729-04963f608f47',
      chain: 'Ethereum',
      project: 'supernova-cl',
      symbol: 'WETH-USDT',
      tvlUsd: 187_833,
      apyBase: 0,
      apyReward: 33_045.87,
      apy: 33_045.87,
      apyMean30d: 21_000,
      poolMeta: 'CL - 10',
      underlyingTokens: [WETH.toLowerCase(), USDT.toLowerCase()],
      exposure: 'multi',
    } as never,
  ]);
  assert.equal(pool?.bot, 'supernova-cl');
  assert.equal(pool?.tickSpacing, 10);
  assert.equal(pool?.narrowReward, 33_045.87);
  // not in the APR before the liquidity is read (it would be 33,000 % on the TVL)
  assert.equal(pool?.apy, 0);
  assert.equal(pool?.apyReward, undefined);
  assert.equal(pool?.apyMean30d, undefined);

  // the pool as read on 19.12.2026: price about 1582 USDT per WETH, liquidity 5.187e15
  const tick = -202_656;
  const depth = { tick, sqrtPriceX96: sqrtPriceX96AtTick(tick), tickSpacing: 10, liquidity: 5_187_005_706_645_540n, decimals0: 18, decimals1: 6, usd1: 1 };
  const gauge = poolDepthGauge(depth, pool as FinderPool, { symbol: 'NOVA', farm: true })!;
  assert.equal(gauge.plain, 'farm');
  assert.equal(gauge.reward, 'NOVA');
  // the rewards of a year = DefiLlama's APR on the value of the liquidity in one tick spacing at the price
  const sqrtP = sqrtPriceX96ToNumber(depth.sqrtPriceX96);
  const price = sqrtP * sqrtP * 1e12;
  const lower = Math.floor(tick / 10) * 10;
  const step = Number(depth.liquidity) * unitValue(sqrtP, lower, lower + 10, price, 1, 18, 6);
  assert.ok(step > 50 && step < 500, `value of one tick spacing ${step}`);
  assert.ok(Math.abs(gauge.rewardsUsdYear! - Math.round((33_045.87 / 100) * step)) <= 1, String(gauge.rewardsUsdYear));
  // about 112 $ a day as the farm's rate gives it on-chain (2.75 NOVA/s at 0.00047 $)
  assert.ok(gauge.rewardsUsdYear! / 365 > 50 && gauge.rewardsUsdYear! / 365 < 250, `${gauge.rewardsUsdYear! / 365} $ a day`);
  // a new position of 1000 $: the narrower, the more; ±1.5 % in the hundreds of percent as computed from the chain
  const aprs = gauge.ranges.map((range) => rangeApr(gauge, range.percent, 1000, true)!);
  assert.ok(aprs[0]! > aprs[1]! && aprs[1]! > aprs[2]! && aprs[2]! > aprs[3]!, aprs.join());
  assert.ok(aprs[1]! > 300 && aprs[1]! < 3000, `±1.5 % ${aprs[1]}`);
});
