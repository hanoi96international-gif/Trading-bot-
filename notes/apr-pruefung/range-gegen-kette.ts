// "APR je Range" against the pools' own books: feeGrowthGlobal says what one unit of liquidity at the price earned in
// the last 24 hours. A position of ±3.5 % that was in range all day earned that; the card says what the app reckons for
// it (fees of the day over the liquidity at the price now). Needs a node with the state of a day ago. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/range-gegen-kette.ts <liste.json from app-liste.ts> [pools per DEX and chain]
import { readFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { LiveTradingReader } from '../../src/app/live-trading.ts';
import { RangeReader, depthReadable } from '../../src/app/range-reader.ts';
import { Trader } from '../../src/app/trader.ts';
import type { PoolDepth } from '../../src/gauge-pools.ts';
import { rangeFromPercent, sqrtPriceX96ToNumber } from '../../src/math.ts';
import { type FinderPool, rangeApr } from '../../src/pools.ts';
import { contracts, platform, providerOf, wallet } from './app-liste.ts';

const list = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] }).pools;
const each = Number(process.argv[3] ?? 6);
const WIDTH = 3.5;
const AMOUNT = 1000;
const DAY = 86_400;
const ABI = ['function feeGrowthGlobal0X128() view returns (uint256)', 'function feeGrowthGlobal1X128() view returns (uint256)'];
const Q128 = 2 ** 128;
const CHAINS = ['8453', '42161', '56', '43114', '10', '130', '1', '4663', '999'];
const DEXES = new Set(['uniswap-v3', 'pancake-v3', 'sushi-v3', 'project-x', 'hyperswap-v3']);

const live = new LiveTradingReader(platform.request!.bind(platform));
const trader = new Trader(wallet, contracts);
const depths = new Map<string, PoolDepth>();
const reader = new RangeReader(
  async (pool) => {
    const depth = await trader.poolDepth({ chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address });
    const now = await live.of(pool.chainId!, depth.address);
    const full = now ? { ...depth, live: now } : depth;
    depths.set(pool.id, full);
    return full;
  },
  () => undefined,
);

/** The block about a day before the head (by the time of the blocks). */
async function dayAgo(chainId: string): Promise<{ block: number; days: number }> {
  const provider = providerOf(chainId);
  const head = (await provider.getBlock('latest'))!;
  const near = (await provider.getBlock(head.number - 1000))!;
  const perBlock = (head.timestamp - near.timestamp) / 1000;
  const block = head.number - Math.round(DAY / perBlock);
  const then = (await provider.getBlock(block))!;
  return { block, days: (head.timestamp - then.timestamp) / DAY };
}

const rows: { key: string; name: string; card: number; book: number; tvl: number }[] = [];
await Promise.all(
  CHAINS.map(async (chainId) => {
    let then: { block: number; days: number };
    const groups = new Map<string, FinderPool[]>();
    for (const pool of list.filter((entry) => entry.chainId === chainId && DEXES.has(entry.bot ?? '') && depthReadable(entry) && (entry.volumeUsd1d ?? 0) > 20_000 && entry.tvlUsd > 30_000).sort((a, b) => b.volumeUsd1d! - a.volumeUsd1d!)) {
      const group = groups.get(pool.bot!) ?? [];
      if (group.length < each) groups.set(pool.bot!, [...group, pool]);
    }
    const pools = [...groups.values()].flat();
    if (!pools.length) return;
    try {
      then = await dayAgo(chainId);
      const probe = depths;
      reader.want(pools);
      await reader.settled();
      await Promise.all(
        pools.map(async (pool) => {
          const depth = probe.get(pool.id);
          const gauge = reader.gauge(pool);
          if (!depth || !gauge) return;
          const contract = new Contract(depth.address!, ABI, providerOf(chainId));
          const read = (at: number | 'latest') => Promise.all([contract.feeGrowthGlobal0X128!({ blockTag: at }), contract.feeGrowthGlobal1X128!({ blockTag: at })]) as Promise<[bigint, bigint]>;
          const [now, before] = await Promise.all([read('latest'), read(then.block)]);
          const root = sqrtPriceX96ToNumber(depth.sqrtPriceX96);
          const price = root * root * 10 ** (depth.decimals0 - depth.decimals1);
          const usd1 = depth.usd1 ?? depth.usd0! / price;
          const usd0 = depth.usd0 ?? usd1 * price;
          // what one unit of liquidity earned, and what it is worth over the range the bot opens
          const earned = (Number(now[0] - before[0]) / Q128 / 10 ** depth.decimals0) * usd0 + (Number(now[1] - before[1]) / Q128 / 10 ** depth.decimals1) * usd1;
          const { tickLower, tickUpper } = rangeFromPercent(depth.tick, depth.tickSpacing, WIDTH, WIDTH);
          const [low, high] = [1.0001 ** (tickLower / 2), 1.0001 ** (tickUpper / 2)];
          const worth = ((1 / root - 1 / high) / 10 ** depth.decimals0) * usd0 + ((root - low) / 10 ** depth.decimals1) * usd1;
          const card = rangeApr(gauge, WIDTH, AMOUNT, false);
          if (card === undefined || !(worth > 0)) return;
          rows.push({ key: `${pool.dex} ${pool.chain}`, name: `${pool.pair} ${(pool.fee ?? 0) / 10_000} %`, card, book: ((earned / then.days) * 36_500) / worth, tvl: pool.tvlUsd });
        }),
      ).catch((error) => console.log(`${chainId}: ${(error as Error).message.slice(0, 140)}`));
    } catch (error) {
      console.log(`${chainId}: ${(error as Error).message.slice(0, 140)}`);
    }
  }),
);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
for (const key of [...new Set(rows.map((row) => row.key))].sort()) {
  const own = rows.filter((row) => row.key === key);
  console.log(`${key}: Karte/Buch Median ${median(own.map((row) => row.card / row.book)).toFixed(2)}, ${own.length} Pools`);
  for (const row of own) console.log(`    ${row.name.padEnd(24)} Karte ${row.card.toFixed(1)} %, Buch ${row.book.toFixed(1)} %, ${(row.card / row.book).toFixed(2)}, TVL ${Math.round(row.tvl)}`);
}
console.log('Alle:', median(rows.map((row) => row.card / row.book)).toFixed(2), rows.length);
process.exit(0);
