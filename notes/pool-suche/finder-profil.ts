// Where the time of one merge goes (a CPU profile). S: a folder with the counts of scripts/pool-scan
// ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and CoinGecko's coin list with
// platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Session } from 'node:inspector/promises';
import { PoolFinder } from '../../src/app/pool-finder.ts';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { readDirectory, packDirectory } from '../../src/pool-directory.ts';
const S = process.env.S!;
const llama = readFileSync(`${S}/solana/llama.json`, 'utf8');
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8')));
const sol = JSON.parse(readFileSync(`${S}/solana/neu.json`, 'utf8'));
const extra = Array.from({ length: 3000 }, (_, i) => { const p = dir.pools[(i * 7) % dir.pools.length]!; const hex = (i + 1).toString(16).padStart(8, '0'); return { ...p, address: p.address.slice(0, -8) + hex, volumeUsd1d: 0, tvlUsd: 1500 + i, tokens: [p.tokens[0], '0x' + hex.repeat(5)] as [string, string], symbols: [p.symbols[0], `T${hex}`] as [string, string] }; });
const body = JSON.stringify(packDirectory({ ...dir, at: Date.now(), pools: [...dir.pools, ...extra], onSolana: sol.pools }));
const store = new Map<string, string>();
const platform = { storage: { get: (k: string) => store.get(k), set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k), keys: () => [...store.keys()] }, yieldPools: async () => ({ status: 200, body: llama }), request: async ({ url }: { url: string }) => (url.endsWith('pools.json') ? { status: 200, body } : { status: 503, body: '' }) } as never;
const listing = new PoolListing(platform);
await listing.refresh();
const finder = new PoolFinder(platform, () => undefined, undefined, undefined, undefined, undefined, undefined, 15_000, listing);
await finder.refresh();
const session = new Session(); session.connect();
await session.post('Profiler.enable'); await session.post('Profiler.setSamplingInterval', { interval: 200 }); await session.post('Profiler.start');
const at = performance.now();
for (let i = 0; i < 40; i++) finder.add([{ ...finder.state().pools[0]!, id: 'x' }]);
console.log('je Zusammenführen', ((performance.now() - at) / 40).toFixed(1), 'ms');
const { profile } = await session.post('Profiler.stop');
const self = new Map<string, number>(); const dt = profile.timeDeltas!; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
profile.samples!.forEach((id, i) => { const f = byId.get(id)!.callFrame; const k = `${f.functionName || '(anonym)'} ${f.url.split('/').slice(-1)[0]}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + dt[i]! / 1000 / 40); });
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(v.toFixed(2).padStart(7), k);
process.exit(0);
