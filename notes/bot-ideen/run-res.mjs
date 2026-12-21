// Same period, three resolutions: does the advantage of waiting survive finer data?
import { readFileSync } from 'node:fs';
import { simulate } from './lp.mjs';
const coin = process.argv[2];
const ivs = { '5m': 300e3, '15m': 900e3, '1h': 3600e3 };
const data = Object.fromEntries(Object.keys(ivs).map((iv) => [iv, JSON.parse(readFileSync(`data/${coin}-${iv}.json`))]));
const from = data['5m'][0][0];
const variants = [['sofort', {}], ['+0,5w', { distK: 0.5 }], ['+1w', { distK: 1 }], ['15min', { waitMs: 9e5 }], ['1h', { waitMs: 36e5 }], ['4h', { waitMs: 144e5 }]];
for (const w of (process.argv[3] ?? '0.005,0.015,0.035').split(',').map(Number)) {
  console.log(`\n${coin} ±${(w * 100).toFixed(1)} %   BE-APR (Reb/J, im Bereich) je Auflösung, seit ${new Date(from).toISOString().slice(0, 10)}`);
  for (const [name, o] of variants) {
    const cells = Object.entries(ivs).map(([iv, ms]) => {
      const c = data[iv].filter((r) => r[0] >= from);
      const r = simulate(c, ms, { width: w, ...o });
      return `${iv}: ${(r.loss / r.F * 100).toFixed(0).padStart(5)} % (${String(Math.round(r.rebalances)).padStart(5)}, ${(r.inShare * 100).toFixed(0)} %)`;
    });
    console.log(`  ${name.padEnd(7)} ${cells.join('   ')}`);
  }
}
