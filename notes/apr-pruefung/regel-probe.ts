// Runs the finder's check of a pool (src/pool-check.ts) over what vergleich-evm.ts and meteora-bestand.ts measured:
// which pools it calls emptied and which numbers it puts right. No network.
//   npx tsx notes/apr-pruefung/regel-probe.ts <evm.json> <verdacht.json with DexScreener's pairs> <meteora.json>
import { readFileSync } from 'node:fs';
import { checkedPool } from '../../src/pool-check.ts';
import type { FinderPool } from '../../src/pools.ts';

const [evmFile, suspectFile, meteoraFile] = process.argv.slice(2);
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as any[];
const recentOf = (ds: any): number | undefined => (ds?.volume?.h24 > 0 ? ((ds.volume.h6 ?? 0) * 4) / ds.volume.h24 : ds ? 0 : undefined);
const suspects = new Map(json(suspectFile!).map((row) => [row.id, row.ds]));
const rows: { pool: FinderPool; now: FinderPool; held?: number; recent?: number; name: string }[] = [];
for (const row of json(evmFile!)) {
  if (!row.app || row.app.gauge) continue;
  const pool = { id: row.id, bot: row.bot, chainId: row.chainId, tvlUsd: row.app.tvl, apy: row.app.apy, apyBase: row.app.base, apyReward: row.app.reward, volumeUsd1d: row.app.vol, feesUsd1d: row.app.fees, fee: row.app.fee, sources: row.sources } as FinderPool;
  const recent = recentOf(suspects.get(row.id));
  const live = row.dsVol !== undefined ? { volumeUsd1d: row.dsVol, tvlUsd: row.dsTvl, recent } : undefined;
  rows.push({ pool, now: checkedPool(pool, { heldUsd: row.heldUsd, fee: row.fee, live }), held: row.heldUsd, recent, name: `${row.dex} ${row.chainId} ${row.pair}` });
}
const evm = rows.length;
for (const row of json(meteoraFile!)) {
  const pool = { id: row.address, solana: 'meteora', tvlUsd: row.llama, apy: row.apr, apyBase: row.apr, volumeUsd1d: row.vol, sources: ['defillama'] } as FinderPool;
  const live = row.ds ? { volumeUsd1d: row.ds.volume?.h24 ?? 0, tvlUsd: row.ds.liquidity?.usd, recent: recentOf(row.ds) } : undefined;
  rows.push({ pool, now: checkedPool(pool, { heldUsd: row.now, live }), held: row.now, recent: live?.recent, name: `Meteora ${row.s}` });
}
const changed = rows.filter((row) => row.now.check);
const emptied = changed.filter((row) => row.now.check!.emptied);
console.log(`${rows.length} Pools (${evm} EVM, ${rows.length - evm} Meteora), berichtigt ${changed.length}, davon fast leer ${emptied.length}`);
const n = (value: number | undefined) => (value === undefined ? '–' : Math.round(value).toLocaleString('de-DE'));
const show = (list: typeof rows, title: string) => {
  console.log(`\n${title}: ${list.length}`);
  for (const { pool, now, recent, name } of list.slice(0, 28)) {
    console.log(`  ${name.slice(0, 46).padEnd(46)} TVL ${n(pool.tvlUsd)} → ${n(now.tvlUsd)} | Vol ${n(pool.volumeUsd1d)} → ${n(now.volumeUsd1d)} | 6h ${recent?.toFixed(2) ?? '–'} | APR ${n(pool.apy)} → ${n(now.apy)}`);
  }
};
const byApr = (list: typeof rows) => [...list].sort((a, b) => Math.max(b.pool.apy, b.now.apy) - Math.max(a.pool.apy, a.now.apy));
show(byApr(emptied.filter((row) => row.pool.solana)), 'Fast leer, Meteora');
show(byApr(emptied.filter((row) => !row.pool.solana)), 'Fast leer, EVM');
show(byApr(changed.filter((row) => !row.now.check!.emptied && row.now.apy > row.pool.apy)), 'Höhere APR');
show(byApr(changed.filter((row) => !row.now.check!.emptied && row.now.apy <= row.pool.apy)), 'Niedrigere APR');
