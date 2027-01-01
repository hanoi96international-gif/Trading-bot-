// "APR je Range" against the pools' own books, on every chain and DEX without a node that keeps old states: the fee
// growth of a pool is noted now and read again later, the difference is what one unit of liquidity at the price earned.
// The card of the same moment reckons with the day's trading; it is scaled by what DexScreener counted in the hours
// between. Uniswap V3 and its kin, V4, Algebra, Orca and Raydium by their global growth, Meteora by each bin's, the
// staked line of Aero, up. and PancakeSwap by the growth of the rewards. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/buecher.ts merken <liste.json from app-liste.ts> <buch.json> [pools per DEX and chain]
//   … 1, 6 or 24 hours later:
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/buecher.ts vergleichen <buch.json> [ergebnis.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { Contract, Interface } from 'ethers';
import { LIVE_SOLANA, LiveTradingReader } from '../../src/app/live-trading.ts';
import { RangeReader, depthReadable } from '../../src/app/range-reader.ts';
import { SolanaPositions } from '../../src/app/solana-positions.ts';
import { SolanaTokens } from '../../src/app/solana-wallet.ts';
import { Trader } from '../../src/app/trader.ts';
import { dexAdapter, isV3Style } from '../../src/dex-adapter.ts';
import { type DexId, dexContracts } from '../../src/dexes.ts';
import type { BinDepth, PoolDepth } from '../../src/gauge-pools.ts';
import { rangeFromPercent, sqrtPriceX96ToNumber } from '../../src/math.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { type FinderPool, type GaugeAprs, meteoraBinStep, rangeApr } from '../../src/pools.ts';
import { binArraysFor, binsForPercent, parseDlmmBinArray, parseDlmmPair } from '../../src/solana/meteora-dlmm.ts';
import { parseRaydiumPool } from '../../src/solana/raydium-clmm.ts';
import { SOLANA_RPCS, SolanaRpc } from '../../src/solana/rpc.ts';
import { parseOrcaPool } from '../../src/solana/whirlpool.ts';
import { UniswapV4 } from '../../src/uniswap-v4.ts';
import { contracts, platform, post, providerOf, settings, usdOf, wallet } from './app-liste.ts';
import { pastNodes } from '../../src/app/wallet-home.ts';

const [mode, file, second, third] = process.argv.slice(2);
const WIDTHS = [0.5, 3.5];
const YEAR_MS = 365 * 86_400_000;
/** A position so small that it changes nothing: the card's formula against the book, without its own share. */
const TINY = 1;

interface Bin {
  id: number;
  supply: string;
  feeX: string;
  feeY: string;
  usd: number;
}
interface Book {
  at: number;
  /** Fee growth per liquidity (raw, of token0 and token1), the reward growth of staked liquidity, the liquidity. */
  fee?: [string, string];
  reward?: string;
  liquidity?: string;
  tick?: number;
  bins?: Bin[];
}
interface Entry {
  pool: FinderPool;
  address: string;
  /** The card of the first reading, its volume of a day, what it needs of the pool. */
  gauge: GaugeAprs;
  depth?: { [key: string]: unknown };
  rewardUsd?: number;
  book: Book;
  days?: { h1?: number; h6?: number; h24?: number };
}

const request = platform.request!.bind(platform);
// Solana's one free node counts requests: one after the other with a pause
let turn: Promise<unknown> = Promise.resolve();
const slowly = (url: string, body: string, timeoutMs?: number) => {
  const answer = turn.then(async () => {
    for (let round = 0; ; round++) {
      const got = await post(url, body, timeoutMs);
      if (got.status !== 429 || round >= 5) return got;
      await pause(3_000 * (round + 1));
    }
  });
  turn = answer.catch(() => undefined).then(() => pause(120));
  return answer;
};
const rpc = new SolanaRpc(slowly as never, SOLANA_RPCS.slice(0, 1));
const tokens = new SolanaTokens(request as never);
const solana = new SolanaPositions({ storage: platform.storage, requester: request as never, log: () => undefined, changed: () => undefined, rpc, tokens });
const inside = solana as unknown as {
  mintInfos(r: SolanaRpc, mints: string[]): Promise<Map<string, { decimals: number }>>;
  rawUsd(t: SolanaTokens, m: unknown, mints: string[]): Promise<Map<string, number>>;
};
const v4s = new Map<string, UniswapV4>();
const v4Of = (chainId: string) => {
  const at = dexContracts('uniswap-v4', chainId)!;
  if (!v4s.has(chainId)) v4s.set(chainId, new UniswapV4({ ...at, stateView: at.stateView! }, providerOf(chainId)));
  return v4s.get(chainId)!;
};
const REWARD = new Interface(['function rewardGrowthGlobalX128() view returns (uint256)', 'function lmPool() view returns (address)', 'function rewardToken() view returns (address)']);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the pool's own books say now. */
async function readBook(pool: FinderPool, address: string): Promise<Book> {
  if (pool.solana === 'meteora') {
    const [raw] = await rpc.accounts([address]);
    const pair = parseDlmmPair(address, raw!.data);
    const arrays = binArraysFor(address, pair.activeId - 35, pair.activeId + 35);
    const infos = await inside.mintInfos(rpc, [pair.mintX, pair.mintY]);
    const usd = await inside.rawUsd(tokens, infos, [pair.mintX, pair.mintY]);
    const dx = infos.get(pair.mintX)!.decimals;
    const dy = infos.get(pair.mintY)!.decimals;
    const price = (1 + pair.binStep / 10_000) ** pair.activeId * 10 ** (dx - dy);
    const usdY = usd.get(pair.mintY) ?? usd.get(pair.mintX)! / price;
    const usdX = usd.get(pair.mintX) ?? usdY * price;
    const read = await rpc.accounts(arrays.map((entry) => entry.address));
    const bins = read.flatMap((account, i) => (account ? parseDlmmBinArray(arrays[i]!.address, account.data, false).bins : []));
    return {
      at: Date.now(),
      tick: pair.activeId,
      // (fees in dollars per whole share: raw growth over 2^64, times the decimals' value)
      fee: [String(usdX / 10 ** dx), String(usdY / 10 ** dy)],
      bins: bins
        .filter((bin) => Math.abs(bin.id - pair.activeId) <= 70)
        .map((bin) => ({ id: bin.id, supply: String(bin.supply), feeX: String(bin.feeXPerToken), feeY: String(bin.feeYPerToken), usd: (Number(bin.amountX) / 10 ** dx) * usdX + (Number(bin.amountY) / 10 ** dy) * usdY })),
    };
  }
  if (pool.solana) {
    const [raw] = await rpc.accounts([address]);
    const state = pool.solana === 'orca' ? parseOrcaPool(address, raw!.data) : parseRaydiumPool('raydium', address, raw!.data);
    return { at: Date.now(), fee: [String(state.feeGrowthGlobalA), String(state.feeGrowthGlobalB)], liquidity: String(state.liquidity), tick: state.tickCurrent };
  }
  const chainId = pool.chainId!;
  if (pool.bot === 'uniswap-v4') {
    const [liquidity, fee0, fee1] = await v4Of(chainId).feeGrowth(address);
    return { at: Date.now(), fee: [String(fee0), String(fee1)], liquidity: String(liquidity) };
  }
  const provider = providers(chainId);
  const contract = dexAdapter(pool.bot!).pool(address, provider);
  const rewards = async () => {
    if (!pool.gauge) return undefined;
    const at = pool.bot === 'pancake-v3' ? ((await new Contract(address, REWARD, provider).lmPool!()) as string) : address;
    return (await new Contract(at, REWARD, provider).rewardGrowthGlobalX128!()) as bigint;
  };
  const [fee0, fee1, liquidity, slot, reward] = await Promise.all([contract.feeGrowthGlobal0X128(), contract.feeGrowthGlobal1X128(), contract.liquidity(), contract.slot0(), rewards().catch(() => undefined)]);
  return { at: Date.now(), fee: [String(fee0), String(fee1)], liquidity: String(liquidity), tick: Number(slot.tick), ...(reward !== undefined ? { reward: String(reward) } : {}) };
}
const made = new Map<string, ReturnType<typeof providerOf>>();
function providers(chainId: string) {
  if (!made.has(chainId)) made.set(chainId, providerOf(chainId));
  return made.get(chainId)!;
}

/** DexScreener's trading of the last 1, 6 and 24 hours. */
async function trading(entries: { pool: FinderPool; address: string }[]): Promise<Map<string, { h1?: number; h6?: number; h24?: number }>> {
  const out = new Map<string, { h1?: number; h6?: number; h24?: number }>();
  const chains = new Map<string, string[]>();
  for (const { pool, address } of entries) {
    const name = pool.solana ? LIVE_SOLANA : DEXSCREENER_CHAINS[pool.chainId!];
    if (name) chains.set(name, [...(chains.get(name) ?? []), address]);
  }
  await Promise.all(
    [...chains].flatMap(([name, all]) =>
      Array.from({ length: Math.ceil(all.length / 30) }, async (_, i) => {
        const answer = await request({ method: 'GET', url: `${DEXSCREENER_API}/latest/dex/pairs/${name}/${all.slice(i * 30, i * 30 + 30).join(',')}` }, 15_000);
        if (answer.status !== 200) return;
        for (const pair of (JSON.parse(answer.body) as { pairs?: { pairAddress: string; volume?: { h1?: number; h6?: number; h24?: number } }[] }).pairs ?? []) out.set(pair.pairAddress.toLowerCase(), pair.volume ?? {});
      }),
    ),
  );
  return out;
}

/** A few at a time: the free nodes count requests. */
async function each<T>(items: T[], parallel: number, work: (item: T) => Promise<void>): Promise<void> {
  const rest = [...items];
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let item = rest.shift(); item !== undefined; item = rest.shift()) await work(item);
    }),
  );
}
const book0 = (pool: FinderPool) => dexContracts(pool.bot as DexId, pool.chainId!)?.rewardToken;
const groupOf = (pool: FinderPool) => `${pool.dex} ${pool.solana ? 'Solana' : pool.chain}`;
async function booked(pool: FinderPool, address: string): Promise<Book | string> {
  for (let round = 0; ; round++) {
    try {
      return await readBook(pool, address);
    } catch (error) {
      if (round >= 3) return (error as Error).message.slice(0, 90);
      await pause(800 * 2 ** round);
    }
  }
}

if (mode === 'merken') {
  const started = Date.now();
  const list = (JSON.parse(readFileSync(file!, 'utf8')) as { pools: FinderPool[] }).pools;
  const per = Number(third ?? 8);
  const groups = new Map<string, FinderPool[]>();
  for (const pool of list) {
    if ((pool.volumeUsd1d ?? 0) < 10_000 || pool.tvlUsd < 5_000) continue;
    if (!depthReadable(pool) && !(pool.gauge && pool.address && pool.bot && isV3Style(pool.bot))) continue;
    if (process.env.NUR && !new RegExp(process.env.NUR).test(groupOf(pool))) continue;
    groups.set(groupOf(pool), [...(groups.get(groupOf(pool)) ?? []), pool]);
  }
  // the half with the most trading, the rest spread over the group
  const chosen = [...groups.values()].flatMap((group) => {
    group.sort((a, b) => b.volumeUsd1d! - a.volumeUsd1d!);
    const top = group.slice(0, Math.ceil(per / 2));
    const rest = group.slice(top.length);
    const step = Math.max(1, rest.length / (per - top.length));
    return [...top, ...Array.from({ length: Math.min(rest.length, per - top.length) }, (_, i) => rest[Math.floor(i * step)]!)];
  });
  const trader = new Trader(wallet, contracts, [], { pastNode: pastNodes(settings, post) });
  const live = new LiveTradingReader(request);
  const depths = new Map<string, PoolDepth | BinDepth>();
  const errors: string[] = [];
  const reader = new RangeReader(
    async (pool) => {
      const read = () =>
        pool.solana
          ? solana.poolDepth(pool.solana, pool.tokens![0]!, pool.tokens![1]!, { feeRate: pool.fee, tvlUsd: pool.tvlUsd, binStep: meteoraBinStep(pool) })
          : trader.poolDepth({ chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address });
      for (let round = 0; ; round++) {
        try {
          const depth = await read();
          const now = await live.of(pool.solana ? LIVE_SOLANA : pool.chainId!, depth.address);
          const full = now ? { ...depth, live: { ...now, ...depth.live } } : depth;
          depths.set(pool.id, full);
          return full;
        } catch (error) {
          if (round >= 2 || !/429|rate|limit|timeout|antwortet/i.test((error as Error).message)) {
            errors.push(`${groupOf(pool)} ${pool.pair}: ${(error as Error).message.slice(0, 90)}`);
            throw error;
          }
          await pause(1_500 * (round + 1));
        }
      }
    },
    () => undefined,
  );
  solana.warmPrices(chosen.flatMap((pool) => (pool.solana ? pool.tokens! : [])));
  // Solana's one node by itself: it would hold the other chains up
  reader.want(chosen);
  await reader.settled();
  const entries: Entry[] = [];
  await each(chosen, 12, async (pool) => {
    // a pool with a gauge read from the chain brings its table along: here only what the book needs of it
    if (pool.gauge) {
      const target = { chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address };
      const read = await trader.poolDepth(target).catch((error: Error) => void errors.push(`${groupOf(pool)} ${pool.pair}: ${error.message.slice(0, 90)}`));
      if (read) depths.set(pool.id, read);
    }
    const depth = depths.get(pool.id);
    const gauge = pool.gauge ?? reader.gauge(pool);
    const rewardToken = pool.gauge && book0(pool);
    const rewardUsd = rewardToken ? await usdOf(pool.chainId!, rewardToken).catch(() => undefined) : undefined;
    const address = depth?.address ?? pool.address;
    if (!gauge || !address) return;
    const book = await booked(pool, address);
    if (typeof book === 'string') {
      errors.push(`${groupOf(pool)} ${pool.pair}: Buch ${book}`);
      return;
    }
    entries.push({ pool, address, gauge, ...(rewardUsd ? { rewardUsd } : {}), ...(depth ? { depth: JSON.parse(JSON.stringify(depth, (_, value) => (typeof value === 'bigint' ? String(value) : value))) } : {}), book });
  });
  const days = await trading(entries);
  for (const entry of entries) entry.days = days.get(entry.address.toLowerCase());
  writeFileSync(second!, JSON.stringify({ at: Date.now(), entries }));
  const counts = new Map<string, number>();
  for (const { pool } of entries) counts.set(groupOf(pool), (counts.get(groupOf(pool)) ?? 0) + 1);
  console.log([...counts].sort().map(([name, count]) => `${name} ${count}`).join(', '));
  console.log(`${entries.length} von ${chosen.length} gemerkt in ${Math.round((Date.now() - started) / 1000)} s; Fehler ${errors.length}`);
  for (const error of errors.slice(0, 40)) console.log('   ', error);
}

if (mode === 'vergleichen') {
  const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: Entry[] };
  const rows: { group: string; name: string; hours: number; busy: number; card: number[]; book: number[]; staked?: [number, number]; note: string }[] = [];
  const errors: string[] = [];
  const later = new Map<Entry, Book>();
  solana.warmPrices(entries.flatMap(({ pool }) => (pool.solana ? pool.tokens! : [])));
  await each(entries, 12, async (entry) => {
    const book = await booked(entry.pool, entry.address);
    if (typeof book === 'string') errors.push(`${groupOf(entry.pool)} ${entry.pool.pair}: ${book}`);
    else later.set(entry, book);
  });
  const days = await trading(entries);
  for (const [entry, now] of later) {
    const { pool, book, gauge } = entry;
    const years = (now.at - book.at) / YEAR_MS;
    const hours = (now.at - book.at) / 3_600_000;
    const volume = days.get(entry.address.toLowerCase());
    // the trading of the time between, as a day: DexScreener's last 1, 6 or 24 hours, whichever is nearest
    const [span, traded] = hours < 2.5 ? [1, volume?.h1] : hours < 12 ? [6, volume?.h6] : [24, volume?.h24];
    const before = entry.days?.h24;
    if (traded === undefined || !before) continue;
    const busy = (traded * (24 / span)) / before;
    const card = WIDTHS.map((width) => (rangeApr(gauge, width, TINY, false) ?? NaN) * busy);
    let own: number[];
    let staked: [number, number] | undefined;
    let note = '';
    if (book.bins) {
      const past = new Map(book.bins.map((bin) => [bin.id, bin]));
      const present = new Map(now.bins!.map((bin) => [bin.id, bin]));
      const [usdX, usdY] = book.fee!.map(Number) as [number, number];
      own = WIDTHS.map((width) => {
        const { side } = binsForPercent(width, Number((entry.depth as { binStep: number }).binStep));
        let sum = 0;
        for (let id = book.tick! - side; id <= book.tick! + side; id++) {
          const a = past.get(id);
          const b = present.get(id);
          if (!a || !b || !(a.usd > 0) || a.supply === '0') continue;
          const grown = (x: string, y: string) => Number(BigInt.asUintN(128, BigInt(y) - BigInt(x))) / 2 ** 64;
          const fees = (Number(BigInt(a.supply) >> 64n)) * (grown(a.feeX, b.feeX) * usdX + grown(a.feeY, b.feeY) * usdY);
          sum += fees / a.usd;
        }
        return ((sum / (2 * side + 1)) / years) * 100;
      });
      note = `Bin ${book.tick} → ${now.tick}`;
    } else {
      const depth = entry.depth as { sqrtPriceX96: string; decimals0: number; decimals1: number; usd0?: number; usd1?: number; tick: number; tickSpacing: number } | undefined;
      const bits = pool.solana ? 128 : 256;
      const unit = pool.solana ? 2 ** 64 : 2 ** 128;
      const grown = (i: 0 | 1) => Number(BigInt.asUintN(bits, BigInt(now.fee![i]) - BigInt(book.fee![i]))) / unit;
      if (!depth) continue;
      const root = sqrtPriceX96ToNumber(BigInt(depth.sqrtPriceX96));
      const price = root * root * 10 ** (depth.decimals0 - depth.decimals1);
      const usd1 = depth.usd1 ?? depth.usd0! / price;
      const usd0 = depth.usd0 ?? usd1 * price;
      const earned = (grown(0) / 10 ** depth.decimals0) * usd0 + (grown(1) / 10 ** depth.decimals1) * usd1;
      own = WIDTHS.map((width) => {
        const { tickLower, tickUpper } = rangeFromPercent(depth.tick, depth.tickSpacing, width, width);
        const [low, high] = [1.0001 ** (tickLower / 2), 1.0001 ** (tickUpper / 2)];
        const worth = ((1 / root - 1 / high) / 10 ** depth.decimals0) * usd0 + ((root - low) / 10 ** depth.decimals1) * usd1;
        return (earned / worth / years) * 100;
      });
      if (book.reward && now.reward && entry.rewardUsd && gauge.rewardsUsdYear) {
        const { tickLower, tickUpper } = rangeFromPercent(depth.tick, depth.tickSpacing, 3.5, 3.5);
        const [low, high] = [1.0001 ** (tickLower / 2), 1.0001 ** (tickUpper / 2)];
        const worth = ((1 / root - 1 / high) / 10 ** depth.decimals0) * usd0 + ((root - low) / 10 ** depth.decimals1) * usd1;
        const paid = (Number(BigInt.asUintN(256, BigInt(now.reward) - BigInt(book.reward))) / 2 ** 128 / 1e18) * entry.rewardUsd;
        staked = [rangeApr(gauge, 3.5, TINY, true) ?? NaN, (paid / worth / years) * 100];
      }
      note = `L ${(Number(now.liquidity) / Number(book.liquidity)).toFixed(2)}×, Tick ${depth.tick} → ${now.tick ?? '?'}`;
    }
    rows.push({ group: groupOf(pool), name: `${pool.pair} ${pool.poolMeta ?? (pool.fee ?? 0) / 10_000}`, hours, busy, card, book: own, ...(staked ? { staked } : {}), note });
  }
  if (second) writeFileSync(second, JSON.stringify(rows));
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
  const ratios = (own: typeof rows) => own.map((row) => row.card[1]! / row.book[1]!).filter((value) => Number.isFinite(value) && value > 0);
  for (const group of [...new Set(rows.map((row) => row.group))].sort()) {
    const own = rows.filter((row) => row.group === group);
    const all = ratios(own);
    console.log(`${group}: Karte/Buch Median ${median(all).toFixed(2)}, ${all.filter((value) => value > 0.75 && value < 1.33).length} von ${all.length} nahe (ohne Handel ${own.length - all.length})`);
    const paid = own.flatMap((row) => (row.staked && row.staked[1] > 0 ? [row.staked[0] / row.staked[1]] : []));
    if (paid.length) console.log(`    Zeile „Gestaked“: Median ${median(paid).toFixed(2)}, ${paid.filter((value) => value > 0.75 && value < 1.33).length} von ${paid.length} nahe`);
    if (process.env.ALLES) for (const row of own) console.log(`    ${row.name.slice(0, 30).padEnd(30)} Karte ${row.card[1]!.toFixed(1)} %, Buch ${row.book[1]!.toFixed(1)} %, ${(row.card[1]! / row.book[1]!).toFixed(2)}; Stunde ${row.busy.toFixed(2)}× des Tages; ${row.staked ? `gestaked ${row.staked[0].toFixed(1)} / ${row.staked[1].toFixed(1)} %; ` : ''}${row.note}`);
  }
  const all = ratios(rows);
  console.log(`Alle: Median ${median(all).toFixed(2)}, ${all.filter((value) => value > 0.75 && value < 1.33).length} von ${all.length} nahe, nach ${(median(rows.map((row) => row.hours))).toFixed(2)} h; Fehler ${errors.length}`);
  for (const error of errors.slice(0, 20)) console.log('   ', error);
}
process.exit(0);
