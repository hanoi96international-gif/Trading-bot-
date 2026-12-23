// What a Uniswap V4 pool really holds, worked out from its ticks on the chain (the PoolManager keeps the tokens of all
// pools together, so no balance tells it): the liquidity of every range from the bitmap and the net liquidity of each
// tick, in dollars at the app's prices. Against the TVL of the source of the finder's list and DexScreener's. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/v4-bestand.ts <liste.json from app-liste.ts> <chain id> [pools per source]
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { LiveTradingReader } from '../../src/app/live-trading.ts';
import { dexContracts } from '../../src/dexes.ts';
import { MULTICALL3 } from '../../src/multicall.ts';
import { sqrtPriceX96ToNumber } from '../../src/math.ts';
import type { FinderPool } from '../../src/pools.ts';
import { knownWeth } from '../../src/prices.ts';
import { UniswapV4 } from '../../src/uniswap-v4.ts';
import { platform, post, providerOf, settings, usdOf } from './app-liste.ts';
import { rpcUrlOf } from '../../src/app/settings.ts';

const VIEW = new Interface([
  'function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getTickBitmap(bytes32, int16) view returns (uint256)',
  'function getTickLiquidity(bytes32, int24) view returns (uint128 gross, int128 net)',
]);
const MULTI = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[]) view returns ((bool success, bytes returnData)[])']);
const TOKEN = new Interface(['function decimals() view returns (uint8)']);
const chainId = process.argv[3]!;
const each = Number(process.argv[4] ?? 8);
const view = dexContracts('uniswap-v4', chainId)!.stateView!;
const url = rpcUrlOf(settings, chainId);

/** Many calls of the state view in a few requests, one after the other (the free nodes count requests). */
async function readAll(calls: { to: string; data: string }[]): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < calls.length; i += 400) {
    const data = MULTI.encodeFunctionData('aggregate3', [calls.slice(i, i + 400).map((call) => [call.to, true, call.data])]);
    for (let round = 0; ; round++) {
      const answer = await post(url, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: MULTICALL3, data }, 'latest'] }));
      const result = answer.status === 200 ? (JSON.parse(answer.body) as { result?: string }).result : undefined;
      if (result) {
        out.push(...(MULTI.decodeFunctionResult('aggregate3', result)[0] as { returnData: string }[]).map((row) => row.returnData));
        break;
      }
      if (round > 5) throw new Error(`${answer.status} ${answer.body.slice(0, 100)}`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  return out;
}

const live = new LiveTradingReader(platform.request!.bind(platform));
const list = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] }).pools.filter(
  (pool) => pool.chainId === chainId && pool.bot === 'uniswap-v4' && /^0x[0-9a-f]{64}$/i.test(pool.address ?? ''),
);
const chosen = ['kyberswap', 'defillama', 'geckoterminal'].flatMap((source) => list.filter((pool) => pool.sources?.[0] === source).sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, each));
console.log(`Chain ${chainId}: ${list.length} V4-Pools mit Id, gelesen werden ${chosen.length}`);
const v4 = new UniswapV4({ ...dexContracts('uniswap-v4', chainId)!, stateView: view }, providerOf(chainId));
const weth = knownWeth(chainId)!.toLowerCase();
const zero = '0x0000000000000000000000000000000000000000';
const real = (token: string) => (token.toLowerCase() === zero ? weth : token);
for (const pool of chosen) {
  try {
    const id = pool.address!;
    const key = await v4.poolKey(id.toLowerCase());
    const spacing = key.tickSpacing;
    if (spacing < 10) {
      console.log(pool.pair, 'Tick-Abstand', spacing, 'nicht gelesen (zu viele Ticks)');
      continue;
    }
    const tokens = [key.currency0, key.currency1];
    const edge = Math.floor(Math.floor(887_272 / spacing) / 256) + 1;
    const words = Array.from({ length: 2 * edge + 1 }, (_, index) => index - edge);
    const [slotRaw, d0, d1, ...maps] = await readAll([
      { to: view, data: VIEW.encodeFunctionData('getSlot0', [id]) },
      ...tokens.map((token) => ({ to: real(token), data: TOKEN.encodeFunctionData('decimals') })),
      ...words.map((word) => ({ to: view, data: VIEW.encodeFunctionData('getTickBitmap', [id, word]) })),
    ]);
    const slot = VIEW.decodeFunctionResult('getSlot0', slotRaw!);
    const ticks: number[] = [];
    maps.forEach((raw, index) => {
      const bits = VIEW.decodeFunctionResult('getTickBitmap', raw)[0] as bigint;
      for (let bit = 0; bits >> BigInt(bit) > 0n; bit++) if ((bits >> BigInt(bit)) & 1n) ticks.push((words[index]! * 256 + bit) * spacing);
    });
    const nets = (await readAll(ticks.map((tick) => ({ to: view, data: VIEW.encodeFunctionData('getTickLiquidity', [id, tick]) })))).map((raw) => VIEW.decodeFunctionResult('getTickLiquidity', raw)[1] as bigint);
    const root = sqrtPriceX96ToNumber(slot[0] as bigint);
    let liquidity = 0n;
    let amount0 = 0;
    let amount1 = 0;
    ticks.forEach((tick, index) => {
      liquidity += nets[index]!;
      const next = ticks[index + 1];
      if (next === undefined) return;
      const low = 1.0001 ** (tick / 2);
      const high = 1.0001 ** (next / 2);
      const at = Math.min(Math.max(root, low), high);
      amount0 += Number(liquidity) * (1 / at - 1 / high);
      amount1 += Number(liquidity) * (at - low);
    });
    const usd = await Promise.all(tokens.map((token) => usdOf(chainId, real(token))));
    const decimals = [d0, d1].map((raw) => Number(TOKEN.decodeFunctionResult('decimals', raw!)[0]));
    const price = root * root * 10 ** (decimals[0]! - decimals[1]!);
    const usd1 = usd[1] ?? usd[0]! / price;
    const usd0 = usd[0] ?? usd1 * price;
    const held = (amount0 / 10 ** decimals[0]!) * usd0 + (amount1 / 10 ** decimals[1]!) * usd1;
    const screener = (await live.of(chainId, id))?.tvlUsd;
    const n = (value: number | undefined) => (value === undefined ? '–' : Math.round(value).toLocaleString('de-DE'));
    console.log(`${pool.sources![0]!.padEnd(13)} ${pool.pair.padEnd(18)} Chain ${n(held).padStart(12)} | Quelle ${n(pool.tvlUsd).padStart(12)} (${(pool.tvlUsd / held).toFixed(2)}) | DexScreener ${n(screener).padStart(12)} (${((screener ?? NaN) / held).toFixed(2)}) | Preis gegen Kurse ${usd[0] && usd[1] ? ((price * usd1) / usd0).toFixed(3) : '?'}, ${ticks.length} Ticks, Rest ${liquidity}`);
  } catch (error) {
    console.log(pool.pair, (error as Error).message.slice(0, 120));
  }
}
process.exit(0);
