// What the finder shows on the EVM chains that the pool directory does not have, and why it does not: the finder's own
// sources (DefiLlama, KyberSwap, Merkl, GeckoTerminal …) put together with a run of the directory program, as the app
// does it. S: a folder with that run ($S/verzeichnis/<run>/ with pools.json, zustand.json and herkunft.json, DETAILS=1).
// Usage: S=<folder> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/ohne-verzeichnis.ts <run> [examples]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { finderList } from '../../scripts/finder-list.ts';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { type DexId, keyedByTickSpacing, onePoolPerPair } from '../../src/dexes.ts';
import { mergePools } from '../../src/pool-sources.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import type { FinderPool } from '../../src/pools.ts';
const S = process.env.S!;
const [run = 'neu', examples = '12'] = process.argv.slice(2);
const at = `${S}/verzeichnis/${run}`;
const body = readFileSync(`${at}/pools.json`, 'utf8');
const { located, checked } = JSON.parse(readFileSync(`${at}/zustand.json`, 'utf8')) as { located: Record<string, string>; checked: Record<string, { refused?: string; pool?: unknown }> };
const why = new Map((JSON.parse(readFileSync(`${at}/herkunft.json`, 'utf8')) as { key: string; tvl: number; known: number; vol: number; why?: string; in: boolean }[]).map((entry) => [entry.key, entry]));
const kept = `${S}/finder-quellen.json`;
if (!existsSync(kept)) writeFileSync(kept, JSON.stringify((await finderList()).pools));
const own = JSON.parse(readFileSync(kept, 'utf8')) as FinderPool[];
const store = new Map<string, string>();
const made = (JSON.parse(body) as { at: number }).at;
const listing = new PoolListing({ storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value) }, request: async () => ({ status: 200, body }) } as never, () => made + 60_000);
await listing.refresh();
const all = mergePools(own, [listing.entries()], []).flatMap((pool) => (listing.gone(pool) ? [] : [listing.renewed(pool) ?? pool]));
const inIt = new Set(listing.pools().map((pool) => `${pool.chainId}:${pool.address}`));
const lower = (value: string) => value.toLowerCase();
const keyOf = (pool: FinderPool) => `${pool.chainId}|${pool.bot}|${pool.tokens!.map(lower).sort().join('|')}|${keyedByTickSpacing(pool.bot as DexId) ? pool.tickSpacing : onePoolPerPair(pool.bot as DexId) ? (pool.feePool ? 1 : 0) : pool.fee}`;
const groups = new Map<string, { pool: FinderPool; address?: string; known?: number }[]>();
let [evm, there] = [0, 0];
for (const pool of all) {
  if (!pool.chainId || !pool.bot || pool.solana) continue;
  evm++;
  const address = pool.address?.toLowerCase() ?? (pool.tokens?.length === 2 ? located[keyOf(pool)] : undefined);
  const key = `${pool.chainId}:${address}`;
  if (inIt.has(key)) {
    there++;
    continue;
  }
  const entry = why.get(key);
  const unknown = pool.tokens?.filter((token) => !trustedToken(pool.chainId!, token)).length ?? 0;
  const reason = address === undefined ? 'keine Adresse' : address === '' ? 'nicht auf der Chain oder leer' : (entry?.why ?? checked[key]?.refused ?? 'ohne Grund');
  const name = `${reason} · ${(pool.sources ?? ['defillama']).join('+')} · ${unknown} unbekannte Token`;
  (groups.get(name) ?? groups.set(name, []).get(name)!).push({ pool, ...(address ? { address } : {}), ...(entry ? { known: entry.known } : {}) });
}
console.log(`${own.length} Einträge der Quellen, ${all.length} mit dem Verzeichnis; davon ${evm} auf EVM-Chains, ${there} im Verzeichnis, ${evm - there} nicht`);
for (const [name, list] of [...groups].sort(([, a], [, b]) => b.length - a.length)) {
  console.log(`\n${list.length} × ${name}; behauptet ${Math.round(list.reduce((sum, { pool }) => sum + (pool.tvlUsd ?? 0), 0) / 1000).toLocaleString('de-DE')} Tsd. $`);
  for (const { pool, address, known } of list.sort((a, b) => (b.pool.tvlUsd ?? 0) - (a.pool.tvlUsd ?? 0)).slice(0, Number(examples)))
    console.log(`   ${pool.chainId} ${pool.bot} ${pool.pair} ${pool.fee ?? pool.tickSpacing ?? ''} · ${Math.round(pool.tvlUsd ?? 0)} $, Umsatz ${Math.round(pool.volumeUsd1d ?? 0)}, APR ${pool.apy.toFixed(1)} %${known !== undefined ? `, bekannt ${known} $` : ''} ${address ?? ''}`);
}
process.exit(0);
