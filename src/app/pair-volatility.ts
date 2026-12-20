// Annual volatility of the price of a pool's pair, from hourly candles of Hyperliquid over the last 7 days (its
// perpetual markets follow the spot price closely and trade around the clock). Stablecoins count as a flat dollar;
// a token Hyperliquid has no market for leaves the pair unknown. Each coin's candles are kept an hour.
import type { ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';
import { isStableSymbol } from '../prices.ts';
import { hyperliquidCandleRequest, hyperliquidCoin, parseHyperliquidCandles } from '../trading/candles.ts';
import { pairVolatility } from '../range-economics.ts';

/** Hourly candles of a week. */
const HOURS = 7 * 24;
const KEEP_MS = 60 * 60_000;
/** Two stablecoins of the same currency hardly move against each other: a small volatility, not none. */
export const STABLE_PAIR_VOLATILITY = 0.02;

export type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export class PairVolatility {
  private readonly closes = new Map<string, { at: number; closes: Promise<number[] | undefined> }>();

  constructor(
    private readonly request: Requester,
    private readonly now: () => number = Date.now,
  ) {}

  /** Volatility of token0 in token1 (or the other way round: the same), undefined if unknown. */
  async of(symbol0: string, symbol1: string): Promise<number | undefined> {
    const stable0 = isStableSymbol(symbol0);
    const stable1 = isStableSymbol(symbol1);
    if (stable0 && stable1) return STABLE_PAIR_VOLATILITY;
    const coin0 = stable0 ? undefined : hyperliquidCoin(symbol0);
    const coin1 = stable1 ? undefined : hyperliquidCoin(symbol1);
    if ((!stable0 && !coin0) || (!stable1 && !coin1)) return undefined;
    if (coin0 && coin1 && coin0 === coin1) return 0;
    const [a, b] = await Promise.all([coin0 ? this.coin(coin0) : undefined, coin1 ? this.coin(coin1) : undefined]);
    if ((coin0 && !a) || (coin1 && !b)) return undefined;
    // against a stablecoin the pair moves like the token alone
    return a && b ? pairVolatility(a, b, 1) : pairVolatility((a ?? b)!, undefined, 1);
  }

  private coin(coin: string): Promise<number[] | undefined> {
    const kept = this.closes.get(coin);
    if (kept && this.now() - kept.at < KEEP_MS) return kept.closes;
    const closes = this.read(coin);
    this.closes.set(coin, { at: this.now(), closes });
    // a failed read is asked again next time
    void closes.then((value) => {
      if (!value) this.closes.delete(coin);
    });
    return closes;
  }

  private async read(coin: string): Promise<number[] | undefined> {
    try {
      const response = await this.request(hyperliquidCandleRequest(coin, '1h', HOURS, this.now()), 20_000);
      if (response.status !== 200) return undefined;
      const candles = parseHyperliquidCandles(JSON.parse(response.body), '1h', this.now());
      return candles.length >= 24 ? candles.map((candle) => candle.c) : undefined;
    } catch {
      return undefined;
    }
  }
}
