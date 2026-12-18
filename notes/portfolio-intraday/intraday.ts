// Experiment (not shipped): does checking the portfolio rule more often than once a day pay?
// Usage: npx tsx notes/portfolio-intraday/intraday.ts <dir with candles-1d.json, candles-4h.json, candles-1h.json>
import fs from 'node:fs';
import { portfolioSignals, reviewPortfolio, REBALANCE_BAND, KEPT_DAYS, type PortfolioRisk } from '../../src/trading/portfolio.ts';
const PORTFOLIO_COST_PER_SIDE = Number(process.env.COST ?? '0.003');

type Row = [number, number, number?, number?];
const dir = process.argv[2]!;
const load = (name: string): Record<string, Row[]> => JSON.parse(fs.readFileSync(`${dir}/${name}`, 'utf8'));
const daily = load('candles-1d.json');
const DAY = 86_400_000;
const coins = ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG'];

type Mode = 'daily' | 'bar' | 'buyOnly';
function run(bars: Record<string, Row[]>, barMs: number, mode: Mode, risk: PortfolioRisk, from: number, to: number) {
  // price at the end of each bar (bar open + barMs)
  const price = new Map<string, Map<number, number>>();
  const ends = new Set<number>();
  for (const coin of coins) {
    const m = new Map<number, number>();
    for (const r of bars[coin] ?? []) {
      const end = r[0] + barMs;
      if (end <= from || end > to) continue;
      m.set(end, r[1]);
      ends.add(end);
    }
    price.set(coin, m);
  }
  const timeline = [...ends].sort((a, b) => a - b);
  const share = 1 / coins.length;
  const held = new Map<string, number>();
  const last = new Map<string, number>();
  let equity = 1, peak = 1, maxDd = 0, trades = 0, turnoverSum = 0;
  for (const T of timeline) {
    // returns of the bar
    let ret = 0;
    for (const coin of coins) {
      const p = price.get(coin)!.get(T);
      if (p === undefined) continue;
      const before = last.get(coin);
      const w = held.get(coin) ?? 0;
      if (before !== undefined && w) ret += w * (p / before - 1);
      last.set(coin, p);
    }
    equity *= 1 + ret;
    for (const coin of coins) {
      const w = held.get(coin);
      const p = price.get(coin)!.get(T);
      if (!w || p === undefined) continue;
      // drift: new weight = w * (1 + r_coin) / (1 + ret); r_coin from stored price before update is lost, recompute via bars
    }
    // proper drift
    if (ret !== 0 || held.size) {
      const prevPrices = new Map<string, number>();
      for (const coin of coins) {
        const rows = price.get(coin)!;
        const prev = rows.get(T - barMs);
        if (prev !== undefined) prevPrices.set(coin, prev);
      }
      for (const [coin, w] of held) {
        const p = price.get(coin)!.get(T), q = prevPrices.get(coin);
        if (p !== undefined && q !== undefined) held.set(coin, (w * (p / q)) / (1 + ret));
      }
    }
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, 1 - equity / peak);
    const atClose = T % DAY === 0;
    if (mode === 'daily' && !atClose) continue;
    // the rule's view at T: completed days, and the running day at the current price
    const dayStart = Math.floor(T / DAY) * DAY;
    const closes = new Map<string, Row[]>();
    for (const coin of coins) {
      const done = (daily[coin] ?? []).filter((r) => r[0] + DAY <= T);
      const rows: Row[] = done.slice(-KEPT_DAYS);
      const p = price.get(coin)!.get(T);
      if (!atClose && p !== undefined && rows.length) rows.push([dayStart, p, p, p]);
      if (rows.length) closes.set(coin, rows);
    }
    const signals = portfolioSignals(closes, coins, risk);
    const want = new Map<string, number>();
    for (const s of signals) {
      let w = s.weight;
      const old = held.get(s.coin) ?? 0;
      if (w > 0 && old > 0 && Math.abs(w - old) < REBALANCE_BAND * share) w = old;
      if (mode === 'buyOnly' && !atClose && w < old) w = old; // in the day only buys
      if (w > 0) want.set(s.coin, w);
    }
    if (mode === 'buyOnly' && !atClose) for (const [c, w] of held) if (!want.has(c)) want.set(c, w);
    let turnover = 0;
    for (const coin of new Set([...held.keys(), ...want.keys()])) {
      const change = Math.abs((want.get(coin) ?? 0) - (held.get(coin) ?? 0));
      if (change > 1e-12) trades++;
      turnover += change;
    }
    equity *= 1 - turnover * PORTFOLIO_COST_PER_SIDE;
    turnoverSum += turnover;
    held.clear();
    for (const [c, w] of want) held.set(c, w);
  }
  return { total: equity - 1, maxDd, trades, turnover: turnoverSum, from: new Date(timeline[0]!).toISOString().slice(0, 10), to: new Date(timeline.at(-1)!).toISOString().slice(0, 10) };
}

const pct = (x: number) => (x * 100).toFixed(1).padStart(6) + ' %';
for (const [name, file, barMs] of [['4h', 'candles-4h.json', 4 * 3_600_000], ['1h', 'candles-1h.json', 3_600_000]] as const) {
  const bars = load(file);
  const from = Math.max(...['BTC', 'ETH'].map((c) => bars[c]![0]![0])) + DAY;
  const to = Date.now();
  for (const risk of ['calm', 'normal'] as const) {
    const review = reviewPortfolio(new Map(coins.map((c) => [c, daily[c]!])), coins, risk, PORTFOLIO_COST_PER_SIDE, from - DAY);
    console.log(`${name} ${risk} Rückblick der App ab ${new Date(review!.from).toISOString().slice(0, 10)}: ${pct(review!.total)} Rückgang ${pct(review!.maxDrawdown)}`);
    for (const mode of ['daily', 'bar', 'buyOnly'] as const) {
      const r = run(bars, barMs, mode, risk, from, to);
      console.log(`${name} ${risk.padEnd(6)} ${mode.padEnd(7)} ${r.from}..${r.to} Ergebnis ${pct(r.total)} Rückgang ${pct(r.maxDd)} Änderungen ${String(r.trades).padStart(5)} Umschlag ${r.turnover.toFixed(1)}`);
    }
  }
}
