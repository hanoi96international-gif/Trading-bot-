// What Orca's and Raydium's pools were really traded for: a pool puts the protocol's part of every swap fee aside, a fixed
// share of it, until the DEX collects it (about every hour). Read every half minute for an hour, that says what was
// traded, and with the growth of the fees per liquidity how much liquidity shared them. Against it stand the hour of
// DexScreener and GeckoTerminal and the liquidity of now. Raydium's own volume counters (swap_in_amount) stand still.
// Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/solana-umsatz.ts <buch.json> [minutes, 60; 15 and 30 have GeckoTerminal's own window too]
import { readFileSync } from 'node:fs';
import { parseRaydiumPool } from '../../src/solana/raydium-clmm.ts';
import { SolanaRpc } from '../../src/solana/rpc.ts';
import { parseOrcaPool } from '../../src/solana/whirlpool.ts';
import { post } from './app-liste.ts';

const rpc = new SolanaRpc(post as never, ['https://solana-rpc.publicnode.com']);
interface Pool {
  dex: 'orca' | 'raydium';
  name: string;
  address: string;
  usd: [number, number];
}
interface Reading extends Pool {
  at: number;
  liquidity: string;
  growth: [string, string];
  protocol: [string, string];
  config: string;
}
const uint = (data: Uint8Array, at: number, bytes: number): bigint => {
  let value = 0n;
  for (let i = bytes - 1; i >= 0; i--) value = (value << 8n) | BigInt(data[at + i]!);
  return value;
};
async function read(pools: Pool[]): Promise<Reading[]> {
  const accounts = await rpc.accounts(pools.map(({ address }) => address));
  return pools.map((pool, i) => {
    const { data } = accounts[i]!;
    const parsed = pool.dex === 'orca' ? parseOrcaPool(pool.address, data) : parseRaydiumPool('raydium', pool.address, data);
    const at = pool.dex === 'orca' ? 85 : 309;
    return {
      ...pool,
      at: Date.now(),
      liquidity: String(parsed.liquidity),
      growth: [String(parsed.feeGrowthGlobalA), String(parsed.feeGrowthGlobalB)],
      protocol: [String(uint(data, at, 8)), String(uint(data, at + 8, 8))],
      // the fee and the protocol's share of it: Orca's in the pool, Raydium's in its config
      config: pool.dex === 'orca' ? `${uint(data, 45, 2)}/${uint(data, 47, 2)}` : (parsed as { config: string }).config,
    };
  });
}

const [file, minutes = '60'] = process.argv.slice(2);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: any[] };
const pools = entries
  .filter(({ pool }) => pool.solana === 'raydium' || pool.solana === 'orca')
  .map(({ pool, address, depth }): Pool => ({
    dex: pool.solana,
    name: pool.pair,
    address,
    usd: [(depth.usd0 ?? 0) / 10 ** depth.decimals0, (depth.usd1 ?? 0) / 10 ** depth.decimals1],
  }));
const first = await read(pools);
const configs = [...new Set(first.filter(({ dex }) => dex === 'raydium').map(({ config }) => config))];
const accounts = await rpc.accounts(configs);
// AmmConfig: bump, index u16, owner, protocol_fee_rate u32, trade_fee_rate u32, tick_spacing u16, fund_fee_rate u32
const rates = new Map(
  configs.map((config, i) => {
    const { data } = accounts[i]!;
    return [config, { protocol: Number(uint(data, 43, 4)) / 1e6, fee: Number(uint(data, 47, 4)) / 1e6, fund: Number(uint(data, 53, 4)) / 1e6 }];
  }),
);
const near = ({ 15: 'm15', 30: 'm30' } as Record<string, string>)[minutes];
/** The fees by the protocol's part, the same by growth times liquidity, the growth alone; dollars. */
const sums = pools.map(() => ({ byProtocol: 0, byGrowth: 0, perUnit: 0, gaps: 0 }));
const rateOf = (one: Reading) => {
  const [fee, protocol] = one.config.split('/').map(Number);
  return one.dex === 'orca' ? { fee: fee! / 1e6, protocol: protocol! / 1e4, fund: 0 } : rates.get(one.config)!;
};
let last = first;
let refused = 0;
while (Date.now() - first[0]!.at < Number(minutes) * 60_000) {
  await pause(30_000);
  let now: Reading[];
  try {
    now = await read(pools);
  } catch {
    refused++;
    continue;
  }
  now.forEach((b, i) => {
    const a = last[i]!;
    const grown = (x: string, y: string) => Number(BigInt.asIntN(128, BigInt(y) - BigInt(x)));
    const rate = rateOf(b);
    const share = 1 - rate.protocol - rate.fund;
    const perUnit = (grown(a.growth[0], b.growth[0]) * b.usd[0] + grown(a.growth[1], b.growth[1]) * b.usd[1]) / 2 ** 64;
    const byGrowth = (perUnit * (Number(a.liquidity) + Number(b.liquidity))) / 2 / share;
    const put = [grown(a.protocol[0], b.protocol[0]), grown(a.protocol[1], b.protocol[1])];
    const collected = put[0]! < 0 || put[1]! < 0;
    const sum = sums[i]!;
    sum.perUnit += perUnit;
    sum.byGrowth += byGrowth;
    sum.byProtocol += collected ? byGrowth : (put[0]! * b.usd[0] + put[1]! * b.usd[1]) / rate.protocol;
    if (collected) sum.gaps++;
  });
  last = now;
}
const get = async (url: string) => (await fetch(url)).json() as Promise<any>;
const ids = pools.map(({ address }) => address).join(',');
const days: any[] = (await get(`https://api.dexscreener.com/latest/dex/pairs/solana/${ids}`)).pairs ?? [];
const gecko = new Map<string, Record<string, string>>();
for (let left = 6; left && !gecko.size; left--) {
  for (const pool of (await get(`https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/${ids}`)).data ?? []) gecko.set(pool.attributes.address, pool.attributes.volume_usd);
  if (!gecko.size) await pause(12_000);
}
console.log(`${((last[0]!.at - first[0]!.at) / 60_000).toFixed(1)} min, ${refused} Abfragen abgelehnt; Umsatz der Quellen geteilt durch den an der Chain`);
last.forEach((b, i) => {
  const { byProtocol, byGrowth, perUnit, gaps } = sums[i]!;
  const rate = rateOf(b);
  const share = 1 - rate.protocol - rate.fund;
  const hours = (b.at - first[i]!.at) / 3_600_000;
  const volume = byProtocol / rate.fee / hours;
  if (!(volume > 1)) return;
  const day = days.find((pair) => pair.pairAddress === b.address)?.volume ?? {};
  const other = gecko.get(b.address) ?? {};
  const part = (value: unknown) => (Number.isFinite(Number(value)) ? (Number(value) / volume).toFixed(2) : '–');
  console.log(
    `${b.dex.padEnd(8)}${b.name.padEnd(14)} ${(rate.fee * 100).toFixed(3)} %, Positionen ${(share * 100).toFixed(0)} %: Umsatz ${volume.toFixed(0)} $/h (über das Wachstum ${(byGrowth / byProtocol).toFixed(2)}, ${gaps}× abgeholt); ` +
      `DexScreener h1 ${part(day.h1)}, h6 ${part(day.h6 / 6)}, h24 ${part(day.h24 / 24)}; GeckoTerminal ${near ? `${near} ${part((Number(other[near]) * 60) / Number(near.slice(1)))}, ` : ''}h1 ${part(other.h1)}, h6 ${part(Number(other.h6) / 6)}, h24 ${part(Number(other.h24) / 24)}; ` +
      `Liquidität, die sich die Gebühren teilte / jetzt ${((byProtocol * share) / perUnit / Number(b.liquidity)).toFixed(2)}`,
  );
});
process.exit(0);
