// Counts all pools with money of one chain from the DEXes' own lists (lesen.ts). Results and what they mean:
// notes/pool-suche/README.md.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-scan/zaehlen.ts <chainId> <out.json> [v3|v4|<dex>]
// Base and Robinhood give files of 50 to 160 MB: node --max-old-space-size=4500 --import tsx …
import { writeFileSync } from 'node:fs';
import { providerOf, usdOf } from '../finder-list.ts';
import { coinsOn, scanPools } from './lesen.ts';

const [chainId, out, only] = process.argv.slice(2) as [string, string, string | undefined];
const started = Date.now();
const say = (...text: unknown[]) => console.log(`${chainId} ${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`, ...text);
const provider = providerOf(chainId);
const coins = await coinsOn(chainId, provider, usdOf);
say(`${coins.size} bekannte Token, ${[...coins.values()].filter(({ usd }) => usd).length} mit Kurs`);
const wanted = only === 'v3' ? (dex: string) => dex !== 'uniswap-v4' : only === 'v4' ? (dex: string) => dex === 'uniswap-v4' : only ? (dex: string) => dex === only : () => true;
const { pools, lists } = await scanPools({ chainId, provider, coins, leastUsd: 500, only: wanted, say });
writeFileSync(
  out,
  JSON.stringify({
    chainId,
    at: Date.now(),
    summary: Object.fromEntries(lists),
    usd: [...coins].flatMap(([token, { usd }]) => (usd ? [[token, usd]] : [])),
    decimals: [...coins].map(([token, { decimals }]) => [token, decimals]),
    rows: pools.map(({ address, held, slot0, liquidity, ...pool }) => ({ ...pool, id: address, ...(held ? { held: held.map(String) } : { slot0: `0x${slot0!.toString(16)}`, liquidity: String(liquidity) }) })),
  }),
);
say(`fertig: ${pools.length} Pools`);
process.exit(0);
