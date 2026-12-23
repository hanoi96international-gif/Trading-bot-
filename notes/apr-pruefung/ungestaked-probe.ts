// Aero's row "Ohne Staken": what a unit of unstaked liquidity really earned (feeGrowthGlobal of the pool) over a day,
// against what can be reckoned from the pool tape (fees and mean liquidity of the day, in parts of the day), and
// which of them tells best what the next hours pay. Needs a node with the state of the last day.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/ungestaked-probe.ts <liste.json> [hours of a window, 12] [the largest n pools by volume of a chain]
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { rpcUrlOf } from '../../src/app/settings.ts';
import type { FinderPool } from '../../src/pools.ts';
import { post, settings } from './app-liste.ts';

const { pools: list } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] };
const HOURS = Number(process.argv[3] ?? 12);
const TOP = Number(process.argv[4] ?? 1e9);
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[] returnData)']);
const io = new Interface(['function liquidity() view returns (uint128)', 'function unstakedFee() view returns (uint24)', 'function feeGrowthGlobal0X128() view returns (uint256)', 'function feeGrowthGlobal1X128() view returns (uint256)', 'function factory() view returns (address)', 'function clPoolTape() view returns (address)', 'function slot0() view returns (uint160,int24)']);
const TAPE = new Interface(['function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 staked, uint40 stamp, uint32 swaps, int24 tick, uint160 all, uint48 v, uint120 v0, uint120 v1, uint120 f0, uint120 f1, uint120 a, uint120 b, uint120 c, uint120 d)[])']);
type Point = { staked: bigint; stamp: bigint; all: bigint; f0: bigint; f1: bigint };
const hex = (value: number) => `0x${value.toString(16)}`;
async function call<T>(chainId: string, method: string, params: unknown[]): Promise<T> {
  for (let round = 0; ; round++) {
    try {
      const { status, body } = await post(rpcUrlOf(settings, chainId), JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), 30_000);
      const answer = (status === 200 ? JSON.parse(body) : { error: { message: `HTTP ${status} ${body.slice(0, 80)}` } }) as { result?: T; error?: { message: string } };
      if (answer.result !== undefined && answer.result !== null) return answer.result;
      throw new Error(answer.error?.message ?? 'leer');
    } catch (error) {
      if (round >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** round));
    }
  }
}
async function many(chainId: string, calls: { target: string; data: string }[], tag: string): Promise<(string | undefined)[]> {
  const parts: Promise<(string | undefined)[]>[] = [];
  for (let start = 0; start < calls.length; start += 40) {
    const data = multicall.encodeFunctionData('aggregate3', [calls.slice(start, start + 40).map((entry) => ({ target: entry.target, allowFailure: true, callData: entry.data }))]);
    parts.push(call<string>(chainId, 'eth_call', [{ to: MULTICALL, data }, tag]).then((raw) => (multicall.decodeFunctionResult('aggregate3', raw)[0] as [boolean, string][]).map(([ok, value]) => (ok && value !== '0x' ? value : undefined))));
    if (parts.length % 3 === 0) await Promise.all(parts);
  }
  return (await Promise.all(parts)).flat();
}
const results = new Map<string, number[]>();
const note = (way: string, value: number) => Number.isFinite(value) && value > 0 && results.set(way, [...(results.get(way) ?? []), value]);
const q = (raw: string | undefined) => (raw ? BigInt(raw.slice(0, 66)) : undefined);

for (const chainId of ['8453', '10', '57073']) {
  const pools = list.filter((pool) => pool.chainId === chainId && pool.bot === 'aero' && pool.gauge && pool.tvlUsd > 5_000 && (pool.volumeUsd1d ?? 0) > 5_000).sort((a, b) => b.volumeUsd1d! - a.volumeUsd1d!).slice(0, TOP);
  const head = await call<{ number: string; timestamp: string }>(chainId, 'eth_getBlockByNumber', ['latest', false]);
  const past = await call<{ timestamp: string }>(chainId, 'eth_getBlockByNumber', [hex(Number(head.number) - 40_000), false]);
  const pace = (Number(head.timestamp) - Number(past.timestamp)) / 40_000;
  const block = (secondsAgo: number) => hex(Math.round(Number(head.number) - secondsAgo / pace));
  const [factory] = await many(chainId, [{ target: pools[0]!.address!, data: io.encodeFunctionData('factory') }], 'latest');
  const [tapeRaw] = await many(chainId, [{ target: `0x${factory!.slice(26)}`, data: io.encodeFunctionData('clPoolTape') }], 'latest');
  const tape = `0x${tapeRaw!.slice(26)}`;
  const reads = ['liquidity', 'unstakedFee', 'feeGrowthGlobal0X128', 'feeGrowthGlobal1X128', 'slot0'].map((name) => io.encodeFunctionData(name));
  const at = (seconds: number) => many(chainId, pools.flatMap((pool) => reads.map((data) => ({ target: pool.address!, data }))), block(seconds));
  const window = HOURS * 3_600;
  const [now, middle, first] = await Promise.all([at(0), at(window), at(2 * window)]);
  const spans = (parts: number, from: number) => Array.from({ length: parts + 1 }, (_, i) => from + Math.round((window * i) / parts));
  const cuts = [1, 6, 24, 96];
  const tapes = await Promise.all(cuts.flatMap((parts) => [0, window].map((from) => many(chainId, pools.map((pool) => ({ target: tape, data: TAPE.encodeFunctionData('observe', [pool.address, spans(parts, from)]) })), hex(Number(head.number))))));
  pools.forEach((pool, i) => {
    const word = (point: (string | undefined)[], field: number) => q(point[i * reads.length + field]);
    const [g0, m0, f0, g1, m1, f1] = [word(now, 2), word(middle, 2), word(first, 2), word(now, 3), word(middle, 3), word(first, 3)];
    if ([g0, m0, f0, g1, m1, f1].some((value) => value === undefined)) return;
    const root = Number(word(now, 4)!) / 2 ** 96;
    // growth of a unit of liquidity in raw token1
    const grown = (a0: bigint, b0: bigint, a1: bigint, b1: bigint) => (Number(BigInt.asUintN(256, a0 - b0)) / 2 ** 128) * root * root + Number(BigInt.asUintN(256, a1 - b1)) / 2 ** 128;
    const next = grown(g0!, m0!, g1!, m1!);
    const own = grown(m0!, f0!, m1!, f1!);
    if (!(next > 0) || !(own > 0)) return;
    const keep = 1 - Number(word(now, 1) ?? 0n) / 1e6;
    const moment = Number(word(middle, 0)!);
    cuts.forEach((parts, c) => {
      for (const which of [0, 1]) {
        const raw = tapes[c * 2 + which]![i];
        const rows = raw && (TAPE.decodeFunctionResult('observe', raw)[0] as Point[]);
        if (!rows || Number(rows.at(-1)!.stamp) === 0) return;
        let sum = 0;
        let fees = 0;
        for (let k = 1; k < rows.length; k++) {
          const [a, b] = [rows[k - 1]!, rows[k]!];
          const fee = (Number(a.f0 - b.f0) * root * root + Number(a.f1 - b.f1)) * keep;
          const seconds = Number(a.stamp - b.stamp);
          const liquidity = seconds / (Number(a.all - b.all) / 2 ** 128);
          fees += fee;
          if (fee > 0 && liquidity > 0) sum += fee / liquidity;
        }
        if (which === 0) note(`dieselben ${HOURS} h: Band in ${parts} Teilen / Buch`, sum / next);
        else {
          note(`dieselben ${HOURS} h: Band in ${parts} Teilen / Buch`, sum / own);
          note(`nächste ${HOURS} h: Band in ${parts} Teilen davor / Buch danach`, sum / next);
          if (parts === 1) note(`nächste ${HOURS} h: Gebühren davor, Liquidität des Augenblicks`, fees / moment / next);
        }
      }
    });
    note(`nächste ${HOURS} h: Buch davor / Buch danach`, own / next);
  });
  console.log(`Chain ${chainId}: ${pools.length} Pools`);
}
for (const [way, values] of [...results].sort((a, b) => a[0].localeCompare(b[0]))) {
  const sorted = [...values].sort((a, b) => a - b);
  const part = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!;
  const off = [...values].map((value) => Math.max(value, 1 / value)).sort((a, b) => a - b);
  console.log(`${way.padEnd(72)} n ${String(values.length).padStart(4)}  Median ${part(0.5).toFixed(2)}  (${part(0.1).toFixed(2)} … ${part(0.9).toFixed(2)})  daneben im Median ×${off[Math.floor(off.length / 2)]!.toFixed(2)}, jeder zehnte > ×${off[Math.floor(off.length * 0.9)]!.toFixed(2)}`);
}
process.exit(0);
