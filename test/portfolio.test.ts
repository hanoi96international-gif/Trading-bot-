// The portfolio trader's rule: trend signals from daily closes, the changes it wants, the review over the past and
// the coins' venues on the app's chains.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownWeth } from '../src/prices.ts';
import {
  DEFAULT_PORTFOLIO_COINS,
  PORTFOLIO_COINS,
  type DailyCloses,
  isWrappedGas,
  portfolioMoves,
  portfolioSignals,
  reviewPortfolio,
  trendText,
  weightOf,
} from '../src/trading/portfolio.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1);

/** Daily closes from a list of prices, one a day from T0. */
function series(prices: number[]): DailyCloses {
  return prices.map((close, i) => [T0 + i * DAY, close]);
}

/** A price that grows (or shrinks) by `step` a day, with a small wobble. */
function trend(days: number, start: number, step: number): number[] {
  return Array.from({ length: days }, (_, i) => start * (1 + step) ** i * (1 + 0.01 * Math.sin(i)));
}

test('portfolio: a coin above its 50/100/200-day averages gets its share, one below gets nothing', () => {
  const closes = new Map([
    ['UP', series(trend(300, 100, 0.004))],
    ['DOWN', series(trend(300, 100, -0.004))],
  ]);
  const signals = portfolioSignals(closes, ['UP', 'DOWN'], 'normal');
  const up = signals.find((signal) => signal.coin === 'UP')!;
  const down = signals.find((signal) => signal.coin === 'DOWN')!;
  assert.equal(up.up, 3);
  assert.equal(up.of, 3);
  assert.equal(up.weight, 0.5);
  assert.equal(down.up, 0);
  assert.equal(down.weight, 0);
  assert.match(trendText(up), /3\/3: über allen/);
  assert.match(trendText(down), /0\/3: unter allen/);
  // a young coin (fewer than 101 days) has no signal yet
  assert.equal(portfolioSignals(new Map([['NEW', series(trend(60, 1, 0.01))]]), ['NEW'], 'normal').length, 0);
});

test('portfolio: "calm" takes less of a coin that swings hard', () => {
  assert.equal(weightOf(3, 3, 0.4, 0.25, 'calm'), 0.25);
  assert.equal(weightOf(3, 3, 1, 0.25, 'calm'), 0.125);
  assert.equal(weightOf(3, 3, 1, 0.25, 'normal'), 0.25);
  assert.ok(Math.abs(weightOf(2, 3, undefined, 0.3, 'normal') - 0.2) < 1e-12);
});

test('portfolio: moves sell first, leave small gaps alone and sell all at the kill switch', () => {
  const signal = (coin: string, weight: number, up = 3) => ({ coin, t: T0, close: 1, up, of: 3, weight });
  const signals = [signal('A', 0.5), signal('B', 0, 0)];
  const held = new Map([
    ['A', 100],
    ['B', 300],
  ]);
  const moves = portfolioMoves({ signals, coins: ['A', 'B'], held, equityUsd: 1000, minUsd: 10 });
  assert.deepEqual(
    moves.map((move) => [move.coin, move.action, Math.round(move.usd), move.share]),
    [
      ['B', 'sell', 300, 1],
      ['A', 'buy', 400, 0],
    ],
  );
  // within the band (a quarter of the coin's slot): nothing to do
  assert.equal(portfolioMoves({ signals: [signal('A', 0.5)], coins: ['A', 'B'], held: new Map([['A', 420]]), equityUsd: 1000, minUsd: 10 }).length, 0);
  // too much of a coin: a part of it is sold
  const trim = portfolioMoves({ signals: [signal('A', 0.25, 2)], coins: ['A', 'B'], held: new Map([['A', 500]]), equityUsd: 1000, minUsd: 10 });
  assert.equal(trim[0]!.action, 'sell');
  assert.ok(Math.abs(trim[0]!.share - 0.5) < 1e-9);
  // no signal today: the holding stays; the kill switch sells it anyway
  assert.equal(portfolioMoves({ signals: [], coins: ['A'], held: new Map([['A', 500]]), equityUsd: 1000, minUsd: 10 }).length, 0);
  const all = portfolioMoves({ signals: [], coins: ['A'], held: new Map([['A', 500]]), equityUsd: 1000, minUsd: 10, sellAll: true });
  assert.deepEqual(all.map((move) => [move.coin, move.action, move.share, move.why]), [['A', 'sell', 1, 'Not-Stopp']]);
  // a coin taken out of the list is sold
  assert.equal(portfolioMoves({ signals: [signal('A', 0.5)], coins: ['A'], held: new Map([['C', 50]]), equityUsd: 1000, minUsd: 10 })[0]!.coin, 'C');
});

test('portfolio: the review follows a rise, steps aside in a crash and counts the costs', () => {
  // up for a year, then down by more than half: the rule leaves on the way down, holding rides it to the bottom
  const prices = [...trend(400, 100, 0.004), ...trend(300, 100 * 1.004 ** 400, -0.004)];
  const closes = new Map([['X', series(prices)]]);
  const review = reviewPortfolio(closes, ['X'], 'normal')!;
  assert.ok(review);
  assert.ok(review.days > 500);
  assert.ok(review.hold < review.total, `rule ${review.total} vs hold ${review.hold}`);
  assert.ok(review.maxDrawdown < review.holdDrawdown);
  assert.ok(review.trades >= 2);
  assert.ok(review.exposure > 0 && review.exposure < 1);
  assert.equal(review.curve[0]![0] >= T0, true);
  assert.ok(review.years.length >= 2);
  // the same without costs ends higher
  const free = reviewPortfolio(closes, ['X'], 'normal', 0)!;
  assert.ok(free.total > review.total);
  // too little data: no review
  assert.equal(reviewPortfolio(new Map([['X', series(trend(50, 1, 0.01))]]), ['X'], 'normal'), undefined);
});

test('portfolio: every coin has a venue on an app chain; "weth" is the chain\'s wrapped gas coin', () => {
  for (const id of DEFAULT_PORTFOLIO_COINS) assert.ok(PORTFOLIO_COINS.some((coin) => coin.id === id), id);
  for (const coin of PORTFOLIO_COINS) {
    assert.ok(coin.venues.length > 0, coin.id);
    for (const venue of coin.venues) {
      if (isWrappedGas(venue)) assert.ok(knownWeth(venue.chainId), `${coin.id} on ${venue.chainId}`);
      else assert.match(venue.token, /^0x[0-9a-fA-F]{40}$/, `${coin.id} on ${venue.chainId}`);
    }
  }
  const eth = PORTFOLIO_COINS.find((coin) => coin.id === 'ETH')!;
  assert.ok(eth.venues.some((venue) => venue.chainId === '8453') && eth.venues.some((venue) => venue.chainId === '42161'));
});
