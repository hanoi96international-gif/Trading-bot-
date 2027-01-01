// Every pair DexScreener names of every token the app knows, raw (for several questions at once).
// Usage: S=<folder> … ds-alle.ts writes $S/ds-alle.json (about ten minutes: 300 requests a minute).
import { writeFileSync } from 'node:fs';
import { CHAINS } from '../../src/chains.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const all = CHAINS.flatMap(({ id }) => (DEXSCREENER_CHAINS[id] ? everyToken(id).map((token) => [id, token] as const) : []));
const rows = new Map<string, unknown>();
let [next, at, asked, silent, slow] = [0, 0, 0, 0, 0];
const started = Date.now();
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < all.length) {
    const [chainId, token] = all[next++]!;
    for (let attempt = 0; attempt < 5; attempt++) {
      const wait = at - Date.now();
      at = Math.max(at, Date.now()) + 205;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const response = await fetch(`https://api.dexscreener.com/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${token}`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
      if (response?.status === 429) { slow++; at = Math.max(at, Date.now() + 15_000); continue; }
      const pairs = response?.status === 200 ? await response.json().catch(() => undefined) : undefined;
      if (!Array.isArray(pairs)) { if (attempt === 4) silent++; continue; }
      asked++;
      for (const p of pairs) rows.set(`${chainId}:${String(p.pairAddress).toLowerCase()}`, [chainId, String(p.pairAddress), p.dexId, p.labels ?? [], p.baseToken?.address, p.baseToken?.symbol, p.quoteToken?.address, p.quoteToken?.symbol, p.liquidity?.usd ?? 0, p.volume?.h24 ?? 0, p.pairCreatedAt ?? 0]);
      break;
    }
  }
}));
writeFileSync(`${S}/ds-alle.json`, JSON.stringify([...rows.values()]));
console.log(`${all.length} Token, ${asked} beantwortet, ${silent} stumm, ${slow}-mal gebremst, ${rows.size} Paare, ${Math.round((Date.now() - started) / 1000)} s`);
