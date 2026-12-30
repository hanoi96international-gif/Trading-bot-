// every token of an issuer the app knows, asked on every chain by its address
import { RWA_TOKENS, RWA_ISSUERS } from '../../src/rwa.ts';
import { TOKEN_LIST } from '../../src/token-list-data.ts';
import { fundAddresses } from '../../src/fund-tokens.ts';
const count = new Map<string, Map<string, number>>();
for (const t of RWA_TOKENS) for (const c of t.chains) { const m = count.get(t.issuer) ?? count.set(t.issuer, new Map()).get(t.issuer)!; m.set(c.chainId, (m.get(c.chainId) ?? 0) + 1); }
console.log('Katalog', Object.keys(RWA_ISSUERS).length, 'Emittenten,', RWA_TOKENS.length, 'Token');
for (const [issuer, m] of [...count].sort()) console.log(' ', issuer, [...m].map(([c, n]) => `${c}:${n}`).join(' '));
const list = new Map<string, Map<string, number>>();
for (const [chain, rows] of Object.entries(TOKEN_LIST as any)) for (const r of rows as any[]) if (['stock', 'fund', 'metal', 'commodity'].includes(r[4])) { const m = list.get(r[5]) ?? list.set(r[5], new Map()).get(r[5])!; m.set(chain, (m.get(chain) ?? 0) + 1); }
console.log('Token-Liste');
for (const [issuer, m] of [...list].sort()) console.log(' ', issuer || '(ohne)', [...m].map(([c, n]) => `${c}:${n}`).join(' '));
console.log('zusammen', fundAddresses().size);
