// Why does the scan of a chain not name these pools?
// Usage: … warum-nicht.ts <chainId> <output of v4-ausserhalb.ts>. S: a folder with the counts of scripts/pool-scan
// ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and CoinGecko's coin list with
// platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { everyToken } from '../../src/pool-factories.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { providerOf, usdOf } from '../../scripts/finder-list.ts';
import { demandsOf, largeEnough } from '../../scripts/pool-scan/auswahl.ts';
import { coinsOn, knownWorth, marketPrices, scanPools } from '../../scripts/pool-scan/lesen.ts';
const S = process.env.S!;
const [chainId, file] = [process.argv[2]!, process.argv[3]!];
const PLATFORM: Record<string, string> = { '42161': 'arbitrum-one', '137': 'polygon-pos', '1': 'ethereum', '8453': 'base', '10': 'optimistic-ethereum' };
const listed = new Set((JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8')) as any[]).flatMap((c) => (c.platforms?.[PLATFORM[chainId]!] ? [`${chainId}:${c.platforms[PLATFORM[chainId]!].toLowerCase()}`] : [])));
const provider = providerOf(chainId);
const market = await marketPrices(chainId, everyToken(chainId), (url) => fetch(url).then((r) => r.json()));
const coins = await coinsOn(chainId, provider, usdOf, market);
console.log(chainId, coins.size, 'Token,', [...coins.values()].filter((coin) => coin.usd).length, 'mit Kurs; ohne:', [...coins].filter(([, coin]) => !coin.usd).map(([a]) => a.slice(0, 8)).join(' '));
const wanted = new Map([...readFileSync(file, 'utf8').matchAll(/^(0x[0-9a-f]{64}) (.{1,40})/gm)].map((m) => [m[1]!, m[2]!]));
const { pools } = await scanPools({ chainId, provider, coins, leastUsd: 500, only: (dex) => dex === 'uniswap-v4', say: (t) => console.log(t) });
const by = new Map(pools.map((pool) => [pool.address, pool]));
for (const [id, name] of wanted) {
  const pool = by.get(id);
  if (!pool) { console.log(id.slice(0, 12), name, 'NICHT im Scan'); continue; }
  const strange = pool.tokens.map((t) => (trustedToken(chainId, t) ? 'bekannt' : listed.has(`${chainId}:${t}`) ? 'gelistet' : 'fremd'));
  console.log(id.slice(0, 12), name, 'bekanntes Geld', Math.round(knownWorth(pool, coins)), strange.join('/'), 'verlangt', JSON.stringify(demandsOf(chainId, pool.tokens, listed) ?? null), largeEnough(chainId, pool, coins, listed) ? 'KOMMT JETZT MIT' : 'zu klein');
}
process.exit(0);
