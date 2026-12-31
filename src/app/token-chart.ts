// The price of a token over time, for its page: Hyperliquid's candles for the big coins (one request, no limit in the
// way), else the token's largest pool at GeckoTerminal. A token that only calls itself like a big coin gets its own pool.
import { geckoNetwork } from '../gecko-networks.ts';
import { listedToken } from '../token-list.ts';
import {
  type Candle,
  type Timeframe,
  geckoOhlcvUrl,
  geckoTokenPoolsUrl,
  hyperliquidCandleRequest,
  hyperliquidCoin,
  parseGeckoOhlcv,
  parseGeckoTopPool,
  parseHyperliquidCandles,
} from '../trading/candles.ts';
import type { Requester } from './aggregator.ts';

export type ChartSpan = '24 h' | '7 T' | '30 T' | '1 J';

export const CHART_SPANS: readonly { label: ChartSpan; timeframe: Timeframe; count: number; ms: number }[] = [
  { label: '24 h', timeframe: '1h', count: 25, ms: 86_400_000 },
  { label: '7 T', timeframe: '1h', count: 169, ms: 7 * 86_400_000 },
  { label: '30 T', timeframe: '4h', count: 181, ms: 30 * 86_400_000 },
  { label: '1 J', timeframe: '1d', count: 366, ms: 365 * 86_400_000 },
];

export interface ChartToken {
  chainId: string;
  /** Undefined: the chain's gas coin. */
  address?: string;
  symbol: string;
}

export interface TokenChart {
  /** Time and price in dollars, the oldest first. */
  points: [number, number][];
  source: string;
}

const KEEP_MS = 5 * 60_000;
const FAILED_MS = 30_000;
const TIMEOUT_MS = 20_000;
/** Below this many dollars in its largest pool a line means nothing. */
const MIN_RESERVE_USD = 500;

export class TokenCharts {
  private readonly known = new Map<string, { at: number; chart: Promise<TokenChart | undefined>; failed?: boolean }>();
  private readonly pools = new Map<string, { address: string; name: string } | null>();

  constructor(private readonly request: Requester | undefined, private readonly wrapped: (chainId: string) => string | undefined) {}

  /** The line of a span; undefined when no source knows the token (or none answers). */
  of(token: ChartToken, span: ChartSpan): Promise<TokenChart | undefined> {
    const key = `${token.chainId}:${token.address?.toLowerCase() ?? ''}:${span}`;
    const old = this.known.get(key);
    if (old && Date.now() - old.at < (old.failed ? FAILED_MS : KEEP_MS)) return old.chart;
    const entry: { at: number; chart: Promise<TokenChart | undefined>; failed?: boolean } = { at: Date.now(), chart: this.read(token, span).catch(() => undefined) };
    void entry.chart.then((chart) => {
      entry.failed = chart === undefined;
    });
    this.known.set(key, entry);
    return entry.chart;
  }

  private async read(token: ChartToken, span: ChartSpan): Promise<TokenChart | undefined> {
    if (!this.request) return undefined;
    const { timeframe, count, ms } = CHART_SPANS.find((entry) => entry.label === span)!;
    const now = Date.now();
    const line = (candles: Candle[]): [number, number][] => candles.filter((candle) => candle.t >= now - ms - 3_600_000 && candle.c > 0).map((candle) => [candle.t, candle.c]);
    const coin = coinOf(token);
    if (coin) {
      try {
        const answer = await this.request(hyperliquidCandleRequest(coin, timeframe, count, now), TIMEOUT_MS);
        if (answer.status === 200) {
          // (Hyperliquid counts the tiny ones by the thousand: kPEPE)
          const unit = /^k[A-Z]/.test(coin) ? 1000 : 1;
          const points = line(parseHyperliquidCandles(JSON.parse(answer.body), timeframe, now)).map(([t, price]): [number, number] => [t, price / unit]);
          if (points.length > 1) return { points, source: 'Hyperliquid' };
        }
      } catch {
        // the pool tells it too
      }
    }
    const network = geckoNetwork(token.chainId);
    const address = token.address ?? this.wrapped(token.chainId);
    if (!network || !address) return undefined;
    const pool = await this.poolOf(network, address);
    if (!pool) return undefined;
    const answer = await this.request({ method: 'GET', url: geckoOhlcvUrl(network, pool.address, timeframe, address, count), headers: { accept: 'application/json' } }, TIMEOUT_MS);
    if (answer.status !== 200) return undefined;
    const points = line(parseGeckoOhlcv(JSON.parse(answer.body), timeframe, now));
    return points.length > 1 ? { points, source: `GeckoTerminal, Pool ${pool.name}` } : undefined;
  }

  private async poolOf(network: string, address: string): Promise<{ address: string; name: string } | undefined> {
    const key = `${network}:${address.toLowerCase()}`;
    const known = this.pools.get(key);
    if (known !== undefined) return known ?? undefined;
    const answer = await this.request!({ method: 'GET', url: geckoTokenPoolsUrl(network, address), headers: { accept: 'application/json' } }, TIMEOUT_MS);
    // (404: it knows no pool of the token; everything else is asked again)
    if (answer.status !== 200 && answer.status !== 404) return undefined;
    const top = answer.status === 200 ? parseGeckoTopPool(JSON.parse(answer.body), address) : undefined;
    const pool = top && top.reserveUsd >= MIN_RESERVE_USD ? { address: top.address, name: top.name } : null;
    this.pools.set(key, pool);
    return pool ?? undefined;
  }
}

/** The big coin a token stands for: the gas coin itself, or a token of the app's list (never just by its name). */
export function coinOf(token: ChartToken): string | undefined {
  if (!token.address) return hyperliquidCoin(token.symbol);
  const listed = listedToken(token.chainId, token.address);
  return listed && listed.kind === 'crypto' ? hyperliquidCoin(listed.symbol) : undefined;
}

/** How far a line went: the change and its share, from its first to its last point. */
export function chartChange(chart: TokenChart): { from: number; to: number; share: number; low: number; high: number } {
  const prices = chart.points.map((point) => point[1]);
  const from = prices[0]!;
  const to = prices[prices.length - 1]!;
  return { from, to, share: from > 0 ? to / from - 1 : 0, low: Math.min(...prices), high: Math.max(...prices) };
}
