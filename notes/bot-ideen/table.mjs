// Net result per year (fees - IL - costs, % of capital) at APR = 1x/1.5x/2x the break-even of "rebalance at once".
import { readFileSync } from 'node:fs';
import { simulate } from './lp.mjs';
const ms = { '5m': 300e3, '15m': 900e3, '1h': 3600e3 };
const waits = [['30 s', 30e3], ['15 min', 9e5], ['1 h', 36e5], ['2 h', 72e5], ['4 h', 144e5]];
for (const iv of process.argv[2].split(',')) for (const vs of [false, true]) {
  console.log(`\n${iv}, Gebühren ${vs ? 'nach Volumen' : 'gleichmäßig'}: Netto %/J bei APR = 1×/1,5×/2× Break-even (BE) von 30 s`);
  for (const w of [0.005, 0.015, 0.035, 0.1]) {
    const rows = [];
    for (const coin of ['BTC', 'ETH', 'SOL', 'HYPE']) {
      const c = JSON.parse(readFileSync(`data/${coin}-${iv}.json`));
      const base = simulate(c, ms[iv], { width: w, waitMs: 30e3, volScale: vs });
      const be = base.loss / base.F;
      const cells = waits.map(([, wm]) => {
        const r = simulate(c, ms[iv], { width: w, waitMs: wm, volScale: vs });
        return [1, 1.5, 2].map((m) => m * be * r.F - r.loss);
      });
      rows.push([coin, be, cells]);
    }
    console.log(`  ±${(w * 100).toFixed(1)} %   ` + waits.map(([n]) => n.padStart(16)).join(''));
    for (const [coin, be, cells] of rows) console.log(`   ${coin.padEnd(4)} BE ${(be * 100).toFixed(0).padStart(5)} %  ` + cells.map((x) => x.map((v) => (v * 100).toFixed(0).padStart(5)).join('')).join(' '));
  }
}
