// What the old directory had and the new one lacks, and what the rule for listed coins brings back. S: a folder with
// the counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/)
// and CoinGecko's coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { demandsOf, AGAINST_FUND } from '../../scripts/pool-scan/auswahl.ts';
import { trustedToken, famousName, fundNamed } from '../../src/fund-tokens.ts';
const S = process.env.S!;
const PLATFORMS: Record<string, string> = { ethereum: '1', base: '8453', 'binance-smart-chain': '56', 'arbitrum-one': '42161', 'polygon-pos': '137', avalanche: '43114', 'optimistic-ethereum': '10', unichain: '130', ink: '57073', 'x-layer': '196', mantle: '5000', hyperevm: '999', robinhood: '4663', arc: '5042' };
const listed = new Set<string>();
for (const coin of JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8'))) for (const [p, a] of Object.entries(coin.platforms ?? {}) as [string, string][]) if (PLATFORMS[p]) listed.add(`${PLATFORMS[p]}:${a.toLowerCase()}`);
const h = new Map((JSON.parse(readFileSync(`${S}/verzeichnis/neu1/herkunft.json`, 'utf8')) as any[]).map((x) => [x.key, x]));
const load = (n: string) => { const d = JSON.parse(readFileSync(`${S}/verzeichnis/${n}/pools.json`, 'utf8')); const m = new Map<string, any>(); for (const [c, x] of Object.entries(d.chains) as any) if (c !== 'solana') for (const r of x.p) m.set(`${c}:${r[1]}`, { c, dex: r[0], a: x.t[r[2]], b: x.t[r[3]], tvl: r[5], vol: r[6] }); return m; };
const [old, neu] = [load('alt2'), load('neu1')];
const now = Date.UTC(2026, 11, 31, 3);
let back = 0; const still: any[] = [];
for (const [k, o] of old) {
  if (neu.has(k)) continue;
  const x = h.get(k); const toks = [o.a[0], o.b[0]];
  const w = toks.every((t: string) => trustedToken(o.c, t) || listed.has(`${o.c}:${t}`));
  const age = x?.created ? (now - x.created) / 864e5 : undefined;
  const ok = x && w && x.tvl >= 1000 && x.known >= 500 && !(age !== undefined && age < 3) && x.tvl / x.known <= 20;
  if (ok) back++; else still.push({ k, ...o, x, w, age });
}
console.log('zurück', back, 'weiter draußen', still.length);
const why: Record<string, number> = {};
for (const s of still) { const m = !s.x ? 'nicht mehr da oder unter 1.000 $' : [s.w ? '' : 'niemand kennt ihn', s.age !== undefined && s.age < 3 ? 'jung' : '', s.x.known < 500 ? 'kein bekanntes Geld' : '', s.x.tvl / Math.max(1, s.x.known) > 20 ? 'Verhältnis' : '', s.x.vol < 1000 ? 'kein Handel' : 'Handel', s.x.known >= 2500 ? 'known≥2500' : ''].filter(Boolean).join(', '); why[m] = (why[m] ?? 0) + 1; }
for (const [m, n] of Object.entries(why).sort((a, b) => b[1] - a[1])) console.log(n, m);
console.log('--- niemand kennt ihn, bekanntes Geld ≥ 2500, sortiert');
for (const s of still.filter((y) => y.x && !y.w && y.x.known >= 2500).sort((a, b) => b.x.known - a.x.known).slice(0, 60)) console.log(s.k.slice(0, 22), s.dex, `${s.a[1]}/${s.b[1]}`, 'tvl', s.x.tvl, 'known', s.x.known, 'vol', s.x.vol, 'Tage', s.age?.toFixed(0), [s.a, s.b].filter(([t]: [string]) => !trustedToken(s.c, t)).map(([t, n]: [string, string]) => `${t}${famousName(n) || fundNamed(n) ? ' NAME!' : ''}`).join(' '));
