// walk-forward research: every variant's trades on every coin (daily candles), with the regime at the signal
import { readFileSync, writeFileSync } from 'node:fs';
import { columns, type Candle } from '../../src/trading/candles.ts';
import { backtest } from '../../src/trading/backtest.ts';
import { allVariants, Indicators, signalsFor } from '../../src/trading/strategies.ts';
import { marketFeatures } from '../../src/trading/learner.ts';
const [file, out, part, parts] = process.argv.slice(2);
const data = JSON.parse(readFileSync(file!, 'utf8')) as Record<string, number[][]>;
const coins = Object.keys(data).filter((c) => data[c]!.length >= 400).filter((_, i) => i % Number(parts) === Number(part));
const res: Record<string, unknown> = {};
for (const coin of coins) {
  const candles = data[coin]!.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v })) as unknown as Candle[];
  const cols = columns(candles); const ind = new Indicators(cols); const memo = new Map(); const atr = ind.atr(14);
  const trades: unknown[] = [];
  allVariants().forEach((variant, k) => {
    const signals = signalsFor(ind, variant, memo);
    for (const t of backtest(cols, signals, atr, variant.exits, { perSide: 0.003 }).trades) trades.push([k, t.signalIndex, t.entryIndex, t.exitIndex, Math.round(t.ret * 1e5) / 1e5, t.reason]);
  });
  const x = Array.from({ length: cols.length }, (_, i) => marketFeatures(ind, i)?.map((y) => Math.round(y * 1e4) / 1e4) ?? null);
  res[coin] = { t: Array.from(cols.t), c: Array.from(cols.c), o: Array.from(cols.o), trades, x };
}
writeFileSync(out!, JSON.stringify(res));
console.log(part, coins.length, 'Coins', Object.values(res).reduce((s: number, r: any) => s + r.trades.length, 0), 'Trades');
