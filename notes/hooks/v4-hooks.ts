// How many Uniswap V4 pools have a hook, what the hooks may do and what such pools pay. Reads GeckoTerminal's V4 pools
// of every chain (by volume and by liquidity), the pool's key from the chain's PositionManager and the fee the hook
// names for its positions. NODE_USE_ENV_PROXY=1 npx tsx notes/hooks/v4-hooks.ts <cache folder> [pages]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { JsonRpcProvider, ZeroAddress } from 'ethers';
import { chainInfo } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';
import { UniswapV4, hookLeavesLiquidityAlone, hookProblem, hookTakesFromSwaps } from '../../src/uniswap-v4.ts';

const [cache = 'dist/v4-hooks', pages = '5'] = process.argv.slice(2);
mkdirSync(cache, { recursive: true });
const NETWORKS: [string, string, string, string][] = [
  ['1', 'eth', 'uniswap-v4-ethereum', 'https://ethereum-rpc.publicnode.com'],
  ['8453', 'base', 'uniswap-v4-base', 'https://base-rpc.publicnode.com'],
  ['56', 'bsc', 'uniswap-v4-bsc', 'https://bsc-rpc.publicnode.com'],
  ['42161', 'arbitrum', 'uniswap-v4-arbitrum', 'https://arb1.arbitrum.io/rpc'],
  ['137', 'polygon_pos', 'uniswap-v4-polygon', 'https://polygon-bor-rpc.publicnode.com'],
  ['130', 'unichain', 'uniswap-v4-unichain', 'https://mainnet.unichain.org'],
  ['4663', 'robinhood', 'uniswap-v4-robinhood', 'https://rpc.mainnet.chain.robinhood.com'],
  ['43114', 'avax', 'uniswap-v4-avalanche', 'https://avalanche-c-chain-rpc.publicnode.com'],
  ['10', 'optimism', 'uniswap-v4-optimism', 'https://mainnet.optimism.io'],
];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function page(network: string, dex: string, sort: string, n: number): Promise<any[]> {
  const file = `${cache}/${dex}-${sort}-${n}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 5; attempt++) {
    await wait(2_300);
    const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${network}/dexes/${dex}/pools?page=${n}&sort=${sort}`);
    if (response.status === 404) return console.log(dex, 'gibt es dort nicht'), [];
    if (response.status !== 200) { await wait(15_000); continue; }
    const data = ((await response.json()) as any).data ?? [];
    writeFileSync(file, JSON.stringify(data));
    return data;
  }
  console.log(dex, sort, n, 'keine Antwort');
  return [];
}
const rows: any[] = [];
let queue: Promise<void> = Promise.resolve();
await Promise.all(NETWORKS.map(async ([chainId, network, dex, rpc], i) => {
  const contracts = dexContracts('uniswap-v4', chainId);
  if (!contracts) return;
  const provider = new JsonRpcProvider(rpc, Number(chainId), { staticNetwork: true, batchMaxCount: 1 });
  const v4 = new UniswapV4(contracts as any, provider);
  const pools = new Map<string, any>();
  queue = queue.then(async () => { for (const sort of ['h24_volume_usd_desc', 'h24_tx_count_desc']) for (let n = 1; n <= Number(pages); n++) { const list = await page(network, dex, sort, n); for (const p of list) pools.set(p.attributes.address.toLowerCase(), p); if (list.length < 20) break; } });
  await queue;
  const list = [...pools.values()];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let p = list.pop(); p; p = list.pop()) {
      const id = p.attributes.address.toLowerCase();
      const row: any = { chainId, id, name: p.attributes.name, tvl: Number(p.attributes.reserve_in_usd), vol: Number(p.attributes.volume_usd?.h24), created: p.attributes.pool_created_at?.slice(0, 10) };
      rows.push(row);
      for (let attempt = 0; attempt < 4 && !row.key && !row.unknown; attempt++) {
        try { row.key = await v4.poolKey(id); } catch (e) { if (/kennt|nicht|unbekannt/i.test(String(e)) && !/timeout|limit/i.test(String(e))) row.unknown = true; else await wait(800); }
      }
      if (row.key && row.key.hooks !== ZeroAddress) try { row.lpFee = await v4.lpFee(row.key); } catch { /* left out */ }
      else if (row.key) row.lpFee = row.key.fee;
    }
  }));
  console.error(chainInfo(chainId)?.name, pools.size, i);
}));
writeFileSync(`${cache}/ergebnis.json`, JSON.stringify(rows));
const kind = (r: any) => !r.key ? 'Schlüssel unbekannt' : r.key.hooks === ZeroAddress ? 'ohne Hook' : hookProblem(r.key.hooks) ? 'Hook: Beträge + Ein-/Auszahlung' : hookLeavesLiquidityAlone(r.key.hooks) ? (hookTakesFromSwaps(r.key.hooks) ? 'Hook: nimmt nur bei Tauschen' : 'Hook: nur Tausche, nimmt nichts') : 'Hook: darf Ein-/Auszahlung ablehnen';
const groups = new Map<string, any[]>();
for (const r of rows) groups.set(kind(r), [...(groups.get(kind(r)) ?? []), r]);
for (const [name, list] of groups) console.log(name, list.length, 'davon ab 10.000 $:', list.filter((r) => r.tvl >= 10_000).length, 'ab 100.000 $:', list.filter((r) => r.tvl >= 100_000).length);
for (const [name, list] of groups) {
  if (!name.startsWith('Hook: n') ) continue;
  console.log(`\n${name}`);
  for (const r of list.filter((r) => r.tvl >= 10_000).map((r) => ({ ...r, apr: (r.vol * (r.lpFee ?? 0)) / 1e6 / r.tvl * 36500 })).sort((a, b) => b.tvl - a.tvl).slice(0, 60))
    console.log(chainInfo(r.chainId)?.name.padEnd(12), r.name.slice(0, 26).padEnd(27), String(Math.round(r.tvl)).padStart(10), String(Math.round(r.vol)).padStart(11), `LP ${r.lpFee / 1e4} %`.padEnd(12), `APR ${r.apr.toFixed(1)} %`.padEnd(14), r.created, r.key.hooks, r.id);
}
