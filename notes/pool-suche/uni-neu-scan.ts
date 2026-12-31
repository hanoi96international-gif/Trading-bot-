// Do the Uniswap contracts of a chain belong together, and what lies in their pools? Usage: … uni-neu-scan.ts
// <chainId>
import { everyToken } from '../../src/pool-factories.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { Contract } from 'ethers';
import { dexContracts } from '../../src/dexes.ts';
import { providerOf, usdOf } from '../../scripts/finder-list.ts';
import { coinsOn, knownWorth, marketPrices, scanPools } from '../../scripts/pool-scan/lesen.ts';
const chainId = process.argv[2]!;
const node = providerOf(chainId);
for (const dex of ['uniswap-v3', 'uniswap-v4'] as const) {
  const c = dexContracts(dex, chainId)! as any;
  const get = async (at: string, f: string) => { try { return String(await new Contract(at, [`function ${f}() view returns (address)`], node)[f]!()); } catch { return '-'; } };
  console.log(chainId, dex, dex === 'uniswap-v3' ? `factory: ${await get(c.positionManager, 'factory')} ${await get(c.swapRouter, 'factory')} ${await get(c.quoter, 'factory')} V2 ${await get(c.swapRouter, 'factoryV2')}` : `poolManager: ${await get(c.positionManager, 'poolManager')} ${await get(c.stateView, 'poolManager')} ${await get(c.quoter, 'poolManager')} ${await get(c.swapRouter, 'poolManager')}`);
}
const market = await marketPrices(chainId, everyToken(chainId), (url) => fetch(url).then((r) => r.json()));
const coins = await coinsOn(chainId, node, usdOf, market);
console.log([...coins.values()].filter((coin) => coin.usd).length, 'von', coins.size, 'mit Kurs');
const { pools } = await scanPools({ chainId, provider: node, coins, leastUsd: 500, only: (dex) => dex.startsWith('uniswap'), say: (t) => console.log(t) });
const rows = pools.map((pool) => ({ pool, usd: knownWorth(pool, coins) })).filter(({ usd }) => usd >= 500).sort((a, b) => b.usd - a.usd);
console.log('ab 500 $ bekanntem Geld:', rows.length, 'davon beide bekannt', rows.filter(({ pool }) => pool.tokens.every((t) => trustedToken(chainId, t))).length);
for (const { pool, usd } of rows.slice(0, 22)) console.log(pool.dex, pool.address.slice(0, 14), pool.tokens.join('/'), pool.key, pool.hook ?? '', Math.round(usd));
process.exit(0);
