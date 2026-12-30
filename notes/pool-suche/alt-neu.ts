// the directory of the last run against the exact count: what each has that the other lacks
import { readFileSync } from 'node:fs';
import { readDirectory } from '../../src/pool-directory.ts';
import { CHAINS } from '../../src/chains.ts';
import { fundAddresses, trustedToken } from '../../src/fund-tokens.ts';
const S = process.env.S!;
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/pools.json`, 'utf8')));
const alt = new Map(dir.pools.map((p) => [`${p.chainId}:${p.address}`, p]));
let [both, missing] = [0, 0];
const only: any[] = [];
const seen = new Set<string>();
for (const { id, name } of CHAINS) {
  const d = JSON.parse(readFileSync(`${S}/ketten2/${id}.json`, 'utf8'));
  const usd = new Map<string, number>(d.usd.map(([t, p]: any) => [t.toLowerCase(), p])), dec = new Map<string, number>(d.decimals.map(([t, p]: any) => [t.toLowerCase(), p]));
  let [n, inOld, known, knownIn] = [0, 0, 0, 0];
  for (const r of d.rows) {
    const key = `${id}:${r.id}`; seen.add(key);
    const money = r.tokens.reduce((s: number, t: string, i: number) => { const a = t.toLowerCase(); const [p, k] = [usd.get(a), dec.get(a)]; return p && k !== undefined && r.held ? s + (Number(r.held[i]) / 10 ** k) * p : s; }, 0);
    if (money < 1000) continue;
    n++; if (alt.has(key)) inOld++;
    if (r.tokens.every((t: string) => trustedToken(id, t))) { known++; if (alt.has(key)) knownIn++; }
  }
  const own = dir.pools.filter((p) => p.chainId === id);
  const extra = own.filter((p) => !seen.has(`${id}:${p.address}`));
  only.push(...extra);
  console.log(name.padEnd(16), `gezählt ${n}, davon im alten ${inOld}; aus bekannten Token ${known}, im alten ${knownIn} | altes Verzeichnis ${own.length}, nicht in der Zählung ${extra.length}`);
}
console.log('\nNur im alten Verzeichnis', only.length);
const by = new Map<string, any[]>(); for (const p of only) { const k = `${p.chainId} ${p.dex}`; (by.get(k) ?? by.set(k, []).get(k)!).push(p); }
for (const [k, l] of [...by].sort((a, b) => b[1].length - a[1].length)) console.log(k.padEnd(24), l.length, l.sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, 4).map((p) => `${p.symbols.join('/')} ${Math.round(p.tvlUsd)}$ ${p.address.slice(0, 12)}`).join('; '));
console.log('\nNur im alten, mindestens ein bekannter Token mit Kurs:');
const { PoolPurse } = await import('../../src/pool-factories.ts');
const { providerOf } = await import('../../scripts/finder-list.ts');
const zustand = JSON.parse(readFileSync(`${S}/verzeichnis/zustand.json`, 'utf8'));
for (const { id } of CHAINS) {
  const d = JSON.parse(readFileSync(`${S}/ketten2/${id}.json`, 'utf8'));
  const usd = new Map<string, number>(d.usd.map(([t, p]: any) => [t.toLowerCase(), p]));
  const list = only.filter((p) => p.chainId === id && p.tokens.some((t: string) => usd.get(t.toLowerCase())));
  if (!list.length) continue;
  const purse = new PoolPurse(providerOf(id), id, (token: string) => usd.get(token.toLowerCase()));
  for (const p of list.sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, 25)) {
    let held = '';
    if (p.address.length === 42) { const a = await purse.amounts(p.address, p.tokens).catch(() => undefined); held = a ? p.tokens.map((t: string, i: number) => { const x = (a as any).get?.(t.toLowerCase()) ?? (a as any)[i]; return `${p.symbols[i]} ${x?.toPrecision?.(4) ?? x}${usd.get(t.toLowerCase()) ? ` = ${Math.round((x ?? 0) * usd.get(t.toLowerCase())!)}$` : ''}`; }).join(', ') : 'keine Antwort'; }
    console.log(id.padStart(5), p.dex.padEnd(14), p.symbols.join('/').padEnd(22), `${Math.round(p.tvlUsd)}$`.padStart(11), p.tokens.map((t: string) => (trustedToken(id, t) ? 'bekannt' : 'fremd')).join('/'), held, zustand.logged?.[`${id}:${p.address}`] ? 'aus Logs' : '', p.address.slice(0, 14));
  }
}
process.exit(0);
