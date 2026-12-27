// The pool finder's list exactly as the app builds it (scripts/finder-list.ts), written as JSON for the other scripts of
// this folder. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/app-liste.ts <out.json>      (about 90 s: GeckoTerminal's pages pause)
import { writeFileSync } from 'node:fs';
import { finderList } from '../../scripts/finder-list.ts';

export { contracts, platform, post, providerOf, settings, usdOf, wallet } from '../../scripts/finder-list.ts';

if (process.argv[1]?.endsWith('app-liste.ts')) {
  const started = Date.now();
  const state = await finderList();
  console.log('Quellen', JSON.stringify(state.sources));
  writeFileSync(process.argv[2] ?? 'liste.json', JSON.stringify({ at: Date.now(), sources: state.sources, pools: state.pools }));
  console.log('Pools', state.pools.length, 'von', state.checked, 'nach', Math.round((Date.now() - started) / 1000), 's');
  process.exit(0);
}
