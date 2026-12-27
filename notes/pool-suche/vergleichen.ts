// The pools of tokenized funds, stocks and metals DexScreener knows (dexscreener-alle.ts) against the app's own list
// (notes/apr-pruefung/app-liste.ts): each one the app does not show is read on its chain, with the reason.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/vergleichen.ts <paare.json> <liste.json> <out.json> [smallest TVL, 1000]
import { readFileSync, writeFileSync } from 'node:fs';
import { Contract, getAddress, isError } from 'ethers';
import { DEX_IDS, dexContracts } from '../../src/dexes.ts';
import { dexAdapter, factoryOf, isV3Style } from '../../src/dex-adapter.ts';
import { MAX_HOOK_SWAP_COST_PIPS, UniswapV4, hookLeavesLiquidityAlone } from '../../src/uniswap-v4.ts';
import { providerOf } from '../apr-pruefung/app-liste.ts';
import type { Pair } from './dexscreener-alle.ts';

const [pairFile, listFile, out, least = '1000'] = process.argv.slice(2);
const { pairs, tokens } = JSON.parse(readFileSync(pairFile!, 'utf8')) as { pairs: Pair[]; tokens: { chainId: string; address: string; symbol: string; kind: string }[] };
const { pools } = JSON.parse(readFileSync(listFile!, 'utf8')) as { pools: { chainId?: string; address?: string }[] };
const have = new Set(pools.map((pool) => `${pool.chainId}:${pool.address?.toLowerCase()}`));
const kindOf = new Map(tokens.map((token) => [`${token.chainId}:${token.address}`, token.kind]));
const large = pairs.filter((pair) => pair.tvl >= Number(least));
const missing = large.filter((pair) => !have.has(`${pair.chainId}:${pair.address}`));
const providers = new Map<string, ReturnType<typeof providerOf>>();
const node = (chainId: string) => providers.get(chainId) ?? providers.set(chainId, providerOf(chainId)).get(chainId)!;
const v4s = new Map<string, UniswapV4>();
const factories = new Map<string, Promise<Map<string, string>>>();
const factoriesOn = (chainId: string) => factories.get(chainId) ?? factories.set(chainId, (async () => {
  const map = new Map<string, string>();
  await Promise.all(DEX_IDS.map(async (dex) => {
    const at = dexContracts(dex, chainId);
    if (!at || !isV3Style(dex)) return;
    await factoryOf(dexAdapter(dex), at.positionManager, node(chainId)).then((f) => map.set(getAddress(f), dex), (e) => console.log('Factory', dex, chainId, (e as Error).message.slice(0, 80)));
  }));
  return map;
})()).get(chainId)!;
const ABI = ['function factory() view returns (address)', 'function fee() view returns (uint24)', 'function tickSpacing() view returns (int24)', 'function getReserves() view returns (uint112,uint112,uint32)'];
const reverted = (error: unknown) => isError(error, 'CALL_EXCEPTION') || isError(error, 'BAD_DATA');
async function why(pair: Pair): Promise<{ state: string; detail: string; dex?: string }> {
  try {
    if (/^0x[0-9a-f]{64}$/.test(pair.address)) {
      const at = dexContracts('uniswap-v4', pair.chainId);
      if (pair.dexId !== 'uniswap') return { state: 'anderer DEX', detail: `${pair.dexId} ${pair.labels.join(' ')}` };
      if (!at?.stateView) return { state: 'V4 dort nicht in der App', detail: '' };
      if (!v4s.has(pair.chainId)) v4s.set(pair.chainId, new UniswapV4({ ...at, stateView: at.stateView }, node(pair.chainId)));
      const v4 = v4s.get(pair.chainId)!;
      let key;
      try { key = await v4.poolKey(pair.address); } catch (error) { return { state: /unbekannt/.test((error as Error).message) ? 'V4 Schlüssel unbekannt' : 'keine Antwort', detail: (error as Error).message.slice(0, 60) }; }
      if (BigInt(key.hooks) === 0n) return { state: 'FEHLT', detail: `V4 ${key.fee / 10_000} %`, dex: 'uniswap-v4' };
      if (!hookLeavesLiquidityAlone(key.hooks)) return { state: 'Hook redet beim Ein- und Auszahlen mit', detail: key.hooks };
      const fee = await v4.hookFee(key).catch(() => undefined);
      if (!fee) return { state: 'Hook nicht messbar', detail: key.hooks };
      if (fee.totalPips > MAX_HOOK_SWAP_COST_PIPS || !fee.lpPips) return { state: 'Hook zu teuer oder gibt nichts ab', detail: `${key.hooks} ${fee.totalPips} ${fee.lpPips}` };
      return { state: 'FEHLT', detail: `V4 mit Hook ${fee.lpPips / 10_000} % + ${fee.hookPips / 10_000} %`, dex: 'uniswap-v4 (Hook)' };
    }
    if (!/^0x[0-9a-f]{40}$/.test(pair.address)) return { state: 'keine Adresse', detail: pair.dexId };
    const pool = new Contract(pair.address, ABI, node(pair.chainId));
    let factory: string;
    try { factory = getAddress(await pool.factory!()); } catch (error) { return { state: reverted(error) ? 'andere Bauart' : 'keine Antwort', detail: `${pair.dexId} ${pair.labels.join(' ')}` }; }
    const dex = (await factoriesOn(pair.chainId)).get(factory);
    if (!dex) {
      const v2 = await pool.getReserves!().then(() => true, () => false);
      return { state: v2 ? 'V2-Pool' : 'anderer DEX', detail: `${pair.dexId} ${pair.labels.join(' ')} ${factory}` };
    }
    const fee = await pool.fee!().then(Number, () => undefined);
    return { state: 'FEHLT', detail: `${dex} ${fee === undefined ? '' : `${fee / 10_000} %`}`, dex };
  } catch (error) { return { state: 'keine Antwort', detail: (error as Error).message.slice(0, 80) }; }
}
const results: (Pair & { kind: string; state: string; detail: string; dex?: string })[] = [];
let next = 0;
await Promise.all(Array.from({ length: 24 }, async () => { while (next < missing.length) { const pair = missing[next++]!; results.push({ ...pair, kind: kindOf.get(`${pair.chainId}:${pair.base[0]}`) ?? kindOf.get(`${pair.chainId}:${pair.quote[0]}`) ?? '?', ...(await why(pair)) }); } }));
results.sort((a, b) => b.tvl - a.tvl);
writeFileSync(out!, JSON.stringify(results));
const sum = new Map<string, [number, number]>();
for (const r of results) { const key = r.state === 'FEHLT' ? `FEHLT ${r.chainId} ${r.dex}` : r.state === 'anderer DEX' ? `anderer DEX ${r.chainId} ${r.detail}` : r.state; const s = sum.get(key) ?? [0, 0]; s[0]++; s[1] += r.tvl; sum.set(key, s); }
console.log(`DexScreener ab ${least} $: ${large.length}, davon in der App ${large.length - missing.length}, nicht ${missing.length}`);
for (const [key, [n, tvl]] of [...sum].sort((a, b) => b[1][1] - a[1][1])) console.log(`${String(n).padStart(4)} ${String(Math.round(tvl / 1000)).padStart(8)} Tsd. $  ${key}`);
process.exit(0);
