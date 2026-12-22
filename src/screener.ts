// What a pool in DexScreener's answers says about one of its two tokens. Anyone can make a pool: on 22.12.2026 seven of
// 244 tokenized stocks had their "largest" pool against a token made just for it ("wUSDC", "DDD"), with 10,000 $ of
// that token and next to nothing of the stock; one named a price of 18,895 $ for a share. So a pool counts only against
// a token the app knows, and no more than ten times what it holds of the token itself.
import { COINBASE_CHAIN, coinbaseTokenNumber } from './coinbase-tokens.ts';
import { knownTokens } from './prices.ts';
import { rwaTokenAt } from './rwa.ts';
import { stockTokenAt } from './stock-tokens.ts';
import { listedToken } from './token-list.ts';

/** A pool counts at most this many times the value of what it holds of the token. */
const OWN_SIDE_TIMES = 10;

/** One token of a pool. */
export interface PoolSide {
  symbol: string;
  name: string;
  /** The money in the pool, as far as it counts for the token. */
  liquidityUsd: number;
  volumeUsd?: number;
  priceUsd?: number;
  /** The other token of the pool is one the app knows: only then liquidity and price mean something. */
  known: boolean;
  /** Nearly all of the money is in the other token: `liquidityUsd` is less than the pool has. */
  lopsided: boolean;
}

const finite = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) ? number : undefined;
};

const common = new Map<string, ReadonlySet<string>>();

/** The gas coin, a stablecoin, a coin or asset of the app's lists, or one of Coinbase's tokens. */
function knownToken(chainId: string, address: string): boolean {
  if (/^0x0{40}$/.test(address)) return true;
  let tokens = common.get(chainId);
  if (!tokens) common.set(chainId, (tokens = new Set(knownTokens(chainId).map((token) => token.toLowerCase()))));
  return (
    tokens.has(address) ||
    listedToken(chainId, address) !== undefined ||
    rwaTokenAt(chainId, address) !== undefined ||
    stockTokenAt(chainId, address) !== undefined ||
    (chainId === COINBASE_CHAIN && coinbaseTokenNumber(address) !== undefined)
  );
}

/** What a pool says about the token at `address` (small letters); undefined if the pool does not hold it. */
export function poolSide(pair: unknown, chainId: string, address: string): PoolSide | undefined {
  const pool = pair as Record<string, any> | null | undefined;
  const isToken = (side: any): boolean => typeof side?.address === 'string' && side.address.toLowerCase() === address;
  const base = isToken(pool?.baseToken);
  if (!pool || (!base && !isToken(pool.quoteToken))) return undefined;
  const [token, other] = base ? [pool.baseToken, pool.quoteToken] : [pool.quoteToken, pool.baseToken];
  // DexScreener prices the first token, in dollars and in the second one
  const first = finite(pool.priceUsd);
  const inSecond = finite(pool.priceNative);
  const price = base ? first : first !== undefined && inSecond ? first / inSecond : undefined;
  const total = finite(pool.liquidity?.usd) ?? 0;
  const own = finite(pool.liquidity?.[base ? 'base' : 'quote']);
  const most = own !== undefined && price !== undefined ? own * price * OWN_SIDE_TIMES : total;
  const volume = finite(pool.volume?.h24);
  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
  return {
    symbol: text(token.symbol),
    name: text(token.name) || text(token.symbol),
    liquidityUsd: Math.min(total, most),
    ...(volume ? { volumeUsd: volume } : {}),
    ...(price !== undefined && price > 0 ? { priceUsd: price } : {}),
    lopsided: most < total,
    known: typeof other?.address === 'string' && knownToken(chainId, other.address.toLowerCase()),
  };
}

/**
 * The best pool of each asked token in an answer of DexScreener ("tokens/v1": one pool per token; "token-pairs/v1": all
 * of one token). `unsure` are those that may have a better pool than the answer tells: theirs is against a token nobody
 * knows, or lopsided. A token in neither has no pool.
 */
export function bestPools(raw: unknown, chainId: string, asked: readonly string[]): { best: Map<string, PoolSide>; unsure: ReadonlySet<string> } {
  if (!Array.isArray(raw)) throw new Error('unerwartete Antwort');
  const best = new Map<string, PoolSide>();
  const unsure = new Set<string>();
  for (const pair of raw) {
    for (const address of new Set([pair?.baseToken?.address, pair?.quoteToken?.address].map((each) => String(each).toLowerCase()))) {
      const side = asked.includes(address) ? poolSide(pair, chainId, address) : undefined;
      if (!side) continue;
      if (!side.known || side.lopsided) unsure.add(address);
      if (side.known && side.liquidityUsd >= (best.get(address)?.liquidityUsd ?? 0)) best.set(address, side);
    }
  }
  return { best, unsure };
}
