// What was really traded in a chain's pools in the last 24 hours, from every single Swap event, against the volume
// DexScreener and GeckoTerminal name. For V3-style pools and Uniswap V4 on a chain whose node gives the logs of a day.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/umsatz-kette.ts <paare.json> <chain id> [smallest TVL, 5000] [blocks a call]
import { readFileSync } from 'node:fs';
import { id as topicOf, AbiCoder } from 'ethers';
import { dexContracts } from '../../src/dexes.ts';
import { rpcUrlOf } from '../../src/app/settings.ts';
import { GECKO_API } from '../../src/gecko-networks.ts';
import { post, settings } from '../apr-pruefung/app-liste.ts';
import type { Pair } from './dexscreener-alle.ts';

const [pairFile, chainId = '57073', least = '5000', spanText = '10000'] = process.argv.slice(2);
const GECKO: Record<string, string> = { '57073': 'ink', '8453': 'base', '4663': 'robinhood', '56': 'bsc', '1': 'eth' };
const { pairs } = JSON.parse(readFileSync(pairFile!, 'utf8')) as { pairs: (Pair & { priceUsd?: number })[] };
let own = pairs.filter((pair) => pair.chainId === chainId && pair.tvl >= Number(least) && pair.dexId === 'uniswap' && pair.labels[0] !== 'v2').sort((a, b) => b.tvl - a.tvl).slice(0, 60);
// RPC=<url>: another node than the app's (Base: its own refuses the logs of a day at once), AT_ONCE: calls in parallel
const url = process.env.RPC ?? rpcUrlOf(settings, chainId);
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let round = 0; ; round++) {
    const answer = await post(url, JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), 40_000).catch((error: Error) => ({ status: 0, body: error.message }));
    const json = answer.status === 200 ? (JSON.parse(answer.body) as { result?: T; error?: { message: string } }) : { error: { message: `HTTP ${answer.status} ${answer.body.slice(0, 120)}` } };
    if (json.result !== undefined && json.result !== null) return json.result;
    if (round >= 6 || answer.status === 400) throw new Error(json.error?.message);
    await new Promise((r) => setTimeout(r, 700 * 1.8 ** round));
  }
}
const hex = (n: number) => `0x${n.toString(16)}`;
const block = async (tag: string) => { const b = await rpc<{ number: string; timestamp: string }>('eth_getBlockByNumber', [tag, false]); return { n: Number(b.number), at: Number(b.timestamp) }; };
const head = await block('latest');
let from = await block(hex(head.n - 20_000));
for (let i = 0; i < 5 && Math.abs(from.at - (head.at - 86_400)) > 30; i++) from = await block(hex(Math.round(head.n - 86_400 / ((head.at - from.at) / (head.n - from.n)))));
const V3 = topicOf('Swap(address,address,int256,int256,uint160,uint128,int24)');
const V4 = topicOf('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
const manager = dexContracts('uniswap-v4', chainId)!.poolManager!;
// (some nodes allow 10 addresses a call)
const v3 = own.filter((pair) => pair.address.length === 42).slice(0, Number(process.env.V3_POOLS ?? 60));
const v4 = own.filter((pair) => pair.address.length === 66);
own = [...v3, ...v4];
type Log = { address: string; topics: string[]; data: string; transactionHash: string; blockNumber: string };
const span = Number(spanText);
const starts: number[] = [];
for (let at = from.n; at <= head.n; at += span) starts.push(at);
const logs: Log[] = [];
await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 8) }, async () => {
  for (let at = starts.shift(); at !== undefined; at = starts.shift()) {
    const range = { fromBlock: hex(at), toBlock: hex(Math.min(at + span - 1, head.n)) };
    const [a, b] = await Promise.all([
      v3.length ? rpc<Log[]>('eth_getLogs', [{ ...range, address: v3.map((pair) => pair.address), topics: [V3] }]) : [],
      v4.length ? rpc<Log[]>('eth_getLogs', [{ ...range, address: manager, topics: [V4, v4.map((pair) => pair.address)] }]) : [],
    ]);
    logs.push(...a, ...b);
  }
}));
const coder = AbiCoder.defaultAbiCoder();
const MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
void MC;
const decimals = new Map<string, number>();
const tokens = [...new Set(own.flatMap((pair) => [pair.base[0], pair.quote[0]]))];
await Promise.all(tokens.map(async (token) => decimals.set(token, BigInt(token) === 0n ? 18 : Number(BigInt(await rpc<string>('eth_call', [{ to: token, data: '0x313ce567' }, 'latest']))))));
// prices of now, from DexScreener's pairs of these tokens
const prices = new Map<string, number>();
for (let i = 0; i < tokens.length; i += 30) {
  const chain = { '57073': 'ink', '8453': 'base', '4663': 'robinhood', '56': 'bsc', '1': 'ethereum' }[chainId]!;
  const list = (await (await fetch(`https://api.dexscreener.com/tokens/v1/${chain}/${tokens.slice(i, i + 30).join(',')}`)).json()) as { baseToken: { address: string }; priceUsd?: string; liquidity?: { usd?: number } }[];
  const best = new Map<string, number>();
  for (const pair of list) { const key = pair.baseToken.address.toLowerCase(); if ((pair.liquidity?.usd ?? 0) > (best.get(key) ?? -1) && pair.priceUsd) { best.set(key, pair.liquidity?.usd ?? 0); prices.set(key, Number(pair.priceUsd)); } }
}
const STABLE = /^(USD|USDC|USDT|USDG|USD₮0|USDT0|U)$/i;
for (const pair of own) for (const side of [pair.base, pair.quote]) if (STABLE.test(side[1]) && !prices.has(side[0])) prices.set(side[0], 1);
const gecko = new Map<string, number>();
const network = GECKO[chainId]!;
for (let i = 0; i < own.length; i += 30) {
  const raw = (await (await fetch(`${GECKO_API}/networks/${network}/pools/multi/${own.slice(i, i + 30).map((pair) => pair.address).join(',')}`)).json()) as { data?: { attributes: { address: string; volume_usd?: { h24?: string } } }[] };
  for (const pool of raw.data ?? []) gecko.set(pool.attributes.address.toLowerCase(), Number(pool.attributes.volume_usd?.h24));
}
console.log(`${chainId}: ${head.n - from.n} Blöcke, ${((head.at - from.at) / 3600).toFixed(1)} h, ${logs.length} Tausche`);
console.log('Pool'.padEnd(26), 'TVL'.padStart(9), 'Kette'.padStart(10), 'DexScr.'.padStart(10), 'Gecko'.padStart(10), 'Tausche'.padStart(8), 'je Tx>1'.padStart(8));
for (const pair of own) {
  const mine = logs.filter((log) => (pair.address.length === 42 ? log.address.toLowerCase() === pair.address : log.topics[1] === pair.address));
  const [t0, t1] = [pair.base, pair.quote].sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1));
  let usd = 0;
  const txs = new Map<string, number>();
  for (const log of mine) {
    const [a0, a1] = coder.decode(['int256', 'int256'], log.data) as unknown as [bigint, bigint];
    const abs = (v: bigint) => Number(v < 0n ? -v : v);
    const p1 = prices.get(t1![0]), p0 = prices.get(t0![0]);
    usd += p1 !== undefined && STABLE.test(t1![1]) ? (abs(a1) / 10 ** decimals.get(t1![0])!) * p1 : p0 !== undefined ? (abs(a0) / 10 ** decimals.get(t0![0])!) * p0 : p1 !== undefined ? (abs(a1) / 10 ** decimals.get(t1![0])!) * p1 : NaN;
    txs.set(log.transactionHash, (txs.get(log.transactionHash) ?? 0) + 1);
  }
  const n = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? '–' : String(Math.round(v)));
  console.log(`${pair.base[1]}/${pair.quote[1]} ${pair.labels[0]}`.slice(0, 25).padEnd(26), n(pair.tvl).padStart(9), n(usd).padStart(10), n(pair.volume).padStart(10), n(gecko.get(pair.address)).padStart(10), String(mine.length).padStart(8), String([...txs.values()].filter((v) => v > 1).length).padStart(8));
}
process.exit(0);
