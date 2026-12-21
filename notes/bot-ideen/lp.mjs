// Concentrated-liquidity LP simulator on OHLC candles (token0 = coin, token1 = USD).
// Result per run: F = fee exposure (APR multiplier), loss = IL vs. hold + costs; alpha(APR) = APR*F - loss.
const YEAR = 365 * 24 * 3600e3;
const sq = Math.sqrt;

export function holdings(L, pa, pb, p) {
  if (p <= pa) return [L * (1 / sq(pa) - 1 / sq(pb)), 0];
  if (p >= pb) return [0, L * (sq(pb) - sq(pa))];
  return [L * (1 / sq(p) - 1 / sq(pb)), L * (sq(p) - sq(pa))];
}
export const value = (L, pa, pb, p) => { const [x, y] = holdings(L, pa, pb, p); return x * p + y; };

// Path inside a candle: open -> nearer extreme -> other extreme -> close, equal time per leg.
export function pathOf(c, ms) {
  const [t, o, h, l, cl] = c;
  const pts = Math.abs(o - h) < Math.abs(o - l) ? [o, h, l, cl] : [o, l, h, cl];
  return pts.map((p, i) => [t + (ms * i) / 3, p]);
}

export function simulate(candles, ms, opt) {
  const w = opt.width; // +-w around the price
  const swapCost = opt.swapCost ?? 0.0007; // pool fee + slippage on the swapped value
  const gasCost = opt.gasCost ?? 0.0003; // per rebalance, share of starting capital
  const dayCap = opt.dayCap ?? Infinity;
  const k = opt.distK ?? 0; // rebalance only k*w beyond the edge
  const waitMs = opt.waitMs ?? 0; // rebalance only after this long outside
  const usdVol = candles.map((c) => c[5] * c[4]);
  const meanVol = usdVol.reduce((a, b) => a + b, 0) / usdVol.length;
  const V0 = 1;
  let p = candles[0][1];
  let pa, pb, L, x0, y0;
  let lossSum = 0, F = 0, rebalances = 0, inTime = 0, cost = 0;
  let outSince = null, day = -1, dayCount = 0;
  const open = (V, price) => {
    pa = price * (1 - w); pb = price * (1 + w);
    L = V / (2 * sq(price) - sq(pa) - price / sq(pb));
    [x0, y0] = holdings(L, pa, pb, price);
  };
  open(V0, p);
  const settle = (price) => { // IL of the segment vs. holding its starting tokens
    lossSum += (x0 * price + y0) - value(L, pa, pb, price);
  };
  const rebalance = (price) => {
    settle(price);
    const V = value(L, pa, pb, price);
    const [x] = holdings(L, pa, pb, price);
    const npa = price * (1 - w), npb = price * (1 + w);
    const nL = V / (2 * sq(price) - sq(npa) - price / sq(npb));
    const [nx] = holdings(nL, npa, npb, price);
    const c = Math.abs(x - nx) * price * swapCost + gasCost * V0;
    cost += c; lossSum += c;
    open(V0, price); // constant notional: losses and costs are flows, not compounded
    rebalances++; dayCount++; outSince = null;
  };
  // Volatility pause: leave the pool while short-term volatility runs far above its longer average.
  const pause = opt.pause; let paused = false, pauses = 0;
  const lr = candles.map((c, i) => (i ? Math.log(c[4] / candles[i - 1][4]) : 0));
  const rv = (i, n) => { let s = 0; for (let j = Math.max(1, i - n + 1); j <= i; j++) s += lr[j] * lr[j]; return s / Math.min(n, i); };
  for (let i = 0; i < candles.length; i++) {
    if (pause && i > pause.long) {
      const ratio = Math.sqrt(rv(i - 1, pause.short) / rv(i - 1, pause.long));
      const q0 = candles[i][1];
      if (!paused && ratio > pause.enter) {
        settle(q0); lossSum += gasCost * V0; cost += gasCost * V0; paused = true; pauses++;
      } else if (paused && ratio < pause.exit) {
        const c = 0.5 * V0 * swapCost + gasCost * V0; lossSum += c; cost += c;
        open(V0, q0); paused = false; outSince = null;
      }
    }
    if (paused) continue;
    const scale = opt.volScale ? Math.min(usdVol[i] / meanVol, 20) : 1;
    const pts = pathOf(candles[i], ms);
    for (let j = 1; j < pts.length; j++) {
      const [t0, p0] = pts[j - 1], [t1, p1] = pts[j];
      // walk the leg in small steps so crossings and waiting times are caught
      const steps = Math.max(1, Math.ceil(Math.abs(Math.log(p1 / p0)) / (w / 8)));
      for (let s = 1; s <= steps; s++) {
        const ta = t0 + ((t1 - t0) * (s - 1)) / steps, tb = t0 + ((t1 - t0) * s) / steps;
        const q = p0 * Math.pow(p1 / p0, s / steps);
        const d = Math.floor(tb / 864e5);
        if (d !== day) { day = d; dayCount = 0; }
        const inside = q > pa && q < pb;
        const dt = tb - ta;
        if (inside) {
          F += value(L, pa, pb, q) / V0 * dt / YEAR * scale;
          inTime += dt;
          outSince = null;
        } else {
          if (outSince === null) outSince = tb;
          const far = q >= pb * (1 + k * w) || q <= pa * (1 - k * w);
          const long = tb - outSince >= waitMs;
          if (far && long && dayCount < dayCap) rebalance(q);
        }
        p = q;
      }
    }
  }
  if (!paused) settle(p);
  const years = (candles.at(-1)[0] + ms - candles[0][0]) / YEAR;
  return { F: F / years, loss: lossSum / years, rebalances: rebalances / years, inShare: inTime / (years * YEAR), cost: cost / years, years, pauses };
}
