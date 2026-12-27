// Every pool DexScreener knows of every tokenized fund, stock, metal and commodity of the app, on every chain of the app
// (GET token-pairs, 300 calls a minute, one token each). Writes them as JSON for vergleichen.ts. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/dexscreener-alle.ts <out.json>      (about 4 min)
import { writeFileSync } from 'node:fs';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { stockTokens } from '../../src/stock-tokens.ts';
import { CHAINS } from '../../src/chains.ts';
import { listedTokens } from '../../src/token-list.ts';

export interface Pair { chainId: string; address: string; dexId: string; labels: string[]; base: [string, string]; quote: [string, string]; tvl: number; volume: number; created?: number }
const wanted = new Map<string, { chainId: string; address: string; symbol: string; kind: string }>();
for (const token of [...RWA_TOKENS, ...stockTokens()]) for (const chain of token.chains) wanted.set(`${chain.chainId}:${chain.address.toLowerCase()}`, { chainId: chain.chainId, address: chain.address.toLowerCase(), symbol: token.symbol, kind: token.kind });
for (const { id } of CHAINS) for (const token of listedTokens(id)) if (['stock', 'fund', 'metal', 'commodity'].includes(token.kind)) { const key = `${id}:${token.address.toLowerCase()}`; if (!wanted.has(key)) wanted.set(key, { chainId: id, address: token.address.toLowerCase(), symbol: token.symbol, kind: token.kind }); }
const list = [...wanted.values()].filter((t) => DEXSCREENER_CHAINS[t.chainId]);
console.log('Token-Adressen', wanted.size, 'bei DexScreener fragbar', list.length);
const pairs = new Map<string, Pair>();
let [next, asked, failed, limited] = [0, 0, 0, 0];
const started = Date.now();
const full: string[] = [];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < list.length) {
    const turn = next++;
    const token = list[turn]!;
    // at most 4.8 calls a second
    const due = started + turn * 208;
    if (due > Date.now()) await new Promise((r) => setTimeout(r, due - Date.now()));
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[token.chainId]}/${token.address}`, { signal: AbortSignal.timeout(20_000) });
        if (response.status === 429) { limited++; await new Promise((r) => setTimeout(r, 15_000)); continue; }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const found = (await response.json()) as any[];
        asked++;
        if (found.length >= 30) full.push(`${token.chainId} ${token.symbol} ${found.length}`);
        for (const p of found) pairs.set(`${token.chainId}:${String(p.pairAddress).toLowerCase()}`, { chainId: token.chainId, address: String(p.pairAddress).toLowerCase(), dexId: p.dexId, labels: p.labels ?? [], base: [p.baseToken.address.toLowerCase(), p.baseToken.symbol], quote: [p.quoteToken.address.toLowerCase(), p.quoteToken.symbol], tvl: Number(p.liquidity?.usd) || 0, volume: Number(p.volume?.h24) || 0, created: p.pairCreatedAt });
        break;
      } catch { if (attempt === 3) failed++; else await new Promise((r) => setTimeout(r, 1500)); }
    }
  }
}));
writeFileSync(process.argv[2] ?? 'paare.json', JSON.stringify({ at: Date.now(), tokens: [...wanted.values()], pairs: [...pairs.values()] }));
console.log(`gefragt ${asked}, ohne Antwort ${failed}, gebremst ${limited}, Paare ${pairs.size}, ${Math.round((Date.now() - started) / 1000)} s; Listen mit 30 oder mehr: ${full.join(', ')}`);
