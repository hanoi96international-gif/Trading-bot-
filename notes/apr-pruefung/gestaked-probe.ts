// Aero's row "Gestaked" for a position of 1,000 $ at ±3.5 %: which staked liquidity tells best what the next 24 hours
// pay? The past tells: at a moment T the card's reckoning in several ways, against the 24 hours after T in steps of an
// hour (in each hour a position gets its share of the rewards of that hour: worth / (staked there + worth)).
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/gestaked-probe.ts <liste.json> [T hours ago, e.g. 24,48,72]
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { rpcUrlOf } from '../../src/app/settings.ts';
import type { FinderPool } from '../../src/pools.ts';
import { post, settings } from './app-liste.ts';

const { at: read0, pools: list } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { at: number; pools: FinderPool[] };
const moments = (process.argv[3] ?? '24').split(',').map(Number);
const AMOUNT = 1_000;
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[] returnData)']);
const io = new Interface(['function liquidity() view returns (uint128)', 'function stakedLiquidity() view returns (uint128)', 'function factory() view returns (address)', 'function clPoolTape() view returns (address)']);
const TAPE = new Interface(['function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 staked, uint40 stamp, uint32 swaps, int24 tick, uint160 all, uint48 v, uint120 v0, uint120 v1, uint120 f0, uint120 f1, uint120 a, uint120 b, uint120 c, uint120 d)[])']);
type Point = { staked: bigint; stamp: bigint };
const hex = (value: number) => `0x${value.toString(16)}`;
async function call<T>(chainId: string, method: string, params: unknown[]): Promise<T> {
  for (let round = 0; ; round++) {
    try {
      const { status, body } = await post(rpcUrlOf(settings, chainId), JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), 30_000);
      const answer = (status === 200 ? JSON.parse(body) : { error: { message: `HTTP ${status}` } }) as { result?: T; error?: { message: string } };
      if (answer.result !== undefined && answer.result !== null) return answer.result;
      throw new Error(answer.error?.message ?? 'leer');
    } catch (error) {
      if (round >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 700 * 2 ** round));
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
const note = (way: string, value: number) => results.set(way, [...(results.get(way) ?? []), value]);
const observe = (pool: string, spans: number[]) => TAPE.encodeFunctionData('observe', [pool, spans]);
/** Staked dollars in ±3.5 % as a position of AMOUNT meets them on average over the parts of a time. */
const effective = (there: number[]) => 1 / (there.reduce((sum, usd) => sum + 1 / (usd + AMOUNT), 0) / there.length) - AMOUNT;

for (const chainId of ['8453', '10', '57073']) {
  const pools = list.filter((pool) => pool.chainId === chainId && pool.bot === 'aero' && pool.gauge && (pool.gauge.rewardsUsdYear ?? 0) > 365 && pool.tvlUsd > 5_000);
  const head = await call<{ number: string; timestamp: string }>(chainId, 'eth_getBlockByNumber', ['latest', false]);
  const past = await call<{ timestamp: string }>(chainId, 'eth_getBlockByNumber', [hex(Number(head.number) - 40_000), false]);
  const pace = (Number(head.timestamp) - Number(past.timestamp)) / 40_000;
  const block = (secondsAgo: number) => hex(Math.round(Number(head.number) - secondsAgo / pace));
  const staked0 = await many(chainId, pools.map((pool) => ({ target: pool.address!, data: io.encodeFunctionData('stakedLiquidity') })), block(Number(head.timestamp) - read0 / 1000 + 60));
  const [factory] = await many(chainId, [{ target: pools[0]!.address!, data: io.encodeFunctionData('factory') }], 'latest');
  const [tapeRaw] = await many(chainId, [{ target: `0x${factory!.slice(26)}`, data: io.encodeFunctionData('clPoolTape') }], 'latest');
  const tape = `0x${tapeRaw!.slice(26)}`;
  for (const ago of moments) {
    const hours = Array.from({ length: 25 }, (_, i) => i * 3_600);
    const [then, instant, next] = await Promise.all([
      many(chainId, pools.map((pool) => ({ target: tape, data: observe(pool.address!, hours) })), block(ago * 3_600)),
      many(chainId, pools.map((pool) => ({ target: pool.address!, data: io.encodeFunctionData('stakedLiquidity') })), block(ago * 3_600)),
      many(chainId, pools.map((pool) => ({ target: tape, data: observe(pool.address!, hours) })), block((ago - 24) * 3_600)),
    ]);
    pools.forEach((pool, i) => {
      const usd = pool.gauge!.ranges.find((range) => range.percent === 3.5)!.stakedUsd;
      const l0 = Number(staked0[i] ?? 0);
      if (!(l0 > 0) || !(usd > 0) || !then[i] || !next[i] || !instant[i]) return;
      const per = usd / l0;
      const segments = (raw: string) => {
        const points = TAPE.decodeFunctionResult('observe', raw)[0] as Point[];
        return points.slice(1).map((point, k) => {
          const seconds = Number(points[k]!.stamp) - Number(point.stamp);
          const grown = Number(points[k]!.staked - point.staked) / 2 ** 128;
          return seconds > 0 && grown > 0 ? (seconds / grown) * per : NaN;
        });
      };
      const [before, after] = [segments(then[i]!), segments(next[i]!)];
      if ([...before, ...after].some((value) => !Number.isFinite(value))) return;
      const real = effective(after) + AMOUNT;
      const harmonic = (own: number[]) => 1 / (own.reduce((sum, one) => sum + 1 / one, 0) / own.length);
      const pairs = (own: number[]) => [0, 2, 4].map((k) => harmonic(own.slice(k, k + 2)));
      const six = before.slice(0, 6);
      const ways: [string, number][] = [
        ['Augenblick (bis 1.66.1)', Number(instant[i]) * per],
        ['Stunde', before[0]!],
        ['6 Stunden, ein Mittel', harmonic(six)],
        ['6 Stunden, 6 Teile', effective(six)],
        ['6 Stunden und 24 Stunden harmonisch', harmonic([harmonic(six), harmonic(before)])],
        ['1, 6 und 24 Stunden harmonisch', harmonic([before[0]!, harmonic(six), harmonic(before)])],
...[3, 5, 8, 20].map((most): [string, number] => [`1, 6 und 24 Stunden, höchstens ×${most} vom Augenblick`, Math.max(harmonic([before[0]!, harmonic(six), harmonic(before)]), (Number(instant[i]) * per) / most)]),
        ['6 Stunden, 3 Teile', effective(pairs(six))],
        ['12 Stunden, 12 Teile', effective(before.slice(0, 12))],
        ['24 Stunden, 24 Teile', effective(before)],
        ['24 Stunden, ein Mittel', harmonic(before)],
        ['Stunde, 6 und 24 Stunden gleich gewichtet', effective([before[0]!, effective(six), effective(before)])],
      ];
      for (const [way, there] of ways) note(way, real / (there + AMOUNT));
      const off = real / (harmonic(six) + AMOUNT);
      if (process.env.ALLES && (off > 8 || off < 1 / 8)) console.log(pool.chainId, ago, pool.pair, Math.round(pool.tvlUsd), 'wirklich', Math.round(real), '6h', Math.round(harmonic(six)), 'jetzt', Math.round(Number(instant[i]) * per), 'Stunden danach', after.map((v) => Math.round(v)).join(' ').slice(0, 120));
    });
  }
}
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]!;
for (const [way, values] of results) {
  const off = values.map((value) => Math.abs(Math.log(value)));
  console.log(`${way.padEnd(44)} ${values.length} Werte, Karte/wirklich Mitte ${quantile(values, 0.5).toFixed(2)}, Fehler ×${Math.exp(quantile(off, 0.5)).toFixed(2)}, jeder vierte über ×${Math.exp(quantile(off, 0.75)).toFixed(2)}, jeder zehnte über ×${Math.exp(quantile(off, 0.9)).toFixed(2)}, schlimmster ×${Math.exp(Math.max(...off)).toFixed(0)}; ${Math.round((100 * off.filter((value) => value < Math.log(1.334)).length) / off.length)} % unter ×1,33`);
}
process.exit(0);
