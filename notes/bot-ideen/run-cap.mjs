import { readFileSync } from 'node:fs';
import { simulate } from './lp.mjs';
const variants = [['30 s', { waitMs: 30e3 }], ['30 s, 6/Tag', { waitMs: 30e3, dayCap: 6 }], ['30 s, 24/Tag', { waitMs: 30e3, dayCap: 24 }], ['15 min', { waitMs: 9e5 }], ['15 min, 6/Tag', { waitMs: 9e5, dayCap: 6 }]];
for (const vs of [false, true]) {
  console.log(`\n15m, Gebühren ${vs ? 'nach Volumen' : 'gleichmäßig'}: Netto %/J bei APR = 1×/1,5×/2× BE (30 s ohne Limit); Reb/J`);
  for (const w of [0.005, 0.015]) {
    console.log(`  ±${(w * 100).toFixed(1)} %   ` + variants.map((v) => v[0].padStart(22)).join(''));
    for (const coin of ['BTC', 'ETH', 'SOL', 'HYPE']) {
      const c = JSON.parse(readFileSync(`data/${coin}-15m.json`));
      const base = simulate(c, 900e3, { width: w, waitMs: 30e3, volScale: vs });
      const be = base.loss / base.F;
      const cells = variants.map(([, o]) => {
        const r = simulate(c, 900e3, { width: w, volScale: vs, ...o });
        return [1, 1.5, 2].map((m) => ((m * be * r.F - r.loss) * 100).toFixed(0).padStart(5)).join('') + String(Math.round(r.rebalances)).padStart(6);
      });
      console.log(`   ${coin.padEnd(4)} ` + cells.join(' |'));
    }
  }
}
