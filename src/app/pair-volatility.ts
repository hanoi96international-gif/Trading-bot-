// Annual volatility of the price of a pool's pair, from hourly candles of Hyperliquid over the last 7 days (its
// perpetual markets follow the spot price closely and trade around the clock). Stablecoins count as a flat dollar;
// a token Hyperliquid has no market for leaves the pair unknown. Each coin's candles are kept an hour.
import type { ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';
import { currencyNamed } from '../currencies.ts';
import { isStableSymbol } from '../prices.ts';
import { hyperliquidCandleRequest, hyperliquidCoin, parseHyperliquidCandles } from '../trading/candles.ts';
import { pairVolatility } from '../range-economics.ts';

/** Hourly candles of a week. */
const HOURS = 7 * 24;
const KEEP_MS = 60 * 60_000;
/** Two stablecoins of the same currency hardly move against each other: a small volatility, not none. */
export const STABLE_PAIR_VOLATILITY = 0.02;
/**
 * How much the currencies move against the dollar in a year: measured on 30.12.2026 from half a year of the daily rates
 * Chainlink keeps on the chain (exchange-rates.ts); no exchange the app reads has a market for them.
 */
const CURRENCY_VOLATILITY: Readonly<Record<string, number>> = {
  EUR: 0.054, CHF: 0.07, GBP: 0.056, JPY: 0.077, AUD: 0.074, CAD: 0.044, NZD: 0.076, SGD: 0.028, KRW: 0.083, CNY: 0.014, TRY: 0.025, BRL: 0.174, MXN: 0.101, PHP: 0.042, INR: 0.05, PLN: 0.079,
};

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
    const currency0 = currencyNamed(symbol0);
    const currency1 = currencyNamed(symbol1);
    // currencies against the dollar or each other (the livelier of the two tells); none that a coin of crypto is paired with
    if ((stable0 || currency0) && (stable1 || currency1)) {
      if (currency0 === currency1) return STABLE_PAIR_VOLATILITY;
      const moves = [currency0, currency1].map((code) => (code ? (CURRENCY_VOLATILITY[code] ?? NaN) : 0));
      const most = Math.max(...moves);
      return Number.isNaN(most) ? undefined : most;
    }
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
