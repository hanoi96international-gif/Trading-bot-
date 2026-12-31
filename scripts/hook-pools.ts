// Writes src/hook-pool-data.ts: Uniswap V4 pools with a hook the bot can live with (it has no say in deposits and
// withdrawals, a swap costs at most MAX_HOOK_SWAP_COST_PIPS), on every chain the app has Uniswap V4 on. The lists the
// pool finder reads leave such pools out (KyberSwap) or name neither their address nor their hook (DefiLlama). The
// candidates are GeckoTerminal's pools by volume and by number of trades; key, hook and what a swap costs come from the
// chain (scripts/rwa-pools.ts). In the app DexScreener brings the live numbers (src/app/catalog-pools.ts).
// NODE_USE_ENV_PROXY=1 npx tsx scripts/hook-pools.ts <cache folder> [pages, up to 10]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type CheckedPool, checkPools } from './rwa-pools.ts';

const [cache = 'dist/hook-pools', pagesText = '10'] = process.argv.slice(2);
mkdirSync(cache, { recursive: true });
/** Smaller pools are left out: their APR is the luck of a few trades. */
const MIN_TVL_USD = 10_000;
const CHAINS: { chainId: string; network: string; dex: string; rpc: string }[] = [
  { chainId: '1', network: 'eth', dex: 'uniswap-v4-ethereum', rpc: 'https://ethereum-rpc.publicnode.com' },
  { chainId: '8453', network: 'base', dex: 'uniswap-v4-base', rpc: 'https://base-rpc.publicnode.com' },
  { chainId: '56', network: 'bsc', dex: 'uniswap-v4-bsc', rpc: 'https://bsc-rpc.publicnode.com' },
  { chainId: '42161', network: 'arbitrum', dex: 'uniswap-v4-arbitrum', rpc: 'https://arb1.arbitrum.io/rpc' },
  { chainId: '137', network: 'polygon_pos', dex: 'uniswap-v4-polygon', rpc: 'https://polygon-bor-rpc.publicnode.com' },
  { chainId: '130', network: 'unichain', dex: 'uniswap-v4-unichain', rpc: 'https://mainnet.unichain.org' },
  { chainId: '4663', network: 'robinhood', dex: 'uniswap-v4-robinhood', rpc: 'https://rpc.mainnet.chain.robinhood.com' },
  { chainId: '43114', network: 'avax', dex: 'uniswap-v4-avalanche', rpc: 'https://avalanche-c-chain-rpc.publicnode.com' },
  { chainId: '10', network: 'optimism', dex: 'uniswap-v4-optimism', rpc: 'https://mainnet.optimism.io' },
];

interface GeckoPool {
  attributes: { address: string; name: string; reserve_in_usd?: string; volume_usd?: { h24?: string } };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page of GeckoTerminal (about 30 calls a minute without a key), kept in the cache folder. */
async function page(network: string, dex: string, sort: string, n: number): Promise<GeckoPool[]> {
  const file = `${cache}/${dex}-${sort}-${n}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as GeckoPool[];
  for (let attempt = 0; attempt < 5; attempt++) {
    await wait(2_200);
    const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${network}/dexes/${dex}/pools?page=${n}&sort=${sort}`);
    if (response.status === 200) {
      const data = ((await response.json()) as { data?: GeckoPool[] }).data ?? [];
      writeFileSync(file, JSON.stringify(data));
      return data;
    }
    if (response.status === 404) return [];
    await wait(15_000);
  }
  throw new Error(`GeckoTerminal ${dex} Seite ${n}: keine Antwort`);
}

const seen = new Map<string, { chainId: string; name: string; tvl: number; volume: number }>();
for (const { chainId, network, dex } of CHAINS) {
  for (const sort of ['h24_volume_usd_desc', 'h24_tx_count_desc']) {
    for (let n = 1; n <= Number(pagesText); n++) {
      const list = await page(network, dex, sort, n);
      for (const { attributes } of list) {
        const tvl = Number(attributes.reserve_in_usd);
        if (tvl >= MIN_TVL_USD) seen.set(attributes.address.toLowerCase(), { chainId, name: attributes.name, tvl, volume: Number(attributes.volume_usd?.h24) });
      }
      if (list.length < 20) break;
    }
  }
}

const checked = (
  await Promise.all(
    CHAINS.map(({ chainId, rpc }) =>
      checkPools(
        [...seen].filter(([, pool]) => pool.chainId === chainId).map(([address, pool]) => ({ chainId, address, dexId: 'uniswap', labels: ['v4'], liquidityUsd: pool.tvl })),
        { [chainId]: rpc },
        // read anew each time: a hook can change its fee
        (_name, read) => read(),
      ),
    ),
  )
).flat();
const pools: CheckedPool[] = checked.filter((pool) => pool.hook).sort((a, b) => Number(a.chainId) - Number(b.chainId) || a.address.localeCompare(b.address));
for (const pool of pools) {
  const { name, tvl, volume } = seen.get(pool.address)!;
  console.log(pool.chainId.padEnd(6), name.slice(0, 28).padEnd(29), String(Math.round(tvl)).padStart(9), String(Math.round(volume)).padStart(10), `LP ${pool.fee / 10_000} % gesamt ${pool.hook!.totalPips / 10_000} %`.padEnd(30), `APR ${((volume * pool.fee * 365) / tvl / 10_000).toFixed(1)} %`);
}
console.log(`${seen.size} Pools ab ${MIN_TVL_USD} $, ${checked.length} für den Bot, ${pools.length} davon mit Hook`);
writeFileSync(
  new URL('../src/hook-pool-data.ts', import.meta.url),
  `// Generated by scripts/hook-pools.ts on ${new Date().toISOString().slice(0, 10)}: Uniswap V4 pools with a hook the bot can live with. Do not edit by hand.\n` +
    `import type { RwaPool } from './rwa.ts';\n\n` +
    `export const HOOK_POOLS: readonly RwaPool[] = [\n${pools.map((pool) => `  ${JSON.stringify(pool)},`).join('\n')}\n];\n`,
);
