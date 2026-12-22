import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync('hlp.json'));
const h = Object.fromEntries(d.portfolio)['allTime'];
const av = h.accountValueHistory.map(([t, v]) => [t, +v]), pnl = h.pnlHistory.map(([t, v]) => [t, +v]);
let idx = 1, peak = 1, dd = 0, ddAt = 0; const years = {}, quarters = {};
for (let i = 1; i < av.length; i++) {
  const base = (av[i - 1][1] + av[i][1]) / 2; if (!(base > 1e6)) continue;
  const r = (pnl[i][1] - pnl[i - 1][1]) / base; idx *= 1 + r; peak = Math.max(peak, idx);
  if (1 - idx / peak > dd) { dd = 1 - idx / peak; ddAt = av[i][0]; }
  const date = new Date(av[i][0]); const y = date.getUTCFullYear(), q = `${y} Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
  (years[y] ??= { r: 1, days: 0 }).r *= 1 + r; years[y].days += (av[i][0] - av[i - 1][0]) / 864e5; quarters[q] = (quarters[q] ?? 1) * (1 + r);
}
for (const [y, v] of Object.entries(years)) console.log(y, `${((v.r - 1) * 100).toFixed(1)} % in ${v.days.toFixed(0)} Tagen, aufs Jahr ${((v.r ** (365 / v.days) - 1) * 100).toFixed(1)} %`);
console.log(Object.entries(quarters).map(([q, r]) => `${q} ${((r - 1) * 100).toFixed(1)}`).join(' | '));
console.log('größter Rückgang (grobe Punkte)', (dd * 100).toFixed(1), new Date(ddAt).toISOString().slice(0, 10), 'av Verlauf', av.filter((_, i) => i % 12 === 0).map(([t, v]) => new Date(t).toISOString().slice(0, 7) + ' ' + (v / 1e6).toFixed(0)).join(', '));
