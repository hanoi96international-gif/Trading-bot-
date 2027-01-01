// How many times the known money of a pool its TVL is, by group: where made-up TVLs begin (MOST_OF_KNOWN in
// scripts/pool-scan/auswahl.ts). S: a folder with the counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of
// the directory program ($S/verzeichnis/<run>/) and CoinGecko's coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { demandsOf } from '../../scripts/pool-scan/auswahl.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
const S = process.env.S!;
const PLATFORMS: Record<string, string> = { ethereum: '1', base: '8453', 'binance-smart-chain': '56', 'arbitrum-one': '42161', 'polygon-pos': '137', avalanche: '43114', 'optimistic-ethereum': '10', unichain: '130', ink: '57073', 'x-layer': '196', mantle: '5000', hyperevm: '999', robinhood: '4663', arc: '5042' };
const listed = new Set<string>();
for (const coin of JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8'))) for (const [p, a] of Object.entries(coin.platforms ?? {}) as [string, string][]) if (PLATFORMS[p]) listed.add(`${PLATFORMS[p]}:${a.toLowerCase()}`);
const h = JSON.parse(readFileSync(`${S}/verzeichnis/neu1/herkunft.json`, 'utf8')) as any[];
const dir = JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8'));
const names = new Map<string, string>(); for (const [c, x] of Object.entries(dir.chains) as any) for (const [a, s] of x.t) names.set(`${c}:${a}`, s);
const rows = h.filter((x) => x.tokens && demandsOf(x.key.split(':')[0], x.tokens)).map((x) => { const c = x.key.split(':')[0]; return { ...x, c, w: x.tokens.every((t: string) => trustedToken(c, t) || listed.has(`${c}:${t}`)), r: x.tvl / Math.max(1, x.known) }; });
for (const inIt of [true, false]) for (const w of [true, false]) {
  const own = rows.filter((x) => x.in === inIt && x.w === w && x.known >= 500);
  const b: Record<string, number> = {}; for (const x of own) { const k = x.r < 1.5 ? '<1,5' : x.r < 3 ? '1,5–3' : x.r < 5 ? '3–5' : x.r < 10 ? '5–10' : x.r < 20 ? '10–20' : x.r < 100 ? '20–100' : '>100'; b[k] = (b[k] ?? 0) + 1; }
  console.log(inIt ? 'IM Verzeichnis' : 'draußen', w ? 'bezeugt' : 'niemand', own.length, JSON.stringify(b));
}
console.log('--- im Verzeichnis, nach TVL');
for (const x of rows.filter((y) => y.in).sort((a, b) => b.tvl - a.tvl).slice(0, 45)) console.log(x.key.slice(0, 16), x.w ? 'bezeugt' : '-', x.tokens.map((t: string) => names.get(`${x.c}:${t}`) ?? t.slice(0, 8)).join('/'), 'tvl', x.tvl, 'known', x.known, 'vol', x.vol, 'x', x.r.toFixed(1));
