// Counts all pools with money of one chain from the DEXes' own lists (lesen.ts). Results and what they mean:
// notes/pool-suche/README.md.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-scan/zaehlen.ts <chainId> <out.json> [v3|v4|<dex>]
// Base and Robinhood give files of 50 to 160 MB: node --max-old-space-size=4500 --import tsx …
import { writeFileSync } from 'node:fs';
import { providerOf, usdOf } from '../finder-list.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { coinsOn, knownWorth, marketPrices, scanPools } from './lesen.ts';

const [chainId, out, only] = process.argv.slice(2) as [string, string, string | undefined];
const started = Date.now();
const say = (...text: unknown[]) => console.log(`${chainId} ${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`, ...text);
const provider = providerOf(chainId);
const ask = (url: string) => fetch(url, { signal: AbortSignal.timeout(20_000) }).then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))));
const coins = await coinsOn(chainId, provider, usdOf, await marketPrices(chainId, everyToken(chainId), (url) => ask(url).catch(() => new Promise((resolve) => setTimeout(resolve, 5_000)).then(() => ask(url)))));
say(`${coins.size} bekannte Token, ${[...coins.values()].filter(({ usd }) => usd).length} mit Kurs`);
const wanted = only === 'v3' ? (dex: string) => dex !== 'uniswap-v4' : only === 'v4' ? (dex: string) => dex === 'uniswap-v4' : only ? (dex: string) => dex === only : () => true;
const LEAST_USD = 500;
/** Known tokens without a price: nobody can say what lies in the pool. */
let priceless = 0;
const { pools, lists } = await scanPools({
  chainId,
  provider,
  coins,
  leastUsd: LEAST_USD,
  only: wanted,
  say,
  keep: (pool) => {
    if (knownWorth(pool, coins) >= LEAST_USD) return true;
    if (!pool.tokens.some((token) => coins.get(token)?.usd) && pool.held?.some((amount) => amount > 0n)) priceless++;
    return false;
  },
});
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
say(`fertig: ${pools.length} Pools mit mindestens ${LEAST_USD} $ in bekannten Token, ${priceless} weitere nur aus Token ohne Kurs`);
process.exit(0);
