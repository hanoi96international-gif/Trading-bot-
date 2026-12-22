// Stock, index, ETF, commodity, currency and interest-rate markets of Hyperliquid for the tab "ETF & Aktien": the
// perpetual markets of the builder-deployed perp DEXes (HIP-3: XYZ, Paragon, EntropyIO, Felix, Kinetiq …) and of
// Hyperliquid's own perp DEX, and the stock, fund and gold tokens on HyperCore's spot market. Only shown: the app does
// not trade them. A market is known by its ticker in the tables below, else by the category its DEX gives it
// (Hyperliquid's "annotations"), so new markets appear without an update; crypto coins stay out. A spot token counts
// only by its token id, since anyone can deploy a token with a fund's name.
import { RWA_KIND_NAMES, RWA_KIND_WORDS, type RwaGroup, type RwaKind, inRwaGroup } from './rwa.ts';
import { stockName, stockTicker } from './stock-tokens.ts';

export const HL_INFO_URL = 'https://api.hyperliquid.xyz/info';

/** What a market follows. */
export type HlFundType = 'index' | 'etf' | 'basket' | 'rate' | 'commodity' | 'cryptoIndex' | 'stock' | 'preipo' | 'fx';

export const HL_FUND_TYPE_NAMES: Record<HlFundType, string> = {
  index: 'Index',
  etf: 'ETF',
  basket: 'Branchenkorb',
  rate: 'Zins',
  commodity: 'Rohstoff',
  cryptoIndex: 'Krypto-Index',
  stock: 'Aktie',
  preipo: 'Vorbörslich',
  fx: 'Währung',
};

/**
 * What the price of a market counts where it is not dollars: index points, percent (a yield), billions of dollars (the
 * value of a company or of the crypto market), dollars for a currency (four decimals), yen or won for one dollar.
 */
export type HlUnit = 'points' | 'percent' | 'billions' | 'currency' | 'yen' | 'won';

export interface HlFundInfo {
  name: string;
  kind: RwaKind;
  type: HlFundType;
  /** Leverage of a leveraged ETF: 3 for three times long, -3 for three times short. */
  leverage?: number;
  /** Words the search finds it by besides its name and ticker. */
  words?: string;
  /** What the price counts, where it is not dollars. */
  unit?: HlUnit;
  /** A sentence for the row. */
  note?: string;
}

// an index stands in its own points, also where it is counted in yen or won: no DEX converts it to dollars
const index = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'index', unit: 'points', words });
const etf = (name: string, kind: RwaKind, words = '', leverage?: number): HlFundInfo => ({ name, kind, type: 'etf', words, ...(leverage ? { leverage } : {}) });
const basket = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'basket', words });
const rate = (name: string, words = ''): HlFundInfo => ({ name, kind: 'bonds', type: 'rate', unit: 'percent', words: `zins zinsen rendite treasury staatsanleihen ${words}` });
const raw = (name: string, kind: RwaKind, words = ''): HlFundInfo => ({ name, kind, type: 'commodity', words });
const crypto = (name: string, unit: HlUnit, words = ''): HlFundInfo => ({ name, kind: 'index', type: 'cryptoIndex', unit, words: `krypto ${words}` });
const fx = (name: string, unit: HlUnit, words = ''): HlFundInfo => ({ name, kind: 'other', type: 'fx', unit, words: `währung währungen devisen forex fx dollar usd ${words}` });

const SP500 = 's&p 500 sp500 spx spy us500';
const NASDAQ = 'nasdaq 100 nasdaq-100 ndx qqq tech technologie';

/**
 * The funds, indexes, commodities, rates and currencies of the HIP-3 perp DEXes by ticker (the name without the DEX's
 * prefix "xyz:"), as listed on 22.12.2026. What is not here goes by the category of its DEX (marketInfo).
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
  VOL: index('Volatilität des S&P 500 (VOL)', 'usa', 'volatilität angst vix'),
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
  KSTR: etf('KraneShares China STAR 50', 'regions', 'china tech technologie halbleiter chips star 50'),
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
  LYTE: etf('Roundhill Photonics & Optics', 'sectors', 'photonik optik laser photonics optics'),
  NCLD: etf('Roundhill Neocloud', 'sectors', 'neocloud cloud rechenzentren ki ai'),
  // twice the daily move of one stock
  SNXX: etf('Tradr 2× Long SNDK (Sandisk)', 'sectors', 'sandisk speicher memory gehebelt', 2),
  MUU: etf('Direxion 2× MU (Micron)', 'sectors', 'micron speicher memory gehebelt', 2),
  NVDL: etf('GraniteShares 2× NVDA (Nvidia)', 'sectors', 'nvidia chips halbleiter gehebelt', 2),
  URNM: etf('Sprott Uranium Miners', 'commodities', 'uran uranium minen'),
  GDX: etf('VanEck Gold Miners', 'commodities', 'gold minen goldminen'),
  TLT: etf('iShares 20+ Year Treasury Bond', 'bonds', 'anleihen bonds treasury staatsanleihen ishares'),
  VXX: {
    ...etf('iPath VIX-Futures (VXX)', 'usa', 'volatilität vix angst'),
    note: 'Folgt Terminkontrakten auf den VIX, nicht dem VIX selbst, und verliert über die Zeit meist an Wert.',
  },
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
  TOTAL2: crypto('Krypto-Marktwert ohne Bitcoin (TOTAL2)', 'billions', 'marktwert total2 altcoins'),
  OTHERS: crypto('Krypto-Marktwert ohne die Top 10 (OTHERS)', 'billions', 'marktwert others altcoins'),
  BTCD: crypto('Bitcoin-Dominanz (Anteil am Krypto-Marktwert)', 'percent', 'marktwert btcd dominanz bitcoin'),
  BVIV: crypto('Bitcoin-Volatilität (BVIV, 30 Tage)', 'points', 'bviv volmex volatilität schwankung bitcoin'),
  // currencies
  EUR: fx('Euro in Dollar (EUR/USD)', 'currency', 'euro eur'),
  GBP: fx('Britisches Pfund in Dollar (GBP/USD)', 'currency', 'pfund pound gbp großbritannien'),
  JPY: fx('Dollar in Yen (USD/JPY)', 'yen', 'yen jpy japan'),
  KRW: fx('Dollar in Won (USD/KRW)', 'won', 'won krw korea'),
  DXY: fx('Dollar-Index (DXY)', 'points', 'index'),
};

/**
 * Markets of one DEX that count something else than the same ticker elsewhere, by Hyperliquid's full name. EntropyIO
 * began with companies before their listing and quotes their whole value: one point is a billion dollars, for Anthropic
 * at a fixed 17,615,362,573 shares (on 22.12.2026 its 2,412.9 were 17.62 times the share at XYZ).
 */
const HL_MARKETS: Record<string, HlFundInfo> = {
  'io:ANTH': {
    name: 'Anthropic (Firmenwert)',
    kind: 'stock',
    type: 'stock',
    unit: 'billions',
    words: 'ki ai claude',
    note: 'Der Kurs ist der Wert der ganzen Firma in Mrd. $ (gerechnet mit 17,6 Mrd. Aktien), nicht der einer Aktie.',
  },
  'io:OAI': {
    name: 'OpenAI (Firmenwert)',
    kind: 'preipo',
    type: 'preipo',
    unit: 'billions',
    words: 'ki ai chatgpt',
    note: 'Der Kurs ist der geschätzte Wert der ganzen Firma in Mrd. $, nicht der einer Aktie.',
  },
};

/**
 * Companies by Hyperliquid's ticker, where the lists of tokenized stocks (stockName) know none or a clumsy name: many
 * tickers are the DEX's own ("SMSN", "KIOXIA"). Names as the DEXes describe their markets ("perpAnnotation",
 * 22.12.2026).
 */
export const HL_STOCK_NAMES: Record<string, string> = {
  AAOI: 'Applied Optoelectronics',
  ACN: 'Accenture',
  ADVANTEST: 'Advantest (Japan)',
  AMAT: 'Applied Materials',
  AMEC: 'AMEC (China)',
  ANT: 'Anthropic',
  ANTH: 'Anthropic',
  ANTHROPIC: 'Anthropic',
  APP: 'AppLovin',
  BIRD: 'Smartbird',
  BOT: 'RoboStrategy',
  BX: 'Blackstone',
  CAMBRICON: 'Cambricon (China)',
  CIEN: 'Ciena',
  CIFR: 'Cipher Digital',
  COHR: 'Coherent',
  CRDO: 'Credo Technology',
  CRWD: 'CrowdStrike',
  CXMT: 'ChangXin Memory (China)',
  EBAY: 'eBay',
  GEV: 'GE Vernova',
  GIGADEV: 'GigaDevice (China)',
  GLW: 'Corning',
  HYUNDAI: 'Hyundai Motor (Korea)',
  IBIDEN: 'Ibiden (Japan)',
  JIO: 'Jio Platforms (Indien)',
  KIOXIA: 'Kioxia (Japan)',
  LRCX: 'Lam Research',
  MELI: 'MercadoLibre',
  MINIMAX: 'MiniMax (China)',
  NOK: 'Nokia',
  NOW: 'ServiceNow',
  NU: 'Nu Holdings (Nubank)',
  OAI: 'OpenAI',
  OPENAI: 'OpenAI',
  OURA: 'Oura',
  PANW: 'Palo Alto Networks',
  PURRDAT: 'Hyperliquid Strategies (PURR)',
  RELIANCE: 'Reliance Industries (Indien)',
  RTX: 'RTX',
  SHAZ: 'SharonAI',
  SHEIN: 'Shein (Hongkong)',
  SKHX: 'SK hynix (Korea)',
  SKHY: 'SK hynix (US-Papier, 1/10 Aktie)',
  SMSN: 'Samsung Electronics (Korea)',
  SNOW: 'Snowflake',
  SOFI: 'SoFi Technologies',
  SOFTBANK: 'SoftBank Group (Japan)',
  SPACEX: 'SpaceX',
  STRC: 'Strategy „Stretch“ (Vorzugsaktie)',
  TCNT: 'Tencent (Hongkong)',
  TENCENT: 'Tencent (Hongkong)',
  TER: 'Teradyne',
  TWST: 'Twist Bioscience',
  U: 'Unity',
  UMC: 'United Microelectronics (Taiwan)',
  UNITREE: 'Unitree Robotics (China)',
  VST: 'Vistra',
  WDC: 'Western Digital',
  XIAOMI: 'Xiaomi (Hongkong)',
  ZHIPU: 'Zhipu AI (Hongkong)',
};

/** Hyperliquid's own perp DEX lists crypto coins (a "SPX" there is a meme coin): only these are shown. */
export const HL_MAIN_FUNDS: Record<string, HlFundInfo> = {
  PAXG: raw('PAX Gold', 'gold', 'gold paxg paxos edelmetall'),
};

/** Tickers under which the lists of tokenized stocks know a company of another ticker at Hyperliquid (for its logo). */
const LISTED_AS: Record<string, string> = { SKHX: 'SKHY' };

/** What one says about a spot token on HyperCore. */
export interface HlSpotFund {
  name: string;
  kind: RwaKind;
  /** Ticker of the share or fund it follows ("NVDA"), for its logo. */
  asset?: string;
  /** About the issuer, for the row. */
  note: string;
  /** A doubt to show in warning colours. */
  warning?: string;
}

/** Shown for HyperCore's "SPY", "QQQ", "GLD" and "SLV": nothing is known about who stands behind them. */
export const HL_UNKNOWN_ISSUER =
  'Herausgeber unbekannt: Bei der Ausgabe ging die ganze Menge an eine einzige Adresse. Ob Fonds-Anteile den Token ' +
  'decken, ist nicht belegt.';

const LITTLE_KNOWN = 'Wenig bekannter Herausgeber: Deckung und Einlösung selbst prüfen.';
/** A wrapped xStock of Backed; all of them come from the same address on HyperCore as SPYX and QQQX. */
const wrappedStock = (name: string, symbol: string): HlSpotFund => ({
  name: `${name} (Wrapped xStock)`,
  kind: 'stock',
  asset: stockTicker(symbol, 'xstocks'),
  note: `Verpackter xStock (${symbol}) von Backed; auch auf HyperEVM.`,
});
/** A token of EQX; all twelve come from the same address on HyperCore. */
const eqx = (name: string, asset: string, kind: RwaKind = 'stock'): HlSpotFund => ({
  name: `${name} (EQX)`,
  kind,
  asset,
  note: 'Token von EQX auf HyperCore; auch auf HyperEVM.',
  warning: LITTLE_KNOWN,
});

/**
 * Stock, fund and gold tokens on HyperCore's spot market by token id (checked on 22.12.2026, the stocks with their
 * issuer's address). Left out: tokens with a company's name of unknown issuers, which hardly anyone trades (TSLA at
 * 1,399 $), and the xStocks without any trading (SNDKX, SPCXX, TSLAX, AAPLX, CRCLX).
 */
export const HL_SPOT_FUNDS: Record<string, HlSpotFund> = {
  '0x8e3a7531199e3f0d6e616a1f9edae9a3': wrappedStock('NVIDIA', 'wNVDAx'),
  '0xd7721f1acc95fd05516bdc5138ded7bc': wrappedStock('SK hynix', 'wSKHYx'),
  '0x6679db5a5be138456cf95b1fc7e870a5': wrappedStock('Micron', 'wMUx'),
  '0x62b49ad298b4b4e1a25724612f9da220': wrappedStock('Anthropic', 'wANTx'),
  '0xfcf10d9a2abb0db07aba1bedffb62508': eqx('NVIDIA', 'NVDA'),
  '0xdad4f6d7caa2e78c431a61f96feab683': eqx('Tesla', 'TSLA'),
  '0x2c4a311a3e3ecbb71bb802ab3571144e': eqx('Apple', 'AAPL'),
  '0xb91b6d60d85d9c7d85d2d0d96898612b': eqx('Alphabet', 'GOOGL'),
  '0x06cc89c2b3ef95ed5ea0eb680b63e056': eqx('Meta', 'META'),
  '0xb1cbb325020d0ee18163f19cd7495105': eqx('Microsoft', 'MSFT'),
  '0x0cbd6f054ea7f520aa2a7de9d4d68814': eqx('Amazon', 'AMZN'),
  '0x61c8a247686d0e6e2589b0b3d8a54055': eqx('Micron', 'MU'),
  '0x112d84b7a42e962197fac264c83a982c': eqx('SpaceX', 'SPCX'),
  '0x1247a62c5c066fe47b0ee8db7b1b9136': eqx('Anthropic', 'ANT'),
  '0x7a1d6d9667e95042d67abf9a61bb67bb': eqx('S&P 500', 'SPY', 'usa'),
  '0x21ec4a5bea95b95778597ace250543a5': eqx('Nasdaq 100', 'QQQ', 'usa'),
  '0x7ad071597884285ad3be27ef21a024f1': { name: 'S&P 500 (SPY)', kind: 'usa', note: 'Token „SPY“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xd443b26d9c0663dc89413d4cbab11b5b': { name: 'Nasdaq 100 (QQQ)', kind: 'usa', note: 'Token „QQQ“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xd0b13a173230b8e8dfd664ac0a00c9a8': { name: 'Gold (GLD)', kind: 'gold', note: 'Token „GLD“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0x354131c048026531b2e4bb07d3180977': { name: 'Silber (SLV)', kind: 'silver', note: 'Token „SLV“ auf HyperCore.', warning: HL_UNKNOWN_ISSUER },
  '0xf7d4cc2f969e1b4f6233bafd4f82f752': {
    name: 'Nasdaq 100 (Melt QQQ)',
    kind: 'usa',
    note: 'Token „Melt QQQ“ auf HyperCore.',
    warning: LITTLE_KNOWN,
  },
  '0xc0fe8a28e4fbcfb7c6cb298c8ae0f206': { name: 'S&P 500 (Unit SP500 xStock)', kind: 'usa', asset: 'SPY', note: 'SPYx von xStocks, über Unit auf HyperCore gebracht.' },
  '0x29067197b3125c8b82ad0f338e4a31b2': {
    name: 'S&P 500 (Wrapped SP500 xStock)',
    kind: 'usa',
    asset: 'SPY',
    note: 'Verpackter xStock (wSPYx) von Backed, dieselbe Adresse wie auf X Layer und Ink; auch auf HyperEVM.',
  },
  '0xbf0ff526276afdfba89c41a520e154fe': {
    name: 'Nasdaq 100 (Wrapped Nasdaq xStock)',
    kind: 'usa',
    asset: 'QQQ',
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
  /** The name Hyperliquid's own page shows, where it is another one ("SKHYNIX" for SKHX, "USDJPY" for JPY). */
  label?: string;
  /** Ticker of the share or fund it follows, where it is another one ("NVDA" of NVDAX), for the logo. */
  asset?: string;
  name: string;
  kind: RwaKind;
  type: HlFundType;
  leverage?: number;
  /** Price; in dollars unless `unit` says otherwise. */
  priceUsd?: number;
  unit?: HlUnit;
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
  /** More words the search finds it by. */
  words?: string;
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

/** What a DEX says about one of its markets. */
export interface HlAnnotation {
  /** "stocks", "preipo", "fx", "commodities", "indices", "rates", "crypto" (small letters; "" where it says none). */
  category: string;
  /** The name Hyperliquid's page shows. */
  displayName?: string;
  keywords: readonly string[];
}

const shortText = (value: unknown, most: number): string | undefined => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return text && text.length <= most ? text : undefined;
};

/** What the DEXes say about their markets, by Hyperliquid's full name (answer of "perpConciseAnnotations"). */
export function parseAnnotations(body: unknown): Map<string, HlAnnotation> {
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (perpConciseAnnotations)');
  const annotations = new Map<string, HlAnnotation>();
  for (const entry of body) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
    const about = record(entry[1]);
    const displayName = shortText(about?.displayName, 16);
    annotations.set(entry[0], {
      category: (shortText(about?.category, 20) ?? '').toLowerCase(),
      ...(displayName ? { displayName } : {}),
      keywords: Array.isArray(about?.keywords) ? about.keywords.map((word) => shortText(word, 24)).filter((word) => word !== undefined) : [],
    });
  }
  return annotations;
}

/** What a category of the DEXes stands for; "crypto" and unknown ones are not here. */
const CATEGORY_TYPES: Record<string, HlFundType> = {
  stocks: 'stock',
  stock: 'stock',
  equities: 'stock',
  preipo: 'preipo',
  'pre-ipo': 'preipo',
  fx: 'fx',
  forex: 'fx',
  commodities: 'commodity',
  commodity: 'commodity',
  indices: 'index',
  indexes: 'index',
  rates: 'rate',
};

/** The group in the tab of a market known by its category only ("other": shown under "Alle" and by the search). */
const TYPE_KINDS: Record<HlFundType, RwaKind> = {
  stock: 'stock',
  preipo: 'preipo',
  commodity: 'commodities',
  rate: 'bonds',
  fx: 'other',
  index: 'other',
  etf: 'other',
  basket: 'other',
  cryptoIndex: 'index',
};

const TYPE_UNITS: Partial<Record<HlFundType, HlUnit>> = { index: 'points', rate: 'percent', fx: 'currency' };

/** Shown for a market the tables do not know yet. */
export const HL_NEW_MARKET = 'Neu auf Hyperliquid: Name und Art laut der Börse.';

/** What a market follows: by the tables, else by its category. Undefined for a coin and for what nobody describes. */
function marketInfo(id: string, dex: string, ticker: string, annotation: HlAnnotation | undefined, coins: ReadonlySet<string> | undefined): HlFundInfo | undefined {
  const special = own(HL_MARKETS, id);
  if (special) return special;
  const category = annotation?.category ?? '';
  const known = own(dex ? HL_PERP_FUNDS : HL_MAIN_FUNDS, ticker);
  // a coin may have the ticker of a commodity or currency ("GAS")
  if (known && (category !== 'crypto' || known.type === 'cryptoIndex')) return known;
  if (!dex || category === 'crypto') return undefined;
  const company = own(HL_STOCK_NAMES, ticker) ?? stockName(ticker);
  // some DEXes describe not all of their markets: a known company, unless a coin has the same ticker
  let type = own(CATEGORY_TYPES, category) ?? (company && !coins?.has(ticker) ? 'stock' : undefined);
  if (!type) return undefined;
  if (type === 'stock' && !company && annotation?.keywords.some((word) => /^etfs?$/i.test(word))) type = 'etf';
  const name = type === 'stock' || type === 'preipo' ? company : undefined;
  const unit = TYPE_UNITS[type];
  return { name: name ?? annotation?.displayName ?? ticker, kind: TYPE_KINDS[type], type, ...(unit ? { unit } : {}), ...(name ? {} : { note: HL_NEW_MARKET }) };
}

/** The coins of Hyperliquid's own perp DEX (answer of "metaAndAssetCtxs" without `dex`). */
export function perpCoins(body: unknown): Set<string> {
  const universe = record(Array.isArray(body) ? body[0] : undefined)?.universe;
  const names = Array.isArray(universe) ? universe.map((entry) => record(entry)?.name) : [];
  return new Set(names.filter((name) => typeof name === 'string'));
}

/** What is known besides the markets of a DEX. */
export interface HlContext {
  annotations?: ReadonlyMap<string, HlAnnotation>;
  /** Hyperliquid's own coins, for markets without a category. */
  coins?: ReadonlySet<string>;
}

/**
 * The markets of one perp DEX (answer of "metaAndAssetCtxs" with `dex`; "" for Hyperliquid's own) that follow a stock,
 * a fund, an index, a commodity, a rate or a currency, with price, volume, open interest and funding.
 */
export function parsePerpMarkets(
  body: unknown,
  dex: string,
  dexName: string,
  tokenNames: ReadonlyMap<number, string> = KNOWN_TOKENS,
  { annotations, coins }: HlContext = {},
): HlMarket[] {
  if (!Array.isArray(body) || body.length < 2) throw new Error('Hyperliquid: unerwartete Antwort (metaAndAssetCtxs)');
  const meta = record(body[0]);
  const universe = meta?.universe;
  const contexts = body[1];
  if (!Array.isArray(universe) || !Array.isArray(contexts)) throw new Error('Hyperliquid: unerwartete Antwort (metaAndAssetCtxs)');
  const collateralIndex = number(meta?.collateralToken);
  const collateral = collateralIndex === undefined ? undefined : (tokenNames.get(collateralIndex) ?? KNOWN_TOKENS.get(collateralIndex));
  const markets: HlMarket[] = [];
  universe.forEach((entry, position) => {
    const asset = record(entry);
    const id = asset?.name;
    if (typeof id !== 'string') return;
    const prefix = dex ? `${dex}:` : '';
    if (dex ? !id.startsWith(prefix) : id.includes(':')) return;
    const ticker = id.slice(prefix.length);
    const annotation = annotations?.get(id);
    const info = marketInfo(id, dex, ticker, annotation, coins);
    if (!info) return;
    const label = annotation?.displayName;
    const words = [info.words, ...(annotation?.keywords ?? [])].filter(Boolean).join(' ');
    const context = record(contexts[position]) ?? {};
    const priceUsd = number(context.markPx) ?? number(context.oraclePx);
    const openInterest = number(context.openInterest);
    markets.push({
      id,
      venue: 'perp',
      dex,
      dexName,
      ticker,
      ...(label && label !== ticker ? { label } : {}),
      ...(own(LISTED_AS, ticker) ? { asset: own(LISTED_AS, ticker) } : {}),
      name: info.name,
      kind: info.kind,
      type: info.type,
      ...(info.leverage ? { leverage: info.leverage } : {}),
      ...(priceUsd !== undefined && priceUsd > 0 ? { priceUsd } : {}),
      ...(info.unit ? { unit: info.unit } : {}),
      ...(number(context.prevDayPx) ? { prevDayPx: number(context.prevDayPx) } : {}),
      volumeUsd: number(context.dayNtlVlm) ?? 0,
      ...(openInterest !== undefined && priceUsd !== undefined ? { openInterestUsd: openInterest * priceUsd } : {}),
      ...(number(context.funding) !== undefined ? { fundingHourly: number(context.funding) } : {}),
      ...(number(asset?.maxLeverage) ? { maxLeverage: number(asset?.maxLeverage) } : {}),
      ...(collateral ? { collateral } : {}),
      ...(words ? { words } : {}),
      ...(info.note ? { note: info.note } : {}),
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
 * The stock, fund and gold tokens on HyperCore's spot market (answer of "spotMetaAndAssetCtxs"): each token of HL_SPOT_FUNDS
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
      ...(fund.asset ? { asset: fund.asset } : {}),
      name: fund.name,
      kind: fund.kind,
      type: fund.kind === 'gold' || fund.kind === 'silver' ? 'commodity' : fund.kind === 'stock' ? 'stock' : 'etf',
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
  return [
    market.ticker,
    market.label ?? '',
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
    market.words ?? '',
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
