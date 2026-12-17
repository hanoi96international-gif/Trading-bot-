// Index, ETF, commodity and interest-rate markets of Hyperliquid for the tab "ETF": the perpetual markets of the
// builder-deployed perp DEXes (HIP-3: XYZ, Paragon, Ventuals, Felix, Kinetiq …) and of Hyperliquid's own perp DEX,
// and the fund and gold tokens on HyperCore's spot market. Only shown: the app does not trade on Hyperliquid.
// A market counts by its ticker in the tables below (single stocks, pre-IPO companies, currencies and crypto coins
// stay out); a spot token only by its token id, since anyone can deploy a token with a fund's name.
import { RWA_KIND_NAMES, RWA_KIND_WORDS, type RwaGroup, type RwaKind, inRwaGroup } from './rwa.ts';

export const HL_INFO_URL = 'https://api.hyperliquid.xyz/info';

/** What a market follows. */
export type HlFundType = 'index' | 'etf' | 'basket' | 'rate' | 'commodity' | 'cryptoIndex';

export const HL_FUND_TYPE_NAMES: Record<HlFundType, string> = {
  index: 'Index',
  etf: 'ETF',
  basket: 'Branchenkorb',
  rate: 'Zins',
  commodity: 'Rohstoff',
  cryptoIndex: 'Krypto-Index',
};

export interface HlFundInfo {
  name: string;
  kind: RwaKind;
  type: HlFundType;
  /** Leverage of a leveraged ETF: 3 for three times long, -3 for three times short. */
  leverage?: number;
  /** Words the search finds it by besides its name and ticker. */
  words?: string;
}

const index = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'index', words });
const etf = (name: string, kind: RwaKind, words = '', leverage?: number): HlFundInfo => ({ name, kind, type: 'etf', words, ...(leverage ? { leverage } : {}) });
const basket = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'basket', words });
const rate = (name: string, words = ''): HlFundInfo => ({ name, kind: 'bonds', type: 'rate', words: `zins zinsen rendite treasury staatsanleihen ${words}` });
const raw = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'commodity', words });
const crypto = (name: string, words = ''): HlFundInfo => ({ name, kind: 'index', type: 'cryptoIndex', words: `krypto marktwert ${words}` });

const SP500 = 's&p 500 sp500 spx spy us500';
const NASDAQ = 'nasdaq 100 nasdaq-100 ndx qqq tech technologie';

/**
 * The markets of the HIP-3 perp DEXes by ticker (the name without the DEX's prefix "xyz:"), as listed on 17.12.2026.
 * A ticker that is not here is not shown.
 */
export const HL_PERP_FUNDS: Record<string, HlFundInfo> = {
  // indexes
  SP500: index('S&P 500', 'usa', SP500),
  US500: index('S&P 500', 'usa', SP500),
  USA500: index('S&P 500', 'usa', SP500),
  XYZ100: index('Nasdaq 100', 'usa', NASDAQ),
  USTECH: index('Nasdaq 100', 'usa', NASDAQ),
  USA100: index('Nasdaq 100', 'usa', NASDAQ),
  SMALL2000: index('Russell 2000', 'usa', 'small caps nebenwerte iwm'),
  VIX: index('VIX (Volatilität des S&P 500)', 'usa', 'volatilität angst'),
  JP225: index('Nikkei 225 (Japan)', 'regions', 'japan nikkei'),
  JPN225: index('Nikkei 225 (Japan)', 'regions', 'japan nikkei'),
  KR200: index('KOSPI 200 (Südkorea)', 'regions', 'korea südkorea kospi'),
  NIFTY: index('Nifty 50 (Indien)', 'regions', 'indien india'),
  IBOV: index('Bovespa (Brasilien)', 'regions', 'brasilien brazil ibovespa'),
  USBOND: index('US-Staatsanleihen (Index)', 'bonds', 'anleihen bonds treasury staatsanleihen'),
  // ETFs
  EWJ: etf('iShares MSCI Japan', 'regions', 'japan msci ishares'),
  EWT: etf('iShares MSCI Taiwan', 'regions', 'taiwan msci ishares'),
  EWY: etf('iShares MSCI South Korea', 'regions', 'korea südkorea msci ishares'),
  EWZ: etf('iShares MSCI Brazil', 'regions', 'brasilien brazil msci ishares'),
  KWEB: etf('KraneShares China Internet', 'regions', 'china internet'),
  KORU: etf('Direxion MSCI South Korea 3×', 'regions', 'korea südkorea gehebelt', 3),
  TQQQ: etf('ProShares UltraPro QQQ 3× (Nasdaq 100)', 'usa', `${NASDAQ} gehebelt`, 3),
  MAGS: etf('Roundhill Magnificent Seven', 'usa', 'mag7 magnificent seven'),
  KRE: etf('SPDR S&P Regional Banking', 'sectors', 'banken banks regionalbanken'),
  SMH: etf('VanEck Semiconductor', 'sectors', 'halbleiter chips semiconductor'),
  SOXL: etf('Direxion Halbleiter 3×', 'sectors', 'halbleiter chips semiconductor gehebelt', 3),
  SOXS: etf('Direxion Halbleiter −3× (Short)', 'sectors', 'halbleiter chips semiconductor gehebelt short', -3),
  XBI: etf('SPDR S&P Biotech', 'sectors', 'biotech biotechnologie'),
  XLE: etf('Energy Select Sector SPDR', 'sectors', 'energie energy öl'),
  IGV: etf('iShares Expanded Tech-Software', 'sectors', 'software ishares'),
  DRAM: etf('Roundhill Memory', 'sectors', 'speicher memory chips halbleiter'),
  URNM: etf('Sprott Uranium Miners', 'commodities', 'uran uranium minen'),
  GDX: etf('VanEck Gold Miners', 'commodities', 'gold minen goldminen'),
  TLT: etf('iShares 20+ Year Treasury Bond', 'bonds', 'anleihen bonds treasury staatsanleihen ishares'),
  // baskets of shares of one sector, put together by the DEX
  MAG7: basket('Magnificent 7', 'usa', 'mag7 magnificent seven tech'),
  SEMIS: basket('Halbleiter', 'sectors', 'halbleiter chips semiconductor'),
  SEMI: basket('Halbleiter', 'sectors', 'halbleiter chips semiconductor'),
  ROBOT: basket('Robotik', 'sectors', 'robotik robotics'),
  INFOTECH: basket('Informationstechnik', 'sectors', 'it tech technologie'),
  NUCLEAR: basket('Kernenergie', 'sectors', 'atom nuklear nuclear uran'),
  DEFENSE: basket('Rüstung', 'sectors', 'verteidigung defense rüstung'),
  ENERGY: basket('Energie', 'sectors', 'energie energy öl'),
  USENERGY: basket('US-Energie', 'sectors', 'energie energy öl'),
  BIOTECH: basket('Biotechnologie', 'sectors', 'biotech'),
  GLDMINE: basket('Goldminen', 'commodities', 'gold minen goldminen'),
  GOLDJM: basket('Gold-Junior-Minen', 'commodities', 'gold minen goldminen junior'),
  SILVERJM: basket('Silber-Junior-Minen', 'commodities', 'silber silver minen junior'),
  // interest rates: the yield of US government bonds in percent
  '2Y': rate('Rendite 2-jährige US-Staatsanleihen'),
  '10Y': rate('Rendite 10-jährige US-Staatsanleihen'),
  '30Y': rate('Rendite 30-jährige US-Staatsanleihen'),
  // commodities
  GOLD: raw('Gold', 'gold', 'gold xau edelmetall'),
  SILVER: raw('Silber', 'silver', 'silber silver xag edelmetall'),
  PLATINUM: raw('Platin', 'pgm', 'platin platinum edelmetall'),
  PALLADIUM: raw('Palladium', 'pgm', 'palladium edelmetall'),
  CL: raw('Rohöl WTI', 'energy', 'öl oil crude wti'),
  WTI: raw('Rohöl WTI', 'energy', 'öl oil crude wti'),
  USOIL: raw('Rohöl WTI', 'energy', 'öl oil crude wti'),
  OIL: raw('Rohöl', 'energy', 'öl oil crude'),
  BRENTOIL: raw('Rohöl Brent', 'energy', 'öl oil crude brent'),
  NATGAS: raw('Erdgas (Henry Hub)', 'energy', 'gas erdgas natural gas'),
  GAS: raw('Erdgas', 'energy', 'gas erdgas natural gas'),
  TTF: raw('Erdgas Europa (TTF)', 'energy', 'gas erdgas europa'),
  HO: raw('Heizöl', 'energy', 'heizöl heating oil diesel'),
  COPPER: raw('Kupfer', 'commodities', 'kupfer copper metall'),
  ALUMINIUM: raw('Aluminium', 'commodities', 'aluminium aluminum metall'),
  CORN: raw('Mais', 'commodities', 'mais corn agrar'),
  WHEAT: raw('Weizen', 'commodities', 'weizen wheat agrar'),
  SOY: raw('Sojabohnen', 'commodities', 'soja soy agrar'),
  URANIUM: raw('Uran', 'commodities', 'uran uranium'),
  H100: raw('GPU-Miete (Nvidia H100 je Stunde)', 'commodities', 'gpu ki ai rechenleistung nvidia'),
  // the crypto market as a whole
  TOTAL2: crypto('Krypto-Marktwert ohne Bitcoin (TOTAL2)', 'total2 altcoins'),
  OTHERS: crypto('Krypto-Marktwert ohne die Top 10 (OTHERS)', 'others altcoins'),
  BTCD: crypto('Bitcoin-Dominanz (Anteil am Krypto-Marktwert)', 'btcd dominanz bitcoin'),
};

/** Hyperliquid's own perp DEX lists crypto coins (a "SPX" there is a meme coin): only these are shown. */
export const HL_MAIN_FUNDS: Record<string, HlFundInfo> = {
  PAXG: raw('PAX Gold', 'gold', 'gold paxg paxos edelmetall'),
};

/** What one says about a spot token on HyperCore. */
export interface HlSpotFund {
  name: string;
  kind: RwaKind;
  /** About the issuer, for the row. */
  note: string;
  /** A doubt to show in warning colours. */
  warning?: string;
}

/** Shown for HyperCore's "SPY", "QQQ", "GLD" and "SLV": nothing is known about who stands behind them. */
export const HL_UNKNOWN_ISSUER =
  'Herausgeber unbekannt: Bei der Ausgabe ging die ganze Menge an eine einzige Adresse. Ob Fonds-Anteile den Token ' +
  'decken, ist nicht belegt.';

/** Fund and gold tokens on HyperCore's spot market by token id (checked on 17.12.2026). */
export const HL_SPOT_FUNDS: Record<string, HlSpotFund> = {
  '0x7ad071597884285ad3be27ef21a024f1': { name: 'S&P 500 (SPY)', kind: 'usa', note: 'Token „SPY“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xd443b26d9c0663dc89413d4cbab11b5b': { name: 'Nasdaq 100 (QQQ)', kind: 'usa', note: 'Token „QQQ“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xd0b13a173230b8e8dfd664ac0a00c9a8': { name: 'Gold (GLD)', kind: 'gold', note: 'Token „GLD“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0x354131c048026531b2e4bb07d3180977': { name: 'Silber (SLV)', kind: 'silver', note: 'Token „SLV“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xf7d4cc2f969e1b4f6233bafd4f82f752': {
    name: 'Nasdaq 100 (Melt QQQ)',
    kind: 'usa',
    note: 'Token „Melt QQQ“ auf HyperCore.',
    warning: 'Wenig bekannter Herausgeber: Deckung und Einlösung selbst prüfen.',
  },
  '0xc0fe8a28e4fbcfb7c6cb298c8ae0f206': { name: 'S&P 500 (Unit SP500 xStock)', kind: 'usa', note: 'SPYx von xStocks, über Unit auf HyperCore gebracht.' },
  '0x29067197b3125c8b82ad0f338e4a31b2': {
    name: 'S&P 500 (Wrapped SP500 xStock)',
    kind: 'usa',
    note: 'Verpackter xStock (wSPYx) von Backed, dieselbe Adresse wie auf X Layer und Ink; auch auf HyperEVM.',
  },
  '0xbf0ff526276afdfba89c41a520e154fe': {
    name: 'Nasdaq 100 (Wrapped Nasdaq xStock)',
    kind: 'usa',
    note: 'Verpackter xStock (wQQQx) von Backed, dieselbe Adresse wie auf X Layer und Ink; auch auf HyperEVM.',
  },
  '0xfd61ec89811ba3cf2ae12d0ed8ef1afd': { name: 'Tether Gold (XAUt0)', kind: 'gold', note: 'Gold von Tether, über LayerZero gebracht; auch auf HyperEVM.' },
  '0x3b059d0e65bc5e1515015a77a3b3ba1f': { name: 'Matrixdock Gold (XAUm)', kind: 'gold', note: 'Gold von Matrixdock (Matrixport-Gruppe); auch auf HyperEVM.' },
  '0x3d4d3796a3d34c8693d087ad266950e5': {
    name: 'Theo Short Duration US Treasury Fund',
    kind: 'bonds',
    note: 'Fonds von Theo mit kurz laufenden US-Staatsanleihen; auch auf HyperEVM. Deckung und Einlösung beim Anbieter prüfen.',
  },
};

/** A market of Hyperliquid as the tab shows it. */
export interface HlMarket {
  /** Hyperliquid's name of the market: "xyz:SP500", "PAXG" (own perp DEX), "@182" (spot pair). */
  id: string;
  venue: 'perp' | 'spot';
  /** Perp DEX ("xyz"; "" Hyperliquid's own), "spot" for spot. */
  dex: string;
  /** Shown name of the DEX ("XYZ", "Paragon", "Hyperliquid", "HyperCore"). */
  dexName: string;
  /** Ticker without the DEX's prefix ("SP500"), the token of a spot pair ("XAUT0"). */
  ticker: string;
  name: string;
  kind: RwaKind;
  type: HlFundType;
  leverage?: number;
  priceUsd?: number;
  /** Price 24 hours ago. */
  prevDayPx?: number;
  /** Traded in the last 24 hours (in the quote, USDC-like). */
  volumeUsd: number;
  /** Perps: open positions in dollars. */
  openInterestUsd?: number;
  /** Perps: funding rate of one hour (0.0000125 = 0.00125 %). */
  fundingHourly?: number;
  /** Perps: highest leverage the DEX allows. */
  maxLeverage?: number;
  /** Perps: the margin token of the DEX ("USDC", "USDH"). */
  collateral?: string;
  /** Spot: the quote of the pair ("USDC"). */
  quote?: string;
  /** Spot: the token's contract on HyperEVM (small letters). */
  evmAddress?: string;
  note?: string;
  warning?: string;
  /** No longer traded. */
  delisted: boolean;
}

const number = (value: unknown): number | undefined => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
};

/** An entry of a table by key, not one of Object's own properties ("constructor"). */
function own<T>(table: Record<string, T>, key: string): T | undefined {
  // Object.hasOwn is too new for the WebViews the app supports (see scripts/build-web.mjs)
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

/** The request body of Hyperliquid's info endpoint. */
export function hlInfoRequest(body: Record<string, unknown>): { method: 'POST'; url: string; body: string; headers: Record<string, string> } {
  return { method: 'POST', url: HL_INFO_URL, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
}

export interface HlPerpDex {
  /** "xyz". */
  name: string;
  /** "XYZ", "Felix Exchange". */
  fullName: string;
}

/** The builder-deployed perp DEXes (answer of "perpDexs"; the first entry, null, is Hyperliquid's own). */
export function parsePerpDexs(body: unknown): HlPerpDex[] {
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (perpDexs)');
  const dexes: HlPerpDex[] = [];
  for (const entry of body) {
    const dex = record(entry);
    const name = dex?.name;
    if (typeof name !== 'string' || !/^[a-z0-9]{1,12}$/i.test(name)) continue;
    const fullName = typeof dex?.fullName === 'string' && dex.fullName.trim() ? dex.fullName.trim() : name;
    dexes.push({ name, fullName });
  }
  return dexes;
}

/** Names of the margin tokens of the perp DEXes (HyperCore's token index → name), where the spot data is missing. */
const KNOWN_TOKENS = new Map<number, string>([
  [0, 'USDC'],
  [235, 'USDe'],
  [268, 'USDT0'],
  [360, 'USDH'],
]);

/**
 * The fund markets of one perp DEX (answer of "metaAndAssetCtxs" with `dex`; "" for Hyperliquid's own): only tickers of
 * the tables above, with price, volume, open interest and funding.
 */
export function parsePerpMarkets(body: unknown, dex: string, dexName: string, tokenNames: ReadonlyMap<number, string> = KNOWN_TOKENS): HlMarket[] {
  if (!Array.isArray(body) || body.length < 2) throw new Error('Hyperliquid: unerwartete Antwort (metaAndAssetCtxs)');
  const meta = record(body[0]);
  const universe = meta?.universe;
  const contexts = body[1];
  if (!Array.isArray(universe) || !Array.isArray(contexts)) throw new Error('Hyperliquid: unerwartete Antwort (metaAndAssetCtxs)');
  const collateralIndex = number(meta?.collateralToken);
  const collateral = collateralIndex === undefined ? undefined : (tokenNames.get(collateralIndex) ?? KNOWN_TOKENS.get(collateralIndex));
  const table = dex ? HL_PERP_FUNDS : HL_MAIN_FUNDS;
  const markets: HlMarket[] = [];
  universe.forEach((entry, position) => {
    const asset = record(entry);
    const id = asset?.name;
    if (typeof id !== 'string') return;
    const prefix = dex ? `${dex}:` : '';
    if (dex ? !id.startsWith(prefix) : id.includes(':')) return;
    const ticker = id.slice(prefix.length);
    const info = own(table, ticker);
    if (!info) return;
    const context = record(contexts[position]) ?? {};
    const priceUsd = number(context.markPx) ?? number(context.oraclePx);
    const openInterest = number(context.openInterest);
    markets.push({
      id,
      venue: 'perp',
      dex,
      dexName,
      ticker,
      name: info.name,
      kind: info.kind,
      type: info.type,
      ...(info.leverage ? { leverage: info.leverage } : {}),
      ...(priceUsd !== undefined && priceUsd > 0 ? { priceUsd } : {}),
      ...(number(context.prevDayPx) ? { prevDayPx: number(context.prevDayPx) } : {}),
      volumeUsd: number(context.dayNtlVlm) ?? 0,
      ...(openInterest !== undefined && priceUsd !== undefined ? { openInterestUsd: openInterest * priceUsd } : {}),
      ...(number(context.funding) !== undefined ? { fundingHourly: number(context.funding) } : {}),
      ...(number(asset?.maxLeverage) ? { maxLeverage: number(asset?.maxLeverage) } : {}),
      ...(collateral ? { collateral } : {}),
      delisted: asset?.isDelisted === true,
    });
  });
  return markets;
}

/** HyperCore's token names by index (answer of "spotMeta" or "spotMetaAndAssetCtxs"), for the margin tokens. */
export function spotTokenNames(body: unknown): Map<number, string> {
  const meta = record(Array.isArray(body) ? body[0] : body);
  const names = new Map<number, string>();
  if (Array.isArray(meta?.tokens)) {
    for (const entry of meta.tokens) {
      const token = record(entry);
      const at = number(token?.index);
      if (at !== undefined && typeof token?.name === 'string') names.set(at, token.name);
    }
  }
  return names;
}

/**
 * The fund and gold tokens on HyperCore's spot market (answer of "spotMetaAndAssetCtxs"): each token of HL_SPOT_FUNDS
 * once, with its pair of the most volume (USDC's at equal volume).
 */
export function parseSpotFunds(body: unknown): HlMarket[] {
  if (!Array.isArray(body) || body.length < 2) throw new Error('Hyperliquid: unerwartete Antwort (spotMetaAndAssetCtxs)');
  const meta = record(body[0]);
  const universe = meta?.universe;
  const contexts = body[1];
  if (!Array.isArray(universe) || !Array.isArray(meta?.tokens) || !Array.isArray(contexts)) {
    throw new Error('Hyperliquid: unerwartete Antwort (spotMetaAndAssetCtxs)');
  }
  const tokens = new Map<number, Record<string, unknown>>();
  for (const entry of meta.tokens) {
    const token = record(entry);
    const at = number(token?.index);
    if (token && at !== undefined) tokens.set(at, token);
  }
  const contextOf = new Map<string, Record<string, unknown>>();
  for (const entry of contexts) {
    const context = record(entry);
    if (typeof context?.coin === 'string') contextOf.set(context.coin, context);
  }
  const best = new Map<string, HlMarket>();
  for (const entry of universe) {
    const pair = record(entry);
    const [baseIndex, quoteIndex] = Array.isArray(pair?.tokens) ? (pair.tokens as unknown[]).map(number) : [];
    if (typeof pair?.name !== 'string' || baseIndex === undefined || quoteIndex === undefined) continue;
    const base = tokens.get(baseIndex);
    const tokenId = typeof base?.tokenId === 'string' ? base.tokenId.toLowerCase() : '';
    const fund = own(HL_SPOT_FUNDS, tokenId);
    if (!fund || typeof base?.name !== 'string') continue;
    const quote = tokens.get(quoteIndex)?.name;
    const context = contextOf.get(pair.name) ?? {};
    const priceUsd = number(context.markPx) ?? number(context.midPx);
    const evm = record(base.evmContract)?.address;
    const market: HlMarket = {
      id: pair.name,
      venue: 'spot',
      dex: 'spot',
      dexName: 'HyperCore',
      ticker: base.name,
      name: fund.name,
      kind: fund.kind,
      type: fund.kind === 'gold' || fund.kind === 'silver' ? 'commodity' : 'etf',
      ...(priceUsd !== undefined && priceUsd > 0 ? { priceUsd } : {}),
      ...(number(context.prevDayPx) ? { prevDayPx: number(context.prevDayPx) } : {}),
      volumeUsd: number(context.dayNtlVlm) ?? 0,
      ...(typeof quote === 'string' ? { quote } : {}),
      ...(typeof evm === 'string' && /^0x[0-9a-fA-F]{40}$/.test(evm) ? { evmAddress: evm.toLowerCase() } : {}),
      note: fund.note,
      ...(fund.warning ? { warning: fund.warning } : {}),
      delisted: false,
    };
    const before = best.get(tokenId);
    const better = !before || market.volumeUsd > before.volumeUsd || (market.volumeUsd === before.volumeUsd && quote === 'USDC' && before.quote !== 'USDC');
    if (better) best.set(tokenId, market);
  }
  return [...best.values()];
}

/** Change of the price over the last 24 hours in percent. */
export function hlChange(market: Pick<HlMarket, 'priceUsd' | 'prevDayPx'>): number | undefined {
  return market.priceUsd !== undefined && market.prevDayPx ? (market.priceUsd / market.prevDayPx - 1) * 100 : undefined;
}

/** Funding of a year in percent (positive: long positions pay short positions). */
export function hlFundingYearly(market: Pick<HlMarket, 'fundingHourly'>): number | undefined {
  return market.fundingHourly === undefined ? undefined : market.fundingHourly * 24 * 365 * 100;
}

/** Hyperliquid's page of a market. */
export function hlTradeUrl(market: Pick<HlMarket, 'venue' | 'id' | 'ticker' | 'quote'>): string {
  return market.venue === 'spot'
    ? `https://app.hyperliquid.xyz/trade/${encodeURIComponent(market.ticker)}/${encodeURIComponent(market.quote ?? 'USDC')}`
    : `https://app.hyperliquid.xyz/trade/${encodeURIComponent(market.id).replace('%3A', ':')}`;
}

export interface HlFilter {
  group: RwaGroup;
  query?: string;
  /** Also markets that are no longer traded. */
  withDelisted?: boolean;
}

function searchText(market: HlMarket): string {
  const info = market.venue === 'perp' ? own(market.dex ? HL_PERP_FUNDS : HL_MAIN_FUNDS, market.ticker) : undefined;
  return [
    market.ticker,
    market.name,
    market.id,
    market.dex,
    market.dexName,
    'hyperliquid',
    market.venue === 'perp' ? 'perp perps derivat' : 'spot hypercore token',
    market.quote ?? '',
    market.evmAddress ?? '',
    HL_FUND_TYPE_NAMES[market.type],
    market.leverage ? 'gehebelt' : '',
    RWA_KIND_NAMES[market.kind],
    RWA_KIND_WORDS[market.kind],
    info?.words ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

/** The markets of a filter, the most traded first (the same group and search as the tab's tokens). */
export function rankHlMarkets(markets: readonly HlMarket[], filter: HlFilter): HlMarket[] {
  const words = (filter.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return markets
    .filter((market) => (filter.withDelisted || !market.delisted) && inRwaGroup(market, filter.group))
    .filter((market) => {
      if (!words.length) return true;
      const text = searchText(market);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.volumeUsd - a.volumeUsd || (b.openInterestUsd ?? 0) - (a.openInterestUsd ?? 0) || a.id.localeCompare(b.id));
}
