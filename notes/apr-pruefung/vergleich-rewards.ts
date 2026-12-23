// Rewards and 30-day means of the finder's list against independent numbers, live, without a phone:
//  1. gauge and farm rewards in dollars a year: the chain's reading against DefiLlama's
//  2. Merkl: the APR shown against daily rewards × 365 over the pool's TVL
//  3. Ø 30 Tage: the value shown against the mean of DefiLlama's own daily history (chart), and the fees behind it
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/vergleich-rewards.ts <liste.json from app-liste.ts> [pools of part 3]
import { readFileSync } from 'node:fs';
import { type FinderPool, steadyApy } from '../../src/pools.ts';

const list = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] }).pools;
const count = Number(process.argv[3] ?? 80);
type Llama = { pool: string; project: string; tvlUsd: number; apyReward: number | null; apyMean30d: number | null; apyBase: number | null };
const llama = new Map(((await (await fetch('https://yields.llama.fi/pools')).json()) as { data: Llama[] }).data.map((pool) => [pool.pool, pool]));
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] ?? NaN;
const spread = (values: number[]) => `Median ${quantile(values, 0.5).toFixed(2)} (10 % ${quantile(values, 0.1).toFixed(2)}, 90 % ${quantile(values, 0.9).toFixed(2)}), ${values.length} Pools, über 1,5-fach daneben ${values.filter((v) => v > 1.5 || v < 1 / 1.5).length}`;

console.log('1. Rewards in Dollar je Jahr, DefiLlama / Chain');
const byDex = new Map<string, { ratio: number; pool: FinderPool }[]>();
for (const pool of list) {
  const raw = llama.get(pool.id);
  const year = pool.gauge?.rewardsUsdYear;
  if (!raw?.apyReward || !year || year < 365) continue;
  const key = `${pool.dex} ${pool.chain}`;
  byDex.set(key, [...(byDex.get(key) ?? []), { ratio: (raw.tvlUsd * raw.apyReward) / 100 / year, pool }]);
}
for (const [key, rows] of byDex) {
  console.log('  ', key, spread(rows.map((row) => row.ratio)));
  for (const row of rows.filter((entry) => entry.ratio > 2 || entry.ratio < 0.5).sort((a, b) => b.pool.tvlUsd - a.pool.tvlUsd).slice(0, 3)) {
    console.log(`      ${row.pool.pair} CL${row.pool.tickSpacing ?? ''} ${row.pool.fee ?? ''}: ${row.ratio.toFixed(2)}, TVL ${Math.round(row.pool.tvlUsd)}, Rewards gezeigt ${row.pool.apyReward} %`);
  }
}

console.log('2. Merkl: gezeigte APR / (Rewards je Tag × 365 / TVL)');
const merkl = list.filter((pool) => pool.merkl && (pool.merkl.dailyUsd ?? 0) > 0 && pool.tvlUsd > 0);
const merklRatio = merkl.map((pool) => ({ pool, ratio: pool.merkl!.apr / ((pool.merkl!.dailyUsd! * 36_500) / pool.tvlUsd) }));
console.log('  ', spread(merklRatio.map((row) => row.ratio)), '· abgelaufen', list.filter((pool) => pool.merkl?.endsAt !== undefined && pool.merkl.endsAt < Date.now()).length);
for (const row of merklRatio.filter((entry) => entry.ratio > 2 || entry.ratio < 0.5).sort((a, b) => b.pool.merkl!.apr - a.pool.merkl!.apr).slice(0, 12)) {
  console.log(`      ${row.pool.dex} ${row.pool.chain} ${row.pool.pair}: Merkl ${row.pool.merkl!.apr.toFixed(1)} %, ${Math.round(row.pool.merkl!.dailyUsd!)} $/Tag, TVL ${Math.round(row.pool.tvlUsd)}, gerechnet ${(row.pool.merkl!.apr / row.ratio).toFixed(1)} %`);
}

console.log('3. Ø 30 Tage gegen den Verlauf von DefiLlama');
const withMean = list.filter((pool) => llama.has(pool.id) && steadyApy(pool) !== undefined && steadyApy(pool)! > 1).sort((a, b) => steadyApy(b)! - steadyApy(a)!);
const step = Math.max(1, Math.floor(withMean.length / count));
const sample = withMean.filter((_, index) => index % step === 0).slice(0, count);
const rows: { pool: FinderPool; ratio: number; days: number; median: number }[] = [];
const work = [...sample];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let pool = work.pop(); pool; pool = work.pop()) {
      try {
        const response = await fetch(`https://yields.llama.fi/chart/${pool.id}`, { signal: AbortSignal.timeout(15_000) });
        const days = ((await response.json()) as { data: { timestamp: string; apy: number | null }[] }).data.filter((day) => day.apy !== null && Date.now() - Date.parse(day.timestamp) < 30 * 86_400_000).map((day) => day.apy!);
        if (days.length > 0) rows.push({ pool, ratio: steadyApy(pool)! / (days.reduce((sum, day) => sum + day, 0) / days.length), days: days.length, median: quantile(days, 0.5) });
      } catch (error) {
        console.log('   kein Verlauf:', pool.pair, (error as Error).message.slice(0, 60));
      }
    }
  }),
);
console.log('  ', spread(rows.map((row) => row.ratio)), 'von', withMean.length);
for (const row of rows.filter((entry) => entry.ratio > 1.3 || entry.ratio < 0.7).sort((a, b) => b.ratio - a.ratio).slice(0, 25)) {
  console.log(`      ${row.pool.dex} ${row.pool.chain} ${row.pool.pair}: gezeigt ${steadyApy(row.pool)!.toFixed(1)} %, Mittel ${(steadyApy(row.pool)! / row.ratio).toFixed(1)} %, Median ${row.median.toFixed(1)} %, ${row.days} Tage, 24 h ${row.pool.apy.toFixed(1)} %`);
}
process.exit(0);
