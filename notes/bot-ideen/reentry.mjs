// Re-entry after leaving the range: centred (swap half) against one-sided next to the price (no swap at all), and a
// range that is placed one-sided and widened towards the price. Net of a constant 50/50 holding (directional luck out).
// node reentry.mjs 15m   (reads data/<COIN>-<int>.json, see fetch.mjs)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { holdings, pathOf, value } from './lp.mjs';
const YEAR = 365 * 864e5, sq = Math.sqrt;
const MS = { '5m': 3e5, '15m': 9e5, '1h': 36e5 };
export function run(candles, ms, { w, mode, waitMs = 30e3, dayCap = 6, swapCost = 0.0007, gas = 0.0003, vol = false }) {
  let pa, pb, L, start; // the segment's range and the price it began at
  let pnl = 0, bench = 0, F = 0, cost = 0, n = 0, inT = 0, out = null, day = -1, cap = 0;
  const usd = candles.map((c) => c[5] * c[4]), mean = usd.reduce((a, b) => a + b, 0) / usd.length;
  const place = (p, side) => {
    if (side === 0) { pa = p * (1 - w); pb = p * (1 + w); L = 1 / (2 * sq(p) - sq(pa) - p / sq(pb)); }
    else if (side > 0) { pb = p * 0.9999; pa = pb * (1 - 2 * w); L = 1 / (sq(pb) - sq(pa)); } // above the old range: all in dollars, below the price
    else { pa = p * 1.0001; pb = pa * (1 + 2 * w); L = 1 / p / (1 / sq(pa) - 1 / sq(pb)); } // below it: all in the coin, above the price
    start = p;
  };
  const settle = (p) => { pnl += value(L, pa, pb, p) - 1; bench += 0.5 * (p / start - 1); };
  place(candles[0][1], 0);
  let p = candles[0][1];
  for (let i = 0; i < candles.length; i++) {
    const scale = vol ? Math.min(usd[i] / mean, 20) : 1, pts = pathOf(candles[i], ms);
    for (let j = 1; j < pts.length; j++) {
      const [t0, p0] = pts[j - 1], [t1, p1] = pts[j], steps = Math.max(1, Math.ceil(Math.abs(Math.log(p1 / p0)) / (w / 8)));
      for (let s = 1; s <= steps; s++) {
        const dt = (t1 - t0) / steps, tb = t0 + dt * s, q = p0 * (p1 / p0) ** (s / steps), d = Math.floor(tb / 864e5);
        if (d !== day) { day = d; cap = 0; }
        if (q > pa && q < pb) { F += (value(L, pa, pb, q) * dt / YEAR) * scale; inT += dt; out = null; }
        else {
          out ??= tb;
          const up = q >= pb, far = up ? q / pb - 1 : pa / q - 1;
          // one-sided: only worth moving once the price ran away from the range by a quarter of its half width
          const go = mode === 'centre' ? true : far > w / 4;
          if (go && tb - out >= waitMs && cap < dayCap) {
            settle(q);
            const c = (mode === 'centre' ? 0.5 * swapCost : 0) + gas;
            cost += c; pnl -= c; n++; cap++; out = null;
            place(q, mode === 'centre' ? 0 : up ? 1 : -1);
          }
        }
        p = q;
      }
    }
  }
  settle(p);
  const years = (candles.at(-1)[0] + ms - candles[0][0]) / YEAR;
  return { F: F / years, loss: (bench - pnl) / years, n: n / years / 365, inT: inT / years / YEAR, cost: cost / years };
}
// only when started itself: years.mjs takes `run` from here
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const iv = process.argv[2] ?? '15m';
  const pct = (x) => `${(x * 100).toFixed(0)}%`.padStart(7);
  for (const w of [0.005, 0.015, 0.035, 0.1]) {
    for (const coin of ['BTC', 'ETH', 'SOL', 'HYPE']) {
      const candles = JSON.parse(readFileSync(`data/${coin}-${iv}.json`));
      const cells = ['centre', 'edge'].map((mode) => { const r = run(candles, MS[iv], { w, mode }), v = run(candles, MS[iv], { w, mode, vol: true }); return { be: r.loss / r.F, bev: v.loss / v.F, ...r }; });
      // cheaper swaps (0.02 % instead of 0.07 %): what the aggregator route brings
      const cheap = run(candles, MS[iv], { w, mode: 'centre', swapCost: 0.0002 });
      const at = (r, apr) => pct(apr * r.F - r.loss);
      const apr = 1.5 * cells[0].be;
      console.log(`±${w * 100}% ${coin.padEnd(4)} BE mitte ${pct(cells[0].be)} einseitig ${pct(cells[1].be)} billiger Tausch ${pct(cheap.loss / cheap.F)} | nach Volumen ${pct(cells[0].bev)} ${pct(cells[1].bev)} | im Bereich ${pct(cells[0].inT)} ${pct(cells[1].inT)} | Netto bei 1,5×BE ${at(cells[0], apr)} ${at(cells[1], apr)} ${at(cheap, apr)} | je Tag ${cells[0].n.toFixed(1)} ${cells[1].n.toFixed(1)}`);
    }
  }
}
