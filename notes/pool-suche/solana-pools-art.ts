// all pools of Orca and Raydium by what the app knows of their tokens
import { readFileSync } from 'node:fs';
import { rwaTokenOnSolana } from '../../src/rwa.ts';
import { solanaStock } from '../../src/stock-tokens.ts';
const S = process.env.S!;
const jup = new Map((JSON.parse(readFileSync(`${S}/solana/jup-verified.json`, 'utf8')) as any[]).map((t) => [t.id, t]));
const pools = JSON.parse(readFileSync(`${S}/ketten/solana.json`, 'utf8')) as any[];
const fund = (m: string) => rwaTokenOnSolana(m) !== undefined || solanaStock(m) !== undefined;
const cls = (m: string) => (fund(m) ? 'F' : jup.has(m) ? 'V' : 'x');
for (const least of [1000, 2000, 5000, 10000]) {
  const by = new Map<string, [number, number, number]>();
  for (const p of pools) { if (p.tvl < least) continue; const k = [cls(p.a.m), cls(p.b.m)].sort().join(''); const e = by.get(k) ?? by.set(k, [0, 0, 0]).get(k)!; e[0]++; e[1] += p.tvl; if (p.vol >= 100) e[2]++; }
  console.log(least, '$:', [...by].sort().map(([k, [n, usd, alive]]) => `${k}: ${n} (${alive} mit Handel >= 100 $), ${(usd / 1e6).toFixed(1)} M$`).join(' | '));
}
