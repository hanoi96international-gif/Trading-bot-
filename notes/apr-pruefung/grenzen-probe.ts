// What of the pools' growth of the last day lies near the price (src/pool-books.ts: between the ticks in use next
// beyond ±10 %), for the finder's pools on the chains whose nodes keep the state of a day ago. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/grenzen-probe.ts <liste.json from app-liste.ts or buch.json>
import { readFileSync } from 'node:fs';
import { bookStyle, PoolBooks } from '../../src/pool-books.ts';
import { dexContracts } from '../../src/dexes.ts';
import { pastNodes } from '../../src/app/wallet-home.ts';
import { post, providerOf, settings } from './app-liste.ts';

const { entries } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { entries: any[] };
const usable = entries.filter(({ pool, address, depth }) => address && depth?.tickSpacing && pool.bot && pool.bot !== 'fables');
const chains = [...new Set(usable.map(({ pool }) => pool.chainId as string))].filter((id) => !['solana'].includes(id));
const name = (pool: any) => pool.pair;
const plain = new PoolBooks({ node: pastNodes(settings, post as never) });
await Promise.all(
  chains.map(async (chainId) => {
    const own = usable.filter(({ pool }) => pool.chainId === chainId);
    const lines: string[] = [];
    let [known, near] = [0, 0];
    const started = Date.now();
    for (let i = 0; i < own.length; i += 40) {
      const some = own.slice(i, i + 40);
      const books = some.map(({ pool, address, depth }) => ({ address, style: bookStyle(pool.bot), stateView: dexContracts('uniswap-v4', chainId)?.stateView, tickSpacing: depth.tickSpacing }));
      const [whole, inside] = [await plain.growth(chainId, providerOf(chainId), books.map(({ tickSpacing: _, ...rest }) => rest)), await plain.growth(chainId, providerOf(chainId), books)];
      some.forEach(({ pool, depth }, k) => {
        if (!whole[k]) return;
        known++;
        if (!inside[k]?.near) return void lines.push(`   ohne Grenzen (${JSON.stringify(inside[k]) ?? '-'}): ${pool.dex} ${name(pool)} ${pool.fee ?? ''} (Abstand ${depth.tickSpacing})`);
        near++;
        const usd = (growth: any) => (growth.growth0 / 10 ** depth.decimals0) * (depth.usd0 ?? 0) + (growth.growth1 / 10 ** depth.decimals1) * (depth.usd1 ?? 0);
        const share = usd(inside[k]) / usd(whole[k]);
        if (share < 0.95) lines.push(`   ${pool.dex} ${name(pool)} ${pool.fee ?? ''}: ${share.toFixed(3)} nah am Preis, TVL ${Math.round(pool.tvlUsd)} $`);
      });
    }
    if (known) console.log([`Chain ${chainId}: ${own.length} Pools, Bücher ${known}, mit Grenzen ${near}, ${((Date.now() - started) / 1000).toFixed(1)} s`, ...lines].join('\n'));
  }),
);
process.exit(0);
