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

// ------------------------------------------------------------------ whose token it is

/**
 * What CoinGecko puts into the names of the issuers' tokens, at their end ("NVIDIA (Ondo Tokenized Stock)", "SpaceX
 * xStock", "Cisco Systems, Inc. • Robinhood Token"), and how the symbol of such a token looks. CoinGecko checks what it
 * lists; the symbol keeps out a coin that only plays with such a name ("Backed By Belief").
 */
const ISSUER_NAMES = [
  ['ondo', /\(ondo tokeni[sz]ed[^)]*\)$/i, /on$/i],
  ['xstocks', /\bxstocks?\)?$/i, /x$/i],
  ['coinbase', /\(coinbase tokeni[sz]ed[^)]*\)$/i, /c$/i],
  ['robinhood', /(•\s*robinhood token|\(robinhood tokeni[sz]ed[^)]*\))$/i, /./],
  ['bstocks', /\(bstocks? tokeni[sz]ed[^)]*\)$/i, /b$/i],
  ['dinari', /\(dinari tokeni[sz]ed[^)]*\)$/i, /./],
  ['reality', /tokeni[sz]ed (stock|etf) \(reality\)$/i, /^r/i],
  ['backed', /^backed (?!by\b)/i, /^b/i],
  ['st0x', /(\(st0x[^)]*\)|\bst0x)$/i, /^wt/i],
  ['anchored', /(\(anchored tokeni[sz]ed[^)]*\)|\bastock)$/i, /^a/i],
  ['backpack', /\(backpack securities\)$/i, /./],
  ['eqx', /\(eqx tokeni[sz]ed[^)]*\)$/i, /^eq/i],
  ['stove', /\(stove tokeni[sz]ed[^)]*\)$/i, /s$/i],
  ['openstocks', /\(openstocks tokeni[sz]ed[^)]*\)$/i, /^o/i],
  // (no Securitize: its shares move only between wallets whose owner showed an identity card there)
];

/** The issuer of a coin of CoinGecko's whole list, by its name; undefined where it is no token of one. (On 2 January 2027 the list
 * had a coin whose name was null, and the whole directory of pools failed over it.) */
export function issuerOfCoin({ name, symbol }) {
  if (!name || !symbol) return undefined;
  const plain = name.replace(/&amp;/g, '&').trim();
  return ISSUER_NAMES.find(([, mark, form]) => mark.test(plain) && form.test(symbol.trim()))?.[0];
}

/** "NVIDIA (Robinhood Tokenized Stock)" -> "NVIDIA", "Wrapped Apple Inc. - Dinari" -> "Apple Inc.". */
export function shortName(name) {
  const plain = name.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const short = plain
    .replace(/\s*\((?:[^)]*\b(?:tokeni[sz]ed|robinhood|ondo|xstocks?|bstocks?|dinari|anchored|backed|reality|astocks?|rstocks?|coinbase|backpack|eqx|st0x|stove|securitize)\b[^)]*)\)/gi, ' ')
    .replace(/\b(?:robinhood (?:tokenized )?(?:stock|token)s?|ondo tokenized (?:stock|etf)s?|eqx tokeni[sz]ed|tokeni[sz]ed (?:stocks?|etfs?|equity)|xstocks?|astocks?|bstocks?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    // "NVIDIA • Robinhood Token", "Coinbase Global Inc ST0x", "Apple Inc. - Dinari"
    .replace(/\s+(?:st0x|- dinari)$/i, '')
    .replace(/\s+(?:class [a-c] )?(?:common stock|ordinary shares)$/i, '')
    .replace(/[\s,•-]+$/, '')
    .trim();
  // (a wrapped token of an issuer: "Wrapped Tesla xStock"; other coins keep the word, "Wrapped Bitcoin")
  return short === plain ? short : short.replace(/^wrapped\s+/i, '');
}

/** A fund by its name (the rules of the ETF catalog): no company such as "Northern Trust", but leveraged ones too. */
export const isFund = (name) => (FUND.test(name) || leverageOf(name) !== undefined) && !isCompany(name);
