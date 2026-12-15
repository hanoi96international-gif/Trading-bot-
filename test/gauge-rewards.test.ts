import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accruedReward, afterReferral, penaltyWaitPaysOff, projectedRewardGrowth } from '../src/gauge-rewards.ts';

const Q128 = 1n << 128n;
const MOD = 1n << 256n;

test('projectedRewardGrowth adds the emissions the voter holds, per staked liquidity', () => {
  assert.equal(projectedRewardGrowth(5n, 0n, 100n, 10n), 5n, 'nothing staked: the pool banks them, growth stays');
  assert.equal(projectedRewardGrowth(5n, 1000n, 10n, 10n), 5n);
  assert.equal(projectedRewardGrowth(5n, 1000n, 9n, 10n), 5n, 'a projection below the last settle is ignored');
  assert.equal(projectedRewardGrowth(5n, 1000n, 110n, 10n), 5n + (100n * Q128) / 1000n);
  // uint256 wraps like the gauge's unchecked addition
  assert.equal(projectedRewardGrowth(MOD - 1n, 1n, 1n, 0n), Q128 - 1n);
});

test('accruedReward: growth since the checkpoint times liquidity, also across a wrap of the growth', () => {
  assert.equal(accruedReward(3n * Q128, Q128, 7n), 14n);
  assert.equal(accruedReward(Q128 / 2n, MOD - Q128 / 2n, 10n), 10n, 'inside now wrapped past 2^256');
  assert.equal(accruedReward(Q128, Q128, 10n ** 20n), 0n);
});

test('afterReferral takes the share off only with a referral', () => {
  assert.equal(afterReferral(1000n, '0x0000000000000000000000000000000000000000', 100_000n), 1000n);
  assert.equal(afterReferral(1000n, '0x00000000000000000000000000000000000000aa', 0n), 1000n);
  assert.equal(afterReferral(1000n, '0x00000000000000000000000000000000000000aa', 100_000n), 900n);
});

test('penaltyWaitPaysOff: positions that last long make an early exit cheap to forfeit', () => {
  // the last positions stayed in range for hours: a new one earns about the full rate during the wait
  const calm = penaltyWaitPaysOff({ earning: 300, left: 2700, window: 3000, delay: 180, samples: [18_000, 10_800, 21_600] });
  assert.equal(calm.worth, false, '5 min earned, 45 min left: rebalance now');
  assert.ok(calm.share > 0.8, `share ${calm.share}`);
});

test('penaltyWaitPaysOff: in a volatile pool new positions forfeit too, waiting keeps the rewards', () => {
  // positions left their range after 15 to 30 minutes, inside the 50 minute window
  const samples = [1200, 900, 1800, 1500];
  const volatile = penaltyWaitPaysOff({ earning: 1200, left: 1800, window: 3000, delay: 180, samples });
  assert.equal(volatile.worth, true, '20 min earned, 30 min left: the rule before 1.11.2 (earning >= left) rebalanced');
  assert.ok(volatile.share < 0.6, `share ${volatile.share}`);
  // a position that hardly earned anything is still not worth a long wait
  assert.equal(penaltyWaitPaysOff({ earning: 60, left: 2900, window: 3000, delay: 180, samples }).worth, false);
});

test('penaltyWaitPaysOff: nothing earned, nothing to keep', () => {
  assert.equal(penaltyWaitPaysOff({ earning: 0, left: 100, window: 3000, delay: 180, samples: [] }).worth, false);
});

test('penaltyWaitPaysOff: without history one early exit alone does not decide', () => {
  // the prior (one position that lasts the whole window) keeps a short first exit from waiting 45 minutes
  assert.equal(penaltyWaitPaysOff({ earning: 300, left: 2700, window: 3000, delay: 180, samples: [] }).worth, false);
  assert.equal(penaltyWaitPaysOff({ earning: 1500, left: 1500, window: 3000, delay: 180, samples: [] }).worth, true);
  // as before for a full rate: more earned than left
  assert.equal(penaltyWaitPaysOff({ earning: 2000, left: 1000, window: 3000, delay: 180, samples: [] }).worth, true);
});
