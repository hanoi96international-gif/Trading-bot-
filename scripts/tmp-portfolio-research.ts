// Temporary research (not committed): variants of the portfolio trader's rule on Hyperliquid's daily candles.
import { readFileSync } from 'node:fs';
import { reviewPortfolio, type DailyCloses } from '../src/trading/portfolio.ts';
import { adx, highest, lowest, macd, rsi } from '../src/trading/indicators.ts';

type Row = [number, number, number, number, number, number];
const raw = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Record<string, Row[]>;
const DAY = 86400000;

function sma(values: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(values.length).fill(Number.NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= n) sum -= values[i - n]!;
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

interface CoinData {
  coin: string;
  t: number[];
  c: Float64Array;
  index: Map<number, number>;
  avg: Map<number, Float64Array>;
  logret: Float64Array;
  h: Float64Array;
  l: Float64Array;
  memo: Map<string, unknown>;
}

function memo<T>(d: CoinData, key: string, make: () => T): T {
  if (!d.memo.has(key)) d.memo.set(key, make());
  return d.memo.get(key) as T;
}

/** Position of the close in the swing of the last `n` days (0 = low, 1 = high) and whether the high came after the low. */
function swing(d: CoinData, j: number, n: number): { p: number; upswing: boolean } | undefined {
  if (j < n) return undefined;
  let hi = -Infinity;
  let lo = Infinity;
  let hiAt = 0;
  let loAt = 0;
  for (let k = j - n + 1; k <= j; k++) {
    if (d.h[k]! > hi) {
      hi = d.h[k]!;
      hiAt = k;
    }
    if (d.l[k]! < lo) {
      lo = d.l[k]!;
      loAt = k;
    }
  }
  if (!(hi > lo)) return undefined;
  return { p: (d.c[j]! - lo) / (hi - lo), upswing: hiAt > loAt };
}

function load(coin: string): CoinData {
  const rows = raw[coin]!.filter((r) => r[4] > 0);
  // drop today's open candle
  const today = Math.floor(Date.now() / DAY) * DAY;
  const kept = rows.filter((r) => r[0] < today);
  const t = kept.map((r) => r[0]);
  const c = Float64Array.from(kept, (r) => r[4]);
  const logret = new Float64Array(c.length);
  for (let i = 1; i < c.length; i++) logret[i] = Math.log(c[i]! / c[i - 1]!);
  const index = new Map<number, number>();
  t.forEach((x, i) => index.set(x, i));
  const h = Float64Array.from(kept, (r) => r[2]);
  const l = Float64Array.from(kept, (r) => r[3]);
  return { coin, t, c, index, avg: new Map(), logret, h, l, memo: new Map() };
}

function avgOf(d: CoinData, n: number): Float64Array {
  let a = d.avg.get(n);
  if (!a) d.avg.set(n, (a = sma(d.c, n)));
  return a;
}

function vol(d: CoinData, i: number, n: number): number | undefined {
  if (i < n) return undefined;
  let s1 = 0;
  let s2 = 0;
  for (let k = i - n + 1; k <= i; k++) {
    s1 += d.logret[k]!;
    s2 += d.logret[k]! ** 2;
  }
  return Math.sqrt(Math.max(0, s2 / n - (s1 / n) ** 2) * 365);
}

interface Variant {
  name: string;
  lengths?: number[];
  calm?: number;
  cashApy?: number;
  /** unused share goes to coins in full uptrend, each capped at this multiple of its slot */
  redistribute?: number;
  invVol?: number;
  invVolCap?: number;
  volDays?: number;
  portVol?: number;
  btcFilter?: 'zero' | 'half';
  band?: number;
  cost?: number;
  /** Fibonacci: an extra vote "close above this position of the swing of fibDays" (0.382 = held the 61.8 % retracement). */
  fibVote?: number;
  fibDays?: number;
  /** Fibonacci veto: in an upswing, a close under this retracement (0.618) sells the coin. */
  fibVeto?: number;
  /** Fibonacci entry: buys only after a pullback of at least this share of the swing (0.236). */
  fibEntry?: number;
  /** RSI(14) above this trims the weight to rsiCut. */
  rsiTrim?: number;
  rsiCut?: number;
  /** RSI(14) above 50 as an extra vote. */
  rsiVote?: boolean;
  rsiN?: number;
  rsiLevel?: number;
  /** MACD(12,26,9) line above its signal as an extra vote. */
  macdVote?: boolean;
  /** ADX(14) under this: half weight (no trend). */
  adxMin?: number;
}

interface Result {
  total: number;
  cagr: number;
  maxDD: number;
  sharpe: number;
  exposure: number;
  trades: number;
  days: number;
}

function simulate(coins: string[], v: Variant, from: number, to: number): Result {
  const data = coins.map(load).filter((d) => d.c.length > 0);
  const lengths = v.lengths ?? [50, 100, 200];
  const minDays = Math.min(...lengths) + 1;
  const share = 1 / coins.length;
  const band = v.band ?? 0.25;
  const cost = v.cost ?? 0.003;
  const days = [...new Set(data.flatMap((d) => d.t))].filter((t) => t > from && t <= to).sort((a, b) => a - b);
  const btc = data.find((d) => d.coin === 'BTC') ?? load('BTC');
  const held = new Map<string, number>();
  let equity = 1;
  let peak = 1;
  let maxDD = 0;
  let trades = 0;
  let expo = 0;
  const rets: number[] = [];
  for (const t of days) {
    // signals from the close of the day before
    const raw = new Map<string, number>();
    const full = new Set<string>();
    const vols = new Map<string, number>();
    let btcDown = false;
    if (v.btcFilter) {
      const bi = btc.index.get(t);
      if (bi !== undefined && bi >= 201) btcDown = btc.c[bi - 1]! < avgOf(btc, 200)[bi - 1]!;
    }
    for (const d of data) {
      const i = d.index.get(t);
      if (i === undefined || i < 1) continue;
      const j = i - 1;
      if (j + 1 < minDays) continue;
      let up = 0;
      let of = 0;
      for (const n of lengths) {
        const a = avgOf(d, n)[j]!;
        if (!Number.isFinite(a)) continue;
        of++;
        if (d.c[j]! > a) up++;
      }
      if (!of) continue;
      if (v.fibVote !== undefined) {
        const sw = swing(d, j, v.fibDays ?? 200);
        if (sw) {
          of++;
          if (sw.p > v.fibVote) up++;
        }
      }
      if (v.rsiVote) {
        const n = v.rsiN ?? 14;
        const r = memo(d, `rsi${n}`, () => rsi(d.c, n))[j]!;
        if (Number.isFinite(r)) {
          of++;
          if (r > (v.rsiLevel ?? 50)) up++;
        }
      }
      if (v.macdVote) {
        const m = memo(d, 'macd', () => macd(d.c, 12, 26, 9));
        if (Number.isFinite(m.signal[j]!)) {
          of++;
          if (m.macd[j]! > m.signal[j]!) up++;
        }
      }
      if (v.fibVeto !== undefined) {
        const sw = swing(d, j, v.fibDays ?? 200);
        if (sw && sw.upswing && sw.p < 1 - v.fibVeto) up = 0;
      }
      let w = share * (up / of);
      if (v.rsiTrim !== undefined) {
        const r = memo(d, 'rsi14', () => rsi(d.c, 14))[j]!;
        if (r > v.rsiTrim) w *= v.rsiCut ?? 0.5;
      }
      if (v.adxMin !== undefined) {
        const a = memo(d, 'adx', () => adx(d.h, d.l, d.c, 14)).adx[j]!;
        if (Number.isFinite(a) && a < v.adxMin) w *= 0.5;
      }
      const vv = vol(d, j, 30);
      if (v.calm && vv !== undefined && vv > v.calm) w *= v.calm / vv;
      if (v.btcFilter && btcDown && d.coin !== 'BTC' && d.coin !== 'PAXG') w *= v.btcFilter === 'zero' ? 0 : 0.5;
      raw.set(d.coin, w);
      if (up === of && w > 0) full.add(d.coin);
      const vlong = vol(d, j, v.volDays ?? 60);
      if (vlong) vols.set(d.coin, vlong);
    }
    if (v.invVol && raw.size) {
      // slots by inverse volatility (of the coins with a signal), then the trend share
      let inv = 0;
      for (const coin of raw.keys()) inv += 1 / (vols.get(coin) ?? 1);
      const slots = new Map<string, number>();
      for (const coin of raw.keys()) slots.set(coin, ((1 / (vols.get(coin) ?? 1)) / inv) * (raw.size / coins.length));
      if (v.invVolCap) {
        const cap = v.invVolCap * share;
        for (let round = 0; round < 10; round++) {
          let excess = 0;
          let room = 0;
          for (const [coin, s] of slots) {
            if (s > cap) {
              excess += s - cap;
              slots.set(coin, cap);
            } else if (s < cap) room += s;
          }
          if (excess < 1e-12 || room <= 0) break;
          for (const [coin, s] of slots) if (s < cap) slots.set(coin, s + (excess * s) / room);
        }
      }
      for (const [coin, w] of raw) raw.set(coin, (w / share) * slots.get(coin)!);
    }
    if (v.redistribute) {
      let used = 0;
      for (const w of raw.values()) used += w;
      let left = Math.max(0, 1 - used);
      for (let round = 0; round < 3 && left > 1e-9; round++) {
        const room = [...full].filter((coin) => raw.get(coin)! < v.redistribute! * share - 1e-12);
        if (!room.length) break;
        const each = left / room.length;
        for (const coin of room) {
          const add = Math.min(each, v.redistribute! * share - raw.get(coin)!);
          raw.set(coin, raw.get(coin)! + add);
          left -= add;
        }
      }
    }
    if (v.portVol) {
      // portfolio volatility from 60 days of returns
      const ws = [...raw].filter(([, w]) => w > 0);
      if (ws.length) {
        let s1 = 0;
        let s2 = 0;
        const n = 60;
        let ok = true;
        const series: number[] = [];
        for (let k = n; k >= 1; k--) {
          let r = 0;
          for (const [coin, w] of ws) {
            const d = data.find((x) => x.coin === coin)!;
            const i = d.index.get(t)!;
            const idx = i - k;
            if (idx < 1) {
              ok = false;
              break;
            }
            r += w * d.logret[idx]!;
          }
          if (!ok) break;
          series.push(r);
        }
        if (ok && series.length) {
          for (const r of series) {
            s1 += r;
            s2 += r * r;
          }
          const pv = Math.sqrt(Math.max(0, s2 / series.length - (s1 / series.length) ** 2) * 365);
          if (pv > v.portVol) for (const [coin, w] of ws) raw.set(coin, (w * v.portVol) / pv);
        }
      }
    }
    // band
    const want = new Map<string, number>();
    for (const [coin, w0] of raw) {
      let w = w0;
      const old = held.get(coin) ?? 0;
      if (w > 0 && old > 0 && Math.abs(w - old) < band * share) w = old;
      if (v.fibEntry !== undefined && w > old) {
        const d = data.find((x) => x.coin === coin)!;
        const sw = swing(d, d.index.get(t)! - 1, v.fibDays ?? 200);
        if (sw && sw.p > 1 - v.fibEntry) w = old;
      }
      if (w > 0) want.set(coin, w);
    }
    let turnover = 0;
    for (const coin of new Set([...held.keys(), ...want.keys()])) {
      const ch = Math.abs((want.get(coin) ?? 0) - (held.get(coin) ?? 0));
      if (ch > 1e-12) trades++;
      turnover += ch;
    }
    const before = equity;
    equity *= 1 - turnover * cost;
    held.clear();
    for (const [coin, w] of want) held.set(coin, w);
    let ret = 0;
    let inv = 0;
    for (const d of data) {
      const i = d.index.get(t);
      if (i === undefined || i < 1) continue;
      const w = held.get(d.coin) ?? 0;
      ret += w * (d.c[i]! / d.c[i - 1]! - 1);
      inv += w;
    }
    if (v.cashApy) ret += Math.max(0, 1 - inv) * (v.cashApy / 365);
    equity *= 1 + ret;
    // weights drift with prices
    for (const d of data) {
      const i = d.index.get(t);
      const w = held.get(d.coin);
      if (i === undefined || i < 1 || w === undefined) continue;
      held.set(d.coin, (w * (d.c[i]! / d.c[i - 1]!)) / (1 + ret));
    }
    expo += inv;
    rets.push(equity / before - 1);
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, 1 - equity / peak);
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const years = days.length / 365;
  return { total: equity - 1, cagr: equity ** (1 / years) - 1, maxDD, sharpe: (mean / sd) * Math.sqrt(365), exposure: expo / days.length, trades, days: days.length };
}

function hold(coins: string[], from: number, to: number): Result {
  // equal weights rebalanced daily is not "holding"; buy and hold equal dollars at the first day each coin exists
  const data = coins.map(load);
  const days = [...new Set(data.flatMap((d) => d.t))].filter((t) => t > from && t <= to).sort((a, b) => a - b);
  let value = 1;
  let peak = 1;
  let maxDD = 0;
  const rets: number[] = [];
  for (const t of days) {
    let r = 0;
    let n = 0;
    for (const d of data) {
      const i = d.index.get(t);
      if (i === undefined || i < 1) continue;
      r += d.c[i]! / d.c[i - 1]! - 1;
      n++;
    }
    const ret = n ? r / n : 0;
    value *= 1 + ret;
    rets.push(ret);
    peak = Math.max(peak, value);
    maxDD = Math.max(maxDD, 1 - value / peak);
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  return { total: value - 1, cagr: value ** (365 / days.length) - 1, maxDD, sharpe: (mean / sd) * Math.sqrt(365), exposure: 1, trades: 0, days: days.length };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(8);
function line(name: string, r: Result): string {
  return `${name.padEnd(34)} total ${pct(r.total)} cagr ${pct(r.cagr)} maxDD ${pct(r.maxDD)} sharpe ${r.sharpe.toFixed(2).padStart(5)} expo ${pct(r.exposure)} trades ${String(r.trades).padStart(5)}`;
}

const DEFAULT = ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG'];
const BROAD = ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG', 'SOL', 'XRP', 'DOGE', 'ADA', 'LTC', 'ARB', 'OP'];
const periods: [string, number, number][] = [
  ['2021-06..2026-12', Date.UTC(2021, 5, 1), Date.now()],
  ['2021-06..2022-12 (bear)', Date.UTC(2021, 5, 1), Date.UTC(2022, 11, 31)],
  ['2023..2024 (bull)', Date.UTC(2023, 0, 1), Date.UTC(2024, 11, 31)],
  ['2025..2026', Date.UTC(2025, 0, 1), Date.now()],
];

const variants: Variant[] = JSON.parse(process.argv[3]!.startsWith('@') ? readFileSync(process.argv[3]!.slice(1), 'utf8') : (process.argv[3] ?? '[]'));
const set = process.argv[4] === 'broad' ? BROAD : process.argv[4] === 'nogold' ? DEFAULT.filter((c) => c !== 'PAXG') : DEFAULT;

// cross-check against the app's review
{
  const closes = new Map<string, DailyCloses>();
  for (const coin of set) closes.set(coin, load(coin).t.map((t, i) => [t, load(coin).c[i]!] as const));
  const review = reviewPortfolio(closes, set, 'normal', 0.003, Date.UTC(2021, 5, 1) - DAY);
  console.log('app review from 2021-06: total', review && pct(review.total), 'maxDD', review && pct(review.maxDrawdown), 'hold', review && pct(review.hold));
}

for (const [label, from, to] of periods) {
  console.log(`\n== ${label} (${set.length} coins)`);
  console.log(line('hold', hold(set, from, to)));
  for (const v of variants) console.log(line(v.name, simulate(set, v, from, to)));
}
