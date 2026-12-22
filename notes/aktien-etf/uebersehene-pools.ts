// Pools in DefiLlama's list with a token that is named like a stock or fund of the app's lists, but at an address the
// lists do not know: new tokens of the issuers, or fakes and coins of the same name. Run it after the catalogs were
// written anew (the folder holds llama-pools.json, which the catalog scripts read):
//   npx tsx notes/aktien-etf/uebersehene-pools.ts <parent of the folder cg-cache>
import { readFileSync } from 'node:fs';
import { finderPools } from '../../src/pools.ts';
import { stockTokens } from '../../src/stock-tokens.ts';
import { RWA_TOKENS, rwaTokenAt, rwaTokenOnSolana } from '../../src/rwa.ts';
import { solanaStock } from '../../src/stock-tokens.ts';
import { listedToken } from '../../src/token-list.ts';
const S = process.argv[2]!;
const pools = finderPools(JSON.parse(readFileSync(`${S}/cg-cache/llama-pools.json`, 'utf8')).data);
const T = new Set([...stockTokens(), ...RWA_TOKENS].flatMap((t) => (t.ticker && t.ticker.length > 2 ? [t.ticker.toUpperCase()] : [])));
const strip = (s: string): string[] => { const u = s.toUpperCase(); return [u, u.replace(/ON$/, ''), u.replace(/^W(.*)X$/, '$1'), u.replace(/X$/, ''), u.replace(/B$/, ''), u.replace(/C$/, ''), u.replace(/^WT/, ''), u.replace(/^R/, '')]; };
const rest = new Map<string, { n: number; tvl: number; ex: string }>();
for (const p of pools) { p.pair.split('/').forEach((s, i) => { const a = p.tokens?.[i]; if (p.solana ? solanaStock(a) || rwaTokenOnSolana(a) : listedToken(p.chainId, a) || rwaTokenAt(p.chainId, a)) return; const hit = strip(s).find((x) => T.has(x)); if (!hit) return; const k = `${p.solana ? 'Solana' : p.chainId} ${s} ${p.tokens?.[i] ?? ''}`; const e = rest.get(k) ?? { n: 0, tvl: 0, ex: p.dex + ' ' + p.pair }; e.n++; e.tvl += p.tvlUsd; rest.set(k, e); }); }
console.log([...rest].sort((a, b) => b[1].tvl - a[1].tvl).slice(0, 60).map(([k, v]) => `${k} n=${v.n} ${Math.round(v.tvl / 1000)}k ${v.ex}`).join('\n'));
