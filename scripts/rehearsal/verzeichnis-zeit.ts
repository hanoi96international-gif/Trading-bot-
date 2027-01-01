// How long the app is busy with the directory of pools, piece by piece: a page does not answer a finger meanwhile.
//   npx tsx scripts/rehearsal/verzeichnis-zeit.ts <pools.json>
import { readFileSync } from 'node:fs';
import { PoolListing } from '../../src/app/pool-listing.ts';

const body = readFileSync(process.argv[2]!, 'utf8');
const store = new Map<string, string>();
const platform = {
  storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
  request: async () => ({ status: 200, body }),
};
let longest = 0;
let last = performance.now();
let blocks: number[] = [];
const tick = setInterval(() => {
  const now = performance.now();
  if (now - last > 12) blocks.push(now - last);
  longest = Math.max(longest, now - last);
  last = now;
}, 1);
for (let run = 1; run <= 3; run++) {
  const listing = new PoolListing(platform as never);
  await new Promise((done) => setTimeout(done, 30));
  [longest, blocks] = [0, []];
  last = performance.now();
  const from = performance.now();
  const said = await listing.refresh();
  await new Promise((done) => setTimeout(done, 5));
  console.log(`Lauf ${run}: ${(performance.now() - from).toFixed(0)} ms, längstes Stück ${longest.toFixed(0)} ms, Stücke über 12 ms: ${blocks.length}, ${listing.entries().length} Pools${said ? `, ${said}` : ''}`);
}
clearInterval(tick);
