// "APR je Range" of the cards against what the pools' books say of the last 24 hours, pool by pool, and where a
// difference comes from: the fees of the day (the card's against those the pool booked) or the liquidity at the price
// (now against the day's). Two ways, by what a chain's free node gives:
//   state: the fee growth of the pool at 25 blocks of the last day (Base, OP Mainnet, Unichain, Avalanche, Ink,
//          X Layer, Mantle)
//   logs:  the fee and the price's way of every swap of the day (√P after − √P before, or 1/√P: what a unit of
//          liquidity earns of a swap needs no liquidity at all) (Ethereum, Arbitrum, Polygon, Robinhood Chain)
// BNB Chain, HyperEVM and Solana keep neither: buecher.ts notes their books and reads them again later. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/rueckblick.ts <buch.json from buecher.ts merken> [ergebnis.json] [chain ids]
import { readFileSync, writeFileSync } from 'node:fs';
import { Interface, id as topicOf } from 'ethers';
import { dexContracts } from '../../src/dexes.ts';
import { rangeFromPercent, sqrtPriceX96ToNumber } from '../../src/math.ts';
import { type FinderPool, type GaugeAprs, rangeApr } from '../../src/pools.ts';
import { rpcUrlOf } from '../../src/app/settings.ts';
import { post, settings } from './app-liste.ts';

interface Depth {
  sqrtPriceX96: string;
  liquidity: string;
  decimals0: number;
  decimals1: number;
  usd0?: number;
  usd1?: number;
  tick: number;
  tickSpacing: number;
  fee?: number;
}
interface Entry {
  pool: FinderPool;
  address: string;
  gauge: GaugeAprs;
  depth?: Depth;
}
export interface Row {
  chainId: string;
  group: string;
  name: string;
  address: string;
  way: 'state' | 'logs';
  /** Share of the growth within ±0.5, ±1.5, ±3.5 and ±10 % of the usual price. */
  inBand?: number[];
  /** APR at ±3.5 % by the card and by the books. */
  card: number;
  book: number;
  /** The same for a position of AMOUNT, as the card shows it: it shares every hour's fees with what lay there. */
  shown: number;
  earned: number;
  /** The card's fees of a day over the pool's; the day's liquidity (as its fees met it) over that of now. */
  fees: number;
  liquidity: number;
  bookedUsd: number;
  /** Growth of a unit of liquidity in dollars a day, the card's fees of a day in dollars, the liquidity of now. */
  growth: number;
  cardDay: number;
  now: number;
}
const STATE: ReadonlySet<string> = new Set(['8453', '10', '130', '43114', '57073', '196', '5000']);
const LOGS: Record<string, { span: number; lines: number }> = { '1': { span: 2_000, lines: 3 }, '42161': { span: 20_000, lines: 4 }, '137': { span: 9_900, lines: 2 }, '4663': { span: 20_000, lines: 2 } };
const AMOUNT = 1_000;
const POINTS = 24;
const DAY = 86_400;
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[] returnData)']);
const books = new Interface([
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
  'function totalFeeGrowth0Token() view returns (uint256)',
  'function totalFeeGrowth1Token() view returns (uint256)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160, int24, uint16, uint16, uint16, uint32)',
  'function getFeeGrowthGlobals(bytes32) view returns (uint256, uint256)',
  'function getLiquidity(bytes32) view returns (uint128)',
  'function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)',
]);
const swaps = new Interface([
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)',
]);
/** Ranges (±%) for the share of the growth that a position around the usual price gets (logs only). */
const BANDS = [0.5, 1.5, 3.5, 10];
const TOPICS = [
  topicOf('Swap(address,address,int256,int256,uint160,uint128,int24)'),
  topicOf('Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)'),
];
const TOPIC_V4 = topicOf('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const hex = (value: number) => `0x${value.toString(16)}`;

const urlOf = (chainId: string) => (chainId === '43114' ? 'https://api.avax.network/ext/bc/C/rpc' : rpcUrlOf(settings, chainId));
async function call<T>(chainId: string, method: string, params: unknown[]): Promise<T> {
  for (let round = 0; ; round++) {
    let wrong = '';
    try {
      const { status, body } = await post(urlOf(chainId), JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), 30_000);
      const answer = (status === 200 ? JSON.parse(body) : { error: { message: `HTTP ${status}` } }) as { result?: T; error?: { message: string } };
      if (answer.result !== undefined && answer.result !== null) return answer.result;
      wrong = answer.error?.message ?? 'leer';
    } catch (error) {
      wrong = (error as Error).message;
    }
    if (round >= 5 || !/429|HTTP|limit|Too Many|timeout|fetch|leer/i.test(wrong) || /range|results/i.test(wrong)) throw new Error(wrong.slice(0, 120));
    await pause(1_200 * 1.7 ** round);
  }
}

async function blocks(chainId: string): Promise<{ now: number; then: number }> {
  const read = async (tag: string) => {
    const block = await call<{ number: string; timestamp: string }>(chainId, 'eth_getBlockByNumber', [tag, false]);
    return { number: Number(block.number), at: Number(block.timestamp) };
  };
  const head = await read('latest');
  const wanted = head.at - DAY;
  let guess = { number: head.number - 10_000, at: 0 };
  guess = await read(hex(guess.number));
  for (let round = 0; round < 6 && Math.abs(guess.at - wanted) > 60; round++) {
    const pace = (head.at - guess.at) / (head.number - guess.number);
    guess = await read(hex(Math.round(head.number - DAY / pace)));
  }
  return { now: head.number, then: guess.number };
}

async function many(chainId: string, calls: { target: string; data: string }[], tag: string): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = [];
  for (let start = 0; start < calls.length; start += 120) {
    const data = multicall.encodeFunctionData('aggregate3', [calls.slice(start, start + 120).map((entry) => ({ target: entry.target, allowFailure: true, callData: entry.data }))]);
    const raw = await call<string>(chainId, 'eth_call', [{ to: MULTICALL, data }, tag]);
    for (const [ok, value] of multicall.decodeFunctionResult('aggregate3', raw)[0] as [boolean, string][]) out.push(ok && value !== '0x' ? value : undefined);
  }
  return out;
}
const word = (raw: string | undefined, index = 0) => (raw ? BigInt(`0x${raw.slice(2 + index * 64, 66 + index * 64)}`) : undefined);

/** Dollar worth of a unit of growth and of a unit of liquidity in ±percent, as the card reckons them. */
function measures(depth: Depth, percent: number) {
  const root = sqrtPriceX96ToNumber(BigInt(depth.sqrtPriceX96));
  const price = root * root * 10 ** (depth.decimals0 - depth.decimals1);
  const usd1 = depth.usd1 ?? depth.usd0! / price;
  const usd0 = depth.usd0 ?? usd1 * price;
  const { tickLower, tickUpper } = rangeFromPercent(depth.tick, depth.tickSpacing, percent, percent);
  const [low, high] = [1.0001 ** (tickLower / 2), 1.0001 ** (tickUpper / 2)];
  const worth = ((1 / root - 1 / high) / 10 ** depth.decimals0) * usd0 + ((root - low) / 10 ** depth.decimals1) * usd1;
  return { worth, raw0: usd0 / 10 ** depth.decimals0, raw1: usd1 / 10 ** depth.decimals1 };
}
const groupOf = (pool: FinderPool) => `${pool.dex} ${pool.chain === 'BNB Chain' ? 'BSC' : pool.chain}`;
function rowOf(entry: Entry, way: Row['way'], growth: number, bookedUsd: number, days: number, mine: number): Row {
  const { worth } = measures(entry.depth!, 3.5);
  const cardDay = (entry.gauge.feesUsdYear ?? NaN) / 365;
  const card = rangeApr(entry.gauge, 3.5, 1, false) ?? NaN;
  const book = (growth / worth / days) * 36_500;
  const booked = bookedUsd / days;
  return {
    chainId: entry.pool.chainId!,
    group: groupOf(entry.pool),
    name: `${entry.pool.pair} ${(entry.depth!.fee ?? entry.pool.fee ?? 0) / 10_000} %`,
    address: entry.address,
    way,
    card,
    book,
    shown: rangeApr(entry.gauge, 3.5, AMOUNT, false) ?? NaN,
    earned: (mine / worth / days) * 36_500,
    fees: cardDay / booked,
    liquidity: card / book / (cardDay / booked),
    bookedUsd: booked,
    growth: growth / days,
    cardDay,
    now: Number(entry.depth!.liquidity),
  };
}

async function byState(chainId: string, entries: Entry[]): Promise<Row[]> {
  const { now, then } = await blocks(chainId);
  const view = dexContracts('uniswap-v4', chainId)?.stateView;
  const calls = entries.flatMap(({ pool, address }) =>
    pool.bot === 'uniswap-v4'
      ? [{ target: view!, data: books.encodeFunctionData('getFeeGrowthGlobals', [address]) }, { target: view!, data: books.encodeFunctionData('getLiquidity', [address]) }]
      : ['feeGrowthGlobal0X128', 'feeGrowthGlobal1X128', 'totalFeeGrowth0Token', 'totalFeeGrowth1Token', 'liquidity'].map((name) => ({ target: address, data: books.encodeFunctionData(name) })),
  );
  const tags = Array.from({ length: POINTS + 1 }, (_, i) => Math.round(then + ((now - then) * i) / POINTS));
  const points: (string | undefined)[][] = new Array(tags.length);
  const rest = tags.map((_, i) => i);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let i = rest.shift(); i !== undefined; i = rest.shift()) points[i] = await many(chainId, calls, hex(tags[i]!));
  }));
  const rows: Row[] = [];
  let at = 0;
  for (const entry of entries) {
    const v4 = entry.pool.bot === 'uniswap-v4';
    const from = at;
    at += v4 ? 2 : 5;
    const read = points.map((point) =>
      v4
        ? { g0: word(point[from]), g1: word(point[from], 1), liquidity: word(point[from + 1]) }
        : { g0: word(point[from]) ?? word(point[from + 2]), g1: word(point[from + 1]) ?? word(point[from + 3]), liquidity: word(point[from + 4]) },
    );
    if (read.some((point) => point.g0 === undefined || point.g1 === undefined || point.liquidity === undefined) || !entry.depth) {
      console.log(`    ${groupOf(entry.pool)} ${entry.pool.pair}: Bücher nicht lesbar`);
      continue;
    }
    const { raw0, raw1, worth } = measures(entry.depth, 3.5);
    const own = AMOUNT / worth;
    let mine = 0;
    let growth = 0;
    let booked = 0;
    for (let i = 1; i < read.length; i++) {
      const [a, b] = [read[i - 1]!, read[i]!];
      const step = (Number(BigInt.asUintN(256, b.g0! - a.g0!)) / 2 ** 128) * raw0 + (Number(BigInt.asUintN(256, b.g1! - a.g1!)) / 2 ** 128) * raw1;
      growth += step;
      const there = (Number(a.liquidity) + Number(b.liquidity)) / 2;
      booked += step * there;
      mine += (step * there) / (there + own);
    }
    rows.push(rowOf(entry, 'state', growth, booked, 1, mine));
  }
  return rows;
}

type Log = { address: string; topics: string[]; data: string; blockNumber: string; logIndex: string };
async function logs(chainId: string, from: number, to: number, address: string[], topics: unknown[]): Promise<Log[]> {
  try {
    return await call<Log[]>(chainId, 'eth_getLogs', [{ address, topics, fromBlock: hex(from), toBlock: hex(to) }]);
  } catch (error) {
    // too many at once: in halves
    if (to - from < 50) throw error;
    const middle = Math.floor((from + to) / 2);
    return [...(await logs(chainId, from, middle, address, topics)), ...(await logs(chainId, middle + 1, to, address, topics))];
  }
}

async function byLogs(chainId: string, entries: Entry[]): Promise<Row[]> {
  const { now, then } = await blocks(chainId);
  const v4 = dexContracts('uniswap-v4', chainId);
  const plain = entries.filter(({ pool }) => pool.bot !== 'uniswap-v4');
  const fourth = entries.filter(({ pool }) => pool.bot === 'uniswap-v4');
  // the share the protocol takes, as the pools hold it now
  const slots = await many(
    chainId,
    entries.map(({ pool, address }) => (pool.bot === 'uniswap-v4' ? { target: v4!.stateView!, data: books.encodeFunctionData('getSlot0', [address]) } : { target: address, data: books.encodeFunctionData('slot0') })),
    'latest',
  );
  const sums = new Map<string, { mine: number; growth: number; inBand: number[]; booked: number; fee: number; keep: [number, number]; entry: Entry }>();
  entries.forEach((entry, i) => {
    if (!entry.depth) return;
    let keep: [number, number] = [1, 1];
    if (entry.pool.bot === 'uniswap-v3' || entry.pool.bot === 'sushi-v3') {
      const protocol = Number(word(slots[i], 5) ?? 0n);
      keep = [protocol % 16 ? 1 - 1 / (protocol % 16) : 1, protocol >> 4 ? 1 - 1 / (protocol >> 4) : 1];
    } else if (entry.pool.bot === 'pancake-v3') {
      const protocol = Number(word(slots[i], 5) ?? 0n);
      keep = [1 - (protocol % 65_536) / 10_000, 1 - (protocol >> 16) / 10_000];
    } else if (entry.pool.bot === 'uniswap-v4') {
      const protocol = Number(word(slots[i], 2) ?? 0n);
      keep = [(protocol % 4_096) / 1e6, (protocol >> 12) / 1e6];
    }
    sums.set(entry.address.toLowerCase(), { mine: 0, growth: 0, inBand: BANDS.map(() => 0), booked: 0, fee: (entry.depth.fee ?? entry.pool.fee ?? 0) / 1e6, keep, entry });
  });
  const spans: [number, number][] = [];
  for (let from = then; from <= now; from += LOGS[chainId]!.span) spans.push([from, Math.min(now, from + LOGS[chainId]!.span - 1)]);
  const found: Log[] = [];
  const take = (log: Log) => found.push(log);
  // publicnode takes ten addresses a call
  const size = chainId === '1' || chainId === '137' ? 10 : 100;
  const tens = Array.from({ length: Math.ceil(plain.length / size) }, (_, i) => plain.slice(i * size, i * size + size).map(({ address }) => address));
  const rest = [...spans];
  await Promise.all(Array.from({ length: LOGS[chainId]!.lines }, async () => {
    for (let span = rest.shift(); span; span = rest.shift()) {
      for (const ten of tens) for (const log of await logs(chainId, span[0], span[1], ten, [TOPICS])) take(log);
      if (fourth.length) for (const log of await logs(chainId, span[0], span[1], [v4!.poolManager!], [TOPIC_V4, fourth.map(({ address }) => address)])) take(log);
    }
  }));
  found.sort((a, b) => Number(a.blockNumber) - Number(b.blockNumber) || Number(a.logIndex) - Number(b.logIndex));
  const last = new Map<string, number>();
  const usual = new Map<string, { root: number; block: number }>();
  for (const log of found) {
    const four = log.topics[0] === TOPIC_V4;
    const address = (four ? log.topics[1]! : log.address).toLowerCase();
    const sum = sums.get(address);
    if (!sum) continue;
    const event = swaps.parseLog(log)!;
    const root = sqrtPriceX96ToNumber(event.args.sqrtPriceX96 as bigint);
    const before = last.get(address);
    last.set(address, root);
    const [raw0, raw1] = [event.args.amount0 as bigint, event.args.amount1 as bigint];
    // V4 tells the trader's side, V3 the pool's
    const [in0, in1] = four ? [-raw0, -raw1] : [raw0, raw1];
    const { raw0: usd0, raw1: usd1, worth } = measures(sum.entry.depth!, 3.5);
    const zero = in0 > 0n;
    const side = zero ? 0 : 1;
    const whole = four ? Number(event.args.fee) / 1e6 : sum.fee;
    const part = four ? whole - sum.keep[side] : whole * sum.keep[side];
    sum.booked += (zero ? Number(in0) * usd0 : Number(in1) * usd1) * part;
    // the input without its fee moved the price: amount1 = L · Δ√P, amount0 = L · Δ(1/√P)
    if (before === undefined) continue;
    const step = (part / (1 - whole)) * Math.abs(zero ? (1 / root - 1 / before) * usd0 : (root - before) * usd1);
    const there = Number(event.args.liquidity);
    sum.growth += step;
    // what of the way lies within ±band of the usual price (its mean, half of it from the last half hour)
    const block = Number(log.blockNumber);
    const mean = usual.get(address) ?? { root: before, block };
    const weight = 0.5 ** ((block - mean.block) / ((now - then) / 48));
    const middle = mean.root * weight + before * (1 - weight);
    usual.set(address, { root: middle, block });
    BANDS.forEach((band, k) => {
      const [low, high] = [middle / Math.sqrt(1 + band / 100), middle * Math.sqrt(1 + band / 100)];
      const clip = (value: number) => Math.min(high, Math.max(low, value));
      const [a, b] = [clip(before), clip(root)];
      const whole = zero ? Math.abs(1 / root - 1 / before) : Math.abs(root - before);
      if (whole > 0) sum.inBand[k]! += (step * (zero ? Math.abs(1 / b - 1 / a) : Math.abs(b - a))) / whole;
    });
    sum.mine += (step * there) / (there + AMOUNT / worth);
  }
  return [...sums.values()].filter(({ growth }) => growth > 0).map(({ entry, growth, booked, mine, inBand }) => ({ ...rowOf(entry, 'logs', growth, booked, 1, mine), inBand: inBand.map((part) => part / growth) }));
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
const near = (value: number) => value > 0.75 && value < 1.34;
const { entries } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { entries: Entry[] };
const only = process.argv[4]?.split(',');
const chains = [...new Set(entries.map(({ pool }) => pool.chainId))].filter((id): id is string => id !== undefined && (STATE.has(id) || id in LOGS) && (!only || only.includes(id)));
const started = Date.now();
const rows = (
  await Promise.all(
    chains.map(async (chainId) => {
      const own = entries.filter(({ pool }) => pool.chainId === chainId);
      try {
        const got = await (STATE.has(chainId) ? byState(chainId, own) : byLogs(chainId, own));
        console.log(`Chain ${chainId}: ${got.length} von ${own.length} Pools nach ${Math.round((Date.now() - started) / 1000)} s`);
        return got;
      } catch (error) {
        console.log(`Chain ${chainId}: ${(error as Error).message}`);
        return [];
      }
    }),
  )
).flat();
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(rows));
for (const group of [...new Set(rows.map((row) => row.group))].sort()) {
  const own = rows.filter((row) => row.group === group && row.bookedUsd > 1);
  const ratios = own.map((row) => row.shown / row.earned).filter(Number.isFinite);
  if (!ratios.length) continue;
  console.log(`${group}: Karte/Buch Median ${median(ratios).toFixed(2)}, ${ratios.filter(near).length} von ${ratios.length} nahe; Gebühren ${median(own.map((row) => row.fees)).toFixed(2)} (${own.filter((row) => near(row.fees)).length} nahe); Liquidität ${median(own.map((row) => row.liquidity)).toFixed(2)}`);
  if (process.env.ALLES) for (const row of own) console.log(`    ${row.name.slice(0, 32).padEnd(32)} Karte ${row.shown.toFixed(1)} %, Buch ${row.earned.toFixed(1)} % (${(row.shown / row.earned).toFixed(2)}; mit 1 $ ${(row.card / row.book).toFixed(2)}); Gebühren ${row.fees.toFixed(2)} von ${Math.round(row.bookedUsd)} $, Liquidität ${row.liquidity.toFixed(2)}${row.inBand ? `; in ±${BANDS.join('/')} %: ${row.inBand.map((part) => part.toFixed(2)).join(' ')}` : ''}  ${row.address.slice(0, 12)}`);
}
const all = rows.filter((row) => row.bookedUsd > 1).map((row) => row.shown / row.earned).filter(Number.isFinite);
console.log(`Alle: Median ${median(all).toFixed(2)}, ${all.filter(near).length} von ${all.length} nahe, ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
