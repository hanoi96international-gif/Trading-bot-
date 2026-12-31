// How long the finder takes with a longer directory: reading, a whole refresh, one merge. S: a folder with the counts
// of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and
// CoinGecko's coin list with platforms ($S/arten/cg-liste.json). ($S/solana/llama.json: the list of DefiLlama.)
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { PoolFinder } from '../../src/app/pool-finder.ts';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { readDirectory, packDirectory } from '../../src/pool-directory.ts';
const S = process.env.S!;
const llama = readFileSync(`${S}/solana/llama.json`, 'utf8');
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8')));
const sol = JSON.parse(readFileSync(`${S}/solana/neu.json`, 'utf8'));
const now = Date.now();
const make = (more: number, solana: boolean) => {
  const extra = Array.from({ length: more }, (_, i) => {
    const p = dir.pools[(i * 7) % dir.pools.length]!;
    const hex = (i + 1).toString(16).padStart(8, '0');
    return { ...p, address: p.address.slice(0, -8) + hex, volumeUsd1d: 0, tvlUsd: 1500 + i, tokens: [p.tokens[0], '0x' + hex.repeat(5)] as [string, string], symbols: [p.symbols[0], `T${hex}`] as [string, string] };
  });
  return JSON.stringify(packDirectory({ ...dir, at: now, pools: [...dir.pools, ...extra], onSolana: solana ? sol.pools : [] }));
};
for (const [more, solana] of [[0, false], [0, true], [3000, true], [6000, true]] as const) {
  const body = make(more, solana);
  const store = new Map<string, string>();
  const platform = {
    storage: { get: (k: string) => store.get(k), set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k), keys: () => [...store.keys()] },
    yieldPools: async () => ({ status: 200, body: llama }),
    request: async ({ url }: { url: string }) => (url.endsWith('pools.json') ? { status: 200, body } : { status: 503, body: '' }),
  } as never;
  const t: Record<string, number> = {};
  const time = (name: string, run: () => unknown) => { const at = performance.now(); const r = run(); t[name] = Math.round(performance.now() - at); return r; };
  for (let i = 0; i < 3; i++) { time('parse', () => JSON.parse(body)); }
  for (let i = 0; i < 3; i++) time('readDirectory', () => readDirectory(JSON.parse(body)));
  const listing = new PoolListing(platform);
  const at = performance.now();
  await listing.refresh();
  t.refresh = Math.round(performance.now() - at);
  let changes = 0;
  const finder = new PoolFinder(platform, () => void changes++, undefined, undefined, undefined, undefined, undefined, 15_000, listing);
  const at2 = performance.now();
  await finder.refresh();
  t.finder = Math.round(performance.now() - at2);
  const before = finder.state().pools.length;
  time('dazu', () => finder.add([{ ...finder.state().pools[0]!, id: 'x' }]));
  console.log(more, solana, 'Pools', dir.pools.length + more + (solana ? sol.pools.length : 0), 'Datei KB', Math.round(body.length / 1024), 'gz', Math.round(gzipSync(body).length / 1024), JSON.stringify(t), 'Liste', before, 'Änderungen', changes);
}
process.exit(0);
