// pools of the exact count by what the app knows of their tokens
import { readFileSync, existsSync } from 'node:fs';
import { CHAINS } from '../../src/chains.ts';
import { fundAddresses, trustedToken } from '../../src/fund-tokens.ts';
const S = process.env.S!;
const old = JSON.parse(readFileSync(`${S}/verzeichnis/pools.json`, 'utf8'));
let all: Record<string, number> = {};
for (const { id, name } of CHAINS) {
  const file = `${S}/ketten2/${id}.json`; if (!existsSync(file)) continue;
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const usd = new Map<string, number>(d.usd.map(([t, p]: any) => [t.toLowerCase(), p])), dec = new Map<string, number>(d.decimals.map(([t, p]: any) => [t.toLowerCase(), p]));
  const had = new Set<string>((old.chains[id]?.p ?? []).map((p: any) => String(Array.isArray(p) ? p[0] : p).toLowerCase()));
  const count: Record<string, [number, number, number, number]> = {};
  for (const r of d.rows) {
    const kinds = r.tokens.map((t: string) => { const a = t.toLowerCase(); return fundAddresses().has(`${id}:${a}`) ? 'F' : trustedToken(id, a) ? 'K' : 'x'; }).sort().join('');
    const money = r.tokens.reduce((s: number, t: string, i: number) => { const a = t.toLowerCase(); const [p, k] = [usd.get(a), dec.get(a)]; return p && k !== undefined && r.held ? s + (Number(r.held[i]) / 10 ** k) * p : s; }, 0);
    const c = (count[kinds] ??= [0, 0, 0, 0]);
    if (money >= 500) c[0]++; if (money >= 1000) c[1]++; if (money >= 2500) c[2]++; if (money >= 10000) c[3]++;
  }
  console.log(name.padEnd(16), Object.entries(count).sort().map(([k, c]) => `${k} ${c.join('/')}`).join(' | '), '| alt', had.size);
  for (const [k, c] of Object.entries(count)) all[k] = (all[k] ?? 0) + c[1];
}
console.log('ab 1.000 $ zusammen', all);
console.log(JSON.stringify(old.chains['8453'].p[0]), Object.keys(old));
