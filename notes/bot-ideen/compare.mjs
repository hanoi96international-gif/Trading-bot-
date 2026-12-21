// Real candles vs. a random walk with the same volatility and resolution.
// The random walk shows what waiting saves by costs alone; anything beyond is mean reversion in the data.
import { readFileSync } from 'node:fs';
import { simulate } from './lp.mjs';
const [coin, iv] = process.argv.slice(2);
const ms = { '5m': 300e3, '15m': 900e3, '1h': 3600e3 }[iv];
const real = JSON.parse(readFileSync(`data/${coin}-${iv}.json`));
const rets = real.slice(1).map((c, i) => Math.log(c[4] / real[i][4]));
const sigma = Math.sqrt(rets.reduce((a, b) => a + b * b, 0) / rets.length * (365 * 86400e3 / ms));
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }
function synth(seed) {
  const r = rng(seed), stepMs = 30e3, n = ms / stepMs, sd = sigma * Math.sqrt(stepMs / (365 * 86400e3));
  let p = 100; const out = [];
  for (let c = 0; c < real.length; c++) {
    const o = p; let h = p, l = p;
    for (let s = 0; s < n; s++) { p *= Math.exp(sd * gauss(r)); h = Math.max(h, p); l = Math.min(l, p); }
    out.push([real[c][0], o, h, l, p, 1]);
  }
  return out;
}
const synths = [1, 2, 3].map((s) => synth(s * 104729 + coin.length));
const variants = [['sofort', {}], ['+0,5w', { distK: 0.5 }], ['15min', { waitMs: 9e5 }], ['1h', { waitMs: 36e5 }], ['4h', { waitMs: 144e5 }]];
console.log(`${coin} ${iv}: ${real.length} Kerzen, σ ${(sigma * 100).toFixed(0)} %/J`);
for (const w of [0.005, 0.015, 0.035, 0.1]) {
  let r0, s0; const line = [];
  for (const [name, o] of variants) {
    const r = simulate(real, ms, { width: w, ...o });
    const be = r.loss / r.F;
    const sb = synths.map((c) => { const x = simulate(c, ms, { width: w, ...o }); return x.loss / x.F; }).reduce((a, b) => a + b, 0) / synths.length;
    if (!r0) { r0 = be; s0 = sb; }
    line.push(`${name} ${(be * 100).toFixed(0)}/${(sb * 100).toFixed(0)} (${((be / r0 - 1) * 100).toFixed(0)}/${((sb / s0 - 1) * 100).toFixed(0)} %)`);
  }
  console.log(`  ±${(w * 100).toFixed(1)} %  ` + line.join('  '));
}
