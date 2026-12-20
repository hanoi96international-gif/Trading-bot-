import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annualVolatility, bestNetRange, lvrPerVariance, netRange, pairVolatility, rebalancesPerYear } from '../src/range-economics.ts';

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
});
