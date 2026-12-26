// The portfolio trader's rule: trend signals from daily closes, the changes it wants, the review over the past and
// the coins' venues on the app's chains.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownWeth } from '../src/prices.ts';
import { analyseCoin, analysisLines, fibSwing, fibZone, highsLows } from '../src/trading/analysis.ts';
import {
  DEFAULT_PORTFOLIO_COINS,
  PORTFOLIO_COINS,
  PORTFOLIO_TOOLS,
  type DailyCloses,
  type PortfolioTool,
  SLOT_CAP,
  closeForAverages,
  closeToLose,
  isWrappedGas,
  portfolioBudgetCheck,
  portfolioBudgetText,
  portfolioBuildDays,
  portfolioBuildText,
  portfolioMoves,
  portfolioSignals,
  portfolioSlots,
  marketRegime,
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
  // both swing alike, so both get an equal slot
  assert.ok(Math.abs(up.slot! - 0.5) < 1e-9 && Math.abs(down.slot! - 0.5) < 1e-9);
  assert.ok(Math.abs(up.weight - 0.5) < 1e-9);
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
  // a coin not held yet is bought from the smallest buy on, as in the review (a wild coin's third of a small slot is
  // below the band of a quarter of the equal share); a held coin keeps the band
  const small = portfolioMoves({ signals: [signal('A', 0.1, 1)], coins: ['A', 'B'], held: new Map(), equityUsd: 1000, minUsd: 10 });
  assert.deepEqual(small.map((move) => [move.coin, move.action, Math.round(move.usd)]), [['A', 'buy', 100]]);
  assert.equal(portfolioMoves({ signals: [signal('A', 0.2, 2)], coins: ['A', 'B'], held: new Map([['A', 100]]), equityUsd: 1000, minUsd: 10 }).length, 0);
});

test('portfolio: how many days the limits need to buy the coins the first time', () => {
  // 1000 $ on 9 coins within 1000 $ per action and 5000 $ a day: one day
  assert.equal(portfolioBuildDays(1000, 9, 1000, 5000, 24), 1);
  // 20000 $: four days of 5000 $
  assert.equal(portfolioBuildDays(20_000, 9, 1000, 5000, 24), 4);
  // 30 coins: more buys than the 24 actions of a day
  assert.equal(portfolioBuildDays(3000, 30, 1000, 5000, 24), 2);
  // 9000 $ in pieces of 100 $: 90 actions, four days
  assert.equal(portfolioBuildDays(9000, 9, 100, 100_000, 24), 4);
  assert.equal(portfolioBuildText(1, 5000, 24, (usd) => `${usd} $`), undefined);
  assert.match(portfolioBuildText(4, 5000, 24, (usd) => `${usd} $`)!, /etwa 4 Tage: höchstens 5000 \$ und 24 Aktionen am Tag/);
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

/** A price on a rise of `step` a day whose daily moves swing by `wobble` (alternating up and down). */
function wobbly(days: number, start: number, step: number, wobble: number): number[] {
  return Array.from({ length: days }, (_, i) => start * (1 + step) ** i * (1 + (i % 2 ? wobble : -wobble)));
}

test('portfolio: calm coins get larger slots, none more than twice the equal share', () => {
  // in proportion to 1/volatility: 20 % gets twice of 40 %
  const two = portfolioSlots(new Map([['CALM', 0.2], ['WILD', 0.4]]), 2);
  assert.ok(Math.abs(two.get('CALM')! - 2 / 3) < 1e-9 && Math.abs(two.get('WILD')! - 1 / 3) < 1e-9);
  // gold-like coin among wild ones: capped at twice the equal share, the rest goes to the others in proportion
  const four = portfolioSlots(new Map([['GOLD', 0.1], ['A', 0.8], ['B', 0.8], ['C', 1.6]]), 4);
  assert.ok(Math.abs(four.get('GOLD')! - SLOT_CAP / 4) < 1e-9, `gold ${four.get('GOLD')}`);
  assert.ok(Math.abs([...four.values()].reduce((sum, slot) => sum + slot, 0) - 1) < 1e-9);
  assert.ok(Math.abs(four.get('A')! - 2 * four.get('C')!) < 1e-9);
  // two of three coins have a signal: they share two thirds, the young one keeps its third free
  const young = portfolioSlots(new Map([['A', 0.5], ['B', 0.5]]), 3);
  assert.ok(Math.abs(young.get('A')! - 1 / 3) < 1e-9 && Math.abs(young.get('B')! - 1 / 3) < 1e-9);
  // a coin without a volatility counts as swinging like the average of the others
  const unknown = portfolioSlots(new Map<string, number | undefined>([['A', 0.4], ['B', 0.8], ['C', undefined]]), 3);
  assert.ok(Math.abs(unknown.get('C')! - portfolioSlots(new Map([['A', 0.4], ['B', 0.8], ['C', 0.6]]), 3).get('C')!) < 1e-9);
  assert.equal(portfolioSlots(new Map(), 3).size, 0);
});

test('portfolio: the signals give the calmer coin the larger slot and carry the analysis', () => {
  const closes = new Map([
    ['CALM', series(wobbly(260, 100, 0.003, 0.004))],
    ['WILD', series(wobbly(260, 100, 0.003, 0.03))],
  ]);
  const signals = portfolioSignals(closes, ['CALM', 'WILD'], 'normal');
  const calm = signals.find((signal) => signal.coin === 'CALM')!;
  const wild = signals.find((signal) => signal.coin === 'WILD')!;
  assert.ok(calm.vol60! < wild.vol60!);
  // with two coins the cap (twice a half) does not bite: the calm one gets most
  assert.ok(calm.slot! > 0.8 && wild.slot! < 0.2, `calm slot ${calm.slot}`);
  assert.ok(calm.weight > wild.weight);
  assert.ok(Math.abs(calm.slot! + wild.slot! - 1) < 1e-9);
  assert.ok(calm.analysis?.fib && calm.analysis.rsi !== undefined);
  // the band of a move is a quarter of the equal share; the reason names the target of the coin's own slot
  const moves = portfolioMoves({ signals, coins: ['CALM', 'WILD'], held: new Map(), equityUsd: 1000, minUsd: 10 });
  const buy = moves.find((move) => move.coin === 'CALM')!;
  assert.equal(buy.action, 'buy');
  assert.ok(Math.abs(buy.usd - calm.weight * 1000) < 1e-6);
  assert.match(buy.why, /Trend 3\/3: Ziel 100 % seines Anteils/);
});

test('analysis: Fibonacci levels of a rise and of a fall, and where the close lies', () => {
  const t = Array.from({ length: 200 }, (_, i) => T0 + i * DAY);
  // a rise from 100 (day 10) to 200 (day 150), then back to 150: half of it given back
  const close = t.map((_, i) => (i <= 10 ? 100 : i <= 150 ? 100 + ((i - 10) / 140) * 100 : 200 - ((i - 150) / 49) * 50));
  const rise = fibSwing(t, close, close, close[199]!, 199)!;
  assert.equal(rise.upswing, true);
  assert.equal(rise.high, 200);
  assert.equal(rise.low, 100);
  assert.equal(rise.highAt, t[150]);
  assert.ok(Math.abs(rise.depth - 0.5) < 1e-9);
  assert.deepEqual(
    rise.levels.map((level) => Math.round(level.price * 10) / 10),
    [176.4, 161.8, 150, 138.2, 121.4],
  );
  // a fall: the levels are recoveries from the low
  const down = close.map((value) => 300 - value);
  const fall = fibSwing(t, down, down, down[199]!, 199)!;
  assert.equal(fall.upswing, false);
  assert.deepEqual(
    fall.levels.map((level) => Math.round(level.price * 10) / 10),
    [123.6, 138.2, 150, 161.8, 178.6],
  );
  // fewer than 200 days: no swing
  assert.equal(fibSwing(t, close, close, close[150]!, 150), undefined);
  assert.equal(fibZone(0.1), 'unter 23,6 %');
  assert.equal(fibZone(0.45), 'zwischen 38,2 % und 50 %');
  assert.equal(fibZone(0.9), 'über 78,6 %');
});

test('analysis: support, resistance and the indicators in plain words; highs and lows fall back to the close', () => {
  const rows = wobbly(260, 100, 0.003, 0.01).map((close, i) => [T0 + i * DAY, close, close * 1.01, close * 0.99] as const);
  const a = analyseCoin(rows)!;
  assert.ok(a.fib && a.fib.upswing);
  assert.ok(a.support && a.support.price < a.close);
  assert.ok(a.rsi! > 0 && a.rsi! < 100);
  assert.ok(a.macd && a.adx && a.bollinger);
  assert.deepEqual(
    a.averages.map((avg) => avg.days),
    [50, 100, 200],
  );
  // a new high: no resistance above but the levels under it
  const top = analyseCoin(rows.map((row, i) => (i === rows.length - 1 ? [row[0], row[1] * 1.5, row[1] * 1.5, row[3]] as const : row)))!;
  assert.equal(top.resistance, undefined);
  const lines = analysisLines(top, (usd) => `${usd.toFixed(0)} $`, () => 'Tag');
  const tools = lines.map((line) => line.tool);
  for (const tool of ['Fibonacci', 'Fibonacci-Stufen', 'Kursmarken', 'RSI (14)', 'MACD', 'ADX (14)', 'Bollinger (20, 2)']) assert.ok(tools.includes(tool), tool);
  assert.match(lines.find((line) => line.tool === 'Kursmarken')!.text, /kein Widerstand darüber \(neues Hoch\)/);
  assert.equal(lines.find((line) => line.tool === 'Fibonacci-Stufen')!.text.split('\n').length, 5);
  assert.match(lines.find((line) => line.tool === 'RSI (14)')!.text, /überkauft/);
  // rows without high and low (stored before 1.29.0), or with nonsense: the close
  const plain = highsLows([
    [T0, 10],
    [T0 + DAY, 12, 11, 13],
    [T0 + 2 * DAY, 11, 12, 10],
  ]);
  assert.deepEqual([...plain.high], [10, 12, 12]);
  assert.deepEqual([...plain.low], [10, 12, 10]);
  assert.equal(analyseCoin([]), undefined);
});

test('portfolio: the review puts each chart tool on top of the rule, over the same days', () => {
  const prices = [...wobbly(400, 100, 0.004, 0.02), ...wobbly(300, 100 * 1.004 ** 400, -0.004, 0.02)];
  const closes = new Map([
    ['X', series(prices)],
    ['Y', series(prices.map((price, i) => price * (1 + 0.3 * Math.sin(i / 40))))],
  ]);
  const plain = reviewPortfolio(closes, ['X', 'Y'], 'calm')!;
  assert.equal(plain.tools, undefined);
  const tools = Object.keys(PORTFOLIO_TOOLS) as PortfolioTool[];
  const review = reviewPortfolio(closes, ['X', 'Y'], 'calm', undefined, undefined, 120, tools)!;
  assert.equal(review.total, plain.total);
  // without Bitcoin's candles there is no market tool
  assert.deepEqual(
    review.tools!.map((entry) => entry.tool),
    tools.filter((tool) => tool !== 'market'),
  );
  for (const entry of review.tools!) {
    assert.ok(Number.isFinite(entry.total) && entry.maxDrawdown >= 0 && entry.maxDrawdown < 1, entry.tool);
    assert.ok(entry.trades > 0, entry.tool);
  }
  // a fourth vote or a halved share changes the result
  assert.ok(review.tools!.some((entry) => entry.total !== review.total));
});

test('portfolio: the market tool halves the altcoins while Bitcoin is below its 200-day average; the review counts interest on free money', () => {
  // Bitcoin rises for 400 days, then falls for 300; X rises longer (its trend holds while Bitcoin falls) and then falls; gold (PAXG) rises
  const btcPrices = [...wobbly(400, 100, 0.004, 0.02), ...wobbly(300, 100 * 1.004 ** 400, -0.004, 0.02)];
  const btc = series(btcPrices);
  const closes = new Map([
    ['X', series([...wobbly(560, 50, 0.002, 0.003), ...wobbly(140, 50 * 1.002 ** 560, -0.004, 0.003)])],
    ['PAXG', series(btcPrices.map((_, i) => 1000 * 1.0005 ** i))],
  ]);
  const plain = reviewPortfolio(closes, ['X', 'PAXG'], 'normal')!;
  const review = reviewPortfolio(closes, ['X', 'PAXG'], 'normal', undefined, undefined, 120, ['market'], { btc, cashApy: 5 })!;
  const market = review.tools!.find((entry) => entry.tool === 'market')!;
  assert.ok(market, 'with Bitcoin the market tool runs');
  assert.notEqual(market.total, review.total);
  // with interest on the money not in coins the rule earns more, the fall is no larger
  assert.equal(review.cash?.apy, 5);
  assert.ok(review.cash!.total > plain.total);
  assert.ok(review.cash!.maxDrawdown <= plain.maxDrawdown + 1e-9);
  // Bitcoin's side of its average now: below (it fell for 300 days), since the day it crossed
  const regime = marketRegime(btc)!;
  assert.equal(regime.below, true);
  assert.ok(regime.close < regime.average200);
  assert.ok(regime.since > btc[400]![0] && regime.since <= btc[btc.length - 1]![0]);
  assert.equal(marketRegime(btc.slice(0, 150)), undefined);
});

test('portfolio: a budget too small for its coins buys nothing, or only whole shares', () => {
  const money = (usd: number) => `${usd.toFixed(2)} $`;
  // 20 $ on 15 coins (the user's bot): a share of 1.33 $, at most 2.67 $, below the smallest buy of 10 $
  const tiny = portfolioBudgetCheck(20, 15);
  assert.equal(tiny.level, 'never');
  assert.ok(Math.abs(tiny.equalUsd - 20 / 15) < 1e-9);
  assert.ok(Math.abs(tiny.mostUsd - 40 / 15) < 1e-9);
  assert.equal(tiny.wholeUsd, 150);
  assert.equal(tiny.thirdsUsd, 450);
  assert.match(portfolioBudgetText(tiny, 20, 15, money)!, /^So kauft er nie: Mit 20\.00 \$ auf 15 Coins ist ein Anteil etwa 1\.33 \$, höchstens 2\.67 \$\. Käufe unter 10\.00 \$ lässt er aus.*Ab 150\.00 \$.*ab 450\.00 \$/);
  // 50 $ on 9: only the calm coins' larger shares reach 10 $
  assert.equal(portfolioBudgetCheck(50, 9).level, 'some');
  // 100 $ on 9 and 20 $ on one coin: whole shares only
  assert.equal(portfolioBudgetCheck(100, 9).level, 'whole');
  const one = portfolioBudgetCheck(20, 1);
  assert.equal(one.level, 'whole');
  assert.equal(one.mostUsd, 20, 'one coin gets at most the whole budget');
  assert.match(portfolioBudgetText(one, 20, 1, money)!, /auf 1 Coin ist ein Anteil etwa 20\.00 \$: Er kauft/);
  // 1000 $ on 9: the rule as measured
  assert.equal(portfolioBudgetCheck(1000, 9).level, 'ok');
  assert.equal(portfolioBudgetText(portfolioBudgetCheck(1000, 9), 1000, 9, money), undefined);
});

test('portfolio: the closes named in the plan are the ones at which the rule changes its mind', () => {
  // a random walk (seeded) with long rises and falls, cut at many days
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const prices = [100];
  for (let i = 1; i < 1500; i++) prices.push(prices[i - 1]! * (1 + 0.006 * Math.sin(i / 60) + 0.05 * random()));
  const upAfter = (rows: number[], close: number) => portfolioSignals(new Map([['X', series([...rows, close])]]), ['X'], 'normal')[0]!.up;
  const seen = { next: [0, 0, 0, 0], lose: [0, 0, 0, 0] };
  for (let day = 170; day < prices.length; day += 7) {
    const rows = prices.slice(0, day);
    const signal = portfolioSignals(new Map([['X', series(rows)]]), ['X'], 'normal')[0]!;
    // each step up: just below the close it is not taken, just above it is
    for (let count = signal.up + 1; count <= 3; count++) {
      const at = closeForAverages(rows, count)!;
      assert.ok(upAfter(rows, at * 0.9999) < count && upAfter(rows, at * 1.0001) >= count, `Tag ${day}: ${count} Schnitte ab ${at}`);
      seen.next[count]!++;
    }
    assert.equal(closeForAverages(rows, signal.up), undefined);
    // each step down
    for (let count = signal.up - 1; count >= 0; count--) {
      const at = closeToLose(rows, count)!;
      assert.ok(upAfter(rows, at * 1.0001) > count && upAfter(rows, at * 0.9999) <= count, `Tag ${day}: höchstens ${count} Schnitte unter ${at}`);
      seen.lose[count]!++;
    }
    assert.equal(closeToLose(rows, signal.up), undefined);
    assert.equal(signal.next, signal.up < 3 ? closeForAverages(rows, signal.up + 1) : undefined);
    assert.equal(signal.lose, signal.up > 0 ? closeToLose(rows, signal.up - 1) : undefined);
    assert.ok(signal.next !== undefined || signal.lose !== undefined);
  }
  assert.ok(seen.next.slice(1).every((n) => n > 20) && seen.lose.slice(0, 3).every((n) => n > 20), JSON.stringify(seen));
});
