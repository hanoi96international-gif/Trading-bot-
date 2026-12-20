import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARRY_EDGE, CARRY_PERP_COST, CARRY_SPOT_COST, carryCoin, carryStopPx, chooseCarry, fundingApr, needsRebalance,
  paperClose, paperFunding, paperOpen, paperRebalance, paperValue, parseFundingHistory, spotShare, type CarryPaper,
} from '../src/trading/carry.ts';

test('carry: the coins and their spot tokens on HyperCore', () => {
  assert.equal(carryCoin('BTC')?.spot, 'UBTC');
  assert.equal(carryCoin('ETH')?.spot, 'UETH');
  assert.equal(carryCoin('HYPE')?.spot, 'HYPE');
  assert.equal(carryCoin('DOGE'), undefined);
  assert.equal(spotShare(1), 0.5);
  assert.ok(Math.abs(spotShare(2) - 2 / 3) < 1e-12);
});

test('carry: funding history and its yield a year', () => {
  const body = [
    { coin: 'ETH', fundingRate: '0.0000125', premium: '0', time: 1000 },
    { coin: 'ETH', fundingRate: '0.0000375', premium: '0', time: 2000 },
    { coin: 'ETH', fundingRate: 'x', premium: '0', time: 3000 },
    { coin: 'ETH', fundingRate: '0.001', premium: '0', time: 500 },
  ];
  const rows = parseFundingHistory(body, 1000);
  assert.deepEqual(rows, [{ time: 1000, rate: 0.0000125 }, { time: 2000, rate: 0.0000375 }]);
  const rates = rows.map((row) => row.rate);
  // the base rate 0.00125 % an hour is 10.95 % a year
  assert.ok(Math.abs(fundingApr([0.0000125])! - 10.95) < 1e-9);
  assert.ok(Math.abs(fundingApr(rates)! - 21.9) < 1e-9);
  assert.equal(fundingApr([]), undefined);
  assert.throws(() => parseFundingHistory({ error: 'x' }, 0), /unerwartete Antwort/);
});

test('carry: the choice takes the best funding, stays for less than the edge and leaves for none', () => {
  // nothing held: the best on the capital (two thirds of the funding at 2×)
  let choice = chooseCarry({ BTC: 9, ETH: 15, HYPE: undefined }, undefined, 2);
  assert.equal(choice.coin, 'ETH');
  assert.ok(Math.abs(choice.expected - 10) < 1e-9);
  // held BTC (6 on the capital), ETH 10: less than CARRY_EDGE more, it stays
  choice = chooseCarry({ BTC: 9, ETH: 15 }, 'BTC', 2);
  assert.equal(choice.coin, 'BTC');
  assert.match(choice.why, /Bleibt in BTC/);
  // ETH brings more than the edge: it switches
  choice = chooseCarry({ BTC: 9, ETH: 9 + (CARRY_EDGE + 1) * 1.5 }, 'BTC', 2);
  assert.equal(choice.coin, 'ETH');
  // the coin it holds paid nothing lately: it goes to the best one, or closes when none paid
  assert.equal(chooseCarry({ BTC: -2, ETH: 3 }, 'BTC', 2).coin, 'ETH');
  const none = chooseCarry({ BTC: -2, ETH: -1 }, 'BTC', 2);
  assert.equal(none.coin, undefined);
  assert.match(none.why, /wartet mit USDC/);
  assert.equal(chooseCarry({ BTC: 0, ETH: -1 }, undefined, 2).coin, undefined);
  // the coin held is no longer among the coins with an answer (taken out of the bot): it is closed
  assert.equal(chooseCarry({ ETH: undefined, BTC: undefined }, 'ETH', 2).coin, undefined);
});

test('carry: the band of the rebalance and the stop before the liquidation', () => {
  assert.equal(needsRebalance(3000, 3700, 2), false);
  assert.equal(needsRebalance(3000, 3800, 2), true);
  assert.equal(needsRebalance(3000, 2200, 2), true);
  assert.equal(needsRebalance(3000, 4100, 1), false);
  assert.equal(needsRebalance(0, 4000, 2), false);
  assert.ok(Math.abs(carryStopPx(3000, 2) - 4050) < 1e-9);
  assert.ok(Math.abs(carryStopPx(3000, 1) - 4800) < 1e-9);
  // the liquidation is closer than the stop: 3 % before it
  assert.ok(Math.abs(carryStopPx(3000, 2, 4000) - 3880) < 1e-9);
  assert.ok(Math.abs(carryStopPx(3000, 2, 5000) - 4050) < 1e-9);
});

test('carry: on paper the price cancels out, funding and fees remain', () => {
  const paper: CarryPaper = { cash: 1000, margin: 0, size: 0, refPx: 0 };
  const cost = CARRY_SPOT_COST + CARRY_PERP_COST;
  const openFees = paperOpen(paper, 2000, 2);
  assert.ok(Math.abs(paper.size - 1000 * (2 / 3) / 2000) < 1e-12);
  assert.ok(Math.abs(openFees - 1000 * (2 / 3) * cost) < 1e-9);
  assert.ok(Math.abs(paperValue(paper) - (1000 - openFees)) < 1e-9);
  // a day at 0.003 % an hour on the short
  const got = paperFunding(paper, 0.00003, 24, 2000);
  assert.ok(Math.abs(got - paper.size * 2000 * 0.00003 * 24) < 1e-12);
  // the price rises 40 %: the value stays (up to the fees of what moves)
  const value = paperValue(paper);
  const moveFees = paperRebalance(paper, 2800, 2);
  assert.ok(Math.abs(paperValue(paper) - (value - moveFees)) < 1e-9);
  assert.equal(paper.refPx, 2800);
  assert.ok(Math.abs(paper.size * 2800 - (paperValue(paper) + moveFees) * (2 / 3)) < 1e-6);
  // closed at another price: cash = everything less the fees of both legs
  const before = paperValue(paper);
  const closeFees = paperClose(paper, 2500);
  assert.equal(paper.size, 0);
  assert.equal(paper.margin, 0);
  assert.ok(Math.abs(paper.cash - (before - closeFees)) < 1e-9);
});
