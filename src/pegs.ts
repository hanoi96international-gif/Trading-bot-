// Dollar stablecoins that lose their dollar: which tokens are meant, when a low price is real, what to say and when an
// exit may start. Pure rules, tested in node; src/app/peg-watch.ts reads the prices.
//
// Measured on 23.12.2026 over 13 chains (DexScreener, the pool with the most money): the large ones lie within 0.3 % of a
// dollar everywhere, small ones up to 2 % below it, broken ones far off (USDX 0.68, USDA 0.85).

export interface PegSettings {
  on: boolean;
  /** Warns from this many percent below a dollar on. */
  warnPercent: number;
  /** Closes the positions with the token from this many percent on; unset: only warns. */
  exitPercent?: number;
}

export const DEFAULT_PEG_SETTINGS: PegSettings = { on: true, warnPercent: 1 };
export const PEG_WARN_CHOICES = [0.5, 1, 2, 3];
export const PEG_EXIT_CHOICES = [2, 3, 5, 10];

/** Symbols of tokens that are meant to be worth one dollar (capital letters; not those that grow with interest). */
const DOLLARS = new Set(
  (
    'USDC USDBC USDC.E USDCE USDT USDT0 USD₮0 USD₮ USDT.E USDTE BSC-USD DAI DAI.E WXDAI USDS USDE FDUSD TUSD PYUSD GHO LUSD BOLD FRAX FRXUSD CRVUSD USD1 USDG RLUSD ' +
    'USDH AUSD USDB USDD BUSD DOLA USDF USDX USDA USDTB OUSD EUSD MUSD USD0 USDL USDP GUSD SUSD ALUSD MIM AXLUSDC AXLUSDT OUSDT FXUSD FEUSD USDXL APXUSD DEUSD USDU YUSD ' +
    'DUSD SATUSD THUSD USDAI CUSD USD+ HOLLAR UUSD USDS1 JUPUSD CASH'
  ).split(' '),
);

export function isDollarToken(symbol: string): boolean {
  return DOLLARS.has(symbol.trim().toUpperCase());
}

/** One look at a token: the market's price, the money in the pool it comes from, and what a second source says. */
export interface PegReading {
  at: number;
  usd: number;
  liquidityUsd: number;
  /** Price from a source of its own (the chain's pools against another dollar, a quote for a swap); undefined: none. */
  second?: number;
}

/** What the watch keeps of a token. */
export interface PegState {
  symbol: string;
  /** Only its name makes it a dollar, and it was seen at one. */
  stood?: true;
  last?: PegReading;
  /** The price is low since then, seen this often in a row. */
  lowSince?: number;
  lows: number;
  /** As low as the exit needs, seen this often in a row. */
  deep: number;
  /** The user was told at this many percent. */
  told?: number;
  /** Told and dismissed on the page at this many percent (it comes back when it gets worse). */
  dismissed?: number;
  /** Back at a dollar, seen this often in a row. */
  backs?: number;
  /** Has a second source, as asked at this time: without one it is never closed by itself. */
  pairedAt?: number;
  paired?: boolean;
}

export interface PegJudgement {
  /** Percent below a dollar, by the more careful of both sources (never below 0). */
  below: number;
  /** Both sources say so. */
  confirmed: boolean;
  /** Low, but not long or not surely enough yet. */
  suspicious: boolean;
  tell?: 'low' | 'lower' | 'back';
  /** The exit may start. */
  exit: boolean;
}

/**
 * So far from a dollar a token that only its name makes one may stand to be taken for one (percent): a coin called CASH
 * never was a dollar, so it cannot lose it.
 */
export const PEG_STOOD_PERCENT = 3;
/** Below this much money a pool's price alone says little. */
const THIN_USD = 50_000;
const THIN_PERCENT = 3;
/** Two looks this far apart, when both sources agree. */
const SURE_MS = 45_000;
const SURE_LOOKS = 2;
/** One source alone: this many looks over this long. */
const ALONE_MS = 10 * 60_000;
const ALONE_LOOKS = 3;
/** Told again when it falls below the next of these. */
const STEPS = [3, 5, 10, 20, 40, 60, 80];
export const PEG_CHECK_MS = 5 * 60_000;
export const PEG_SOON_MS = 60_000;
/** After this long without a new price the last one says nothing about now: four looks in a row had no answer. */
export const PEG_STALE_MS = 4 * PEG_CHECK_MS;

const percentBelow = (usd: number) => Math.max(0, (1 - usd) * 100);

/** Judges a new reading and keeps what it says in `state`. */
export function judgePeg(state: PegState, reading: PegReading, settings: PegSettings): PegJudgement {
  state.last = reading;
  const market = percentBelow(reading.usd);
  const second = reading.second === undefined ? undefined : percentBelow(reading.second);
  // both must say it: the smaller of the two counts
  const below = second === undefined ? market : Math.min(market, second);
  const confirmed = second !== undefined;
  const thin = !confirmed && reading.liquidityUsd < THIN_USD;
  const from = thin ? Math.max(THIN_PERCENT, settings.warnPercent) : settings.warnPercent;
  const low = below >= from - 1e-9;
  const deep = settings.exitPercent !== undefined && confirmed && below >= settings.exitPercent - 1e-9;
  state.deep = deep ? state.deep + 1 : 0;
  if (!low) {
    state.lows = 0;
    state.lowSince = undefined;
    if (state.told === undefined) return { below, confirmed, suspicious: false, exit: false };
    // back for good only near the dollar and twice in a row
    state.backs = below <= settings.warnPercent / 2 ? (state.backs ?? 0) + 1 : 0;
    if (state.backs < 2) return { below, confirmed, suspicious: true, exit: false };
    state.told = undefined;
    state.dismissed = undefined;
    state.backs = undefined;
    return { below, confirmed, suspicious: false, tell: 'back', exit: false };
  }
  state.backs = undefined;
  state.lows += 1;
  state.lowSince ??= reading.at;
  const held = reading.at - state.lowSince;
  const sure = confirmed ? state.lows >= SURE_LOOKS && held >= SURE_MS : state.lows >= ALONE_LOOKS && held >= ALONE_MS;
  if (!sure) return { below, confirmed, suspicious: true, exit: false };
  let tell: PegJudgement['tell'];
  if (state.told === undefined) tell = 'low';
  else if (STEPS.some((step) => state.told! < step && below >= step)) tell = 'lower';
  if (tell) state.told = below;
  return { below, confirmed, suspicious: true, ...(tell ? { tell } : {}), exit: deep && state.deep >= SURE_LOOKS };
}

/** The watch in a few words: "all at a dollar" only when every token has a price of now that says so. */
export function pegBadge(on: boolean, tokens: readonly { symbol: string; usd?: number; stale: boolean; unsure: boolean; low?: number }[]): { text: string; tone: '' | 'ok' | 'warn' | 'bad' } {
  if (!on) return { text: 'Aus', tone: '' };
  if (!tokens.length) return { text: 'Wartet auf Dollar-Token', tone: '' };
  const names = (list: readonly { symbol: string }[]) => [...new Set(list.map((token) => token.symbol))].join(', ');
  const low = tokens.filter((token) => token.low !== undefined);
  if (low.length) return { text: `${names(low)} unter 1 $`, tone: 'bad' };
  const unsure = tokens.filter((token) => token.unsure);
  if (unsure.length) return { text: `${names(unsure)} auffällig, prüft nach`, tone: 'warn' };
  const blind = tokens.filter((token) => token.usd === undefined || token.stale);
  if (blind.length) return { text: blind.length === tokens.length ? 'Kein Kurs' : `${blind.length} von ${tokens.length} ohne Kurs`, tone: 'warn' };
  return { text: 'Alle bei 1 $', tone: 'ok' };
}

/** Is the token low enough to stand on the page (told, and not dismissed at about this price)? */
export function pegShown(state: PegState): boolean {
  if (state.told === undefined) return false;
  return state.dismissed === undefined || STEPS.some((step) => state.dismissed! < step && state.told! >= step);
}

/** Reads the stored settings; anything odd falls back to the default. */
export function parsePegSettings(raw: string | null | undefined): PegSettings {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<PegSettings> | null;
    if (!value || typeof value !== 'object') return { ...DEFAULT_PEG_SETTINGS };
    const warnPercent = PEG_WARN_CHOICES.includes(value.warnPercent as number) ? value.warnPercent! : DEFAULT_PEG_SETTINGS.warnPercent;
    const exitPercent = PEG_EXIT_CHOICES.includes(value.exitPercent as number) && value.exitPercent! >= warnPercent ? value.exitPercent : undefined;
    return { on: value.on !== false, warnPercent, ...(exitPercent !== undefined ? { exitPercent } : {}) };
  } catch {
    return { ...DEFAULT_PEG_SETTINGS };
  }
}
