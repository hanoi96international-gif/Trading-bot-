// Temporary (not committed): the app's review with the chart tools on the research candles.
import { readFileSync } from 'node:fs';
import { type DailyCloses, type PortfolioTool, reviewPortfolio } from '../src/trading/portfolio.ts';
const raw = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Record<string, number[][]>;
const today = Math.floor(Date.now() / 86400000) * 86400000;
const closes = new Map<string, DailyCloses>();
for (const [coin, rows] of Object.entries(raw)) closes.set(coin, rows.filter((r) => r[0]! < today && r[4]! > 0).map((r) => [r[0]!, r[4]!, r[2]!, r[3]!] as const));
const sets: Record<string, string[]> = {
  default: ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG'],
  nogold: ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI'],
  broad: ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG', 'SOL', 'XRP', 'DOGE', 'ADA', 'LTC', 'ARB', 'OP'],
};
const tools: PortfolioTool[] = ['fibonacci', 'rsi', 'macd', 'adx', 'overbought'];
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
for (const from of [Date.UTC(2021, 5, 1), Date.UTC(2023, 0, 1), Date.UTC(2025, 0, 1)]) {
  for (const [name, coins] of Object.entries(sets)) {
    for (const risk of ['calm', 'normal'] as const) {
      const t0 = Date.now();
      const r = reviewPortfolio(closes, coins, risk, 0.003, from - 86400000, 120, tools)!;
      console.log(new Date(from).toISOString().slice(0, 7), name.padEnd(8), risk.padEnd(7), 'rule', pct(r.total), 'DD', pct(r.maxDrawdown), 'hold', pct(r.hold), 'DD', pct(r.holdDrawdown), '|', r.tools!.map((x) => `${x.tool} ${pct(x.total)}`).join('  '), `${Date.now() - t0}ms`);
    }
  }
}
