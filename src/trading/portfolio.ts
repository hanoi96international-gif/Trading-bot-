// The portfolio trader (bot kind "portfolio"): holds the large coins while their trend points up and sells them when
// it turns, across the app's chains. One rule, measured on real daily candles of Hyperliquid (December 2026, 33
// coins, 0,3 % costs per swap): each coin gets an equal share of the capital; of that share it holds as much as the
// number of its moving averages (50, 100 and 200 days) the close lies above, so 0, 1/3, 2/3 or all of it. The average
// of three lengths, not the best one: choosing the best length afterwards looked better on the past and worse after
// it (a walk-forward choice of the length lost against the fixed average). On BTC, ETH, BNB, AVAX, HYPE, LINK, AAVE,
// UNI and PAXG from June 2021 on: +64 % at most 46 % below its peak (calm risk, volatility capped at 50 % a year:
// +62 %, at most 30 % below), holding the same coins +15 % at most 79 % below; from 2023 on the rule +120 % (calm
// +88 %), holding +185 % (at most 56 % below); from 2025 on the rule +8 %, holding -44 %. It does not beat holding
// in a strong rise; it cuts the falls. The library of the learning trader (344 entries, chosen per coin) lost on 29
// of 33 coins over the same candles.
// Pure: no network; src/app/bot-runner.ts reads the candles and trades.
import { sma } from './indicators.ts';

/** Where a coin is bought: the token on a chain ("weth": the chain's wrapped gas coin, as the price oracle names it). */
export interface CoinVenue {
  chainId: string;
  token: string;
  symbol: string;
}

export interface PortfolioCoin {
  /** Hyperliquid's name of the coin (its candles come from there). */
  id: string;
  name: string;
  /** Chains it is bought on, the most liquid first. */
  venues: readonly CoinVenue[];
}

const WETH = 'weth';

/**
 * Coins the portfolio trader can hold: large coins with deep pools on the app's chains (addresses as the app's price
 * oracle knows them, src/prices.ts, and the token list). Wrapped tokens, not the gas coin itself: what the bot holds
 * stays apart from the gas the wallet needs.
 */
export const PORTFOLIO_COINS: readonly PortfolioCoin[] = [
  {
    id: 'BTC',
    name: 'Bitcoin',
    venues: [
      { chainId: '8453', token: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', symbol: 'cbBTC' },
      { chainId: '42161', token: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', symbol: 'WBTC' },
      { chainId: '1', token: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', symbol: 'WBTC' },
      { chainId: '56', token: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', symbol: 'BTCB' },
      { chainId: '10', token: '0x68f180fcCe6836688e9084f035309E29Bf0A2095', symbol: 'WBTC' },
      { chainId: '137', token: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6', symbol: 'WBTC' },
      { chainId: '43114', token: '0x152b9d0FdC40C096757F570A51E494bd4b943E50', symbol: 'BTC.b' },
      { chainId: '999', token: '0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463', symbol: 'UBTC' },
    ],
  },
  {
    id: 'ETH',
    name: 'Ethereum',
    venues: [
      { chainId: '8453', token: WETH, symbol: 'WETH' },
      { chainId: '42161', token: WETH, symbol: 'WETH' },
      { chainId: '1', token: WETH, symbol: 'WETH' },
      { chainId: '10', token: WETH, symbol: 'WETH' },
      { chainId: '130', token: WETH, symbol: 'WETH' },
      { chainId: '57073', token: WETH, symbol: 'WETH' },
      { chainId: '4663', token: WETH, symbol: 'WETH' },
      { chainId: '56', token: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', symbol: 'ETH' },
      { chainId: '137', token: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', symbol: 'WETH' },
      { chainId: '43114', token: '0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB', symbol: 'WETH.e' },
      { chainId: '999', token: '0xBe6727B535545C67d5cAa73dEa54865B92CF7907', symbol: 'UETH' },
    ],
  },
  { id: 'BNB', name: 'BNB', venues: [{ chainId: '56', token: WETH, symbol: 'WBNB' }] },
  { id: 'AVAX', name: 'Avalanche', venues: [{ chainId: '43114', token: WETH, symbol: 'WAVAX' }] },
  { id: 'HYPE', name: 'Hyperliquid', venues: [{ chainId: '999', token: WETH, symbol: 'WHYPE' }] },
  {
    id: 'LINK',
    name: 'Chainlink',
    venues: [
      { chainId: '56', token: '0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD', symbol: 'LINK' },
      { chainId: '1', token: '0x514910771AF9Ca656af840dff83E8264EcF986CA', symbol: 'LINK' },
      { chainId: '137', token: '0x53E0bca35eC356BD5ddDFebbD1Fc0fD03FaBad39', symbol: 'LINK' },
      { chainId: '42161', token: '0xf97f4df75117a78c1A5a0DBb814Af92458539FB4', symbol: 'LINK' },
    ],
  },
  {
    id: 'AAVE',
    name: 'Aave',
    venues: [
      { chainId: '8453', token: '0x63706e401c06ac8513145b7687A14804d17f814b', symbol: 'AAVE' },
      { chainId: '43114', token: '0x63a72806098Bd3D9520cC43356dD78afe5D386D9', symbol: 'AAVE.e' },
      { chainId: '1', token: '0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9', symbol: 'AAVE' },
      { chainId: '42161', token: '0xba5DdD1f9d7F570dc94a51479a000E3BCE967196', symbol: 'AAVE' },
    ],
  },
  {
    id: 'UNI',
    name: 'Uniswap',
    venues: [
      { chainId: '1', token: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', symbol: 'UNI' },
      { chainId: '8453', token: '0xc3De830EA07524a0761646a6a4e4be0e114a3C83', symbol: 'UNI' },
      { chainId: '42161', token: '0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0', symbol: 'UNI' },
      { chainId: '130', token: '0x8f187aA05619a017077f5308904739877ce9eA21', symbol: 'UNI' },
    ],
  },
  {
    id: 'PAXG',
    name: 'Gold (PAX Gold)',
    venues: [
      { chainId: '1', token: '0x45804880De22913dAFE09f4980848ECE6EcbAf78', symbol: 'PAXG' },
      { chainId: '8453', token: '0xe904AEA5E1b110c9174728fA2efFc8aeD19E98Ef', symbol: 'PAXG' },
    ],
  },
  { id: 'AERO', name: 'Aerodrome', venues: [{ chainId: '8453', token: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', symbol: 'AERO' }] },
  { id: 'ARB', name: 'Arbitrum', venues: [{ chainId: '42161', token: '0x912CE59144191C1204E64559FE8253a0e49E6548', symbol: 'ARB' }] },
  { id: 'OP', name: 'Optimism', venues: [{ chainId: '10', token: '0x4200000000000000000000000000000000000042', symbol: 'OP' }] },
  { id: 'CAKE', name: 'PancakeSwap', venues: [{ chainId: '56', token: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', symbol: 'CAKE' }] },
  { id: 'POL', name: 'Polygon', venues: [{ chainId: '137', token: WETH, symbol: 'WPOL' }] },
  { id: 'MNT', name: 'Mantle', venues: [{ chainId: '5000', token: WETH, symbol: 'WMNT' }] },
];

/** The coins a new portfolio trader holds: the large ones and gold (on the past, the rule worked best with them). */
export const DEFAULT_PORTFOLIO_COINS: readonly string[] = ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG'];

export function portfolioCoin(id: string): PortfolioCoin | undefined {
  return PORTFOLIO_COINS.find((coin) => coin.id === id);
}

/** "weth": the venue's token is the chain's wrapped gas coin. */
export function isWrappedGas(venue: CoinVenue): boolean {
  return venue.token === WETH;
}

/** Lengths of the moving averages (days). */
export const TREND_DAYS: readonly number[] = [50, 100, 200];
/** A coin needs this many daily closes before it counts (the shortest average and some more). */
export const MIN_DAYS = 101;
/** Days of the volatility (annualised spread of the daily log returns). */
export const VOL_DAYS = 30;
/** Calm risk: a coin's position is cut so its volatility counts as at most this (50 % a year). */
export const CALM_VOL_TARGET = 0.5;
/** A coin's holding changes only once its target is this share of its slot away from what it holds. */
export const REBALANCE_BAND = 0.25;
/** Costs per swap the review counts (pool fee, price impact, gas). */
export const PORTFOLIO_COST_PER_SIDE = 0.003;
/** Daily closes the bot keeps per coin (the longest average and the volatility, with room). */
export const KEPT_DAYS = 400;
/** Daily candles read for the review of a new bot (about three years after the warm-up). */
export const REVIEW_DAYS = 1300;

export type PortfolioRisk = 'calm' | 'normal';

export const PORTFOLIO_RISK_NAMES: Record<PortfolioRisk, string> = {
  calm: 'Ruhig (Schwankung begrenzt)',
  normal: 'Normal',
};

/** What the rule says about one coin after the close of a day. */
export interface CoinSignal {
  coin: string;
  /** Time of the daily candle (its open, UTC). */
  t: number;
  close: number;
  /** Averages the close lies above, and of how many (fewer than three while a coin is young). */
  up: number;
  of: number;
  /** Annualised volatility of the last 30 days. */
  vol?: number;
  /** Change over 30 days. */
  change30?: number;
  /** Share of the capital the bot wants in this coin (0 … 1/number of coins). */
  weight: number;
}

function annualVol(closes: ArrayLike<number>, i: number): number | undefined {
  if (i < VOL_DAYS) return undefined;
  let s1 = 0;
  let s2 = 0;
  for (let k = i - VOL_DAYS + 1; k <= i; k++) {
    const r = Math.log(closes[k]! / closes[k - 1]!);
    s1 += r;
    s2 += r * r;
  }
  const variance = Math.max(0, s2 / VOL_DAYS - (s1 / VOL_DAYS) ** 2);
  return Math.sqrt(variance * 365);
}

/** The share of one coin from its trend (and its volatility with the calm risk). */
export function weightOf(up: number, of: number, vol: number | undefined, share: number, risk: PortfolioRisk): number {
  if (!(of > 0) || !(share > 0)) return 0;
  let weight = share * (up / of);
  if (risk === 'calm' && vol !== undefined && vol > CALM_VOL_TARGET) weight *= CALM_VOL_TARGET / vol;
  return weight;
}

/** Averages of a series, computed once (the review walks over all days). */
class Series {
  readonly averages: Float64Array[];
  constructor(readonly closes: Float64Array) {
    this.averages = TREND_DAYS.map((n) => sma(closes, n));
  }
  /** Signal at day `i` (its close): undefined while too young. */
  signal(i: number, share: number, risk: PortfolioRisk): { up: number; of: number; vol?: number; weight: number } | undefined {
    if (i + 1 < MIN_DAYS) return undefined;
    let up = 0;
    let of = 0;
    for (const avg of this.averages) {
      const value = avg[i]!;
      if (!Number.isFinite(value)) continue;
      of++;
      if (this.closes[i]! > value) up++;
    }
    if (!of) return undefined;
    const vol = annualVol(this.closes, i);
    return { up, of, vol, weight: weightOf(up, of, vol, share, risk) };
  }
}

/** Daily closes of a coin, oldest first ([open time, close]). */
export type DailyCloses = readonly (readonly [number, number])[];

/** The signals after the newest close of each coin (coins with too few days get none). */
export function portfolioSignals(closes: ReadonlyMap<string, DailyCloses>, coins: readonly string[], risk: PortfolioRisk): CoinSignal[] {
  const share = coins.length ? 1 / coins.length : 0;
  const out: CoinSignal[] = [];
  for (const coin of coins) {
    const rows = closes.get(coin);
    if (!rows || rows.length < MIN_DAYS) continue;
    const series = new Series(Float64Array.from(rows, (row) => row[1]));
    const i = rows.length - 1;
    const signal = series.signal(i, share, risk);
    if (!signal) continue;
    const change30 = i >= 30 ? rows[i]![1] / rows[i - 30]![1] - 1 : undefined;
    out.push({ coin, t: rows[i]![0], close: rows[i]![1], ...signal, change30 });
  }
  return out;
}

/** A change of one coin's holding that the rule wants. */
export interface PortfolioMove {
  coin: string;
  action: 'buy' | 'sell';
  /** Dollars to buy, or the share of the holding to sell (0 … 1). */
  usd: number;
  share: number;
  /** "Trend 3/3 → 2/3". */
  why: string;
}

/**
 * What to buy and sell now: each coin's target (weight × capital) against what it holds. A coin changes only once
 * the gap is a quarter of its slot (fewer swaps for the same result), and never for less than `minUsd`; a coin whose
 * target is 0 is sold whole. Sells come first (their money pays the buys).
 */
export function portfolioMoves(args: {
  signals: readonly CoinSignal[];
  coins: readonly string[];
  /** Value of each coin's holding now (dollars). */
  held: ReadonlyMap<string, number>;
  /** Capital: free money plus the value of the holdings. */
  equityUsd: number;
  minUsd: number;
  /** Sell everything (the kill switch). */
  sellAll?: boolean;
}): PortfolioMove[] {
  const { signals, coins, held, equityUsd, minUsd } = args;
  const share = coins.length ? 1 / coins.length : 0;
  const slot = share * equityUsd;
  const sells: PortfolioMove[] = [];
  const buys: PortfolioMove[] = [];
  const bySignal = new Map(signals.map((signal) => [signal.coin, signal]));
  for (const coin of new Set([...coins, ...held.keys()])) {
    const value = held.get(coin) ?? 0;
    const signal = bySignal.get(coin);
    // a coin the bot no longer trades (taken out of its list) or the kill switch: sold whole
    const target = args.sellAll || !coins.includes(coin) ? 0 : signal ? signal.weight * equityUsd : undefined;
    // without a signal (no candles today) the holding stays as it is
    if (target === undefined) continue;
    const trend = signal ? `Trend ${signal.up}/${signal.of}` : 'nicht mehr in der Liste';
    if (target <= 0) {
      if (value >= Math.min(minUsd, 1)) sells.push({ coin, action: 'sell', usd: value, share: 1, why: args.sellAll ? 'Not-Stopp' : `${trend}: verkaufen` });
      continue;
    }
    const gap = target - value;
    if (Math.abs(gap) < Math.max(minUsd, REBALANCE_BAND * slot)) continue;
    if (gap > 0) buys.push({ coin, action: 'buy', usd: gap, share: 0, why: `${trend}: Ziel ${Math.round((target / Math.max(slot, 1e-9)) * 100)} % des Anteils` });
    else sells.push({ coin, action: 'sell', usd: -gap, share: value > 0 ? Math.min(1, -gap / value) : 0, why: `${trend}: Ziel ${Math.round((target / Math.max(slot, 1e-9)) * 100)} % des Anteils` });
  }
  sells.sort((a, b) => b.usd - a.usd);
  buys.sort((a, b) => b.usd - a.usd);
  return [...sells, ...buys];
}

// --- review --------------------------------------------------------------------------------------------------------

export interface PortfolioReview {
  from: number;
  to: number;
  days: number;
  /** The rule after costs, and holding the same coins (equal shares at the start, coins that came later as they came). */
  total: number;
  hold: number;
  maxDrawdown: number;
  holdDrawdown: number;
  /** Return per calendar year of the rule. */
  years: [number, number][];
  /** Coins bought or sold (each change of a holding counts). */
  trades: number;
  /** Average share of the capital in coins. */
  exposure: number;
  coins: number;
  /** Equity of the rule over time ([time, equity]), thinned. */
  curve: [number, number][];
}

/**
 * The rule over the past, as the bot would have traded it: each day's weights from the closes up to the day before,
 * swaps at the day's open (close of the day before) with the costs per side, the band as live. `startAt`: first day
 * of the review (the averages need the days before it).
 */
export function reviewPortfolio(closes: ReadonlyMap<string, DailyCloses>, coins: readonly string[], risk: PortfolioRisk, costPerSide = PORTFOLIO_COST_PER_SIDE, startAt?: number, curvePoints = 120): PortfolioReview | undefined {
  const share = coins.length ? 1 / coins.length : 0;
  const data = coins
    .map((coin) => {
      const rows = closes.get(coin) ?? [];
      const index = new Map<number, number>();
      rows.forEach((row, i) => index.set(row[0], i));
      return { coin, rows, index, series: new Series(Float64Array.from(rows, (row) => row[1])) };
    })
    .filter((entry) => entry.rows.length >= MIN_DAYS);
  if (!data.length) return undefined;
  const days = [...new Set(data.flatMap((entry) => entry.rows.map((row) => row[0])))].sort((a, b) => a - b);
  // the review starts once the first coin has its averages (or at `startAt`)
  const firstReady = Math.min(...data.map((entry) => entry.rows[MIN_DAYS - 1]![0]));
  const start = Math.max(firstReady, startAt ?? 0);
  const timeline = days.filter((t) => t > start);
  if (timeline.length < 30) return undefined;
  const held = new Map<string, number>();
  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  let trades = 0;
  let exposureSum = 0;
  const curve: [number, number][] = [];
  const years = new Map<number, [number, number]>();
  // holding: equal dollars in each coin that has a price at the start, coins that start later join with equal money
  const holdStart = new Map<string, number>();
  let holdValue = 1;
  let holdPeak = 1;
  let holdDrawdown = 0;
  for (const t of timeline) {
    const want = new Map<string, number>();
    for (const entry of data) {
      const i = entry.index.get(t);
      if (i === undefined || i < 1) continue;
      const signal = entry.series.signal(i - 1, share, risk);
      if (!signal) continue;
      let weight = signal.weight;
      const old = held.get(entry.coin) ?? 0;
      if (weight > 0 && old > 0 && Math.abs(weight - old) < REBALANCE_BAND * share) weight = old;
      if (weight > 0) want.set(entry.coin, weight);
    }
    let turnover = 0;
    for (const coin of new Set([...held.keys(), ...want.keys()])) {
      const change = Math.abs((want.get(coin) ?? 0) - (held.get(coin) ?? 0));
      if (change > 1e-12) trades++;
      turnover += change;
    }
    equity *= 1 - turnover * costPerSide;
    held.clear();
    for (const [coin, weight] of want) held.set(coin, weight);
    let ret = 0;
    let invested = 0;
    let holdRet = 0;
    let holdCount = 0;
    for (const entry of data) {
      const i = entry.index.get(t);
      if (i === undefined || i < 1) continue;
      const r = entry.rows[i]![1] / entry.rows[i - 1]![1] - 1;
      const weight = held.get(entry.coin) ?? 0;
      ret += weight * r;
      invested += weight;
      if (!holdStart.has(entry.coin)) holdStart.set(entry.coin, t);
      holdRet += r;
      holdCount++;
    }
    equity *= 1 + ret;
    exposureSum += invested;
    holdValue *= 1 + (holdCount ? holdRet / holdCount : 0);
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
    holdPeak = Math.max(holdPeak, holdValue);
    holdDrawdown = Math.max(holdDrawdown, 1 - holdValue / holdPeak);
    const year = new Date(t).getUTCFullYear();
    const span = years.get(year);
    if (span) span[1] = equity;
    else years.set(year, [curve.length ? curve[curve.length - 1]![1] : 1, equity]);
    curve.push([t, equity]);
  }
  const step = Math.max(1, Math.ceil(curve.length / curvePoints));
  const thin = curve.filter((_, i) => i % step === 0 || i === curve.length - 1).map(([t, value]): [number, number] => [t, round(value)]);
  return {
    from: timeline[0]!,
    to: timeline[timeline.length - 1]!,
    days: timeline.length,
    total: round(equity - 1),
    hold: round(holdValue - 1),
    maxDrawdown: round(maxDrawdown),
    holdDrawdown: round(holdDrawdown),
    years: [...years].map(([year, [from, to]]): [number, number] => [year, round(to / from - 1)]),
    trades,
    exposure: round(exposureSum / timeline.length),
    coins: data.length,
    curve: thin,
  };
}

function round(value: number): number {
  return Number(value.toPrecision(6));
}

/** "Trend 2/3: über dem 50- und 100-Tage-Schnitt". */
export function trendText(signal: Pick<CoinSignal, 'up' | 'of'>): string {
  if (signal.of === 0) return 'noch zu wenige Tage';
  if (signal.up === 0) return `Trend 0/${signal.of}: unter allen Durchschnitten`;
  if (signal.up === signal.of) return `Trend ${signal.up}/${signal.of}: über allen Durchschnitten`;
  return `Trend ${signal.up}/${signal.of}: über ${signal.up} von ${signal.of} Durchschnitten`;
}
