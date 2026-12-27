import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buysAtOnce, fetchAmount, parkAmount, parkForecast, spendsAll } from '../src/park.ts';

test('what the waiting money of a savings plan brings and costs', () => {
  // 2,600 $ at 50 $ a week: a year, on average half of it lies in the vault
  const base = parkForecast({ usd: 2600, buyUsd: 50, everyHours: 168, apy: 4.5, gasUsd: 0.04 });
  assert.equal(Math.round(base.days), 364);
  assert.ok(Math.abs(base.interestUsd - 58.3) < 0.2, String(base.interestUsd));
  assert.equal(base.atOnce, 1);
  assert.ok(Math.abs(base.gasUsd - 1.06) < 0.001);
  assert.equal(base.pays, true);
  // money for ten years: only the first one counts, and most of it lies there all the time
  const long = parkForecast({ usd: 26_000, buyUsd: 50, everyHours: 168, apy: 4.5, gasUsd: 0.04 });
  assert.equal(long.days, 365);
  assert.equal(Math.round(long.lasts), 3640);
  assert.ok(Math.abs(long.interestUsd - (26_000 - (365 / 7) * 25) * 0.045) < 0.01, String(long.interestUsd));
  assert.ok(Math.abs(long.gasUsd - (0.02 + 53 * 0.02)) < 0.001, String(long.gasUsd));
  assert.equal(base.days, base.lasts);
  // dear gas: several buys come out at once
  const dear = parkForecast({ usd: 2600, buyUsd: 50, everyHours: 168, apy: 4.5, gasUsd: 6 });
  assert.equal(dear.atOnce, 12);
  assert.ok(Math.abs(dear.gasUsd - (3 + 5 * 3)) < 0.001);
  assert.equal(dear.pays, true);
  // two small buys are not worth it, nor less than ten dollars, nor a vault that pays next to nothing
  assert.equal(parkForecast({ usd: 100, buyUsd: 50, everyHours: 24, apy: 4.5, gasUsd: 0.04 }).pays, false);
  assert.equal(parkForecast({ usd: 9, buyUsd: 1, everyHours: 168, apy: 4.5, gasUsd: 0 }).pays, false);
  assert.equal(parkForecast({ usd: 2600, buyUsd: 50, everyHours: 168, apy: 0.5, gasUsd: 0 }).pays, false);
});

test('a price order counts a month', () => {
  const order = parkForecast({ usd: 1000, apy: 4.8, gasUsd: 0.05 });
  assert.equal(order.days, 30);
  assert.ok(Math.abs(order.interestUsd - 3.945) < 0.01);
  assert.equal(order.gasUsd, 0.05);
  assert.equal(order.pays, true);
  assert.equal(parkForecast({ usd: 1000, apy: 4.8, gasUsd: 3 }).pays, false);
});

test('taking several buys out at once costs least', () => {
  // the rule against trying every number
  for (const gasUsd of [0.02, 0.3, 1, 6]) {
    for (const buyUsd of [20, 50, 400]) {
      const at = buysAtOnce({ buyUsd, everyHours: 168, apy: 4.5, gasUsd });
      const cost = (k: number) => gasUsd / 2 / k + ((buyUsd * 4.5) / 100) * (168 / 8760) * ((k - 1) / 2);
      const best = Array.from({ length: 26 }, (_, i) => i + 1).reduce((a, b) => (cost(b) < cost(a) ? b : a));
      assert.ok(Math.abs(at - best) <= 1, `${gasUsd} $, ${buyUsd} $: ${at} statt ${best}`);
    }
  }
  assert.equal(buysAtOnce({ apy: 4.5, gasUsd: 1 }), 1);
});

test('how much goes in', () => {
  // the first time everything up to the limit
  assert.equal(parkAmount({ loose: 3000n, parked: 0n, most: 2600n, keep: 0n }), 2600n);
  // later only what has been lying there for a look, and only what still has room
  assert.equal(parkAmount({ loose: 900n, before: 200n, parked: 1000n, most: 2600n, keep: 0n }), 200n);
  assert.equal(parkAmount({ loose: 200n, before: 900n, parked: 1000n, most: 2600n, keep: 0n }), 200n);
  assert.equal(parkAmount({ loose: 900n, before: 900n, parked: 2500n, most: 2600n, keep: 0n }), 100n);
  // what the user got from a sale stays outside; a lower limit takes nothing out by itself
  assert.equal(parkAmount({ loose: 900n, before: 900n, parked: 0n, most: 2600n, keep: 700n }), 200n);
  assert.equal(parkAmount({ loose: 900n, before: 900n, parked: 0n, most: 2600n, keep: 1000n }), 0n);
  assert.equal(parkAmount({ loose: 900n, parked: 1000n, most: 500n, keep: 0n }), 0n);
});

test('how much comes out for a buy', () => {
  assert.equal(fetchAmount({ need: 50n, loose: 60n, parked: 500n, atOnce: 1, crumbs: 5n }), 0n);
  assert.equal(fetchAmount({ need: 50n, loose: 20n, parked: 500n, atOnce: 1, crumbs: 5n }), 30n);
  assert.equal(fetchAmount({ need: 50n, loose: 0n, parked: 500n, atOnce: 4, crumbs: 5n }), 200n);
  // hardly anything would stay: all of it
  assert.equal(fetchAmount({ need: 50n, loose: 0n, parked: 54n, atOnce: 1, crumbs: 5n }), 54n);
  assert.equal(fetchAmount({ need: 50n, loose: 0n, parked: 120n, atOnce: 4, crumbs: 5n }), 120n);
  assert.equal(fetchAmount({ need: 50n, loose: 0n, parked: 0n, atOnce: 1, crumbs: 5n }), 0n);
});

test('a buy of all the money is not lost for a millionth the vault rounds away', () => {
  assert.equal(spendsAll(50_000_000n, 49_999_999n), 49_999_999n);
  assert.equal(spendsAll(50_000_000n, 49_995_000n), 49_995_000n);
  // really too little, or enough
  assert.equal(spendsAll(50_000_000n, 49_994_999n), 50_000_000n);
  assert.equal(spendsAll(50_000_000n, 80_000_000n), 50_000_000n);
  assert.equal(spendsAll(50_000_000n, 0n), 50_000_000n);
});
