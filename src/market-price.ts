// The market's dollar price of a token from DexScreener (price of the pool with the most money behind it), for tokens the
// pools the app looks at itself (prices.ts) do not price, or only with next to no money in them.
import { isDollarAt } from './fund-tokens.ts';
import { GECKO_API, V4_UNLISTED } from './gecko-networks.ts';
import { NoConnectionError, busyCause } from './no-connection.ts';
import { geckoTokenPath, readGeckoPools } from './pool-factories.ts';
import { WORD_USD, knownWeth } from './prices.ts';
import { type PoolSide, SOLANA, isUnpriced, poolSide } from './screener.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from './pool-sources.ts';
import { SOLANA_DOLLARS, WSOL_MINT } from './solana/programs.ts';
import { sleep } from './timers.ts';

export interface MarketQuote {
  usd: number;
  /** The money behind it in the pool it comes from (PoolSide.provenUsd). */
  liquidityUsd: number;
}

/**
 * The market's price of a token of one chain, not older than `maxAgeMs` (a minute by default); undefined if the market
 * does not know it, throws if it does not answer. `doubted`: a pool (address or V4 id) whose own price is in question:
 * what the others say, undefined if there is none, or none worth its word against that pool.
 */
export type MarketPrice = (address: string, maxAgeMs?: number, doubted?: string) => Promise<MarketQuote | undefined>;

/** A pool of a token as DexScreener lists it, or GeckoTerminal where DexScreener is blind. */
export interface MarketPool {
  /** Pool contract, at Uniswap V4 the pool's id (small letters). */
  address: string;
  /** Its two tokens in small letters (Uniswap V4's native coin: the zero address). */
  tokens: [string, string];
  liquidityUsd: number;
  /** When it was created or, as DexScreener sees it, first traded (ms). */
  createdAt?: number;
}

type Get = (url: string) => Promise<{ status: number; body: string }>;

/** A pool of a token whose price counts. */
interface Side extends MarketQuote {
  pool: string;
  against: PoolSide['against'];
  /** Somebody traded there in the last hour, in the last six hours. */
  fresh: boolean;
  lively: boolean;
}

/** A price is asked again after this time, a token without one after the longer one. */
const PRICE_MS = 60_000;
const UNKNOWN_MS = 10 * 60_000;
/** The price of a coin others are reckoned with (nowUsd) may be this old, and so many pools are asked for their word at most. */
const COIN_MS = 5 * 60_000;
const MOST_WORDS = 3;
/** The pools of a token change slowly: which it has is asked again after this time. */
const POOLS_MS = 10 * 60_000;
/** After an error (rate limit, no network) no further question for this long, twice as long after each further one. */
const PAUSE_MS = 30_000;
const MAX_PAUSE_MS = 10 * 60_000;
/** The bot waits for these prices: no longer than this. */
const ANSWER_MS = 6_000;
/** So long for what GeckoTerminal adds to DexScreener's pools; what comes later is there for the next question. */
const BESIDE_MS = 2_500;
/** A price that cannot be read again stays this long: better than none, or than the one of a pool with nothing in it. */
const KEEP_MS = 60 * 60_000;
/** A pool with less money in it than this says nothing about a price. */
const MIN_LIQUIDITY_USD = 1_000;
/**
 * A pool with less than this part of the money of one in doubt says nothing about it, unless it holds WORD_USD. Nor does
 * one nobody traded in for six hours: on 31.12.2026 a third of those were more than 2 % off, as moving a price back where
 * hardly any money lies earns nobody anything, but only one in thirty of those with a trade.
 */
const WORD_AGAINST = 0.1;

const READERS = new WeakMap<Get, MarketPrices>();

/** One reader for all chains and bots that share a way to fetch: each token is asked once a minute at most. */
export function marketPrices(get: Get): MarketPrices {
  let reader = READERS.get(get);
  if (!reader) READERS.set(get, (reader = new MarketPrices(get)));
  return reader;
}

export class MarketPrices {
  private readonly known = new Map<string, { at: number; sides: readonly Side[] }>();
  private readonly asking = new Map<string, Promise<readonly Side[]>>();
  private readonly pools = new Map<string, { at: number; pools: MarketPool[] }>();
  private readonly geckoAsked = new Map<string, { at: number; pools: Promise<readonly MarketPool[]>; silent: boolean }>();
  /** Tokens whose pools DexScreener was asked for. */
  private readonly asked = new Set<string>();
  private pausedUntil = 0;
  private pauseMs = PAUSE_MS;

  constructor(
    private readonly get: Get,
    private readonly now: () => number = Date.now,
  ) {}

  /** The market of a chain ("solana" for Solana); undefined where DexScreener does not know the chain. */
  on(chainId: string): MarketPrice | undefined {
    if (chainId === SOLANA) return (mint, maxAgeMs, doubted) => this.quote(SOLANA, mint, maxAgeMs, doubted?.toLowerCase());
    return DEXSCREENER_CHAINS[chainId] ? (address, maxAgeMs, doubted) => this.quote(chainId, address.toLowerCase(), maxAgeMs, doubted?.toLowerCase()) : undefined;
  }

  /** The pools of a token, the one with the most money first (at most 50); none where the market does not answer. */
  async poolsOf(chainId: string, token: string): Promise<readonly MarketPool[]> {
    const address = token.toLowerCase();
    if (!DEXSCREENER_CHAINS[chainId]) return this.geckoPools(chainId, address);
    if (!V4_UNLISTED.has(chainId)) return this.listedPools(chainId, address);
    return mergedPools(...(await Promise.all([this.listedPools(chainId, address), Promise.race([this.geckoPools(chainId, address), sleep(BESIDE_MS).then(() => [])])])));
  }

  /** What DexScreener lists. */
  private async listedPools(chainId: string, address: string): Promise<readonly MarketPool[]> {
    const key = `${chainId}:${address}`;
    const kept = this.pools.get(key);
    if (kept && this.now() - kept.at < POOLS_MS) return kept.pools;
    // the same answer has the price: it is kept with it
    this.asked.add(key);
    await this.sides(chainId, address, 0).catch(() => undefined);
    return this.pools.get(key)?.pools ?? [];
  }

  /** Nobody knows which pools a token has: a service that names them did not answer when it was asked last, or not yet. */
  silentAbout(chainId: string, token: string): boolean {
    const key = `${chainId}:${token.toLowerCase()}`;
    return (!this.pools.has(key) && this.asked.has(key)) || this.geckoAsked.get(key)?.silent === true;
  }

  /** The same from GeckoTerminal where DexScreener is blind (X Layer, V4_UNLISTED); asked again soon where it does not answer. */
  private geckoPools(chainId: string, token: string): Promise<readonly MarketPool[]> {
    const path = geckoTokenPath(chainId, token);
    if (!path) return Promise.resolve([]);
    const key = `${chainId}:${token}`;
    const last = this.geckoAsked.get(key);
    if (last && this.now() - last.at < POOLS_MS) return last.pools;
    const entry = { at: this.now(), pools: Promise.resolve<readonly MarketPool[]>([]), silent: last?.silent ?? true };
    entry.pools = this.readGecko(chainId, `${GECKO_API}${path}`).then(
      (pools) => {
        entry.silent = false;
        return pools;
      },
      () => {
        entry.at = this.now() - POOLS_MS + PAUSE_MS;
        return last?.pools ?? [];
      },
    );
    this.geckoAsked.set(key, entry);
    return entry.pools;
  }

  private async readGecko(chainId: string, url: string): Promise<MarketPool[]> {
    const answer = await Promise.race([this.get(url), sleep(ANSWER_MS).then(() => undefined)]);
    if (answer?.status !== 200) throw new NoConnectionError('GeckoTerminal antwortet nicht');
    return [...readGeckoPools(chainId, parsed(answer.body))]
      .map(([address, { symbols, tvlUsd, createdAt }]): MarketPool => ({ address, tokens: [...symbols.keys()] as [string, string], liquidityUsd: tvlUsd, ...(createdAt ? { createdAt } : {}) }))
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  }

  private async quote(chainId: string, address: string, maxAgeMs?: number, doubted?: string): Promise<MarketQuote | undefined> {
    const sides = await this.sides(chainId, address, maxAgeMs);
    if (doubted === undefined) {
      const [side] = sides;
      if (!side) return undefined;
      const known = side.fresh && isGasCoin(chainId, side.against.token);
      return { usd: known ? side.usd : ((await this.nowUsd(chainId, side).catch(() => undefined)) ?? side.usd), liquidityUsd: side.liquidityUsd };
    }
    const own = sides.find(({ pool }) => pool === doubted);
    const others = sides.filter((side) => side !== own && side.lively && (!own || side.liquidityUsd >= Math.min(WORD_USD, WORD_AGAINST * own.liquidityUsd)));
    // those against a main coin first: the others need a second price that hangs on fewer pools
    let silence: unknown;
    for (const side of [...others.filter(({ against }) => against.main), ...others.filter(({ against }) => !against.main)].slice(0, MOST_WORDS)) {
      try {
        const usd = await this.nowUsd(chainId, side);
        if (usd !== undefined) return { usd, liquidityUsd: side.liquidityUsd };
      } catch (error) {
        silence ??= error;
      }
    }
    if (silence) throw silence;
    return undefined;
  }

  /**
   * What a pool pays for the token, at the price its other token has now. DexScreener's dollars are those of the last
   * trade: on 31.12.2026 they were 3.5 % wrong in the middle where nobody had traded for six hours, as ETH had moved
   * since, and in a pool against a share or a wrapped coin those of that one were old even where many trade (WETH at
   * 1,657 instead of 1,586 $ against WBTC). Undefined where nobody prices the other token against a dollar or the gas coin.
   */
  private async nowUsd(chainId: string, { usd, against: { token, ratio } }: Side): Promise<number | undefined> {
    if (ratio === undefined) return usd;
    const now = await this.coinUsd(chainId, token);
    return now === undefined ? undefined : ratio * now;
  }

  /** What a coin costs that others are reckoned with: one dollar, or by its fullest pool against one, or against the gas coin. */
  private async coinUsd(chainId: string, token: string): Promise<number | undefined> {
    if (chainId === SOLANA ? SOLANA_DOLLARS.has(token) : isDollarAt(chainId, token, '')) return 1;
    const coin = chainId === SOLANA ? token : (/^0x0{40}$/.test(token) ? knownWeth(chainId) : token)?.toLowerCase();
    if (!coin) return undefined;
    const sides = (await this.sides(chainId, coin, COIN_MS)).filter(({ lively, against }) => lively && against.ratio !== undefined);
    const direct = sides.find(({ against }) => (chainId === SOLANA ? SOLANA_DOLLARS.has(against.token) : isDollarAt(chainId, against.token, '')));
    if (direct) return direct.against.ratio;
    const side = isGasCoin(chainId, coin) ? undefined : sides.find(({ against }) => isGasCoin(chainId, against.token));
    return side && this.nowUsd(chainId, side);
  }

  /** The pools that name a price of the token, the one with the most money behind it first. */
  private sides(chainId: string, address: string, maxAgeMs = PRICE_MS): Promise<readonly Side[]> {
    const key = `${chainId}:${address}`;
    const last = this.known.get(key);
    if (last && this.now() - last.at < (last.sides.length ? maxAgeMs : UNKNOWN_MS)) return Promise.resolve(last.sides);
    let asked = this.asking.get(key);
    if (!asked) {
      asked = this.read(chainId, address)
        .then((sides) => {
          this.known.set(key, { at: this.now(), sides });
          return sides;
        })
        .catch((error: unknown) => {
          if (last?.sides.length && this.now() - last.at < KEEP_MS) return last.sides;
          throw error;
        })
        .finally(() => this.asking.delete(key));
      this.asking.set(key, asked);
    }
    return asked;
  }

  private async read(chainId: string, address: string): Promise<Side[]> {
    if (this.now() < this.pausedUntil) throw new NoConnectionError('DexScreener antwortet gerade nicht');
    let raw: unknown;
    try {
      const answer = await Promise.race([
        this.get(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId] ?? chainId}/${address}`),
        sleep(ANSWER_MS).then(() => undefined),
      ]);
      if (!answer) throw new NoConnectionError('DexScreener antwortet nicht');
      if (answer.status !== 200) throw new Error(`DexScreener antwortet mit HTTP ${answer.status}`, busyCause(answer.status));
      raw = parsed(answer.body);
      this.pauseMs = PAUSE_MS;
    } catch (error) {
      this.pausedUntil = this.now() + this.pauseMs;
      this.pauseMs = Math.min(MAX_PAUSE_MS, this.pauseMs * 2);
      throw error;
    }
    if (!Array.isArray(raw)) throw new Error('unerwartete Antwort von DexScreener');
    this.pools.set(`${chainId}:${address}`, { at: this.now(), pools: marketPools(raw) });
    return raw
      .flatMap((pair) => {
        const side = poolSide(pair, chainId, address.toLowerCase());
        if (!side?.counts || side.priceUsd === undefined || side.provenUsd < MIN_LIQUIDITY_USD) return [];
        const trades = ({ buys, sells }: { buys?: number; sells?: number }) => (buys ?? 0) + (sells ?? 0) > 0;
        return [
          {
            pool: String(pair.pairAddress).toLowerCase(),
            usd: side.priceUsd,
            liquidityUsd: side.provenUsd,
            held: side.liquidityUsd,
            against: side.against,
            fresh: trades(pair.txns?.h1 ?? {}),
            // (an answer that does not say it silences nobody)
            lively: !pair.txns?.h6 || trades(pair.txns.h6),
          },
        ];
      })
      .sort((a, b) => b.liquidityUsd - a.liquidityUsd || b.held - a.held);
  }
}

/** The coin a chain's gas is paid in, wrapped or not (Uniswap V4: address zero). */
function isGasCoin(chainId: string, token: string): boolean {
  return chainId === SOLANA ? token === WSOL_MINT : /^0x0{40}$/.test(token) || token.toLowerCase() === knownWeth(chainId)?.toLowerCase();
}

/** An answer that is no JSON comes from something on the way there (a login page of a hotel's network), not from the service. */
function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new NoConnectionError('Der Kursdienst antwortet mit etwas anderem als Kursen');
  }
}

/** Two lists of a token's pools as one: the first one's numbers, the second one's pools it does not have. */
export function mergedPools(first: readonly MarketPool[], second: readonly MarketPool[]): MarketPool[] {
  const known = new Set(first.map((pool) => pool.address));
  return [...first, ...second.filter((pool) => !known.has(pool.address))].sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}

/** The pools of an answer of DexScreener. */
export function marketPools(raw: unknown): MarketPool[] {
  if (!Array.isArray(raw)) return [];
  const pools: MarketPool[] = [];
  for (const pair of raw as { pairAddress?: unknown; baseToken?: { address?: unknown }; quoteToken?: { address?: unknown }; liquidity?: { usd?: unknown }; pairCreatedAt?: unknown }[]) {
    const [address, base, quote] = [pair?.pairAddress, pair?.baseToken?.address, pair?.quoteToken?.address].map((value) => (typeof value === 'string' ? value.toLowerCase() : ''));
    const liquidityUsd = Number(pair?.liquidity?.usd);
    // (the money in one it has no price for says the directory)
    if (isUnpriced(pair)) continue;
    if (!/^0x([0-9a-f]{40}|[0-9a-f]{64})$/.test(address!) || !/^0x[0-9a-f]{40}$/.test(base!) || !/^0x[0-9a-f]{40}$/.test(quote!)) continue;
    const createdAt = Number(pair.pairCreatedAt);
    pools.push({ address: address!, tokens: [base!, quote!], liquidityUsd: Number.isFinite(liquidityUsd) ? liquidityUsd : 0, ...(createdAt > 0 ? { createdAt } : {}) });
  }
  return pools.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
