// Which reckoning tells best what a position earns in the NEXT 24 hours? Tested on the past, where the chains' free
// nodes keep old states (Base, OP Mainnet, Unichain, Avalanche, Ink, X Layer): the card as it would have been at a
// moment T, reckoned in several ways, against what the pool's books say of the 24 hours after T.
//   fees:    the fees of the day before T over the liquidity at the price at T (the cards up to 1.66.1), over the
//            liquidity of the last 6 hours or the day, and simply what a unit of liquidity earned in the day before T
//            (with the fees of the day AFTER T: how much is traded tomorrow nobody knows, the rest is the reckoning)
//   staked:  Aero's rewards: the staked liquidity at T against its means of the last hour, 6 hours, day (pool tape)
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/vorhersage.ts <liste.json> <buch.json> [pools per DEX and chain] [T hours ago, e.g. 24,48,72]
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { rpcUrlOf } from '../../src/app/settings.ts';
import { dexContracts } from '../../src/dexes.ts';
import type { FinderPool } from '../../src/pools.ts';
import { post, settings } from './app-liste.ts';

const read0 = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: FinderPool[] };
// buecher.ts found the addresses of the pools the list names without one
const known = (JSON.parse(readFileSync(process.argv[3]!, 'utf8')) as { entries: { pool: FinderPool; address: string }[] }).entries;
const list = [...read0.pools.filter((pool) => pool.address), ...known.filter(({ pool }) => !pool.address).map(({ pool, address }) => ({ ...pool, address }))];
const per = Number(process.argv[4] ?? 25);
const moments = (process.argv[5] ?? '24').split(',').map(Number);
const CHAINS = ['8453', '10', '130', '43114', '57073', '196'];
const DAY = 86_400;
const POINTS = 12;
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[] returnData)']);
const io = new Interface([
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
  'function totalFeeGrowth0Token() view returns (uint256)',
  'function totalFeeGrowth1Token() view returns (uint256)',
  'function liquidity() view returns (uint128)',
  'function stakedLiquidity() view returns (uint128)',
  'function slot0() view returns (uint160, int24)',
  'function globalState() view returns (uint160, int24)',
  'function factory() view returns (address)',
  'function clPoolTape() view returns (address)',
  'function getFeeGrowthGlobals(bytes32) view returns (uint256, uint256)',
  'function getLiquidity(bytes32) view returns (uint128)',
  'function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)',
]);
const oracle = new Interface(['function observe(uint32[]) view returns (int56[], uint160[])']);
const TAPE = new Interface(['function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 staked, uint40 stamp, uint32 swaps, int24 tick, uint160 all, uint48 v, uint120 v0, uint120 v1, uint120 f0, uint120 f1, uint120 a, uint120 b, uint120 c, uint120 d)[])']);
const hex = (value: number) => `0x${value.toString(16)}`;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const word = (raw: string | undefined, index = 0) => (raw && raw.length >= 66 + index * 64 ? BigInt(`0x${raw.slice(2 + index * 64, 66 + index * 64)}`) : undefined);

async function call<T>(chainId: string, method: string, params: unknown[]): Promise<T> {
  const url = chainId === '43114' ? 'https://api.avax.network/ext/bc/C/rpc' : rpcUrlOf(settings, chainId);
  for (let round = 0; ; round++) {
    let wrong = '';
    try {
      const { status, body } = await post(url, JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), 30_000);
      const answer = (status === 200 ? JSON.parse(body) : { error: { message: `HTTP ${status}` } }) as { result?: T; error?: { message: string } };
      if (answer.result !== undefined && answer.result !== null) return answer.result;
      wrong = answer.error?.message ?? 'leer';
    } catch (error) {
      wrong = (error as Error).message;
    }
    if (round >= 4) throw new Error(wrong.slice(0, 100));
    await pause(800 * 2 ** round);
  }
}
async function many(chainId: string, calls: { target: string; data: string }[], tag: string): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = [];
  for (let start = 0; start < calls.length; start += 150) {
    const data = multicall.encodeFunctionData('aggregate3', [calls.slice(start, start + 150).map((entry) => ({ target: entry.target, allowFailure: true, callData: entry.data }))]);
    const raw = await call<string>(chainId, 'eth_call', [{ to: MULTICALL, data }, tag]);
    for (const [ok, value] of multicall.decodeFunctionResult('aggregate3', raw)[0] as [boolean, string][]) out.push(ok && value !== '0x' ? value : undefined);
  }
  return out;
}
const enc = (name: string, args: unknown[] = []) => io.encodeFunctionData(name, args);
const results = new Map<string, Map<string, number[]>>();
const note = (group: string, way: string, value: number) => {
  if (!Number.isFinite(value) || value <= 0) return;
  if (!results.has(group)) results.set(group, new Map());
  const ways = results.get(group)!;
  ways.set(way, [...(ways.get(way) ?? []), value]);
};

async function chain(chainId: string, ago: number): Promise<void> {
  const groups = new Map<string, FinderPool[]>();
  for (const pool of list) {
    if (pool.chainId !== chainId || !pool.address || !pool.bot || (pool.volumeUsd1d ?? 0) < 20_000) continue;
    groups.set(pool.dex, [...(groups.get(pool.dex) ?? []), pool]);
  }
  const pools = [...groups.values()].flatMap((group) => group.sort((a, b) => b.volumeUsd1d! - a.volumeUsd1d!).slice(0, per));
  if (!pools.length) return;
  const view = dexContracts('uniswap-v4', chainId)?.stateView;
  const head = await call<{ number: string; timestamp: string }>(chainId, 'eth_getBlockByNumber', ['latest', false]);
  const past = await call<{ timestamp: string }>(chainId, 'eth_getBlockByNumber', [hex(Number(head.number) - 40_000), false]);
  const pace = (Number(head.timestamp) - Number(past.timestamp)) / 40_000;
  const at = (hours: number) => Math.round(Number(head.number) - (hours * 3_600) / pace);
  const factories = [...new Set((await many(chainId, pools.filter((pool) => pool.bot === 'aero').map((pool) => ({ target: pool.address!, data: enc('factory') })), 'latest')).map((raw) => (raw ? `0x${raw.slice(26)}` : '')))].filter(Boolean);
  const tapes = new Map<string, string>();
  (await many(chainId, factories.map((factory) => ({ target: factory, data: enc('clPoolTape') })), 'latest')).forEach((raw, i) => raw && tapes.set(factories[i]!, `0x${raw.slice(26)}`));
  const tape = [...tapes.values()][0];
  const book = (pool: FinderPool) =>
    pool.bot === 'uniswap-v4'
      ? [{ target: view!, data: enc('getFeeGrowthGlobals', [pool.address]) }, { target: view!, data: enc('getLiquidity', [pool.address]) }, { target: view!, data: enc('getSlot0', [pool.address]) }]
      : ['feeGrowthGlobal0X128', 'feeGrowthGlobal1X128', 'totalFeeGrowth0Token', 'totalFeeGrowth1Token', 'liquidity', 'slot0', 'globalState'].map((name) => ({ target: pool.address!, data: enc(name) }));
  const calls = pools.flatMap(book);
  const read = async (hours: number) => {
    const raw = await many(chainId, calls, hex(at(hours)));
    let from = 0;
    return pools.map((pool) => {
      const v4 = pool.bot === 'uniswap-v4';
      const own = raw.slice(from, (from += v4 ? 3 : 7));
      return v4
        ? { g0: word(own[0]), g1: word(own[0], 1), liquidity: Number(word(own[1]) ?? 0n), root: Number(word(own[2]) ?? 0n) / 2 ** 96 }
        : { g0: word(own[0]) ?? word(own[2]), g1: word(own[1]) ?? word(own[3]), liquidity: Number(word(own[4]) ?? 0n), root: Number(word(own[5]) ?? word(own[6]) ?? 0n) / 2 ** 96 };
    });
  };
  const hours = Array.from({ length: POINTS + 1 }, (_, i) => ago + 24 - (24 * i) / POINTS);
  const later = Array.from({ length: POINTS }, (_, i) => ago - (24 * (i + 1)) / POINTS);
  const [before, after, spans] = await Promise.all([
    Promise.all(hours.map(read)),
    Promise.all(later.map(read)),
    many(chainId, pools.map((pool) => ({ target: pool.bot === 'uniswap-v4' ? view! : pool.address!, data: oracle.encodeFunctionData('observe', [[0, 21_600]]) })), hex(at(ago))),
  ]);
  pools.forEach((pool, i) => {
    const points = before.map((point) => point[i]!);
    const last = points[points.length - 1]!;
    if (!(last.root > 0) || !(last.liquidity > 0) || points.some((point) => point.g0 === undefined || point.g1 === undefined) || after.some((point) => point[i]!.g0 === undefined)) return;
    // growth in units of token1 at the price of T
    const grown = (a: { g0?: bigint; g1?: bigint }, b: { g0?: bigint; g1?: bigint }) =>
      (Number(BigInt.asUintN(256, b.g0! - a.g0!)) / 2 ** 128) * last.root ** 2 + Number(BigInt.asUintN(256, b.g1! - a.g1!)) / 2 ** 128;
    const sum = (own: typeof points) => {
      let growth = 0;
      let fees = 0;
      for (let k = 1; k < own.length; k++) {
        const step = grown(own[k - 1]!, own[k]!);
        growth += step;
        fees += (step * (own[k - 1]!.liquidity + own[k]!.liquidity)) / 2;
      }
      return { growth, fees };
    };
    const { growth, fees: feesBefore } = sum(points);
    const { growth: real, fees } = sum([last, ...after.map((point) => point[i]!)]);
    if (!(growth > 0) || !(real > 0)) return;
    const group = pool.bot === 'aero' ? 'Aero, Gebühren' : pool.bot === 'uniswap-v4' ? 'Uniswap V4' : 'Uniswap V3 und Verwandte';
    note(group, 'Liquidität des Augenblicks', fees / last.liquidity / real);
    note(group, 'Liquidität des Tags', (growth * fees) / feesBefore / real);
    note(group, 'ohne Handel zu kennen: Tag vorher', growth / real);
    note(group, 'ohne Handel zu kennen: Augenblick', feesBefore / last.liquidity / real);
    const six = points.slice(-(POINTS / 4 + 1));
    const { growth: growth6, fees: fees6 } = sum(six);
    if (growth6 > 0) {
      note(group, 'Liquidität der letzten 6 Stunden', (fees * growth6) / fees6 / real);
      note(group, 'Mitte aus Augenblick und 6 Stunden', Math.sqrt((fees / last.liquidity) * ((fees * growth6) / fees6)) / real);
    }
    note(group, 'Mitte aus Augenblick und Tag', Math.sqrt((fees / last.liquidity) * ((growth * fees) / feesBefore)) / real);
    // hourly looks at the liquidity alone (any node that knows the state of some hours ago)
    const looks = six.map((point) => point.liquidity);
    const mean6 = looks.reduce((all, one) => all + 1 / one, 0) / looks.length;
    const apart = Math.max(last.liquidity * mean6, 1 / (last.liquidity * mean6));
    if (Number.isFinite(mean6) && growth6 > 0) {
      const far = apart > 1.5 ? `${group}, Augenblick weicht über ×1,5 von den 6 Stunden ab` : `${group}, Augenblick wie die 6 Stunden`;
      note(far, 'Liquidität des Augenblicks', fees / last.liquidity / real);
      note(far, 'Liquidität der letzten 6 Stunden', (fees * growth6) / fees6 / real);
      note(far, '4 Blicke in 6 Stunden', (fees * mean6) / real);
      note(far, 'Mitte aus Augenblick und 4 Blicken', (fees * Math.sqrt(mean6 / last.liquidity)) / real);
    }
    if (pool.bot !== 'aero' && spans[i]) {
      const [, seconds] = oracle.decodeFunctionResult('observe', spans[i]!) as unknown as [bigint[], bigint[]];
      const mean = Number(BigInt.asUintN(160, seconds[0]! - seconds[1]!)) / 2 ** 128 / 21_600;
      note(`${group}, mit Orakel`, 'Augenblick', fees / last.liquidity / real);
      note(`${group}, mit Orakel`, 'Orakel 6 Stunden', (fees * mean) / real);
      note(`${group}, mit Orakel`, 'Liquidität des Tags', (growth * fees) / feesBefore / real);
    }
  });
  if (!tape) return;
  const aero = pools.filter((pool) => pool.bot === 'aero');
  const [then, staked, now] = await Promise.all([
    many(chainId, aero.map((pool) => ({ target: tape, data: TAPE.encodeFunctionData('observe', [pool.address, [0, 3_600, 21_600, DAY]]) })), hex(at(ago))),
    many(chainId, aero.map((pool) => ({ target: pool.address!, data: enc('stakedLiquidity') })), hex(at(ago))),
    many(chainId, aero.map((pool) => ({ target: tape, data: TAPE.encodeFunctionData('observe', [pool.address, [0, DAY]]) })), hex(at(ago - 24))),
  ]);
  aero.forEach((_, i) => {
    if (!then[i] || !now[i] || !staked[i]) return;
    const a = TAPE.decodeFunctionResult('observe', then[i]!)[0] as { staked: bigint; stamp: bigint }[];
    const b = TAPE.decodeFunctionResult('observe', now[i]!)[0] as { staked: bigint; stamp: bigint }[];
    const mean = (x: { staked: bigint; stamp: bigint }, y: { staked: bigint; stamp: bigint }) => Number(x.staked - y.staked) / 2 ** 128 / (Number(x.stamp) - Number(y.stamp));
    const real = mean(b[0]!, b[1]!);
    if (!(real > 0) || !(Number(word(staked[i])) > 0)) return;
    const [one, six, day] = [mean(a[0]!, a[1]!), mean(a[0]!, a[2]!), mean(a[0]!, a[3]!)];
    const instant = 1 / Number(word(staked[i]));
    note('Aero, gestaked', 'Liquidität des Augenblicks', instant / real);
    note('Aero, gestaked', 'letzte Stunde', one / real);
    note('Aero, gestaked', 'letzte 6 Stunden', six / real);
    note('Aero, gestaked', 'letzter Tag', day / real);
    note('Aero, gestaked', 'Mitte aus Augenblick und Tag', Math.sqrt(instant * day) / real);
    note('Aero, gestaked', 'Mitte aus Augenblick und 6 Stunden', Math.sqrt(instant * six) / real);
    note('Aero, gestaked', 'Mitte aus Stunde und Tag', Math.sqrt(one * day) / real);
  });
}

const started = Date.now();
for (const ago of moments) await Promise.all(CHAINS.map((id) => chain(id, ago).catch((error: Error) => console.log(`Chain ${id}, T ${ago}: ${error.message}`))));
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]!;
for (const [group, ways] of [...results].sort()) {
  console.log(group);
  for (const [way, values] of ways) {
    const off = values.map((value) => Math.abs(Math.log(value)));
    console.log(`   ${way.padEnd(36)} ${String(values.length).padStart(3)} Pools, Mitte ${quantile(values, 0.5).toFixed(2)}, Fehler ×${Math.exp(quantile(off, 0.5)).toFixed(2)} (jeder vierte über ×${Math.exp(quantile(off, 0.75)).toFixed(2)}, jeder zehnte über ×${Math.exp(quantile(off, 0.9)).toFixed(1)}), unter ×1,33: ${Math.round((100 * off.filter((value) => value < Math.log(1.334)).length) / off.length)} %`);
  }
}
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
