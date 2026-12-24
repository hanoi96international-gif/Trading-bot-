// The books of pools on Base over the last 200 days, read from old blocks: fee growth, reward growth of the gauge,
// liquidity and price once a day. What one unit of liquidity at the price earned, without guessing. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/bot-ideen/pool-buecher.ts llama.json buecher.json
import { readFileSync, writeFileSync } from 'node:fs';
import { Interface, getAddress } from 'ethers';

const COINS: Record<string, string> = { WETH: 'ETH', CBBTC: 'BTC', AERO: 'AERO', VIRTUAL: 'VIRTUAL', AAVE: 'AAVE', MORPHO: 'MORPHO', VVV: 'VVV', ZEN: 'ZEN', BRETT: 'BRETT', CBXRP: 'XRP', SOL: 'SOL', CRV: 'CRV', PAXG: 'PAXG', LINK: 'LINK', USDC: 'USD', USDT: 'USD', CBETH: 'ETH', WSTETH: 'ETH', ZRO: 'ZRO', CBDOGE: 'DOGE', UNI: 'UNI', PENDLE: 'PENDLE' };
const FACTORY: Record<string, string[]> = {
  'uniswap-v3': ['0x33128a8fC17869897dcE68Ed026d694621f6FDfD'],
  'pancakeswap-amm-v3': ['0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865'],
  'aerodrome-slipstream': ['0x5e7bb104d84c7cb9b682aac2f3d509f5f406809a', '0x9cb220581b91b0c83223012fe69688b92ad07a76'],
};
const abi = new Interface([
  'function getPool(address,address,uint24) view returns (address)',
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
  'function rewardGrowthGlobalX128() view returns (uint256)',
  'function liquidity() view returns (uint128)',
  'function stakedLiquidity() view returns (uint128)',
  'function decimals() view returns (uint8)',
]);
const slGetPool = new Interface(['function getPool(address,address,int24) view returns (address)']);
const multi = new Interface(['function tryAggregate(bool,(address target,bytes data)[]) view returns ((bool ok,bytes data)[])']);
const MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
async function call(block: number | 'latest', calls: [string, string][]): Promise<(string | undefined)[]> {
  const data = multi.encodeFunctionData('tryAggregate', [false, calls]);
  for (let k = 0; ; k++) {
    try {
      const r = (await (await fetch('https://mainnet.base.org', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: MC, data }, block === 'latest' ? block : `0x${block.toString(16)}`] }), signal: AbortSignal.timeout(25_000) })).json()) as { result?: string; error?: unknown };
      if (!r.result) throw new Error(JSON.stringify(r.error).slice(0, 120));
      return [...multi.decodeFunctionResult('tryAggregate', r.result)[0]].map((x: { ok: boolean; data: string }) => (x.ok && x.data.length >= 66 ? x.data : undefined));
    } catch (error) {
      if (k > 6) throw error;
      await new Promise((done) => setTimeout(done, 700 * (k + 1)));
    }
  }
}
const word = (data: string | undefined) => (data ? BigInt(data.slice(0, 66)) : undefined);
const [file, out] = process.argv.slice(2);
const all = JSON.parse(readFileSync(file!, 'utf8')).data as any[];
const wanted = all.filter((p) => p.chain === 'Base' && FACTORY[p.project] && p.tvlUsd > 4e4 && p.underlyingTokens?.length === 2 && p.symbol.split('-').every((s: string) => COINS[s.toUpperCase()]));
const asks: { p: any; a: string; b: string; to: string; data: string }[] = [];
for (const p of wanted) {
  const [a, b] = p.underlyingTokens.map((x: string) => getAddress(x)).sort((x: string, y: string) => (BigInt(x) < BigInt(y) ? -1 : 1));
  const cl = /CL(\d+)/.exec(p.poolMeta ?? '');
  const step = cl ? Number(cl[1]) : Math.round(parseFloat(p.poolMeta) * 1e4);
  for (const to of FACTORY[p.project]!) asks.push({ p, a, b, to, data: (cl ? slGetPool : abi).encodeFunctionData('getPool', [a, b, step]) });
}
const found = await call('latest', asks.map((x) => [x.to, x.data]));
const pools = asks.flatMap((x, i) => (word(found[i]) ? [{ ...x, pool: getAddress(`0x${found[i]!.slice(26, 66)}`) }] : []));
const tokens = [...new Set(pools.flatMap((x) => [x.a, x.b]))];
const decimals = new Map((await call('latest', tokens.map((t) => [t, abi.encodeFunctionData('decimals')]))).map((d, i) => [tokens[i]!, Number(word(d))]));
// symbol of an address: from pools of two different coins it follows by elimination; the well-known ones are fixed
const known: Record<string, string> = { '0x4200000000000000000000000000000000000006': 'WETH', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913': 'USDC' };
for (let round = 0; round < 6; round++) for (const x of pools) {
  const s = x.p.symbol.toUpperCase().split('-') as string[];
  for (const [t, u] of [[x.a, x.b], [x.b, x.a]] as const) if (known[u] && !known[t]) { const other = s.filter((y) => y !== known[u]); if (other.length === 1) known[t] = other[0]!; }
}
async function ask(method: string, params: unknown[]): Promise<any> {
  for (let k = 0; ; k++) {
    try {
      const r = (await (await fetch('https://mainnet.base.org', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) })).json()) as { result?: any };
      if (r.result) return r.result;
      throw new Error('leer');
    } catch (error) {
      if (k > 6) throw error;
      await new Promise((done) => setTimeout(done, 600 * (k + 1)));
    }
  }
}
const latest = Number(await ask('eth_blockNumber', []));
/** Base: a block every 2 s until 5 November 2026, every 0.2 s since (measured); the exact time comes with each answer. */
const CHANGE = { block: 53_556_127, time: 1_793_901_601 };
const blockAt = (time: number) => Math.round(time >= CHANGE.time ? CHANGE.block + (time - CHANGE.time) / 0.2 : CHANGE.block - (CHANGE.time - time) / 2);
const top = Number((await ask('eth_getBlockByNumber', [`0x${(latest - 300).toString(16)}`, false])).timestamp);
const now = top * 1000;
const started = Date.now();
const calls = pools.flatMap((x) => ['feeGrowthGlobal0X128', 'feeGrowthGlobal1X128', 'rewardGrowthGlobalX128', 'liquidity', 'stakedLiquidity'].map((f) => [x.pool, abi.encodeFunctionData(f)] as [string, string]));
const days = Array.from({ length: 204 }, (_, i) => i);
const rows = new Map<number, string[]>();
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < days.length) {
    const d = days[next++]!;
    rows.set(d, (await call(blockAt(top - d * 86_400), [...calls, [MC, '0x0f28c97d']])).map((x) => (word(x) ?? -1n).toString()));
  }
}));
writeFileSync(out!, JSON.stringify({ now, times: days.map((d) => Number(rows.get(d)!.at(-1))), pools: pools.map((x, i) => ({ id: `${x.p.project.slice(0, 7)} ${x.p.symbol} ${x.p.poolMeta}`, pool: x.pool, tvl: x.p.tvlUsd, llama: x.p.pool, coins: [COINS[known[x.a] ?? ''], COINS[known[x.b] ?? '']], dec: [decimals.get(x.a), decimals.get(x.b)], days: days.map((d) => rows.get(d)!.slice(i * 5, i * 5 + 5)) })) }));
console.log('Pools', pools.length, 'Tage', rows.size, 'nach', Math.round((Date.now() - started) / 1000), 's;', pools.filter((x) => !known[x.a] || !known[x.b]).length, 'ohne Namen');
