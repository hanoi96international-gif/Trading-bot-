// Does the app have a dollar price for both tokens of its pools, and is it right? For every DEX and chain of the bot the
// largest pools of a list, priced as the bot prices a position there (its own factory; Uniswap V4: with V3) and as the
// wallet does, against DexScreener's price of the deepest pool of the token. MARKT=0 leaves the market out (pools only);
// where the app takes the market's price instead of the pools', GeckoTerminal is asked as a third opinion.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/kurse.ts <liste.json> [pools per DEX and chain, default 25] [ergebnis.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { Contract, getAddress } from 'ethers';
import { UNISWAP_FACTORY_ABI } from '../../src/abis.ts';
import { dexAdapter, factoryOf } from '../../src/dex-adapter.ts';
import { type DexId, dexContracts } from '../../src/dexes.ts';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import type { FinderPool } from '../../src/pools.ts';
import { PriceOracle, type PriceSource, knownWeth } from '../../src/prices.ts';
import { MarketPrices } from '../../src/market-price.ts';
import { WalletHome } from '../../src/app/wallet-home.ts';
import { contracts, platform, post, providerOf, settings } from './app-liste.ts';

const { pools: list } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] };
const each = Number(process.argv[3] ?? 25);
const market = process.env.MARKT === '0' ? undefined : new MarketPrices((url) => platform.request!({ method: 'GET', url }, 20_000));
const wallet = new WalletHome({ engine: () => undefined, settings, contracts, post: post as never, market: (chainId) => market?.on(chainId) });
const pure = new WalletHome({ engine: () => undefined, settings, contracts, post: post as never });
const only = process.env.NUR ? new RegExp(process.env.NUR) : undefined;
const groups = new Map<string, FinderPool[]>();
for (const pool of list) {
  if (!pool.bot || pool.chainId === 'solana' || !/^\d+$/.test(pool.chainId) || (pool.tokens?.length ?? 0) < 2) continue;
  const key = `${pool.chainId} ${pool.bot}`;
  if (only && !only.test(key)) continue;
  groups.set(key, [...(groups.get(key) ?? []), pool]);
}
async function botOracle(chainId: string, dex: DexId): Promise<PriceOracle | undefined> {
  const provider = providerOf(chainId);
  const at = dexContracts(dex, chainId);
  if (!at) return undefined;
  const sources: PriceSource[] = [];
  const own = async (id: DexId) => {
    const adapter = dexAdapter(id);
    const factory = new Contract(await factoryOf(adapter, dexContracts(id, chainId)!.positionManager, provider), id === 'uniswap-v3' ? UNISWAP_FACTORY_ABI : adapter.factoryAbi, provider);
    sources.push({ factory, keys: (f) => adapter.keys(f), dex: adapter });
  };
  if (dex === 'uniswap-v4') {
    sources.push({ v4: { stateView: at.stateView!, weth: knownWeth(chainId) } });
    if (dexContracts('uniswap-v3', chainId)) await own('uniswap-v3').catch(() => undefined);
  } else await own(dex);
  return new PriceOracle(provider, undefined, BigInt(chainId), undefined, sources, market?.on(chainId));
}
const weth = (chainId: string, token: string) => (/^0x0{40}$/i.test(token) ? knownWeth(chainId)! : getAddress(token));
interface Row { group: string; pool: string; tvl: number; token: string; bot?: number; wallet?: number; market?: number; pools?: number }
const rows: Row[] = [];
const byChain = new Map<string, [string, FinderPool[]][]>();
for (const entry of groups) byChain.set(entry[0].split(' ')[0]!, [...(byChain.get(entry[0].split(' ')[0]!) ?? []), entry]);
await Promise.all([...byChain].map(async ([chainId, own]) => {
  const mine: Row[] = [];
  const [home, bare] = await Promise.all([wallet.oracle(chainId).catch(() => undefined), pure.oracle(chainId).catch(() => undefined)]);
  for (const [group, pools] of own) {
    const oracle = await botOracle(chainId, group.split(' ')[1] as DexId).catch((error: Error) => void console.log(group, 'kein Orakel:', error.message.slice(0, 80)));
    if (!oracle) continue;
    const top = pools.sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, each);
    for (let start = 0; start < top.length; start += 5) {
      for (const pool of top.slice(start, start + 5)) {
        if (!pool.address) continue;
        const [token0, token1] = [pool.tokens![0]!, pool.tokens![1]!].map((token) => weth(chainId, token)).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)) as [string, string];
        // a V4 pool with the native coin has it first, whatever the address of the wrapped one
        const native = pool.tokens!.some((token) => /^0x0{40}$/i.test(token)) ? knownWeth(chainId)! : undefined;
        const [first, second] = native && token1 === native ? [token1, token0] : [token0, token1];
        const at = dexContracts(group.split(' ')[1] as DexId, chainId)!;
        for (const one of [oracle, home, bare]) {
          if (pool.address.length === 42) one?.learnPool({ address: pool.address, token0, token1, dex: dexAdapter(group.split(' ')[1] as DexId) });
          else if (at.stateView) one?.learnPool({ v4: pool.address, stateView: at.stateView, token0: first, token1: second });
        }
      }
      await Promise.all(top.slice(start, start + 5).flatMap((pool) => pool.tokens!.slice(0, 2).map(async (raw) => {
        const token = weth(chainId, raw);
        const [bot, purse, pools] = await Promise.all([oracle, home, bare].map((one) => one?.usd(token).catch((error: Error) => { if (process.env.FEHLER) console.log(group, token, error.message.slice(0, 120)); return NaN; })));
        mine.push({ group, pool: pool.pair, tvl: pool.tvlUsd, token, bot, wallet: purse, pools });
      })));
    }
  }
  const name = DEXSCREENER_CHAINS[chainId];
  if (name) {
    const tokens = [...new Set(mine.map((row) => row.token.toLowerCase()))];
    for (let start = 0; start < tokens.length; start += 30) {
      const { status, body } = await platform.request!({ method: 'GET', url: `https://api.dexscreener.com/tokens/v1/${name}/${tokens.slice(start, start + 30).join(',')}` }, 20_000);
      if (status !== 200) { console.log(chainId, 'DexScreener', status); continue; }
      const best = new Map<string, { usd: number; depth: number }>();
      for (const pair of JSON.parse(body) as { baseToken: { address: string }; priceUsd?: string; liquidity?: { usd?: number } }[]) {
        const token = pair.baseToken.address.toLowerCase();
        const depth = pair.liquidity?.usd ?? 0;
        if (pair.priceUsd && depth > (best.get(token)?.depth ?? 0)) best.set(token, { usd: Number(pair.priceUsd), depth });
      }
      for (const row of mine) row.market ??= best.get(row.token.toLowerCase())?.usd;
    }
  }
  rows.push(...mine);
}));
const unknown = (value?: number) => value === undefined || !Number.isFinite(value);
for (const way of ['bot', 'wallet'] as const) {
  const none = rows.filter((row) => unknown(row[way]));
  const pools = new Set(none.map((row) => `${row.group} ${row.pool} ${row.tvl}`));
  const both = rows.filter((row) => !unknown(row[way]) && row.market);
  const off = both.filter((row) => Math.abs(Math.log(row[way]! / row.market!)) > Math.log(1.05));
  console.log(`\n== ${way}: ${new Set(rows.map((row) => `${row.group} ${row.pool} ${row.tvl}`)).size} Pools, ohne Dollarkurs ${pools.size}, Kurs über 5 % neben DexScreener ${off.length} von ${both.length}`);
  const count = new Map<string, string[]>();
  for (const row of none) count.set(row.group, [...(count.get(row.group) ?? []), `${row.pool} (${Math.round(row.tvl / 1000)}k)`]);
  for (const [group, names] of [...count].sort()) console.log('  ohne', group.padEnd(22), names.length, [...new Set(names)].slice(0, 6).join(', '));
  for (const row of off.sort((a, b) => b.tvl - a.tvl).slice(0, 30)) console.log('  daneben', row.group.padEnd(22), row.pool.padEnd(20), Math.round(row.tvl), 'x', (row[way]! / row.market!).toPrecision(3), row.token);
}
// where the market overrules the pools: a third opinion
const NETWORKS: Record<string, string> = { '1': 'eth', '10': 'optimism', '56': 'bsc', '130': 'unichain', '137': 'polygon_pos', '999': 'hyperevm', '4663': 'robinhood', '5000': 'mantle', '8453': 'base', '42161': 'arbitrum', '43114': 'avax', '57073': 'ink' };
const overruled = [...new Map(rows.filter((row) => !unknown(row.wallet) && !unknown(row.pools) && Math.abs(Math.log(row.wallet! / row.pools!)) > Math.log(1.04)).map((row) => [`${row.group.split(' ')[0]} ${row.token}`, row])).values()];
console.log(`\n== Der Markt statt der Pools bei ${overruled.length} Token`);
for (const chainId of new Set(overruled.map((row) => row.group.split(' ')[0]!))) {
  const mine = overruled.filter((row) => row.group.startsWith(`${chainId} `)).slice(0, 30);
  const { status, body } = await platform.request!({ method: 'GET', url: `https://api.geckoterminal.com/api/v2/simple/networks/${NETWORKS[chainId]}/token_price/${mine.map((row) => row.token.toLowerCase()).join(',')}` }, 20_000);
  const prices = status === 200 ? ((JSON.parse(body) as any).data.attributes.token_prices as Record<string, string | null>) : {};
  for (const row of mine) console.log('  ', chainId.padEnd(6), row.pool.padEnd(20), 'Pools', row.pools!.toPrecision(5), 'App', row.wallet!.toPrecision(5), 'GeckoTerminal', prices[row.token.toLowerCase()] ? Number(prices[row.token.toLowerCase()]).toPrecision(5) : `– (${status})`);
}
if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify(rows));
process.exit(0);
