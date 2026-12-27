// The cards of the pool finder with the app's own reading, live: the first pools of the list by APR (and by TVL), read
// from the chains and DexScreener like the cards on screen, with the numbers before and after the check. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/karten-live.ts <liste.json from app-liste.ts> [cards per order]
import { readFileSync } from 'node:fs';
import { LIVE_SOLANA, LiveTradingReader } from '../../src/app/live-trading.ts';
import { RangeReader, depthReadable } from '../../src/app/range-reader.ts';
import { SolanaPositions } from '../../src/app/solana-positions.ts';
import { SolanaTokens } from '../../src/app/solana-wallet.ts';
import { Trader } from '../../src/app/trader.ts';
import { type FinderPool, meteoraBinStep, rangeApr, rankPools } from '../../src/pools.ts';
import { SOLANA_RPCS, SolanaRpc } from '../../src/solana/rpc.ts';
import { contracts, platform, post, wallet } from './app-liste.ts';
// (as in the app: Jupiter is asked once for the prices of all cards)

const list = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] }).pools;
const count = Number(process.argv[3] ?? 30);
const request = platform.request!.bind(platform);
const solana = new SolanaPositions({
  storage: platform.storage,
  requester: request as never,
  log: () => undefined,
  changed: () => undefined,
  rpc: new SolanaRpc(post as never, SOLANA_RPCS.slice(0, 1)),
  tokens: new SolanaTokens(request as never),
});
const trader = new Trader(wallet, contracts);
const live = new LiveTradingReader(request);
const errors = new Map<string, string>();
const reader = new RangeReader(
  async (pool) => {
    try {
      const depth = await (pool.solana
        ? solana.poolDepth(pool.solana, pool.tokens![0]!, pool.tokens![1]!, { feeRate: pool.fee, tvlUsd: pool.tvlUsd, binStep: meteoraBinStep(pool) })
        : trader.poolDepth({ chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address }));
      const now = await live.of(pool.solana ? LIVE_SOLANA : pool.chainId!, depth.address);
      return now ? { ...depth, live: { ...now, ...depth.live } } : depth;
    } catch (error) {
      errors.set(pool.id, (error as Error).message.slice(0, 90));
      throw error;
    }
  },
  () => undefined,
);
const order = (sort: 'apy' | 'tvl', pools: readonly FinderPool[]) => rankPools(pools, { group: 'all', sort, gamble: true } as never);
const first = new Map<string, FinderPool>();
for (const sort of ['apy', 'tvl'] as const) for (const pool of order(sort, list.filter(depthReadable)).slice(0, count)) first.set(pool.id, pool);
const started = Date.now();
solana.warmPrices([...first.values()].flatMap((pool) => (pool.solana ? pool.tokens! : [])));
reader.want([...first.values()]);
await reader.settled();
const n = (value: number | undefined) => (value === undefined ? '–' : value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 1 : 0 }));
for (const pool of first.values()) {
  const now = reader.checkedAll([pool])[0];
  const name = `${pool.dex} ${pool.chain} ${pool.pair}`.slice(0, 48).padEnd(48);
  if (!now || errors.has(pool.id)) {
    console.log(`${now ? 'FEHLER ' : 'WEG    '} ${name} ${errors.get(pool.id)}`);
    continue;
  }
  const gauge = reader.gauge(pool);
  const ranges = gauge ? [0.5, 3.5].map((width) => n(rangeApr(gauge, width, 1000, false))).join(' / ') : '–';
  const staked = gauge?.rewardsUsdYear ? ` | gestakt ${[0.5, 3.5].map((width) => n(rangeApr(gauge, width, 1000, true))).join(' / ')}` : '';
  const state = !now.check ? 'gleich ' : now.check.emptied ? 'LEER   ' : 'geprüft';
  console.log(`${state} ${name} TVL ${n(pool.tvlUsd)}${now.check ? ` → ${n(now.tvlUsd)}` : ''} | Vol ${n(pool.volumeUsd1d)}${now.check ? ` → ${n(now.volumeUsd1d)}` : ''} | APR ${n(pool.apy)}${now.check ? ` → ${n(now.apy)}` : ''} | ±0,5/±3,5 %: ${ranges}${staked}`);
}
console.log(`${first.size} Karten in ${Math.round((Date.now() - started) / 1000)} s, Fehler ${errors.size}`);
process.exit(0);
