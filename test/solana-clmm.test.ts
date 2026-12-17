import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liquidityWithinBand, outOfRange, planSwap, rangeAround, ratioSwap, withSlippage } from '../src/solana/clmm-plan.ts';
import {
  type ClmmPool,
  type ClmmTick,
  type ClmmTickArray,
  MAX_TICK,
  MIN_TICK,
  TICK_ARRAY_SIZE,
  amount1Delta,
  amountsForLiquidity,
  liquidityForAmounts,
  simulateSwap,
  sqrtPriceAtTick,
  tickArrayStartIndex,
  tickAtSqrtPrice,
} from '../src/solana/raydium-clmm.ts';

const Q64 = 2n ** 64n;

function pool(change: Partial<ClmmPool> = {}): ClmmPool {
  return {
    address: 'pool',
    ammConfig: 'config',
    mint0: 'mint0',
    mint1: 'mint1',
    vault0: 'vault0',
    vault1: 'vault1',
    observation: 'observation',
    decimals0: 8,
    decimals1: 6,
    tickSpacing: 10,
    liquidity: 10n ** 12n,
    sqrtPriceX64: Q64,
    tickCurrent: 0,
    feeGrowthGlobal0X64: 0n,
    feeGrowthGlobal1X64: 0n,
    status: 0,
    rewards: [],
    ...change,
  };
}

/** Tick arrays from `from` to `to` (ticks on the spacing) with the given initialized ticks (tick → liquidity net). */
function arrays(spacing: number, from: number, to: number, nets: Map<number, bigint>): ClmmTickArray[] {
  const result: ClmmTickArray[] = [];
  const span = TICK_ARRAY_SIZE * spacing;
  for (let start = tickArrayStartIndex(from, spacing); start <= to; start += span) {
    result.push({
      pool: 'pool',
      startTickIndex: start,
      tick(index: number): ClmmTick {
        const tick = start + index * spacing;
        const net = nets.get(tick) ?? 0n;
        return { tick, liquidityNet: net, liquidityGross: net < 0n ? -net : net, feeGrowthOutside0X64: 0n, feeGrowthOutside1X64: 0n, rewardGrowthsOutsideX64: [0n, 0n, 0n] };
      },
    });
  }
  return result;
}

test('sqrtPriceAtTick: the program\'s bounds and 1.0001^(tick/2)', () => {
  assert.equal(sqrtPriceAtTick(0), Q64);
  assert.equal(sqrtPriceAtTick(MIN_TICK), 4295048016n);
  assert.equal(sqrtPriceAtTick(MAX_TICK), 79226673521066979257578248091n);
  for (const tick of [1, -1, 100, -2500, 18739, -48256]) {
    const exact = Math.sqrt(1.0001 ** tick);
    assert.ok(Math.abs(Number(sqrtPriceAtTick(tick)) / 2 ** 64 / exact - 1) < 1e-12, `tick ${tick}`);
  }
});

test('tickAtSqrtPrice: the tick at or below a price', () => {
  for (const tick of [0, 1, -1, 18739, -48256, MIN_TICK, MAX_TICK - 1]) {
    const sqrt = sqrtPriceAtTick(tick);
    assert.equal(tickAtSqrtPrice(sqrt), tick);
    if (tick < MAX_TICK - 1) assert.equal(tickAtSqrtPrice(sqrtPriceAtTick(tick + 1) - 1n), tick);
  }
});

test('simulateSwap: one range as in the closed form, crossing a tick changes the liquidity', () => {
  const p = pool();
  const nets = new Map([
    [-3000, p.liquidity],
    [3000, -p.liquidity],
  ]);
  const ticks = arrays(10, -3000, 3000, nets);
  const amount = 10n ** 9n;
  const fee = 1000; // 0.1 %
  const sim = simulateSwap(p, ticks, true, amount, fee);
  const lessFee = (amount * 999_000n) / 1_000_000n;
  const numerator = p.liquidity << 64n;
  const next = (numerator * p.sqrtPriceX64 + numerator + lessFee * p.sqrtPriceX64 - 1n) / (numerator + lessFee * p.sqrtPriceX64);
  assert.ok(sim.complete);
  assert.equal(sim.amountIn, amount);
  assert.equal(sim.sqrtPriceX64, next);
  assert.equal(sim.amountOut, amount1Delta(next, p.sqrtPriceX64, p.liquidity, false));
  assert.equal(sim.tickCurrent, tickAtSqrtPrice(next));

  // more than the range holds: at -3000 the liquidity ends, the arrays end below it
  const big = simulateSwap(p, ticks, true, 10n ** 13n, fee);
  assert.equal(big.complete, false);
  assert.equal(big.liquidity, 0n);
  assert.ok(big.tickCurrent < -3000);

  // the other way round the same
  const up = simulateSwap(p, ticks, false, 10n ** 9n, fee);
  assert.ok(up.complete && up.sqrtPriceX64 > p.sqrtPriceX64 && up.amountOut > 0n);
});

test('rangeAround: the current tick inside, on the spacing', () => {
  for (const tick of [0, 5, -5, 18739, -48256]) {
    const p = pool({ tickCurrent: tick, sqrtPriceX64: sqrtPriceAtTick(tick) + 1n });
    const range = rangeAround(p, 2);
    assert.ok(range.tickLower <= tick && tick < range.tickUpper, `tick ${tick}`);
    assert.ok(range.tickLower % 10 === 0 && range.tickUpper % 10 === 0);
    assert.ok(!outOfRange(p, range.tickLower, range.tickUpper));
    const narrow = rangeAround(p, 0.001);
    assert.ok(narrow.tickUpper - narrow.tickLower >= 10);
  }
});

test('planSwap: after the swap the budget fits the range at the new price', () => {
  // a pool at tick 18740 (QQQx/USDC around 651 $), liquidity over ±20 %
  const tick = 18_740;
  const p = pool({ tickCurrent: tick, sqrtPriceX64: sqrtPriceAtTick(tick) + 12345n, liquidity: 4n * 10n ** 11n });
  const nets = new Map([
    [tick - 2000, p.liquidity],
    [tick + 2000, -p.liquidity],
  ]);
  const ticks = arrays(10, tick - 2400, tick + 2400, nets);
  const range = (state: ClmmPool) => rangeAround(state, 2);
  for (const [budget0, budget1] of [
    [6n * 10n ** 8n, 0n],
    [0n, 4_000n * 10n ** 6n],
    [3n * 10n ** 8n, 2_000n * 10n ** 6n],
  ] as [bigint, bigint][]) {
    const plan = planSwap({ pool: p, arrays: ticks, feeRate: 1000, budget0, budget1, range });
    assert.ok(plan, 'tauschen');
    const after = plan.poolAfter;
    assert.ok(!outOfRange(after, plan.tickLower, plan.tickUpper));
    const b0 = plan.zeroForOne ? budget0 - plan.amountIn : budget0 + plan.expectedOut;
    const b1 = plan.zeroForOne ? budget1 + plan.expectedOut : budget1 - plan.amountIn;
    const liquidity = liquidityForAmounts(after.tickCurrent, after.sqrtPriceX64, plan.tickLower, plan.tickUpper, b0, b1);
    const [used0, used1] = amountsForLiquidity(after.tickCurrent, after.sqrtPriceX64, plan.tickLower, plan.tickUpper, liquidity, true);
    const price = (Number(after.sqrtPriceX64) / 2 ** 64) ** 2;
    const total = Number(b0) * price + Number(b1);
    const left = Number(b0 - used0) * price + Number(b1 - used1);
    assert.ok(left / total < 0.0005, `Rest ${((left / total) * 100).toFixed(3)} %`);
    // the slack for a price move costs little
    const banded = liquidityWithinBand(after, plan.tickLower, plan.tickUpper, b0, b1, 20);
    assert.ok(banded <= liquidity && Number(banded) / Number(liquidity) > 0.997);
  }
  // nothing to move: the budget already fits
  const fit = range(p);
  const liquidity = 10n ** 9n;
  const [need0, need1] = amountsForLiquidity(p.tickCurrent, p.sqrtPriceX64, fit.tickLower, fit.tickUpper, liquidity, true);
  assert.equal(planSwap({ pool: p, arrays: ticks, feeRate: 1000, budget0: need0, budget1: need1, range }), undefined);
  assert.equal(ratioSwap(p, fit.tickLower, fit.tickUpper, need0, need1, 1000), undefined);
});

test('planSwap: the fixed range of a position, and a swap the arrays cannot carry is made smaller', () => {
  const p = pool({ liquidity: 10n ** 10n });
  const nets = new Map([
    [-600, p.liquidity],
    [600, -p.liquidity],
  ]);
  const ticks = arrays(10, -600, 600, nets);
  const fixed = { tickLower: -200, tickUpper: 400 };
  const plan = planSwap({ pool: p, arrays: ticks, feeRate: 2500, budget0: 0n, budget1: 10n ** 9n, range: () => fixed });
  assert.ok(plan && !plan.zeroForOne);
  assert.equal(plan.tickLower, -200);
  assert.ok(simulateSwap(p, ticks, false, plan.amountIn, 2500).complete);
  // a budget far larger than the pool: the swap stays within what the loaded arrays hold
  const huge = planSwap({ pool: p, arrays: ticks, feeRate: 2500, budget0: 0n, budget1: 10n ** 15n, range: () => fixed });
  assert.ok(!huge || simulateSwap(p, ticks, false, huge.amountIn, 2500).complete);
  assert.equal(withSlippage(10_000n, 50), 9_950n);
});
