// The finder's numbers of every EVM pool against two independent ones: the pool on the chain (found as the app finds it
// for "Im Bot anlegen": price, what it holds, fee now) and DexScreener's volume and liquidity. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/vergleich-evm.ts <liste.json> <out.json> [chain ids, comma]
import { readFileSync, writeFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { Trader } from '../../src/app/trader.ts';
import { ERC20_ABI } from '../../src/abis.ts';
import { dexContractsOn } from '../../src/app/settings.ts';
import { isV3Style } from '../../src/dex-adapter.ts';
import type { DexId } from '../../src/dexes.ts';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import type { FinderPool } from '../../src/pools.ts';
import { contracts, platform, wallet } from './app-liste.ts';

const [, , from, to, only] = process.argv;
const started = Date.now();
const { pools } = JSON.parse(readFileSync(from!, 'utf8')) as { pools: FinderPool[] };
const chains = only?.split(',');
const evm = pools.filter((pool) => pool.chainId && pool.bot && pool.tokens?.length === 2 && (!chains || chains.includes(pool.chainId)));
const trader = new Trader(wallet, contracts, [], {}) as unknown as {
  locate(target: object, pm: string): Promise<{ pool: string; fee: number; sqrtPriceX96: bigint; address0: string; address1: string }>;
  tokenRef(chainId: string, token: string): Promise<{ address: string; decimals: number }>;
  usd(chainId: string, token: string): Promise<number | undefined>;
};
interface Row {
  id: string; dex: string; bot: DexId; chainId: string; pair: string; meta?: string; sources?: string[]; address?: string; error?: string;
  fee?: number; heldUsd?: number; dsTvl?: number; dsVol?: number;
  app: { tvl: number; apy: number; base?: number; reward?: number; mean?: number; vol?: number; fees?: number; fee?: number; gauge: boolean; days?: number };
}
const rows: Row[] = [];
const byChain = new Map<string, FinderPool[]>();
for (const pool of evm) byChain.set(pool.chainId!, [...(byChain.get(pool.chainId!) ?? []), pool]);
const limit = async <T,>(list: T[], parallel: number, run: (entry: T) => Promise<void>) => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, list.length) }, async () => { while (next < list.length) await run(list[next++]!); }));
};
const calm = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('zu langsam')), ms))]);
await Promise.all([...byChain].map(async ([chainId, list]) => {
  await limit(list, 24, async (pool) => {
    const row: Row = {
      id: pool.id, dex: pool.dex, bot: pool.bot!, chainId, pair: pool.pair, meta: pool.poolMeta, sources: pool.sources, address: pool.address,
      app: { tvl: pool.tvlUsd, apy: pool.apy, base: pool.apyBase, reward: pool.apyReward, mean: pool.apyMean30d, vol: pool.volumeUsd1d, fees: pool.feesUsd1d, fee: pool.fee, gauge: pool.gauge !== undefined, days: pool.days },
    };
    rows.push(row);
    try {
      const target = { chainId, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address };
      const found = await calm(trader.locate(target, dexContractsOn(pool.bot!, chainId, contracts).positionManager), 60_000);
      row.address = found.pool;
      row.fee = found.fee;
      if (!isV3Style(pool.bot!)) return;
      const provider = wallet.provider(chainId);
      const [a, b] = await calm(Promise.all([trader.tokenRef(chainId, found.address0), trader.tokenRef(chainId, found.address1)]), 60_000);
      const [heldA, heldB, usdA, usdB] = await calm(Promise.all([
        new Contract(a.address, ERC20_ABI, provider).balanceOf(found.pool) as Promise<bigint>,
        new Contract(b.address, ERC20_ABI, provider).balanceOf(found.pool) as Promise<bigint>,
        trader.usd(chainId, a.address), trader.usd(chainId, b.address),
      ]), 60_000);
      const root = Number(found.sqrtPriceX96) / 2 ** 96;
      const price = root * root * 10 ** (a.decimals - b.decimals);
      const inA = Number(heldA) / 10 ** a.decimals, inB = Number(heldB) / 10 ** b.decimals;
      const worthB = usdB ?? (usdA !== undefined ? usdA / price : undefined);
      const worthA = usdA ?? (usdB !== undefined ? usdB * price : undefined);
      if (worthA !== undefined && worthB !== undefined) row.heldUsd = inA * worthA + inB * worthB;
    } catch (error) {
      row.error = (error instanceof Error ? error.message : String(error)).slice(0, 90);
    }
  });
  console.log('Chain', chainId, list.length, 'Pools nach', Math.round((Date.now() - started) / 1000), 's');
}));
// DexScreener: 30 pools a call, 300 calls a minute
const asks: { chainId: string; list: Row[] }[] = [];
for (const chainId of byChain.keys()) {
  const list = rows.filter((row) => row.chainId === chainId && row.address && DEXSCREENER_CHAINS[chainId]);
  for (let i = 0; i < list.length; i += 30) asks.push({ chainId, list: list.slice(i, i + 30) });
}
await limit(asks, 4, async ({ chainId, list }) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { status, body } = await platform.request!({ method: 'GET', url: `https://api.dexscreener.com/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${list.map((row) => row.address).join(',')}` }, 20_000).catch(() => ({ status: 0, body: '' }));
    if (status !== 200) { await new Promise((resolve) => setTimeout(resolve, 3_000 * (attempt + 1))); continue; }
    const pairs = ((JSON.parse(body) as { pairs?: { pairAddress: string; liquidity?: { usd?: number }; volume?: { h24?: number } }[] | null }).pairs ?? []);
    const known = new Map(pairs.map((pair) => [pair.pairAddress.toLowerCase(), pair]));
    for (const row of list) { const pair = known.get(row.address!.toLowerCase()); row.dsTvl = pair?.liquidity?.usd; row.dsVol = pair?.volume?.h24; }
    return;
  }
});
writeFileSync(to!, JSON.stringify(rows));
const read = rows.filter((row) => !row.error);
console.log(`gelesen ${read.length} von ${rows.length}, Bestand ${rows.filter((r) => r.heldUsd !== undefined).length}, DexScreener ${rows.filter((r) => r.dsVol !== undefined).length}, ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
