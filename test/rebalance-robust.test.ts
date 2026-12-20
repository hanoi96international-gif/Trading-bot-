// Rules that keep a rebalance going: reads after the wallet's own transactions, minimums that allow a price move
// of the slippage in narrow ranges, Uniswap V4 deposits within a price band.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type JsonRpcApiProvider, makeError } from 'ethers';
import { Chain, LaggingNodeError, SendLock, isNoAnswer, nextNonce, waitForBlock } from '../src/chain.ts';
import {
  amountsForLiquidity,
  applySlippage,
  depositMinimums,
  liquidityForAmountsNumber,
  minimumAmounts,
  sqrtPriceAtTick,
  withdrawMinimums,
} from '../src/math.ts';
import {
  DEPOSIT_PRICE_TOLERANCE_PERCENT,
  amountsForLiquidityExact,
  liquidityForAmounts,
  liquidityWithinBand,
  sqrtPriceX96AtTick,
  tickAtSqrtPriceX96,
} from '../src/uniswap-v4.ts';

test('SendLock keeps the highest mined block and the next nonce, and pins reads only for a while', () => {
  const lock = new SendLock();
  assert.equal(lock.readTag, 'latest');
  lock.settled(100, 7);
  lock.settled(98, 5); // an older receipt checked later lowers nothing
  assert.equal(lock.minBlock, 100);
  assert.equal(lock.minNonce, 8);
  assert.equal(lock.readTag, 100);
  lock.minBlockAt = Date.now() - 5 * 60_000;
  assert.equal(lock.readTag, 'latest');
});

test('nextNonce never takes a nonce of a mined transaction, even if a lagging node counts fewer', async () => {
  const lock = new SendLock();
  const provider = (count: number) => ({ getTransactionCount: async () => count }) as unknown as JsonRpcApiProvider;
  assert.equal(await nextNonce(provider(4), '0x0', lock), 4);
  lock.settled(10, 4);
  assert.equal(await nextNonce(provider(4), '0x0', lock), 5);
  assert.equal(await nextNonce(provider(9), '0x0', lock), 9);
});

test('waitForBlock waits until the node knows the block, and gives up after the time', async () => {
  const heads = [5, 6, 7, 8];
  const provider = { getBlockNumber: async () => heads.shift() ?? 8 } as unknown as JsonRpcApiProvider;
  assert.equal(await waitForBlock(provider, 7, 1000, 1), true);
  assert.equal(heads.length, 1);
  const stuck = { getBlockNumber: async () => 3 } as unknown as JsonRpcApiProvider;
  assert.equal(await waitForBlock(stuck, 7, 20, 5), false);
  assert.equal(await waitForBlock(stuck, 0, 20, 5), true);
});

test('a node without the pinned block counts as no answer (asked again), not as a failure', () => {
  assert.equal(isNoAnswer(new LaggingNodeError('behind')), true);
  for (const message of ['header not found', 'block not found', 'unknown block', 'block 0x123 not found']) {
    const error = makeError('missing revert data', 'CALL_EXCEPTION', { info: { error: { code: -32000, message } } } as never);
    assert.equal(isNoAnswer(error), true, message);
  }
});

/** Amounts a deposit of (d0, d1) takes at a sqrt price (all of one token, what fits of the other). */
function deposit(d0: number, d1: number, sqrtP: number, sqrtA: number, sqrtB: number) {
  return amountsForLiquidity(liquidityForAmountsNumber(d0, d1, sqrtP, sqrtA, sqrtB), sqrtP, sqrtA, sqrtB);
}

test('a simulation that fails only on a node behind the last transaction is tried again, a real revert is not', async () => {
  const revert = () => makeError('execution reverted: STF', 'CALL_EXCEPTION', { action: 'call', data: '0x', reason: 'STF', transaction: { to: null, data: '0x' }, invocation: null, revert: null });
  const chain = new Chain({} as JsonRpcApiProvider, undefined, 8453n, () => undefined);
  // no transaction of the wallet lately: nothing to check, the caller throws its error
  let asked = 0;
  await chain.lagOrThrow(revert(), async () => asked++);
  assert.equal(asked, 0);
  chain.sendLock.settled(120, 3);
  // works at the block of the last transaction: the node lagged
  await assert.rejects(chain.lagOrThrow(revert(), async () => '0x'), LaggingNodeError);
  // fails there too: a real revert, the caller throws it
  await chain.lagOrThrow(revert(), async () => {
    throw revert();
  });
  // the node does not know that block: no answer, asked again later
  const noBlock = makeError('header not found', 'UNKNOWN_ERROR', { error: { code: -32000, message: 'header not found' } });
  await assert.rejects(
    chain.lagOrThrow(revert(), async () => {
      throw noBlock;
    }),
    (error) => isNoAnswer(error),
  );
});

test('deposit minimums of a narrow range allow a price move up to the slippage, not only 0.5 % fewer tokens', () => {
  // ±1 % range around tick 0, amounts that fit exactly at the price
  const sqrtA = sqrtPriceAtTick(-100);
  const sqrtB = sqrtPriceAtTick(100);
  const sqrtP = 1;
  const exact = amountsForLiquidity(1e18, sqrtP, sqrtA, sqrtB);
  const expected = { amount0: BigInt(Math.floor(exact.amount0)), amount1: BigInt(Math.floor(exact.amount1)) };
  const mins = minimumAmounts(expected, depositMinimums(exact.amount0, exact.amount1, sqrtP, sqrtA, sqrtB, 0.5), 0.5);
  // the price moves up by 0.01 %: the mint takes about 1 % less of token0
  const moved = deposit(exact.amount0, exact.amount1, sqrtP * Math.sqrt(1.0001), sqrtA, sqrtB);
  assert.ok(moved.amount0 < Number(applySlippage(expected.amount0, 0.5)), 'the old minimum would make the mint fail');
  assert.ok(moved.amount0 >= Number(mins.amount0) && moved.amount1 >= Number(mins.amount1));
  // down by 0.4 %: still within the slippage
  const down = deposit(exact.amount0, exact.amount1, sqrtP * Math.sqrt(0.996), sqrtA, sqrtB);
  assert.ok(down.amount0 >= Number(mins.amount0) && down.amount1 >= Number(mins.amount1));
  // up by 0.6 %: beyond the slippage, the mint must fail (price protection stays)
  const far = deposit(exact.amount0, exact.amount1, sqrtP * Math.sqrt(1.006), sqrtA, sqrtB);
  assert.ok(far.amount0 < Number(mins.amount0));
});

test('in a full range the price band loosens the minimums hardly more than the slippage on the amounts', () => {
  const sqrtA = sqrtPriceAtTick(-887_200);
  const sqrtB = sqrtPriceAtTick(887_200);
  const exact = amountsForLiquidity(1e18, 1, sqrtA, sqrtB);
  const expected = { amount0: BigInt(Math.floor(exact.amount0)), amount1: BigInt(Math.floor(exact.amount1)) };
  const mins = minimumAmounts(expected, depositMinimums(exact.amount0, exact.amount1, 1, sqrtA, sqrtB, 0.5), 0.5);
  assert.ok(mins.amount0 >= (expected.amount0 * 9949n) / 10000n && mins.amount0 <= applySlippage(expected.amount0, 0.5));
  assert.ok(mins.amount1 >= (expected.amount1 * 9949n) / 10000n && mins.amount1 <= applySlippage(expected.amount1, 0.5));
});

test('withdraw minimums follow the price band; out of range the amounts do not depend on the price', () => {
  const sqrtA = sqrtPriceAtTick(-100);
  const sqrtB = sqrtPriceAtTick(100);
  const inRange = withdrawMinimums(1e18, 1, sqrtA, sqrtB, 0.5);
  const moved = amountsForLiquidity(1e18, Math.sqrt(1.003), sqrtA, sqrtB);
  assert.ok(moved.amount0 >= inRange.amount0 && moved.amount1 >= inRange.amount1);
  // far above the range: all token1, the same at any price in the band
  const above = withdrawMinimums(1e18, sqrtPriceAtTick(1000), sqrtA, sqrtB, 0.5);
  assert.equal(above.amount0, 0);
  assert.equal(above.amount1, amountsForLiquidity(1e18, sqrtPriceAtTick(1000), sqrtA, sqrtB).amount1);
});

test('tickAtSqrtPriceX96 gives the tick at or below the price', () => {
  for (const tick of [-887_000, -200_000, -1, 0, 1, 76_012, 300_000]) {
    const sqrt = sqrtPriceX96AtTick(tick);
    assert.equal(tickAtSqrtPriceX96(sqrt), tick);
    assert.equal(tickAtSqrtPriceX96(sqrt + 1n), tick);
    assert.equal(tickAtSqrtPriceX96(sqrt - 1n), tick - 1);
  }
});

test('V4 deposit liquidity fits the amounts at every price of the band, and a narrow range keeps most of it', () => {
  const sqrtA = sqrtPriceX96AtTick(-100);
  const sqrtB = sqrtPriceX96AtTick(100);
  const sqrtP = sqrtPriceX96AtTick(0);
  const amounts = amountsForLiquidityExact(10n ** 18n, sqrtP, sqrtA, sqrtB, true);
  const full = liquidityForAmounts(sqrtP, sqrtA, sqrtB, amounts.amount0, amounts.amount1);
  const liquidity = liquidityWithinBand(sqrtP, sqrtA, sqrtB, amounts.amount0, amounts.amount1, DEPOSIT_PRICE_TOLERANCE_PERCENT);
  for (const factor of [0.9995, 0.99975, 1, 1.00025, 1.0005]) {
    const price = (sqrtP * BigInt(Math.round(Math.sqrt(factor) * 1e12))) / 10n ** 12n;
    const needed = amountsForLiquidityExact(liquidity, price, sqrtA, sqrtB, true);
    assert.ok(needed.amount0 <= amounts.amount0 && needed.amount1 <= amounts.amount1, `price × ${factor}`);
  }
  // ±1 % range, ±0.05 % band: about 5 % stays for a top-up (the slippage of 0.5 % on the liquidity would fail at
  // a price move of 0.005 %)
  assert.ok(liquidity > (full * 94n) / 100n && liquidity < full);
  // a wide range loses little
  const wideA = sqrtPriceX96AtTick(-20_000);
  const wideB = sqrtPriceX96AtTick(20_000);
  const wide = amountsForLiquidityExact(10n ** 18n, sqrtP, wideA, wideB, true);
  const wideFull = liquidityForAmounts(sqrtP, wideA, wideB, wide.amount0, wide.amount1);
  assert.ok(liquidityWithinBand(sqrtP, wideA, wideB, wide.amount0, wide.amount1, 0.05) > (wideFull * 9990n) / 10000n);
});

test('fittingValue: a budget in the ratio fits whole, one token alone in range hardly at all', async () => {
  const { fittingValue } = await import('../src/rebalancer.js');
  const sqrtA = Math.sqrt(0.95);
  const sqrtB = Math.sqrt(1.05);
  const sqrtP = 1;
  // in the middle of the range both tokens are needed about equally: almost all of an even budget fits
  const even = fittingValue(100, 100, sqrtP, sqrtA, sqrtB);
  assert.ok(even > 190 && even <= 200, `${even}`);
  // one token only (rewards swapped into one of the pool's tokens): nothing fits without a swap
  assert.equal(fittingValue(0, 50, sqrtP, sqrtA, sqrtB), 0);
  // mostly one token: only the part in the ratio fits
  const some = fittingValue(10, 100, sqrtP, sqrtA, sqrtB);
  assert.ok(some > 15 && some < 25, `${some}`);
  // below the range only token0 is needed, and all of it fits
  assert.ok(Math.abs(fittingValue(40, 0, Math.sqrt(0.9), sqrtA, sqrtB) - 40 * 0.9) < 1e-9); // value in token1
});
