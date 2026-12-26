// How the names of tokenized assets are read, shared by the scripts that write the catalogs (rwa-katalog.mjs,
// solana-liste.mjs): what is a fund, a company whose name only sounds like one, a leveraged product and its factor.

export const FUND =
  /\b(etf|etp|etc|etn|trust|fund|index|xstock of|ucits|msci|ftse|stoxx|dax|s&p|sp500|nasdaq|russell|treasury|t-bill|bond|dtf|portfolio)\b|spdr|ishares|vanguard|invesco|global x\b/i;
/** Physical metal funds whose names say no "ETF" ("abrdn Physical Platinum Shares xStock"). */
export const PHYSICAL = /\b(physical|shares)\b.*\b(gold|silver|platinum|palladium|precious metals?)\b|\b(gold|silver|platinum|palladium|precious metals?)\b.*\b(shares|trust|etf|etc|etp)\b/i;
/**
 * Companies whose names look like funds: REITs ("Digital Realty Trust"), banks ("Northern Trust"), the index
 * providers and fund companies themselves ("MSCI", "Nasdaq Inc.", "Invesco Ltd."). A name with "ETF", "fund" or
 * "index" stays a fund.
 */
const COMPANY =
  /\b(inc|ltd|limited|corp|corporation|plc|holdings|company|llc|n\.v|s\.a)\b\.?|(realty|property|properties|residential|investment|northern) trust\b|^(msci|s&p global|invesco|blackrock|state street|franklin resources|t\. ?rowe price( group)?|wisdomtree|janus henderson( group)?|cboe global markets|intercontinental exchange|cme group)( inc| ltd| corp| group)?\.?\s*(xstock|astock|tokenized stock.*|\(.*\)|• robinhood token)?$/i;
const FUND_WORD = /\b(etf|etp|etn|etc|fund|index|ucits|bond|treasury|spdr|ishares)\b/i;
export const isCompany = (name) => COMPANY.test(name.replace(/\b(etf|fund|funds) trust\b/gi, '')) && !FUND_WORD.test(name);

/** Leveraged and inverse products: for trading over a day, not for holding (the app says so on their card). */
export const LEVERAGED = /\b([235]x|bull|bear|ultrapro|ultrashort|ultra|inverse|daily target|vix|leveraged?)\b|proshares short|short (qqq|s&p|bitcoin|dow)|\btqqq\b|\bsqqq\b|flexible leverage/i;

/** Factors of the funds whose names do not say them. */
const FACTORS = { TQQQ: 3, SQQQ: -3, SOXL: 3, SOXS: -3, UPRO: 3, SPXU: -3, UVXY: 1.5, SVXY: -0.5, QLD: 2, SSO: 2, SDS: -2, SH: -1, PSQ: -1, BITX: 2, ETHU: 2, KORU: 3, TBT: -2, TMV: -3, TMF: 3, UVIX: 2 };

/** The factor of a leveraged product (3, -3 …); undefined for every other name. */
export function leverageOf(name, ticker) {
  const known = ticker ? FACTORS[ticker.toUpperCase()] : undefined;
  if (known !== undefined) return known;
  if (!LEVERAGED.test(name)) return undefined;
  const said = /(\d(?:\.\d+)?)\s*x\b/i.exec(name);
  const factor = said ? Number(said[1]) : /ultrapro/i.test(name) ? 3 : /\bultra(short)?\b/i.test(name) ? 2 : /proshares short|short (qqq|s&p|bitcoin|dow)|inverse/i.test(name) ? 1 : undefined;
  // "VIX" alone is no factor ("VIX Short-Term Futures"): such a fund loses value over time all the same
  if (factor === undefined) return /\bvix\b/i.test(name) ? 1 : 2;
  return /\b(bear|(?:ultra)?short(?!-)|inverse)\b/i.test(name) ? -factor : factor;
}
