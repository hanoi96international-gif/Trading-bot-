import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  annualVolatility,
  bestNetRange,
  earningApr,
  learnSwapShare,
  lvrPerVariance,
  netRange,
  pairVolatility,
  rebalanceCosts,
  rebalancesPerYear,
} from '../src/range-economics.ts';

/** A price path with annual volatility σ, `stepsPerHour` steps an hour (seeded, normal steps by Box–Muller). */
function path(sigma: number, hours: number, stepsPerHour: number, seed = 11): number[] {
  let state = seed;
  const uniform = () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return (state + 0.5) / 2 ** 31;
  };
  const step = sigma / Math.sqrt(365 * 24 * stepsPerHour);
  const prices = [1];
  for (let i = 0; i < hours * stepsPerHour; i++) {
    const normal = Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    prices.push(prices[prices.length - 1]! * Math.exp(step * normal - (step * step) / 2));
  }
  return prices;
}

/** Locked-in loss a year of a ±w range recentred whenever the price leaves it (share of the value), and rebalances. */
function simulate(prices: readonly number[], w: number, years: number): { loss: number; rebalances: number } {
  const sa = Math.sqrt(1 - w);
  const sb = Math.sqrt(1 + w);
  const L = 1 / (2 - sa - 1 / sb);
  const value = (r: number) => L * (2 * Math.sqrt(r) - sa - r / sb);
  const hold = (r: number) => L * (1 - 1 / sb) * r + L * (1 - sa);
  let p0 = prices[0]!;
  let loss = 0;
  let rebalances = 0;
  for (const p of prices) {
    const r = p / p0;
    if (r <= 1 - w || r >= 1 + w) {
      const at = r <= 1 - w ? 1 - w : 1 + w;
      loss += hold(at) - value(at);
      rebalances++;
      p0 *= at;
    }
  }
  return { loss: loss / years, rebalances: rebalances / years };
}

test('LVR of a range: the formula against a simulated price path (σ 60 %, steps of a minute)', () => {
  assert.ok(Math.abs(lvrPerVariance(0.015) - 16.7) < 0.1, `${lvrPerVariance(0.015)}`);
  const hours = 24 * 120;
  const prices = path(0.6, hours, 60);
  const years = hours / (365 * 24);
  for (const w of [0.015, 0.035, 0.1]) {
    const measured = simulate(prices, w, years);
    const formula = 0.36 * lvrPerVariance(w);
    assert.ok(Math.abs(measured.loss / formula - 1) < 0.25, `±${w * 100} %: simuliert ${measured.loss.toFixed(2)}, Formel ${formula.toFixed(2)}`);
    const expected = rebalancesPerYear(w, 0.6);
    assert.ok(Math.abs(measured.rebalances / expected - 1) < 0.3, `±${w * 100} %: ${measured.rebalances.toFixed(0)} statt ${expected.toFixed(0)} Rebalances`);
  }
});

test('annual volatility from hourly closes, and of a pair from both tokens in dollars', () => {
  const hourly = path(0.6, 24 * 60, 1, 5);
  const sigma = annualVolatility(hourly, 1)!;
  assert.ok(Math.abs(sigma - 0.6) < 0.06, `${sigma}`);
  // the same moves in both tokens: the pair does not move
  assert.ok(pairVolatility(hourly, hourly, 1)! < 1e-9);
  // against a stablecoin (flat at 1) the pair moves like the token
  assert.ok(Math.abs(pairVolatility(hourly, hourly.map(() => 1), 1)! - sigma) < 1e-9);
  assert.equal(annualVolatility([1, 2, 3], 1), undefined);
});

test('net APR: a narrow range needs a high APR, otherwise a wider one earns more', () => {
  const costs = { swapCost: 0.0007, gasShare: 0.00004 };
  // ETH-like (σ 60 %) at 600 % at ±1.5 % and APRs falling with the width (as aero.xyz shows them)
  const table = [
    { percent: 0.5, apr: 1200 },
    { percent: 1.5, apr: 600 },
    { percent: 3.5, apr: 300 },
    { percent: 10, apr: 120 },
  ];
  const nets = table.map((row) => netRange(row.percent, row.apr, 0.6, costs));
  assert.ok(nets[0]!.net < 0, `±0,5 %: ${nets[0]!.net}`);
  assert.equal(bestNetRange(nets)!.percent, 3.5);
  // a calm pair (σ 5 %): the narrowest earns most
  assert.equal(bestNetRange(table.map((row) => netRange(row.percent, row.apr, 0.05, costs)))!.percent, 0.5);
  assert.equal(bestNetRange([]), undefined);
});

test('volatility of a pool pair from Hyperliquid: one request per coin an hour, stablecoins flat, unknown tokens none', async () => {
  const { PairVolatility, STABLE_PAIR_VOLATILITY } = await import('../src/app/pair-volatility.ts');
  const now = Date.UTC(2026, 11, 20, 12);
  const asked: string[] = [];
  const request = async (req: { body?: string }) => {
    const coin = JSON.parse(req.body!).req.coin as string;
    asked.push(coin);
    const closes = path(coin === 'ETH' ? 0.6 : 0.4, 24 * 7, 1, coin === 'ETH' ? 3 : 9);
    const start = now - (closes.length + 1) * 3_600_000;
    const rows = closes.map((c, i) => ({ t: start + i * 3_600_000, o: c, h: c, l: c, c: String(c), v: '1' }));
    return { status: 200, body: JSON.stringify(rows) };
  };
  const vol = new PairVolatility(request, () => now);
  const eth = (await vol.of('WETH', 'USDC'))!;
  assert.ok(eth > 0.4 && eth < 0.8, `${eth}`);
  assert.equal(await vol.of('USDC', 'WETH'), eth);
  const pair = (await vol.of('WETH', 'cbBTC'))!;
  assert.ok(pair > 0.5, `${pair}`);
  assert.deepEqual(asked, ['ETH', 'BTC']);
  assert.equal(await vol.of('USDC', 'USDT'), STABLE_PAIR_VOLATILITY);
  assert.equal(await vol.of('WETH', 'UNKNOWNX'), undefined);
  assert.equal(await vol.of('WETH', 'ETH'), 0);
  // currencies: no exchange the app reads has them, their usual move of a year is known; the livelier of two tells
  assert.equal(await vol.of('ZCHF', 'USDC'), 0.07);
  assert.equal(await vol.of('USDC', 'EURC'), 0.054);
  assert.equal(await vol.of('EURC', 'BRZ'), 0.174);
  assert.equal(await vol.of('ZCHF', 'VCHF'), STABLE_PAIR_VOLATILITY);
  assert.equal(await vol.of('USDC', 'WARS'), undefined, 'der argentinische Peso: nicht gemessen');
  assert.equal(await vol.of('WETH', 'ZCHF'), undefined, 'gegen Krypto sagt die Währung allein nichts');
  assert.deepEqual(asked, ['ETH', 'BTC']);
});

test('what a range earns depends on how the position earns', () => {
  // Aero: staked the rewards, unstaked the fees
  assert.equal(earningApr(300, 40, { staked: true }), 300);
  assert.equal(earningApr(300, 40, { staked: false }), 40);
  // a farm keeps the fees besides the rewards; Pharaoh pays every position in range, staking or not
  assert.equal(earningApr(300, 40, { staked: true, farms: true }), 340);
  assert.equal(earningApr(300, 40, { staked: false, positionRewards: true }), 340);
  assert.equal(earningApr(undefined, undefined, { staked: true }), 0);
});

test('the costs of a rebalance: half the value swapped, gas by chain', () => {
  const base = rebalanceCosts(500, 8453n, 1000);
  assert.ok(Math.abs(base.swapCost - 0.0007) < 1e-12);
  assert.ok(Math.abs(base.gasShare - 0.00035) < 1e-12);
  assert.ok(Math.abs(rebalanceCosts(500, '1', 2000).gasShare - 0.004) < 1e-12, 'Ethereum: 8 $');
  assert.ok(Math.abs(rebalanceCosts(100, 1, 0.5).gasShare - 0.008) < 1e-12, 'an empty position counts as 1,000 $');
});

test('what the position\'s own swaps cost replaces the pool fee in the reckoning', () => {
  assert.equal(learnSwapShare(undefined, 0.5, 1000), 0.0005);
  assert.ok(Math.abs(learnSwapShare(0.0005, 1.5, 1000)! - (0.0005 * 0.7 + 0.0015 * 0.3)) < 1e-12);
  // got more than the pool's price said: no cost; a jump of the price counts at most 3 %; nothing traded: as before
  assert.equal(learnSwapShare(undefined, -2, 1000), 0);
  assert.equal(learnSwapShare(undefined, 500, 1000), 0.03);
  assert.equal(learnSwapShare(0.001, 1, 0), 0.001);
  assert.equal(learnSwapShare(0.001, NaN, 1000), 0.001);
  assert.equal(rebalanceCosts(3000, 8453n, 1000).swapCost, 0.0032);
  assert.equal(rebalanceCosts(3000, 8453n, 1000, 0.0004).swapCost, 0.0004);
  assert.equal(rebalanceCosts(3000, 8453n, 1000, 0).swapCost, 0.0001, 'never free');
  // ETH (σ 60 %) in a 0.3 % pool: with the real costs a narrower range earns most
  const widths = [0.5, 1, 1.5, 2.5, 3.5, 5, 10, 20];
  const best = (learned?: number) => bestNetRange(widths.map((w) => netRange(w, 1000 / w, 0.6, rebalanceCosts(3000, 8453n, 3000, learned))))!;
  assert.ok(best(0.0004).percent < best().percent, `${best(0.0004).percent} gegen ${best().percent}`);
  assert.ok(best(0.0004).net > best().net);
});

test('a calm pair is best narrow, a wild one wide', () => {
  // APR falls about with the width (the same liquidity spread wider)
  const widths = [0.5, 1, 1.5, 2.5, 3.5, 5, 10, 20];
  const costs = rebalanceCosts(500, 8453n, 1000);
  const best = (sigma: number) => bestNetRange(widths.map((w) => netRange(w, 600 / w, sigma, costs)))!.percent;
  // APR and LVR both fall with 1/w: the fees beat the LVR at any width or at none, and the rebalances (1/w²) push
  // the best width out from the narrowest the closer the LVR comes to the fees
  const calm = best(0.1);
  const usual = best(0.45);
  const wild = best(0.6);
  assert.equal(calm, 0.5);
  assert.ok(usual > calm && usual < wild, `${calm} < ${usual} < ${wild}`);
  assert.equal(wild, 20, 'the LVR beats the fees: the widest loses least');
});
