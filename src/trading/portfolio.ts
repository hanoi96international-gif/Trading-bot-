// The portfolio trader (bot kind "portfolio"): holds the large coins while their trend points up and sells them when
// it turns, across the app's chains. One rule, measured on real daily candles of Hyperliquid (December 2026, 0,3 %
// costs per swap): of its slot each coin holds as much as the number of its moving averages (40, 80 and 160 days)
// the close lies above, so 0, 1/3, 2/3 or all of it; a close changes its side of an average only 2 % beyond it
// (TREND_BAND). The average of three lengths, not the best one: choosing the best length afterwards looked better on
// the past and worse after it. The slots follow the coins' calm: in proportion to 1/volatility of 60 days, at most twice
// the equal share, so gold or Bitcoin hold more than a coin that swings three times as hard.
// Rule 3 (1.52.0) against rule 2 (50, 100 and 200 days without the band), measured 20.12.2026: better in each of the
// 18 reviews (9, 8 and 16 coins, from June 2021, 2023 and 2025, calm and normal), e.g. 9 coins from June 2021 calm
// +93 % at most 29 % below instead of +77 % and 28 %, normal +117 % instead of +74 %, from 2025 +21 % instead of +12 %;
// in each calendar year from 2021 to 2026 on these sets and on 233 of 288 random sets of 8 coins (each year, both
// risks), with 0,1 and 0,5 % costs as well, and with about 40 % fewer swaps. The band alone (1 to 3 %) and the faster
// lengths alone helped too; 5 % and 100/200 days cost. Holding the same 9 coins from June 2021: +23 % at most 79 % below.
// It does not beat holding in a strong rise; it cuts the falls. Fibonacci, RSI, MACD and ADX on top of it did not hold
// up (src/trading/analysis.ts, PORTFOLIO_TOOLS): they inform. The learning trader's library (344 entries, chosen per
// coin) lost on 29 of 33 coins over the same candles.
// Pure: no network; src/app/bot-runner.ts reads the candles and trades.
import { type CoinAnalysis, type DailyRow, analyseCoin, fibSwing, highsLows } from './analysis.ts';
import { adx, macd, rsi, sma } from './indicators.ts';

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
  // the large coins of other chains, as tokens on the app's chains (Binance-Peg on BNB Chain, Coinbase's cbXRP on Base);
  // checked on 18.12.2026: symbol and decimals on the chain, CoinGecko's price of the address, liquidity on DexScreener
  // (from 0.4 Mio. $), Hyperliquid's daily candles since 2020/21
  {
    id: 'XRP',
    name: 'XRP',
    venues: [
      { chainId: '56', token: '0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE', symbol: 'XRP' },
      { chainId: '8453', token: '0xcb585250f852C6c6bf90434AB21A00f02833a4af', symbol: 'cbXRP' },
    ],
  },
  { id: 'SOL', name: 'Solana', venues: [{ chainId: '56', token: '0x570A5D26f7765Ecb712C0924E4De545B89fD43dF', symbol: 'SOL' }] },
  { id: 'DOGE', name: 'Dogecoin', venues: [{ chainId: '56', token: '0xbA2aE424d960c26247Dd6c32edC70B295c744C43', symbol: 'DOGE' }] },
  { id: 'ADA', name: 'Cardano', venues: [{ chainId: '56', token: '0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47', symbol: 'ADA' }] },
  { id: 'LTC', name: 'Litecoin', venues: [{ chainId: '56', token: '0x4338665CBB7B2485A8855A139b75D5e34AB0DB94', symbol: 'LTC' }] },
  { id: 'TRX', name: 'Tron', venues: [{ chainId: '56', token: '0xCE7de646e7208a4Ef112cb6ed5038FA6cC6b12e3', symbol: 'TRX' }] },
  { id: 'DOT', name: 'Polkadot', venues: [{ chainId: '56', token: '0x7083609fCE4d1d8Dc0C979AAb8c869Ea2C873402', symbol: 'DOT' }] },
  { id: 'NEAR', name: 'Near', venues: [{ chainId: '56', token: '0x1Fa4a73a3F0133f0025378af00236f3aBDEE5D63', symbol: 'NEAR' }] },
  { id: 'AERO', name: 'Aerodrome', venues: [{ chainId: '8453', token: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', symbol: 'AERO' }] },
  { id: 'ARB', name: 'Arbitrum', venues: [{ chainId: '42161', token: '0x912CE59144191C1204E64559FE8253a0e49E6548', symbol: 'ARB' }] },
  { id: 'OP', name: 'Optimism', venues: [{ chainId: '10', token: '0x4200000000000000000000000000000000000042', symbol: 'OP' }] },
  { id: 'CAKE', name: 'PancakeSwap', venues: [{ chainId: '56', token: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', symbol: 'CAKE' }] },
  { id: 'POL', name: 'Polygon', venues: [{ chainId: '137', token: WETH, symbol: 'WPOL' }] },
  { id: 'MNT', name: 'Mantle', venues: [{ chainId: '5000', token: WETH, symbol: 'WMNT' }] },
  // DeFi and other tokens of Ethereum, Arbitrum and Base (checked like the ones above; in the app's token list)
  { id: 'ENA', name: 'Ethena', venues: [{ chainId: '1', token: '0x57e114B691Db790C35207b2e685D4A43181e6061', symbol: 'ENA' }] },
  { id: 'LDO', name: 'Lido', venues: [{ chainId: '1', token: '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32', symbol: 'LDO' }] },
  {
    id: 'PENDLE',
    name: 'Pendle',
    venues: [
      { chainId: '42161', token: '0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8', symbol: 'PENDLE' },
      { chainId: '1', token: '0x808507121B80c02388fAd14726482e061B8da827', symbol: 'PENDLE' },
    ],
  },
  { id: 'CRV', name: 'Curve', venues: [{ chainId: '1', token: '0xD533a949740bb3306d119CC777fa900bA034cd52', symbol: 'CRV' }] },
  { id: 'ONDO', name: 'Ondo', venues: [{ chainId: '1', token: '0xfAbA6f8e4a5E8Ab82F62fe7C39859FA577269BE3', symbol: 'ONDO' }] },
  { id: 'ENS', name: 'Ethereum Name Service', venues: [{ chainId: '1', token: '0xC18360217D8F7Ab5e7c516566761Ea12Ce7F9D72', symbol: 'ENS' }] },
  { id: 'FET', name: 'Artificial Superintelligence Alliance', venues: [{ chainId: '1', token: '0xaea46A60368A7bD060eec7DF8CBa43b7EF41Ad85', symbol: 'FET' }] },
  { id: 'INJ', name: 'Injective', venues: [{ chainId: '1', token: '0xe28b3B32B6c345A34Ff64674606124Dd5Aceca30', symbol: 'INJ' }] },
  { id: 'ETHFI', name: 'ether.fi', venues: [{ chainId: '1', token: '0xFe0c30065B384F05761f15d0CC899D4F9F9Cc0eB', symbol: 'ETHFI' }] },
  {
    id: 'MORPHO',
    name: 'Morpho',
    venues: [
      { chainId: '8453', token: '0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842', symbol: 'MORPHO' },
      { chainId: '1', token: '0x58D97B57BB95320F9a05dC918Aef65434969c2B2', symbol: 'MORPHO' },
    ],
  },
  { id: 'SKY', name: 'Sky (früher Maker)', venues: [{ chainId: '1', token: '0x56072C95FAA701256059aa122697B133aDEd9279', symbol: 'SKY' }] },
  { id: 'VIRTUAL', name: 'Virtuals Protocol', venues: [{ chainId: '8453', token: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', symbol: 'VIRTUAL' }] },
  { id: 'GMX', name: 'GMX', venues: [{ chainId: '42161', token: '0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a', symbol: 'GMX' }] },
  { id: 'WLFI', name: 'World Liberty Financial', venues: [{ chainId: '1', token: '0xdA5e1988097297dCdc1f90D4dFE7909e847CBeF6', symbol: 'WLFI' }] },
];

/**
 * The coins a new portfolio trader holds: the large ones and gold (on the past, the rule worked best with them; with
 * XRP added it was worse in all six measurements, e.g. calm from June 2021 +67 % instead of +76.5 %, from 2023 +96 %
 * instead of +106 %; 16 coins with SOL, XRP, DOGE, ADA, LTC, ARB and OP +63 % instead of +76.5 %).
 */
export const DEFAULT_PORTFOLIO_COINS: readonly string[] = ['BTC', 'ETH', 'BNB', 'AVAX', 'HYPE', 'LINK', 'AAVE', 'UNI', 'PAXG'];

export function portfolioCoin(id: string): PortfolioCoin | undefined {
  return PORTFOLIO_COINS.find((coin) => coin.id === id);
}

/** "weth": the venue's token is the chain's wrapped gas coin. */
export function isWrappedGas(venue: CoinVenue): boolean {
  return venue.token === WETH;
}

/** Lengths of the moving averages (days); since rule 3 (1.52.0) 40, 80 and 160 instead of 50, 100 and 200. */
export const TREND_DAYS: readonly number[] = [40, 80, 160];
/**
 * A close counts as above an average once it lies this far above it, and as below once it lies this far below it;
 * in between the side stays as it was (since rule 3). Without it a coin that wavers around an average bought and sold
 * a third of its slot again and again.
 */
export const TREND_BAND = 0.02;
/** A coin needs this many daily closes before it counts (the shortest average and some more). */
export const MIN_DAYS = 101;
/** Days of the volatility (annualised spread of the daily log returns) for the calm risk. */
export const VOL_DAYS = 30;
/** Version of the rule: a bot whose book was worked out with an older one reviews and signals again. */
export const PORTFOLIO_RULE = 3;
/** Days of the volatility that sets a coin's slot (calmer coins get more of the capital). */
export const SLOT_VOL_DAYS = 60;
/** No slot is larger than this many equal shares (gold, the calmest coin, would else take a third of everything). */
export const SLOT_CAP = 2;
/** A coin counts as swinging at least this much for its slot (a stablecoin-like series would else take it all). */
const MIN_SLOT_VOL = 0.05;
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

/** The two risks in one word, for the switch on the card. */
export const PORTFOLIO_RISK_WORDS: Record<PortfolioRisk, string> = { calm: 'Ruhig', normal: 'Normal' };

/**
 * Both risks over the longest history (nine coins on DEXes, 1.7.2021 to 21.12.2026, after costs; measured on
 * 22.12.2026). The review of a bot starts in the autumn of 2023: it does not know the two years before, when the
 * normal risk fell much deeper (an emergency stop at 35 % would have fired in November 2022), so the card names these
 * as well.
 */
export const PORTFOLIO_RISK_LONG: Record<PortfolioRisk, RiskResult> = {
  calm: { total: 1.07, maxDrawdown: 0.29 },
  normal: { total: 1.42, maxDrawdown: 0.42 },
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
  /** Annualised volatility of the last 60 days (it sets the slot). */
  vol60?: number;
  /** Change over 30 days. */
  change30?: number;
  /** The coin's slot: the share of the capital it holds in a full uptrend (calmer coins more, at most twice the equal share). */
  slot?: number;
  /** Share of the capital the bot wants in this coin (0 … its slot). */
  weight: number;
  /** The next daily close above which one more average counts, and the one below which one fewer does. */
  next?: number;
  lose?: number;
  /** Fibonacci levels, support and resistance, RSI, MACD, ADX and Bollinger after the close (they inform, the trend decides). */
  analysis?: CoinAnalysis;
  /** Funding of the coin's perpetual on Hyperliquid (per year) and its open interest (dollars): information only. */
  funding?: number;
  openInterestUsd?: number;
}

function annualVol(closes: ArrayLike<number>, i: number, days = VOL_DAYS): number | undefined {
  if (i < days) return undefined;
  let s1 = 0;
  let s2 = 0;
  for (let k = i - days + 1; k <= i; k++) {
    const r = Math.log(closes[k]! / closes[k - 1]!);
    s1 += r;
    s2 += r * r;
  }
  const variance = Math.max(0, s2 / days - (s1 / days) ** 2);
  return Math.sqrt(variance * 365);
}

/**
 * The coins' slots from their 60-day volatility: each coin with a signal gets a part of (coins with a signal / all
 * coins) in proportion to 1/volatility, so a calm coin (gold) holds more than a wild one; no slot is more than twice
 * the equal share (what is over goes to the others in proportion). Coins without a signal yet (too young) keep their
 * equal share free. A coin without a volatility counts as swinging like the average of the others.
 */
export function portfolioSlots(vols: ReadonlyMap<string, number | undefined>, all: number): Map<string, number> {
  const slots = new Map<string, number>();
  if (!vols.size || !(all > 0)) return slots;
  const known = [...vols.values()].filter((vol): vol is number => vol !== undefined && Number.isFinite(vol));
  const fallback = known.length ? known.reduce((sum, vol) => sum + vol, 0) / known.length : 1;
  const inverse = new Map([...vols].map(([coin, vol]) => [coin, 1 / Math.max(MIN_SLOT_VOL, vol !== undefined && Number.isFinite(vol) ? vol : fallback)]));
  const sum = [...inverse.values()].reduce((total, value) => total + value, 0);
  const share = 1 / all;
  for (const [coin, value] of inverse) slots.set(coin, (value / sum) * (vols.size * share));
  const cap = SLOT_CAP * share;
  for (let round = 0; round < 20; round++) {
    let excess = 0;
    let room = 0;
    for (const [coin, slot] of slots) {
      if (slot > cap) {
        excess += slot - cap;
        slots.set(coin, cap);
      } else if (slot < cap) room += slot;
    }
    if (excess < 1e-12 || room <= 0) break;
    for (const [coin, slot] of slots) if (slot < cap) slots.set(coin, slot + (excess * slot) / room);
  }
  return slots;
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
  readonly closes: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  private readonly memo = new Map<string, Float64Array>();
  private times?: number[];
  /** Side of the close against each average with the band (1 above, 0 below, -1 no average yet). */
  readonly sides: Int8Array[];
  constructor(readonly rows: readonly DailyRow[]) {
    const { high, low, close } = highsLows(rows);
    this.closes = close;
    this.high = high;
    this.low = low;
    this.averages = TREND_DAYS.map((n) => sma(close, n));
    this.sides = this.averages.map((average) => trendSides(close, average, TREND_BAND));
  }
  /** A simple moving average of `n` days (the market tool's 200 days). */
  average(n: number): Float64Array {
    return this.series(`sma${n}`, () => sma(this.closes, n));
  }
  private series(key: string, make: () => Float64Array): Float64Array {
    let out = this.memo.get(key);
    if (!out) this.memo.set(key, (out = make()));
    return out;
  }
  /** Trend and volatility at day `i` (its close), with a tool on top (the review's comparison): undefined while too young. */
  trend(i: number, tool?: PortfolioTool): Trend | undefined {
    if (i + 1 < MIN_DAYS) return undefined;
    let up = 0;
    let of = 0;
    for (const side of this.sides) {
      if (side[i]! < 0) continue;
      of++;
      if (side[i] === 1) up++;
    }
    if (!of) return undefined;
    let factor = 1;
    const close = this.closes[i]!;
    if (tool === 'fibonacci') {
      const swing = fibSwing((this.times ??= this.rows.map((row) => row[0])), this.high, this.low, close, i);
      if (swing) {
        of++;
        // held above the 61,8 % pullback of a rise, or won back 38,2 % of a fall
        if ((close - swing.low) / (swing.high - swing.low) > 1 - FIB_HOLD) up++;
      }
    } else if (tool === 'rsi' || tool === 'overbought') {
      const value = this.series('rsi14', () => rsi(this.closes, 14))[i]!;
      if (Number.isFinite(value)) {
        if (tool === 'rsi') {
          of++;
          if (value > 50) up++;
        } else if (value > 80) factor = 0.5;
      }
    } else if (tool === 'macd') {
      const m = this.series('macd', () => macd(this.closes, 12, 26, 9).hist)[i]!;
      if (Number.isFinite(m)) {
        of++;
        if (m > 0) up++;
      }
    } else if (tool === 'adx') {
      const value = this.series('adx', () => adx(this.high, this.low, this.closes, 14).adx)[i]!;
      if (Number.isFinite(value) && value < 20) factor = 0.5;
    }
    return { up, of, factor, vol: annualVol(this.closes, i), vol60: annualVol(this.closes, i, SLOT_VOL_DAYS) };
  }
}

/**
 * The side of each close against its average: above once it lies `band` above, below once it lies `band` below, as
 * the day before in between (the first day with an average: plain above or below).
 */
export function trendSides(closes: ArrayLike<number>, average: ArrayLike<number>, band: number): Int8Array {
  const out = new Int8Array(closes.length).fill(-1);
  let side = -1;
  for (let i = 0; i < closes.length; i++) {
    const value = average[i]!;
    if (!Number.isFinite(value)) continue;
    const close = closes[i]!;
    if (side < 0) side = close > value ? 1 : 0;
    else if (close > value * (1 + band)) side = 1;
    else if (close < value * (1 - band)) side = 0;
    out[i] = side;
  }
  return out;
}

/**
 * The next daily close from which the coin counts as above `count` averages: what a bot that waits is waiting for.
 * Undefined when it lies above that many already or has too few days. (The close is part of its own average, and an
 * average moves with the day that drops out of it: right for the next close, about right for the days after.)
 */
export function closeForAverages(closes: ArrayLike<number>, count: number): number | undefined {
  const n = closes.length;
  let up = 0;
  const levels: number[] = [];
  for (const days of TREND_DAYS) {
    const side = trendSides(closes, sma(closes, days), TREND_BAND)[n - 1] ?? -1;
    if (side === 1) up++;
    if (side !== 0) continue;
    let sum = 0;
    for (let i = n - days + 1; i < n; i++) sum += closes[i]!;
    // above once close > (1 + band) · (sum + close) / days
    levels.push(((1 + TREND_BAND) * sum) / (days - 1 - TREND_BAND));
  }
  levels.sort((a, b) => a - b);
  return count > up ? levels[count - up - 1] : undefined;
}

/** The next daily close below which the coin lies above at most `count` averages: what a bot that holds it sells at. */
export function closeToLose(closes: ArrayLike<number>, count: number): number | undefined {
  const n = closes.length;
  const levels: number[] = [];
  for (const days of TREND_DAYS) {
    if (trendSides(closes, sma(closes, days), TREND_BAND)[n - 1] !== 1) continue;
    let sum = 0;
    for (let i = n - days + 1; i < n; i++) sum += closes[i]!;
    // below once close < (1 - band) · (sum + close) / days
    levels.push(((1 - TREND_BAND) * sum) / (days - 1 + TREND_BAND));
  }
  levels.sort((a, b) => b - a);
  return levels.length > count ? levels[levels.length - count - 1] : undefined;
}

/** The Fibonacci tool counts a coin as up while it holds above this retracement of its 200-day rise (61,8 %). */
const FIB_HOLD = 0.618;

/**
 * Chart tools the review puts on top of the rule, one at a time, to show what each would have changed on the bot's
 * coins. Measured on real daily candles (June 2021 to December 2026, 8, 9 and 16 coins), none made the rule better
 * in a way that held: Fibonacci and MACD helped some sets of coins and cost others up to 11 points, RSI above 50
 * helped with the calm risk and cost with the normal one, trimming an overbought coin cost 15 to 20 points, the ADX
 * filter cut the falls a little and the gains more. So they do not decide; the card shows them as analysis.
 */
export type PortfolioTool = 'fibonacci' | 'rsi' | 'macd' | 'adx' | 'overbought' | 'market';

export const PORTFOLIO_TOOLS: Record<PortfolioTool, { name: string; text: string }> = {
  fibonacci: { name: 'Fibonacci', text: 'vierte Stimme: Kurs über dem 61,8-%-Rücksetzer des Anstiegs der 200 Tage (bzw. 38,2 % eines Falls aufgeholt)' },
  rsi: { name: 'RSI', text: 'vierte Stimme: RSI (14) über 50' },
  macd: { name: 'MACD', text: 'vierte Stimme: MACD über seiner Signallinie' },
  adx: { name: 'ADX', text: 'halber Anteil, solange der ADX (14) unter 20 liegt (kein klarer Trend)' },
  overbought: { name: 'Überkauft abbauen', text: 'halber Anteil, solange der RSI (14) über 80 liegt' },
  market: { name: 'Bitcoin-Marktlage', text: 'halber Anteil für alle Coins außer Bitcoin und Gold, solange Bitcoin unter seinem 200-Tage-Schnitt liegt' },
};

/**
 * The market tool (measured in December 2026 like the others): altcoins at half their weight while Bitcoin closes
 * below its 200-day average cut the largest fall in all six measurements from June 2021 (calm 9 coins 28 → 25 %,
 * normal 43 → 35 %) and helped in the bear market of 2021/22, but cost 10 to 15 points in the rise of 2023/24; over
 * the whole time +2 to +10 points with the calm risk and −1 to +10 with the normal one. A trade of gain for calm,
 * so it informs as well. Coins it leaves alone: Bitcoin itself and gold.
 */
export const MARKET_FREE_COINS: readonly string[] = ['BTC', 'PAXG'];

/** Where Bitcoin stands against its 200-day average after the newest close (the market tool and the card). */
export interface MarketRegime {
  /** Time of the newest daily candle. */
  t: number;
  close: number;
  average200: number;
  /** Bitcoin below its 200-day average: the market tool would halve the altcoins. */
  below: boolean;
  /** First day of the current side of the average. */
  since: number;
}

/** Bitcoin's side of its 200-day average (undefined with fewer than 200 days). */
export function marketRegime(btc: DailyCloses): MarketRegime | undefined {
  if (btc.length < 200) return undefined;
  const closes = Float64Array.from(btc, (row) => row[1]);
  const average = sma(closes, 200);
  const last = btc.length - 1;
  const below = closes[last]! < average[last]!;
  let first = last;
  while (first > 0 && Number.isFinite(average[first - 1]!) && closes[first - 1]! < average[first - 1]! === below) first--;
  return { t: btc[last]![0], close: closes[last]!, average200: average[last]!, below, since: btc[first]![0] };
}

interface Trend {
  up: number;
  of: number;
  /** Multiplies the weight (a tool that halves it). */
  factor?: number;
  vol?: number;
  vol60?: number;
}

/** Slots and weights of the coins with a trend at one day. */
function weigh<K>(trends: ReadonlyMap<K, Trend>, all: number, risk: PortfolioRisk): Map<K, { slot: number; weight: number }> {
  const slots = portfolioSlots(new Map([...trends].map(([key, trend]) => [String(key), trend.vol60])), all);
  const out = new Map<K, { slot: number; weight: number }>();
  for (const [key, trend] of trends) {
    const slot = slots.get(String(key)) ?? 0;
    out.set(key, { slot, weight: weightOf(trend.up, trend.of, trend.vol, slot, risk) * (trend.factor ?? 1) });
  }
  return out;
}

/** Daily candles of a coin, oldest first ([open time, close, high, low]; high and low where the source gave them). */
export type DailyCloses = readonly DailyRow[];

/** The signals after the newest close of each coin (coins with too few days get none). */
export function portfolioSignals(closes: ReadonlyMap<string, DailyCloses>, coins: readonly string[], risk: PortfolioRisk): CoinSignal[] {
  const trends = new Map<string, Trend & { t: number; close: number; change30?: number; analysis?: CoinAnalysis; next?: number; lose?: number }>();
  for (const coin of coins) {
    const rows = closes.get(coin);
    if (!rows || rows.length < MIN_DAYS) continue;
    const series = new Series(rows);
    const i = rows.length - 1;
    const trend = series.trend(i);
    if (!trend) continue;
    const change30 = i >= 30 ? rows[i]![1] / rows[i - 30]![1] - 1 : undefined;
    const next = closeForAverages(series.closes, trend.up + 1);
    const lose = trend.up > 0 ? closeToLose(series.closes, trend.up - 1) : undefined;
    trends.set(coin, { ...trend, t: rows[i]![0], close: rows[i]![1], change30, analysis: analyseCoin(rows), ...(next !== undefined ? { next } : {}), ...(lose !== undefined ? { lose } : {}) });
  }
  const weights = weigh(trends, coins.length, risk);
  return [...trends].map(([coin, { factor: _factor, ...trend }]): CoinSignal => ({ coin, ...trend, ...weights.get(coin)! }));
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

/** Smaller changes of a holding are left out: they cost more in gas and fees than they bring (dollars). */
export const PORTFOLIO_MIN_TRADE_USD = 10;

/** What a budget allows with this many coins: their share, and whether the bot can buy at all. */
export interface PortfolioBudgetCheck {
  /** Equal share of a coin, and the largest one a calm coin gets (SLOT_CAP times as much). */
  equalUsd: number;
  mostUsd: number;
  /** From this budget a whole equal share is a buy, and from this one a third of it (one moving average more). */
  wholeUsd: number;
  thirdsUsd: number;
  /**
   * never: even the largest share is below the smallest buy; some: only the calm coins' larger shares reach it;
   * whole: it buys and sells only whole shares, not in thirds; ok: it follows the rule as measured.
   */
  level: 'never' | 'some' | 'whole' | 'ok';
}

/** The words for a budget too small for its coins (undefined: it is large enough). */
export function portfolioBudgetText(check: PortfolioBudgetCheck, budgetUsd: number, coins: number, money: (usd: number) => string, minUsd = PORTFOLIO_MIN_TRADE_USD): string | undefined {
  const shares = `Mit ${money(budgetUsd)} auf ${coins} ${coins === 1 ? 'Coin' : 'Coins'} ist ein Anteil etwa ${money(check.equalUsd)}${coins > 1 ? `, höchstens ${money(check.mostUsd)}` : ''}`;
  const small = `Käufe unter ${money(minUsd)} lässt er aus (Gas und Gebühren fräßen sie auf)`;
  switch (check.level) {
    case 'never':
      return `So kauft er nie: ${shares}. ${small}. Ab ${money(check.wholeUsd)} kauft er ganze Anteile, ab ${money(check.thirdsUsd)} folgt er der Regel in Dritteln wie im Rückblick. Oder weniger Coins wählen.`;
    case 'some':
      return `Er kauft fast nichts: ${shares}. ${small}; nur die ruhigsten Coins mit größerem Anteil kommen darüber. Ab ${money(check.wholeUsd)} kauft er jeden Coin, ab ${money(check.thirdsUsd)} folgt er der Regel in Dritteln.`;
    case 'whole':
      return `${shares}: Er kauft und verkauft nur ganze Anteile, nicht in Dritteln wie im Rückblick (${small.charAt(0).toLowerCase()}${small.slice(1)}). Ab ${money(check.thirdsUsd)} folgt er der Regel ganz.`;
    default:
      return undefined;
  }
}

/**
 * How long the bot needs to buy its coins the first time within its limits: at most `maxDayUsd` a day and
 * `actionsPerDay` actions (one buy per coin, cut into pieces of `maxTradeUsd`). Days (1: within the first day).
 */
export function portfolioBuildDays(budgetUsd: number, coins: number, maxTradeUsd: number, maxDayUsd: number, actionsPerDay: number): number {
  if (!(budgetUsd > 0) || !(coins > 0)) return 1;
  const share = budgetUsd / coins;
  const actions = coins * Math.max(1, maxTradeUsd > 0 ? Math.ceil(share / maxTradeUsd - 1e-9) : 1);
  const byMoney = maxDayUsd > 0 ? Math.ceil(budgetUsd / maxDayUsd - 1e-9) : 1;
  const byActions = actionsPerDay > 0 ? Math.ceil(actions / actionsPerDay - 1e-9) : 1;
  return Math.max(1, byMoney, byActions);
}

/** The words for a build-up that takes more than a day (undefined: within a day). */
export function portfolioBuildText(days: number, maxDayUsd: number, actionsPerDay: number, money: (usd: number) => string): string | undefined {
  if (days <= 1) return undefined;
  return `Bis alles gekauft ist, braucht er etwa ${days} Tage: höchstens ${money(maxDayUsd)} und ${actionsPerDay} Aktionen am Tag (unter „Grenzen“ änderbar).`;
}

export function portfolioBudgetCheck(budgetUsd: number, coins: number, minUsd = PORTFOLIO_MIN_TRADE_USD): PortfolioBudgetCheck {
  const n = Math.max(1, coins);
  const equalUsd = budgetUsd / n;
  const mostUsd = Math.min(budgetUsd, equalUsd * SLOT_CAP);
  const wholeUsd = minUsd * n;
  const thirdsUsd = 3 * minUsd * n;
  const level = mostUsd < minUsd ? 'never' : equalUsd < minUsd ? 'some' : equalUsd / 3 < minUsd ? 'whole' : 'ok';
  return { equalUsd, mostUsd, wholeUsd, thirdsUsd, level };
}

/**
 * What to buy and sell now: each coin's target (weight × capital) against what it holds. A held coin changes only
 * once the gap is a quarter of an equal share (fewer swaps for the same result), a coin not held yet from `minUsd` on
 * (as in the review), never for less than `minUsd`; a coin whose target is 0 is sold whole. Sells come first (their
 * money pays the buys).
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
    // the band is a quarter of the equal share (as measured), whatever the coin's own slot; a coin not held yet is
    // bought from the smallest buy on, as the review does (a wild coin's third of a small slot is below the band)
    const opening = value < minUsd;
    if (Math.abs(gap) < (opening ? minUsd : Math.max(minUsd, REBALANCE_BAND * slot))) continue;
    const own = (signal?.slot ?? share) * equityUsd;
    const why = `${trend}: Ziel ${Math.round((target / Math.max(own, 1e-9)) * 100)} % seines Anteils`;
    if (gap > 0) buys.push({ coin, action: 'buy', usd: gap, share: 0, why });
    else sells.push({ coin, action: 'sell', usd: -gap, share: value > 0 ? Math.min(1, -gap / value) : 0, why });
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
  /** The rule with each chart tool on top (one at a time), over the same days and costs. */
  tools?: { tool: PortfolioTool; total: number; maxDrawdown: number; trades: number }[];
  /** The rule with interest on the money not in coins (percent a year, the vault's or assumed). */
  cash?: { apy: number; total: number; maxDrawdown: number };
  /** Worked out on perpetuals (with leverage, shorts and funding): funding paid as a share of the start capital, a liquidation. */
  perps?: { leverage: number; shorts: boolean; fundingPaid: number; liquidatedAt?: number; spot?: { total: number; maxDrawdown: number } };
}

/** What the rule would have brought with one risk, and how deep it fell below its peak. */
export interface RiskResult {
  total: number;
  maxDrawdown: number;
}

/** The rule over the same days, coins and costs with each risk: what the user chooses between on the card. */
export interface RiskComparison {
  from: number;
  to: number;
  calm?: RiskResult;
  normal?: RiskResult;
}

interface ReviewCoin {
  coin: string;
  rows: DailyCloses;
  index: Map<number, number>;
  series: Series;
}

/**
 * The rule (with a tool on top, for the comparison) over the days of `timeline`. `btc`: Bitcoin's candles for the
 * market tool; `cashApy`: interest on the money not in coins (percent a year).
 */
function runRule(
  data: readonly ReviewCoin[],
  timeline: readonly number[],
  all: number,
  risk: PortfolioRisk,
  costPerSide: number,
  tool?: PortfolioTool,
  extra: { btc?: ReviewCoin; cashApy?: number; perps?: PerpsRun } = {},
): { curve: [number, number][]; maxDrawdown: number; trades: number; exposure: number; liquidatedAt?: number; fundingPaid: number } {
  const cashDaily = (extra.cashApy ?? 0) / 100 / 365;
  const share = all ? 1 / all : 0;
  const perps = extra.perps;
  const leverage = perps ? Math.max(1, perps.leverage) : 1;
  const maintenance = perps?.maintenance ?? PERPS_MAINTENANCE;
  let liquidatedAt: number | undefined;
  let fundingPaid = 0;
  const held = new Map<string, number>();
  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  let trades = 0;
  let exposureSum = 0;
  const curve: [number, number][] = [];
  for (const t of timeline) {
    const want = new Map<string, number>();
    const trends = new Map<string, Trend>();
    for (const entry of data) {
      const i = entry.index.get(t);
      if (i === undefined || i < 1) continue;
      const trend = entry.series.trend(i - 1, tool === 'market' ? undefined : tool);
      if (trend) trends.set(entry.coin, trend);
    }
    if (tool === 'market' && extra.btc) {
      const j = extra.btc.index.get(t);
      const average = j !== undefined && j >= 1 ? extra.btc.series.average(200)[j - 1]! : NaN;
      if (Number.isFinite(average) && extra.btc.series.closes[j! - 1]! < average) {
        for (const [coin, trend] of trends) if (!MARKET_FREE_COINS.includes(coin)) trend.factor = (trend.factor ?? 1) * 0.5;
      }
    }
    for (const [coin, { weight: target, slot }] of weigh(trends, all, risk)) {
      const trend = trends.get(coin)!;
      let weight = (perps?.shorts ? withShort(target, trend, slot, risk, perps.shortRule) : target) * leverage;
      const old = held.get(coin) ?? 0;
      // the band as live: a change smaller than a quarter of the equal share (times the leverage) waits
      if (weight !== 0 && Math.sign(weight) === Math.sign(old) && Math.abs(weight - old) < REBALANCE_BAND * share * leverage) weight = old;
      if (weight !== 0) want.set(coin, weight);
    }
    if (liquidatedAt !== undefined) want.clear();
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
    // perpetuals: the worst of the day (each position at its low, a short at its high) against the exchange's margin
    let worst = 0;
    let gross = 0;
    const stopped = new Set<string>();
    for (const entry of data) {
      const i = entry.index.get(t);
      if (i === undefined || i < 1) continue;
      const weight = held.get(entry.coin) ?? 0;
      if (!weight) continue;
      const before = entry.rows[i - 1]![1];
      let move = entry.rows[i]![1] / before - 1;
      invested += Math.abs(weight);
      if (perps) {
        const row = entry.rows[i]!;
        let extreme = (weight > 0 ? (row[3] ?? row[1]) : (row[2] ?? row[1])) / before - 1;
        // the stop at the exchange (placed at the close before): out at its price, a little worse
        const stop = perps.stop;
        if (stop && Math.sign(weight) * extreme <= -stop) {
          move = -Math.sign(weight) * (stop + PERPS_STOP_SLIPPAGE);
          extreme = move;
          stopped.add(entry.coin);
        }
        worst += weight * extreme;
        gross += Math.abs(weight);
        // funding of the day: longs pay a positive rate, shorts get it
        const rate = perps.funding?.get(entry.coin)?.get(t) ?? 0;
        ret -= weight * rate;
        fundingPaid += weight * rate * equity;
      }
      ret += weight * move;
    }
    if (perps && liquidatedAt === undefined && 1 + worst <= maintenance * gross) {
      // the account is liquidated: what is left is lost to the liquidation (cross margin)
      liquidatedAt = t;
      equity *= Math.max(0, maintenance * gross * 0.5);
      held.clear();
      peak = Math.max(peak, equity);
      maxDrawdown = 1;
      curve.push([t, equity]);
      continue;
    }
    // the money not in coins earns the vault's interest (not with perpetuals: their margin earns nothing)
    equity *= 1 + ret + (perps ? 0 : Math.max(0, 1 - invested) * cashDaily);
    exposureSum += invested;
    // the holdings drift with their prices until the band says otherwise (as in the wallet)
    for (const entry of data) {
      const i = entry.index.get(t);
      const weight = held.get(entry.coin);
      if (i === undefined || i < 1 || weight === undefined) continue;
      if (stopped.has(entry.coin)) held.delete(entry.coin);
      else held.set(entry.coin, (weight * (entry.rows[i]![1] / entry.rows[i - 1]![1])) / (1 + ret));
    }
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
    curve.push([t, equity]);
  }
  return { curve, maxDrawdown, trades, exposure: timeline.length ? exposureSum / timeline.length : 0, liquidatedAt, fundingPaid };
}

/** Perpetuals instead of spot (Hyperliquid): the weights times the leverage, a short in a downtrend, funding paid or got. */
export interface PerpsRun {
  leverage: number;
  shorts: boolean;
  /** Which downtrend is shorted: below all averages (`below`), or the trend's balance (`net`: 3/3 long … 0/3 short). */
  shortRule?: 'below' | 'net';
  /** Funding per coin and day (the hourly rates of that UTC day added up; positive: longs pay). */
  funding?: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /** Margin the exchange keeps (share of the positions' value): below it the account is liquidated. */
  maintenance?: number;
  /** A stop at the exchange this far from the close before (0.15 = 15 %); the position is out at its price. */
  stop?: number;
}

/** A stop at the exchange fills a little worse than its price (a market order into a falling book). */
export const PERPS_STOP_SLIPPAGE = 0.01;

/** Hyperliquid's maintenance margin is half the initial margin at the coin's highest leverage (40×: 1,25 %, 10×: 5 %). */
export const PERPS_MAINTENANCE = 0.03;

/**
 * A coin's weight on perpetuals (without the leverage): the spot rule's, and with `shorts` its slot short below all
 * averages (signed: negative is short).
 */
export function signedWeight(signal: Pick<CoinSignal, 'weight' | 'up' | 'of' | 'vol' | 'slot'>, risk: PortfolioRisk, shorts: boolean, rule: PerpsRun['shortRule'] = PERPS_SHORT_RULE): number {
  if (!shorts || signal.slot === undefined) return signal.weight;
  return withShort(signal.weight, { up: signal.up, of: signal.of, vol: signal.vol }, signal.slot, risk, rule);
}

/**
 * The short the bot takes (measured 19.12.2026 on Hyperliquid's candles and funding since 2021): the trend's balance
 * (3/3 long, 2/3 a third long, 1/3 a third short, 0/3 short) did better than a short only below all averages.
 */
export const PERPS_SHORT_RULE: NonNullable<PerpsRun['shortRule']> = 'net';

/** The weight of a coin with a short in a downtrend: long as the spot rule, short its slot below all averages. */
function withShort(long: number, trend: Trend, slot: number, risk: PortfolioRisk, rule: PerpsRun['shortRule'] = PERPS_SHORT_RULE): number {
  const full = weightOf(trend.of, trend.of, trend.vol, slot, risk) * (trend.factor ?? 1);
  if (rule === 'net') return full * ((2 * trend.up) / trend.of - 1);
  return trend.up === 0 ? -full : long;
}

/**
 * The rule over the past, as the bot would have traded it: each day's weights from the closes up to the day before,
 * swaps at the day's open (close of the day before) with the costs per side, the band as live, the holdings drifting
 * with their prices. `startAt`: first day of the review (the averages need the days before it). With `tools`, each
 * chart tool on top of the rule as well (PORTFOLIO_TOOLS), for the comparison on the card.
 */
export function reviewPortfolio(
  closes: ReadonlyMap<string, DailyCloses>,
  coins: readonly string[],
  risk: PortfolioRisk,
  costPerSide = PORTFOLIO_COST_PER_SIDE,
  startAt?: number,
  curvePoints = 120,
  tools: readonly PortfolioTool[] = [],
  options: { btc?: DailyCloses; cashApy?: number; perps?: PerpsRun } = {},
): PortfolioReview | undefined {
  const data: ReviewCoin[] = coins
    .map((coin) => {
      const rows = closes.get(coin) ?? [];
      const index = new Map<number, number>();
      rows.forEach((row, i) => index.set(row[0], i));
      return { coin, rows, index, series: new Series(rows) };
    })
    .filter((entry) => entry.rows.length >= MIN_DAYS);
  if (!data.length) return undefined;
  const days = [...new Set(data.flatMap((entry) => entry.rows.map((row) => row[0])))].sort((a, b) => a - b);
  // the review starts once the first coin has its averages (or at `startAt`)
  const firstReady = Math.min(...data.map((entry) => entry.rows[MIN_DAYS - 1]![0]));
  const start = Math.max(firstReady, startAt ?? 0);
  const timeline = days.filter((t) => t > start);
  if (timeline.length < 30) return undefined;
  const rule = runRule(data, timeline, coins.length, risk, costPerSide, undefined, { perps: options.perps });
  // holding: equal dollars in each coin that has a price at the start, coins that start later join with equal money
  let holdValue = 1;
  let holdPeak = 1;
  let holdDrawdown = 0;
  for (const t of timeline) {
    let holdRet = 0;
    let holdCount = 0;
    for (const entry of data) {
      const i = entry.index.get(t);
      if (i === undefined || i < 1) continue;
      holdRet += entry.rows[i]![1] / entry.rows[i - 1]![1] - 1;
      holdCount++;
    }
    holdValue *= 1 + (holdCount ? holdRet / holdCount : 0);
    holdPeak = Math.max(holdPeak, holdValue);
    holdDrawdown = Math.max(holdDrawdown, 1 - holdValue / holdPeak);
  }
  const years = new Map<number, [number, number]>();
  let before = 1;
  for (const [t, equity] of rule.curve) {
    const year = new Date(t).getUTCFullYear();
    const span = years.get(year);
    if (span) span[1] = equity;
    else years.set(year, [before, equity]);
    before = equity;
  }
  const equity = rule.curve[rule.curve.length - 1]![1];
  const step = Math.max(1, Math.ceil(rule.curve.length / curvePoints));
  const thin = rule.curve.filter((_, i) => i % step === 0 || i === rule.curve.length - 1).map(([t, value]): [number, number] => [t, round(value)]);
  const btcRows = closes.get('BTC') ?? options.btc;
  const btc = btcRows && btcRows.length >= 200 ? { coin: 'BTC', rows: btcRows, index: new Map(btcRows.map((row, i) => [row[0], i])), series: new Series(btcRows) } : undefined;
  const compared = tools
    .filter((tool) => tool !== 'market' || btc)
    .map((tool) => {
      const run = runRule(data, timeline, coins.length, risk, costPerSide, tool, { btc, perps: options.perps });
      return { tool, total: round(run.curve[run.curve.length - 1]![1] - 1), maxDrawdown: round(run.maxDrawdown), trades: run.trades };
    });
  const cashApy = options.cashApy;
  const cashRun = !options.perps && cashApy !== undefined && cashApy > 0 ? runRule(data, timeline, coins.length, risk, costPerSide, undefined, { cashApy }) : undefined;
  return {
    from: timeline[0]!,
    to: timeline[timeline.length - 1]!,
    days: timeline.length,
    total: round(equity - 1),
    hold: round(holdValue - 1),
    maxDrawdown: round(rule.maxDrawdown),
    holdDrawdown: round(holdDrawdown),
    years: [...years].map(([year, [from, to]]): [number, number] => [year, round(to / from - 1)]),
    trades: rule.trades,
    exposure: round(rule.exposure),
    coins: data.length,
    curve: thin,
    ...(compared.length ? { tools: compared } : {}),
    ...(options.perps
      ? { perps: { leverage: options.perps.leverage, shorts: options.perps.shorts, fundingPaid: round(rule.fundingPaid), ...(rule.liquidatedAt !== undefined ? { liquidatedAt: rule.liquidatedAt } : {}) } }
      : {}),
    ...(cashRun ? { cash: { apy: cashApy!, total: round(cashRun.curve[cashRun.curve.length - 1]![1] - 1), maxDrawdown: round(cashRun.maxDrawdown) } } : {}),
  };
}

function round(value: number): number {
  return Number(value.toPrecision(6));
}

/**
 * Funding of a coin's perpetual in words: "+43,8 % im Jahr, hoch: …". Measured from May 2023 (Hyperliquid's hourly
 * rates of 16 coins), halving a coin while its funding of the last week was above 30 or 50 % a year cost 6 to 40
 * points (high funding comes with strong rises), buying more on negative funding changed next to nothing: it informs.
 */
export function fundingText(funding: number, openInterestUsd?: number): string {
  const rate = `${funding >= 0 ? '+' : '−'}${(Math.abs(funding) * 100).toFixed(1).replace('.', ',')} % im Jahr`;
  const mood =
    funding > 0.3
      ? 'hoch: viele setzen mit Hebel auf steigende Kurse (oft spät in einem Anstieg)'
      : funding > 0.15
        ? 'erhöht: mehr Käufer mit Hebel als üblich'
        : funding >= 0.05
          ? 'normal (Grundsatz von Hyperliquid ≈ 11 %)'
          : funding >= 0
            ? 'niedrig: wenig Lust auf Hebel'
            : 'negativ: viele setzen auf fallende Kurse (die Short-Seite zahlt)';
  const open = openInterestUsd && openInterestUsd > 0 ? ` · offene Kontrakte ${compactDollars(openInterestUsd)}` : '';
  return `${rate}, ${mood}${open}`;
}

/** "3,0 Mio. $", "2,2 Mrd. $", "850 Tsd. $". */
function compactDollars(value: number): string {
  const [div, unit] = value >= 1e9 ? [1e9, 'Mrd.'] : value >= 1e6 ? [1e6, 'Mio.'] : [1e3, 'Tsd.'];
  const amount = value / div;
  return `${(amount >= 100 ? amount.toFixed(0) : amount.toFixed(1)).replace('.', ',')} ${unit} $`;
}

/** "Bitcoin 12,3 % unter seinem 200-Tage-Schnitt". */
export function marketText(market: MarketRegime): string {
  const gap = (market.close / market.average200 - 1) * 100;
  return `Bitcoin ${Math.abs(gap).toFixed(1).replace('.', ',')} % ${gap < 0 ? 'unter' : 'über'} seinem 200-Tage-Schnitt`;
}

/** "Trend 2/3: über dem 50- und 100-Tage-Schnitt". */
export function trendText(signal: Pick<CoinSignal, 'up' | 'of'>): string {
  if (signal.of === 0) return 'noch zu wenige Tage';
  if (signal.up === 0) return `Trend 0/${signal.of}: unter allen Durchschnitten`;
  if (signal.up === signal.of) return `Trend ${signal.up}/${signal.of}: über allen Durchschnitten`;
  return `Trend ${signal.up}/${signal.of}: über ${signal.up} von ${signal.of} Durchschnitten`;
}
