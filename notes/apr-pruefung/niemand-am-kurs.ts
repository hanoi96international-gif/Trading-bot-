// Pools of the directory with nobody at the price, read like the cards of the pool finder: the APR by range has to be
// left out (or come from the pool's books), never the same huge number for every width. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/niemand-am-kurs.ts <pools.json of the branch pool-daten> <start of an address> …
import { readFileSync } from 'node:fs';
import { LiveTradingReader } from '../../src/app/live-trading.ts';
import { RangeReader } from '../../src/app/range-reader.ts';
import { Trader } from '../../src/app/trader.ts';
import { directoryEntry, readDirectory } from '../../src/pool-directory.ts';
import { type FinderPool, FINDER_RANGES, RANGE_APR_USD, emptyAtPrice, rangeApr } from '../../src/pools.ts';
import { contracts, platform, wallet } from './app-liste.ts';

const [file, ...wanted] = process.argv.slice(2);
const directory = readDirectory(JSON.parse(readFileSync(file!, 'utf8')))!;
const pools = directory.pools.filter((pool) => wanted.some((start) => pool.address.startsWith(start))).map((pool) => directoryEntry(pool)).filter((pool): pool is FinderPool => pool !== undefined);
const trader = new Trader(wallet, contracts);
const live = new LiveTradingReader(platform.request!.bind(platform));
const errors = new Map<string, string>();
const reader = new RangeReader(
  async (pool) => {
    try {
      const depth = await trader.poolDepth({ chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address });
      const now = await live.of(pool.chainId!, depth.address);
      return now ? { ...depth, live: { ...now, ...depth.live } } : depth;
    } catch (error) {
      errors.set(pool.id, (error as Error).message.slice(0, 90));
      throw error;
    }
  },
  () => undefined,
);
reader.want(pools);
await Promise.race([reader.settled(), new Promise((resolve) => setTimeout(resolve, 45_000))]);
for (const pool of pools) {
  const gauge = reader.gauge(pool);
  const aprs = gauge && FINDER_RANGES.map((width) => rangeApr(gauge, width, RANGE_APR_USD, false)?.toFixed(0) ?? '–').join(' / ');
  const state = gauge ? (emptyAtPrice(gauge) ? 'niemand am Kurs' : gauge.ranges[0]!.bookedApr !== undefined ? 'nach den Büchern' : `am Kurs ${gauge.ranges.at(-1)!.activeUsd} $`) : (errors.get(pool.id) ?? 'nicht gelesen');
  // (what the card says lies in it, and what the directory does)
  const card = reader.checked(pool);
  const money = `TVL ${Math.round(pool.tvlUsd)} $, Karte ${Math.round(card.tvlUsd)} $${card.check?.emptied ? ' (leer)' : ''}`;
  console.log(`${pool.dex} ${pool.chain} ${pool.pair}`.padEnd(48), money.padEnd(44), (aprs ?? '–').padEnd(30), state);
}
process.exit(0);
