// Pools of Uniswap V4 on Arc with the chain's own coin (its USDC as address zero): the app leaves them out
// (isUnwrappable).
import { everyToken } from '../../src/pool-factories.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { providerOf, usdOf } from '../../scripts/finder-list.ts';
import { type Coin, coinsOn, knownWorth, marketPrices, scanPools } from '../../scripts/pool-scan/lesen.ts';
const ZERO = '0x' + '0'.repeat(40);
const node = providerOf('5042');
const market = await marketPrices('5042', everyToken('5042'), (url) => fetch(url).then((r) => r.json()));
const coins = new Map(await coinsOn('5042', node, usdOf, market));
coins.set(ZERO, { decimals: 18, usd: 1 } as Coin);
const { pools } = await scanPools({ chainId: '5042', provider: node, coins, leastUsd: 500, only: (dex) => dex === 'uniswap-v4', say: (t) => console.log(t) });
const native = pools.filter((pool) => pool.tokens.includes(ZERO)).map((pool) => ({ pool, usd: knownWorth(pool, coins) })).sort((a, b) => b.usd - a.usd);
console.log('mit der eigenen Münze:', native.length, 'ab 500 $', native.filter(({ usd }) => usd >= 500).length);
for (const { pool, usd } of native.slice(0, 12)) console.log(pool.address.slice(0, 14), pool.tokens.join('/'), pool.key, pool.spacing, pool.hook, Math.round(usd));
const both = pools.filter((pool) => pool.tokens.every((t) => t !== ZERO && trustedToken('5042', t))).map((pool) => ({ pool, usd: knownWorth(pool, coins) })).filter(({ usd }) => usd >= 500);
console.log('zwei bekannte Token ab 500 $:', both.length);
process.exit(0);
