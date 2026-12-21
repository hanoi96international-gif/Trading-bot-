import { readFileSync } from 'node:fs';
import { simulate } from './lp.mjs';
const iv = process.argv[2] ?? '1h';
const ms = { '15m': 900e3, '1h': 3600e3 }[iv];
const per = 3600e3 / ms; // candles per hour
const variants = [
  ['ohne Pause', null],
  ['6h > 1,5× 7T', { short: 6 * per, long: 168 * per, enter: 1.5, exit: 1.1 }],
  ['24h > 1,5× 7T', { short: 24 * per, long: 168 * per, enter: 1.5, exit: 1.1 }],
  ['24h > 2× 30T', { short: 24 * per, long: 720 * per, enter: 2, exit: 1.3 }],
  ['6h > 2× 7T', { short: 6 * per, long: 168 * per, enter: 2, exit: 1.2 }],
];
for (const vs of [false, true]) {
  console.log(`\n${iv}, Gebühren ${vs ? 'nach Volumen' : 'gleichmäßig'}: Netto %/J bei APR = 1×/1,5×/2× BE ohne Pause (Pausen/J)`);
  for (const w of [0.015, 0.035, 0.1]) {
    console.log(`  ±${(w * 100).toFixed(1)} %`);
    for (const coin of ['BTC', 'ETH', 'SOL', 'HYPE']) {
      const c = JSON.parse(readFileSync(`data/${coin}-${iv}.json`));
      const base = simulate(c, ms, { width: w, waitMs: 30e3, volScale: vs });
      const be = base.loss / base.F;
      const cells = variants.map(([, pz]) => {
        const r = simulate(c, ms, { width: w, waitMs: 30e3, volScale: vs, pause: pz ?? undefined });
        return [1, 1.5, 2].map((m) => ((m * be * r.F - r.loss) * 100).toFixed(0).padStart(5)).join('') + ` (${Math.round(r.pauses / r.years)})`;
      });
      console.log(`   ${coin.padEnd(4)} BE ${(be * 100).toFixed(0).padStart(5)}  ` + cells.join(' | '));
    }
  }
}
console.log('Varianten: ' + variants.map((v) => v[0]).join(' | '));
