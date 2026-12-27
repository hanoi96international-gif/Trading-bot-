import { RWA_TOKENS, RWA_POOLS, RWA_SOLANA, isRwaFund } from '../../src/rwa.ts';
const by = new Map<string, number[]>();
for (const t of RWA_TOKENS) for (const c of t.chains) { const e = by.get(c.chainId) ?? [0, 0, 0]; e[isRwaFund(t) ? 0 : t.kind === 'stock' || t.kind === 'preipo' ? 1 : 2]!++; by.set(c.chainId, e); }
const pools = new Map<string, number>();
for (const p of RWA_POOLS) pools.set(`${p.chainId} ${p.dex}`, (pools.get(`${p.chainId} ${p.dex}`) ?? 0) + 1);
console.log('Token', RWA_TOKENS.length, 'Fonds', RWA_TOKENS.filter(isRwaFund).length, 'Pools', RWA_POOLS.length, 'Solana', RWA_TOKENS.filter((t) => t.solana).length);
console.log([...by].map(([c, e]) => `${c}: Fonds ${e[0]} Aktien ${e[1]} sonst ${e[2]}`).join('\n'));
console.log([...pools].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' | '));
for (const t of RWA_TOKENS.filter((t) => ['SPY', 'IVV', 'VOO', 'SPLG', 'SPYM'].includes(t.ticker ?? ''))) console.log(t.id, t.symbol, t.issuer, t.chains.map((c) => `${c.chainId}:${c.address}`).join(' '), t.solana?.address ?? '');
