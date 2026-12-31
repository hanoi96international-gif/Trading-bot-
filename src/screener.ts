// What a pool in DexScreener's answers says about one of its two tokens. Anyone can make a pool: on 22.12.2026 seven of
// 244 tokenized stocks had their "largest" pool against a token made just for it ("wUSDC", "DDD"), with 10,000 $ of
// that token and next to nothing of the stock; one named a price of 18,895 $ for a share. So a pool counts only against
// a token the app knows, and no more than ten times what it holds of the token itself. And its price only as much as what
// lies on both sides (PoolSide.provenUsd): one that holds nothing but the token can stand anywhere. Used by the app
// (app/stock-market.ts, market-price.ts) and by the scripts that write its lists (scripts/dexscreener.mjs).
import { COINBASE_CHAIN, coinbaseTokenNumber } from './coinbase-tokens.ts';
import { lazyInterface } from './lazy-interface.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from './multicall.ts';
import { knownTokens } from './prices.ts';
import { rwaTokenAt } from './rwa.ts';
import { SOLANA_DOLLARS, WSOL_MINT } from './solana/programs.ts';
import { stockTokenAt } from './stock-tokens.ts';
import { listedToken } from './token-list.ts';

/** A pool counts at most this many times the value of what it holds of the token, and its price at most this many times its smaller side. */
const OWN_SIDE_TIMES = 10;

/**
 * Chains on which only pools of the app's own DEXes count: on Mantle it swaps in no others, and which DEXes the aggregators
 * know on those they serve since December 2026 is not known. A swap there weighs two own pools against their offers.
 */
export const OWN_DEXES_CHAINS: ReadonlySet<string> = new Set(['4663', '57073', '5042', '999', '5000']);

/**
 * The DEXes the app swaps in itself, as DexScreener names them: Uniswap V3 and V4, Aero (Slipstream), HyperEVM's
 * (Project X, HyperSwap V3, Ramses, Nest, Hybra, KittenSwap) and Mantle's Agni and Fluxion (DexScreener names that one by
 * its factory).
 */
export function appDex(dexId: string, labels: readonly string[]): boolean {
  if (dexId === 'uniswap') return labels.includes('v3') || labels.includes('v4');
  if (dexId === 'hyperswap') return labels.includes('v3');
  if (/^(prjx|ramses|nest|hybra-finance|kittenswap|agni|fluxion|0xf883162ed9c7e8ef604214c964c678e40c9b737c)$/i.test(dexId)) return true;
  return /^(aero|aerodrome|aerodrome-slipstream|velodrome|velodrome-slipstream)$/.test(dexId);
}

/**
 * No pool holds this much (the largest of the directory held 100 million $ on 31.12.2026): whoever names more has a price
 * that is none. A pool of slisBNB with 1,200 $ in it, whose price stood at the end of the scale, had 2 * 10^26 $ that day.
 */
export const MOST_POOL_USD = 1_000_000_000;

/**
 * True if DexScreener has no price for a pool: then it does not say what lies in it either, and of the trading only what
 * fell into the hours it had one. On 31.12.2026 it named 42,829 $ a day for USDT0/WETH on Mantle and nothing of the 3.97
 * million $ in it; GeckoTerminal counted 446,206 $ a day. None of its numbers count for such a pool, nor for one with
 * more money than any has. (With a price but no money, as it names some V4 pools, the trading counts: M/USDT on BNB
 * Chain, 19,201 $ that day.)
 */
export function isUnpriced(pair: unknown): boolean {
  const { priceUsd, liquidity } = (pair ?? {}) as { priceUsd?: unknown; liquidity?: { usd?: unknown } | null };
  return !priceUsd || (finite(liquidity?.usd) ?? 0) > MOST_POOL_USD;
}

/**
 * True if DexScreener does not know the price of the pool: a market maker sets the price of Metric's pools, and where
 * DexScreener's is just the ratio of the two amounts in it, it is made up (22.12.2026: 7,875 $ for a share worth 136 $,
 * so in 7 of 43 pools; all others fit the other pools of the share).
 */
export function priceUnknown(pool: Record<string, any>): boolean {
  const [first, second, inSecond] = [finite(pool.liquidity?.base), finite(pool.liquidity?.quote), finite(pool.priceNative)];
  return pool.dexId === 'metric' && (!first || !second || !inSecond || Math.abs(second / first / inSecond - 1) < 0.01);
}

/** One token of a pool. */
export interface PoolSide {
  symbol: string;
  name: string;
  /** The money in the pool, as far as it counts for the token. */
  liquidityUsd: number;
  /** … and as far as it stands behind the price (provenUsd). */
  provenUsd: number;
  volumeUsd?: number;
  priceUsd?: number;
  /**
   * Liquidity and price mean something: the other token is one the app knows, DexScreener knows the price, and the app
   * gets there (on a chain without an aggregator only in pools of its own DEXes).
   */
  counts: boolean;
  /** Nearly all of the money is in one of the two tokens: `provenUsd` is less than the pool has. */
  lopsided: boolean;
  /** The other token as the answer writes it, how many of it one token costs there, and whether it is one of the chain's main coins. */
  against: { token: string; ratio?: number; main: boolean };
}

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) ? number : undefined;
};

/**
 * DEXes whose pools hold their two tokens themselves, as DexScreener names them. Elsewhere one contract holds the tokens
 * of all pools (Uniswap V4, whose pools have an id instead of an address, Balancer, Fluid).
 */
const HOLDS_ITS_TOKENS = /^(aero|aerodrome|aerodrome-slipstream|velodrome|velodrome-slipstream|uniswap|pancakeswap|sushiswap|communityV3|agni)$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const erc20 = lazyInterface(['function balanceOf(address owner) view returns (uint256)', 'function decimals() view returns (uint8)']);

/** What a pool holds, in dollars and of each token. */
interface Held {
  usd: number;
  base: number;
  quote: number;
}

/**
 * DexScreener's answer with the amounts the pools hold on the chain. DexScreener adds up deposits and withdrawals and
 * sometimes loses count: on 22.12.2026 it named 939 $ for ADBEc's pool on Aero, which held 210,279 $ (its owner takes
 * everything out and puts it back in every hour), and next to nothing for six more of Coinbase's tokens; it was right
 * about all but one of 190 pools on other chains. `call` makes one eth_call on the chain of the pools; throws if the
 * chain does not answer.
 */
export async function withReserves(raw: unknown, call: (to: string, data: string) => Promise<string>): Promise<unknown> {
  if (!Array.isArray(raw)) return raw;
  const pools = (raw as Record<string, any>[]).flatMap((pair) => {
    const [pool, base, quote] = [pair?.pairAddress, pair?.baseToken?.address, pair?.quoteToken?.address].map((address) => String(address).toLowerCase()) as [string, string, string];
    const price = finite(pair?.priceUsd);
    const inSecond = finite(pair?.priceNative);
    if (!HOLDS_ITS_TOKENS.test(pair?.dexId) || ![pool, base, quote].every((address) => ADDRESS.test(address)) || !price || !inSecond) return [];
    const worth = (first: number, second: number): number => (first + second / inSecond) * price;
    // a price that does not explain DexScreener's own sum is none (an empty pool at the end of its scale: 10^26 $)
    const [usd, first, second] = [finite(pair.liquidity?.usd), finite(pair.liquidity?.base), finite(pair.liquidity?.quote)];
    if (usd === undefined || first === undefined || second === undefined || Math.abs(worth(first, second) - usd) > 0.2 * usd + 1) return [];
    return [{ pair, pool, base, quote, worth }];
  });
  if (!pools.length) return raw;
  const tokens = [...new Set(pools.flatMap(({ base, quote }) => [base, quote]))];
  const calls = [
    ...tokens.map((to) => ({ to, data: erc20.encodeFunctionData('decimals') })),
    ...pools.flatMap(({ pool, base, quote }) => [base, quote].map((to) => ({ to, data: erc20.encodeFunctionData('balanceOf', [pool]) }))),
  ];
  const answers = decodeAggregate3(await call(MULTICALL3, aggregate3Data(calls)), calls.length);
  if (!answers) throw new Error('unerwartete Antwort der Chain');
  const read = (index: number): number | undefined => {
    const { success, returnData } = answers[index]!;
    return success && /^0x[0-9a-f]{64}$/i.test(returnData) ? Number(BigInt(returnData)) : undefined;
  };
  const amount = (token: string, index: number): number | undefined => {
    const [decimals, balance] = [read(tokens.indexOf(token)), read(tokens.length + index)];
    return decimals !== undefined && decimals <= 36 && balance !== undefined ? balance / 10 ** decimals : undefined;
  };
  const held = new Map<unknown, Held>();
  pools.forEach(({ pair, base, quote, worth }, index) => {
    const [first, second] = [amount(base, 2 * index), amount(quote, 2 * index + 1)];
    if (first !== undefined && second !== undefined) held.set(pair, { usd: worth(first, second), base: first, quote: second });
  });
  return raw.map((pair) => (held.has(pair) ? { ...pair, liquidity: held.get(pair) } : pair));
}

/** DexScreener's name of Solana. */
export const SOLANA = 'solana';
/** What the pools of Solana are counted against: SOL and its dollars (small letters, as everything is compared here). */
const common = new Map<string, ReadonlySet<string>>([[SOLANA, new Set([WSOL_MINT, ...SOLANA_DOLLARS].map((mint) => mint.toLowerCase()))]]);

/** The gas coin, a stablecoin, or one of the other coins the app's own prices are read with (prices.ts). */
function mainToken(chainId: string, address: string): boolean {
  if (/^0x0{40}$/.test(address)) return true;
  let tokens = common.get(chainId);
  if (!tokens) common.set(chainId, (tokens = new Set(knownTokens(chainId).map((token) => token.toLowerCase()))));
  return tokens.has(address);
}

/** One of those, a coin or asset of the app's lists, or one of Coinbase's tokens. */
function knownToken(chainId: string, address: string): boolean {
  return (
    mainToken(chainId, address) ||
    listedToken(chainId, address) !== undefined ||
    rwaTokenAt(chainId, address) !== undefined ||
    stockTokenAt(chainId, address) !== undefined ||
    (chainId === COINBASE_CHAIN && coinbaseTokenNumber(address) !== undefined)
  );
}

/** The two tokens of a pool, the first and the second: their price there in dollars, and what the pool counts by each at most. */
function sidesOf(pool: Record<string, any>): { totalUsd: number; prices: [number | undefined, number | undefined]; most: [number, number] } {
  // DexScreener prices the first token, in dollars and in the second one
  const first = finite(pool.priceUsd);
  const inSecond = finite(pool.priceNative);
  const prices: [number | undefined, number | undefined] = [first, first !== undefined && inSecond ? first / inSecond : undefined];
  const totalUsd = finite(pool.liquidity?.usd) ?? 0;
  const most = [pool.liquidity?.base, pool.liquidity?.quote].map((held, side) => {
    const [amount, price] = [finite(held), prices[side]];
    return amount !== undefined && price !== undefined ? amount * price * OWN_SIDE_TIMES : totalUsd;
  }) as [number, number];
  return { totalUsd, prices, most };
}

/**
 * So much money stands behind the price a pool names: all that is in it, but at most ten times its smaller side. Where a
 * coin breaks down everybody sells it into its largest pool, which ends up with nothing else in it and with a price nobody
 * pays any more: on 31.12.2026 USDX stood at 0.985 $ there (50 million of it against 8 cents) and at 0.74 $ where both
 * sides held money, a share of WYFI at 7.41 $ (against 63 cents) instead of 46.88 $.
 */
export function provenUsd(pair: unknown): number {
  const { totalUsd, most } = sidesOf((pair ?? {}) as Record<string, any>);
  return Math.max(0, Math.min(totalUsd, ...most));
}

/** What a pool says about the token at `address` (small letters); undefined if the pool does not hold it. */
export function poolSide(pair: unknown, chainId: string, address: string): PoolSide | undefined {
  const pool = pair as Record<string, any> | null | undefined;
  const isToken = (side: any): boolean => typeof side?.address === 'string' && side.address.toLowerCase() === address;
  const base = isToken(pool?.baseToken);
  if (!pool || (!base && !isToken(pool.quoteToken))) return undefined;
  const [token, other] = base ? [pool.baseToken, pool.quoteToken] : [pool.quoteToken, pool.baseToken];
  const { totalUsd, prices, most } = sidesOf(pool);
  const price = prices[base ? 0 : 1];
  const proven = provenUsd(pool);
  const volume = finite(pool.volume?.h24);
  const against = typeof other?.address === 'string' ? other.address : '';
  const inSecond = finite(pool.priceNative);
  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
  return {
    symbol: text(token.symbol),
    name: text(token.name) || text(token.symbol),
    liquidityUsd: Math.min(totalUsd, most[base ? 0 : 1]),
    provenUsd: proven,
    ...(volume ? { volumeUsd: volume } : {}),
    ...(price !== undefined && price > 0 ? { priceUsd: price } : {}),
    lopsided: proven < totalUsd,
    against: {
      token: against,
      ...(inSecond !== undefined && inSecond > 0 ? { ratio: base ? inSecond : 1 / inSecond } : {}),
      main: mainToken(chainId, against.toLowerCase()),
    },
    counts:
      knownToken(chainId, against.toLowerCase()) &&
      (!OWN_DEXES_CHAINS.has(chainId) || appDex(String(pool.dexId), Array.isArray(pool.labels) ? pool.labels : [])) &&
      !isUnpriced(pool) &&
      !priceUnknown(pool),
  };
}

/** More money stands behind the price of the first; where it is the same, more lies in it. */
export const isSurer = (a: Pick<PoolSide, 'provenUsd' | 'liquidityUsd'>, b: Pick<PoolSide, 'provenUsd' | 'liquidityUsd'> | undefined): boolean =>
  !b || a.provenUsd > b.provenUsd || (a.provenUsd === b.provenUsd && a.liquidityUsd >= b.liquidityUsd);

/**
 * The best pool of each asked token in an answer of DexScreener ("tokens/v1": one pool per token, not always the best;
 * "token-pairs/v1": all of one token): the one whose price has the most money behind it. `unsure` are those that may have
 * a better pool than the answer tells: theirs does not count, or is lopsided. A token in neither has no pool.
 */
export function bestPools(raw: unknown, chainId: string, asked: readonly string[]): { best: Map<string, PoolSide>; unsure: ReadonlySet<string> } {
  if (!Array.isArray(raw)) throw new Error('unerwartete Antwort');
  const best = new Map<string, PoolSide>();
  const unsure = new Set<string>();
  for (const pair of raw) {
    for (const address of new Set([pair?.baseToken?.address, pair?.quoteToken?.address].map((each) => String(each).toLowerCase()))) {
      const side = asked.includes(address) ? poolSide(pair, chainId, address) : undefined;
      if (!side) continue;
      if (!side.counts || side.lopsided) unsure.add(address);
      if (side.counts && isSurer(side, best.get(address))) best.set(address, side);
    }
  }
  return { best, unsure };
}
