// Portfolio trader: other rules over daily prices since 2018 (Donchian channels, only the strongest coins, a target for
// the volatility of the whole portfolio, plain higher exposure). npx tsx notes/bot-ideen/portfolio-varianten.ts <folder>
import { readFileSync } from 'node:fs';
import { reviewPortfolio, type DailyCloses } from '../../src/trading/portfolio.ts';
const S = `${process.argv[2] ?? '.'}/`; // folder with daily.json: { COIN: [[time, close, high, low], …] } from Binance's daily klines
const all = JSON.parse(readFileSync(S + 'daily.json', 'utf8')) as Record<string, [number, number, number, number][]>;
const DAY = 864e5, COST = 0.003, BAND = 0.25, TARGET = 0.5;
type Rule = (d: { rows: number[][]; i: number; state: Record<string, unknown>; vol: number; slot: number }) => number; // share of the slot held (0..1)
const sma = (rows: number[][], i: number, n: number) => { if (i + 1 < n) return NaN; let s = 0; for (let k = i - n + 1; k <= i; k++) s += rows[k]![1]!; return s / n; };
const volOf = (rows: number[][], i: number, n: number) => { let s = 0, c = 0; for (let k = Math.max(1, i - n + 1); k <= i; k++) { const r = Math.log(rows[k]![1]! / rows[k - 1]![1]!); s += r * r; c++; } return Math.sqrt((s / Math.max(1, c)) * 365); };
// Zarattini/Pagani/Barbon: Donchian channels of several lengths, in at a new high, out at a stop trailing the mid channel
const donchian = (looks: number[]): Rule => ({ rows, i, state }) => {
  let on = 0;
  for (const n of looks) {
    const key = 'd' + n; const s = (state[key] ??= { in: false, stop: 0 }) as { in: boolean; stop: number };
    if (i < n) continue;
    let hi = -Infinity, lo = Infinity; for (let k = i - n + 1; k <= i; k++) { hi = Math.max(hi, rows[k]![1]!); lo = Math.min(lo, rows[k]![1]!); }
    const mid = (hi + lo) / 2, c = rows[i]![1]!;
    if (s.in) { s.stop = Math.max(s.stop, mid); if (c <= s.stop) s.in = false; } else if (c >= hi) { s.in = true; s.stop = mid; }
    if (s.in) on++;
  }
  return on / looks.length;
};
const bandSma = (looks: number[], band = 0.02): Rule => ({ rows, i, state }) => {
  let on = 0, of = 0;
  for (const n of looks) { const a = sma(rows, i, n); if (!Number.isFinite(a)) continue; of++; const k = 's' + n; const c = rows[i]![1]!; const was = (state[k] as boolean | undefined) ?? c > a; const now = was ? c > a * (1 - band) : c > a * (1 + band); state[k] = now; if (now) on++; }
  return of ? on / of : 0;
};
function run(coins: string[], rule: Rule, from: number, to: number, opt: { top?: number; mom?: number; portVol?: number; ante?: number; win?: number; cap?: number; fix?: number; cost?: number } = {}) {
  const data = coins.map((c) => ({ c, rows: all[c]!, idx: new Map(all[c]!.map((r, i) => [r[0], i])), state: {} as Record<string, unknown> })).filter((d) => d.rows.length > 101);
  const days = [...new Set(data.flatMap((d) => d.rows.map((r) => r[0])))].filter((t) => t <= to).sort((a, b) => a - b);
  let cash = 1; const hold = new Map<string, number>(); let peak = 1, dd = 0, trades = 0, equity = 1; const rets: number[] = [];
  let targets = new Map<string, number>();
  for (const t of days) {
    const live = data.map((d) => ({ d, i: d.idx.get(t) })).filter((x): x is { d: (typeof data)[0]; i: number } => x.i !== undefined && x.i >= 1);
    if (t > from) {
      // trade at the close of the day before, then drift over the day
      const before = cash + [...hold.values()].reduce((a, b) => a + b, 0);
      const slotEven = 1 / coins.length;
      for (const { d } of live) {
        const want = (targets.get(d.c) ?? 0) * before, have = hold.get(d.c) ?? 0;
        if (Math.abs(want - have) < BAND * slotEven * before && want > 0) continue;
        if (Math.abs(want - have) < 1e-9) continue;
        cash -= want - have + Math.abs(want - have) * (opt.cost ?? COST); hold.set(d.c, want); trades++;
      }
      for (const { d, i } of live) hold.set(d.c, (hold.get(d.c) ?? 0) * (d.rows[i]![1]! / d.rows[i - 1]![1]!));
      const now = cash + [...hold.values()].reduce((a, b) => a + b, 0);
      rets.push(now / equity - 1); equity = now; peak = Math.max(peak, now); dd = Math.max(dd, 1 - now / peak);
    }
    // signals from this close
    const ready = live.filter((x) => x.i >= 100);
    const inv = ready.map((x) => 1 / Math.max(0.05, volOf(x.d.rows, x.i, 60))); const sum = inv.reduce((a, b) => a + b, 0);
    let entries = ready.map((x, k) => { const even = 1 / coins.length; const slot = Math.min(2 * even, (inv[k]! / sum) * (ready.length * even)); const vol = volOf(x.d.rows, x.i, 30); const share = rule({ rows: x.d.rows, i: x.i, state: x.d.state, vol, slot }); return { c: x.d.c, w: slot * share * Math.min(1, TARGET / vol), mom: x.i >= (opt.mom ?? 60) ? x.d.rows[x.i]![1]! / x.d.rows[x.i - (opt.mom ?? 60)]![1]! : 0, share }; });
    if (opt.top) { const best = new Set(entries.filter((e) => e.share > 0).sort((a, b) => b.mom - a.mom).slice(0, opt.top).map((e) => e.c)); const total = entries.reduce((s, e) => s + e.w, 0), kept = entries.filter((e) => best.has(e.c)).reduce((s, e) => s + e.w, 0); entries = entries.map((e) => ({ ...e, w: best.has(e.c) && kept > 0 ? Math.min((e.w / kept) * total, 0.5) : 0 })); }
    let scale = 1;
    if (opt.portVol && rets.length > 30) { const r = rets.slice(-30); const v = Math.sqrt((r.reduce((a, b) => a + b * b, 0) / 30) * 365); scale = Math.min(1.5, opt.portVol / Math.max(v, 0.05)); const gross = entries.reduce((s, e) => s + e.w, 0) * scale; if (gross > 1) scale /= gross; }
    if (opt.fix) { scale = opt.fix; const gross = entries.reduce((s, e) => s + e.w, 0) * scale; if (gross > 1) scale /= gross; }
    if (opt.ante) {
      // what the targets of today would have swung over the last days (coins move together: that is in it)
      const win = opt.win ?? 30; const at = new Map(ready.map((x) => [x.d.c, x])); let sq = 0;
      for (let k = 0; k < win; k++) { let r = 0; for (const e of entries) { if (!e.w) continue; const x = at.get(e.c)!; r += e.w * (x.d.rows[x.i - k]![1]! / x.d.rows[x.i - k - 1]![1]! - 1); } sq += r * r; }
      const v = Math.sqrt((sq / win) * 365); const gross = entries.reduce((s, e) => s + e.w, 0);
      scale = v > 0 ? Math.min(opt.cap ?? 1.5, opt.ante / v) : 1; if (gross * scale > 1) scale = 1 / gross;
    }
    targets = new Map(entries.map((e) => [e.c, e.w * scale]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length, sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const years = rets.length / 365;
  return { total: equity - 1, cagr: equity ** (1 / years) - 1, dd, sharpe: (mean / sd) * Math.sqrt(365), trades: trades / years };
}
const D = (y: number, m = 1) => Date.UTC(y, m - 1, 1);
const now = Date.now();
const A = ['BTC', 'ETH', 'BNB', 'AVAX', 'LINK', 'AAVE', 'UNI', 'PAXG'], B = [...A, 'SOL', 'XRP', 'DOGE', 'ADA', 'LTC'];
const spans: [string, number, number][] = [['18-21', D(2018), D(2021, 6)], ['21-26', D(2021, 6), now], ['23-26', D(2023), now], ['25-26', D(2025), now], ['18-26', D(2018), now]];
const base = bandSma([40, 80, 160]);
const p = (x: number) => `${(x * 100).toFixed(0)}`.padStart(4);
const variants: [string, object][] = [['heute', {}], ['fest x1,25', { fix: 1.25 }], ['fest x1,5', { fix: 1.5 }], ['fest x2', { fix: 2 }], ['Rückschau 25 %', { portVol: 0.25 }],
 ['voraus 20 %', { ante: 0.2 }], ['voraus 25 %', { ante: 0.25 }], ['voraus 30 %', { ante: 0.3 }], ['voraus 25 %, 60 T.', { ante: 0.25, win: 60 }], ['voraus 25 %, 20 T.', { ante: 0.25, win: 20 }], ['voraus 25 %, bis x1', { ante: 0.25, cap: 1 }], ['voraus 25 %, bis x2', { ante: 0.25, cap: 2 }], ['voraus 25 %, bis x3', { ante: 0.25, cap: 3 }]];
for (const [set, coins] of [['8 Coins', A], ['13 Coins', B]] as [string, string[]][]) {
  console.log(set);
  for (const [name, opt] of variants) console.log('  ' + name.padEnd(22), spans.map(([l, a, b]) => { const r = run(coins, base, a, b, opt); return `${l}:${p(r.cagr)}%/J dd${p(r.dd)} S${r.sharpe.toFixed(2)}`; }).join(' | '), 'T/J', run(coins, base, D(2021, 6), now, opt).trades.toFixed(0));
}
// random mixes of 7 of 13 coins, from 2021
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
let better = 0, betterS = 0, lessDd = 0, betterFix = 0; const N = 24; const diffs: number[] = [];
for (let k = 0; k < N; k++) {
  const mix = [...B].sort(() => rnd() - 0.5).slice(0, 7);
  const a = run(mix, base, D(2021, 6), now), b = run(mix, base, D(2021, 6), now, { ante: 0.25 }), f = run(mix, base, D(2021, 6), now, { fix: 1.5 });
  if (b.total > a.total) better++; if (b.sharpe > a.sharpe) betterS++; if (b.dd <= a.dd + 0.01) lessDd++; if (b.sharpe > f.sharpe) betterFix++; diffs.push(b.cagr - a.cagr);
}
diffs.sort((x, y) => x - y);
console.log(`Zufällige Mischungen (7 aus 13, ab 06/2021): mehr Ertrag ${better}/${N}, bessere Sharpe ${betterS}/${N} (gegen fest x1,5: ${betterFix}/${N}), Rückgang nicht tiefer ${lessDd}/${N}; Unterschied im Jahr Median ${p(diffs[N / 2]!)} Punkte (${p(diffs[2]!)} bis ${p(diffs[N - 3]!)})`);
