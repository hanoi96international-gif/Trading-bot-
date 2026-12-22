// The same comparison on a random walk of the same volatility and candle length (no return to the mean in it): what
// one-sided re-entry gains there comes from the model or from saved costs, what it gains beyond that from real prices.
// node reentry-random.mjs 15m 24
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./reentry.mjs', import.meta.url), 'utf8').split("const iv = process.argv[2]")[0];
const { writeFileSync } = await import('node:fs'); writeFileSync('reentry-lib.mjs', src);
const { run } = await import('./reentry-lib.mjs');
const MS = { '5m': 3e5, '15m': 9e5, '1h': 36e5 }, iv = process.argv[2] ?? '15m', seeds = Number(process.argv[3] ?? 24), ms = MS[iv];
let state = 1; const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return (state + 0.5) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const pct = (x) => `${(x * 100).toFixed(0)}%`.padStart(6);
for (const coin of ['BTC', 'HYPE']) {
  const real = JSON.parse(readFileSync(`data/${coin}-${iv}.json`));
  const r = real.slice(1).map((c, i) => Math.log(c[4] / real[i][4])), sigma = Math.sqrt(r.reduce((a, b) => a + b * b, 0) / r.length);
  const steps = Math.max(10, Math.round(ms / 30e3)), s = sigma / Math.sqrt(steps);
  const sums = {};
  for (let k = 0; k < seeds; k++) {
    state = 1000 + k * 7919; let p = 100; const candles = [];
    for (let i = 0; i < real.length; i++) { const o = p; let h = p, l = p; for (let j = 0; j < steps; j++) { p *= Math.exp(s * gauss() - (s * s) / 2); if (p > h) h = p; if (p < l) l = p; } candles.push([real[0][0] + i * ms, o, h, l, p, 1]); }
    for (const w of [0.005, 0.015, 0.035, 0.1]) for (const mode of ['centre', 'edge']) { const x = run(candles, ms, { w, mode }); const e = (sums[`${w}|${mode}`] ??= { F: 0, loss: 0, list: [] }); e.F += x.F; e.loss += x.loss; e.list.push(x.loss / x.F); }
  }
  for (const w of [0.005, 0.015, 0.035, 0.1]) {
    const a = sums[`${w}|centre`], b = sums[`${w}|edge`]; const diff = a.list.map((x, i) => b.list[i] / x - 1).sort((x, y) => x - y);
    const re = run(real, ms, { w, mode: 'centre' }), rb = run(real, ms, { w, mode: 'edge' });
    console.log(`${iv} ${coin.padEnd(4)} ±${(w * 100).toFixed(1)}%  Zufall: BE mitte ${pct(a.loss / a.F)} einseitig ${pct(b.loss / b.F)} (${pct(b.loss / b.F / (a.loss / a.F) - 1)}; 10.–90. ${pct(diff[Math.floor(diff.length * 0.1)])} bis ${pct(diff[Math.floor(diff.length * 0.9)])}) | echt: ${pct(re.loss / re.F)} ${pct(rb.loss / rb.F)} (${pct(rb.loss / rb.F / (re.loss / re.F) - 1)})`);
  }
}
