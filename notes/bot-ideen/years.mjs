import { readFileSync } from 'node:fs';
import { run } from './reentry-lib.mjs';
const [coin] = process.argv.slice(2);
const pct = (x) => `${(x * 100).toFixed(0)}`.padStart(5);
for (const w of [0.005, 0.015, 0.035, 0.1]) {
  const cells = [];
  for (let y = 2021; y <= 2026; y++) {
    const c = JSON.parse(readFileSync(`data/${coin}${y}-15m.json`));
    const a = run(c, 9e5, { w, mode: 'centre' }), b = run(c, 9e5, { w, mode: 'edge' }), av = run(c, 9e5, { w, mode: 'centre', vol: true }), bv = run(c, 9e5, { w, mode: 'edge', vol: true });
    // net at 1.5 × the centred break-even, in points of the capital per year
    const net = (r, apr) => apr * r.F - r.loss, apr = (1.5 * a.loss) / a.F, aprv = (1.5 * av.loss) / av.F;
    cells.push(`${y}: ${pct(a.loss / a.F)}→${pct(b.loss / b.F)} (${pct(b.loss / b.F / (a.loss / a.F) - 1)}) netto ${pct(net(b, apr) - net(a, apr))}/${pct(net(bv, aprv) - net(av, aprv))}`);
  }
  console.log(`${coin.padEnd(4)} ±${(w * 100).toFixed(1)}% ${cells.join(' | ')}`);
}
