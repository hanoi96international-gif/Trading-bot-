import { readFileSync } from 'node:fs';
import { rwaTokenOnSolana } from '../../src/rwa.ts';
import { solanaStock } from '../../src/stock-tokens.ts';
const S = process.env.S!;
const jup = JSON.parse(readFileSync(`${S}/solana/jup-verified.json`, 'utf8')) as any[];
const pools = JSON.parse(readFileSync(`${S}/ketten/solana.json`, 'utf8')) as any[];
const known = (m: string) => rwaTokenOnSolana(m) !== undefined || solanaStock(m) !== undefined;
const usd = new Map<string, number>(); const n = new Map<string, number>();
for (const p of pools) for (const m of [p.a.m, p.b.m]) { usd.set(m, (usd.get(m) ?? 0) + p.tvl); n.set(m, (n.get(m) ?? 0) + 1); }
const rwa = jup.filter((t) => (t.tags ?? []).some((g: string) => ['stocks', 'rwa', 'equities', 'xstocks', 'ondo', 'backpack', 'commodities', 'pre-ipo', 'prestocks', 'tessera', 'shift'].includes(g)));
console.log(rwa.length, 'Token mit Aktien-/Fonds-Merkmal bei Jupiter,', rwa.filter((t) => known(t.id)).length, 'kennt die App');
const missing = rwa.filter((t) => !known(t.id));
console.log('fehlen:', missing.length, 'davon in Pools von Orca/Raydium:', missing.filter((t) => usd.has(t.id)).length, 'mit >= 500 $ laut Jupiter:', missing.filter((t) => t.liquidity >= 500).length);
for (const t of missing.filter((t) => t.liquidity >= 300 || usd.has(t.id)).sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0)).slice(0, 80)) console.log(String(Math.round(t.liquidity ?? 0)).padStart(9), String(Math.round(usd.get(t.id) ?? 0)).padStart(9), t.symbol.padEnd(12), t.name.slice(0, 50).padEnd(50), t.id, (t.tags ?? []).filter((g: string) => g !== 'verified' && g !== 'token-2022').join(','));
const stable = jup.filter((t) => (t.tags ?? []).includes('stable') || (t.tags ?? []).includes('yb'));
console.log('\nStables bei Jupiter:', stable.map((t) => `${t.symbol} ${t.usdPrice?.toFixed(3)} ${Math.round(t.liquidity ?? 0)}`).join('; '));
