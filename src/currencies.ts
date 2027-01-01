// The currencies stablecoins stand for: dollars, euros, francs, pounds, yen … Which coin stands for which one is told by
// its address (src/currency-data.ts, written by scripts/offene-listen.ts), never by its name: on Base alone 40 contracts
// call themselves EURC. A coin of another currency than the dollar is a stablecoin too, but never worth a dollar: its
// price comes from its pools like that of any other token.
import { BROKEN_DOLLARS, CURRENCY_TOKENS, UNPROVEN_DOLLARS } from './currency-data.ts';

export interface Currency {
  /** As the app calls it ("Franken"). */
  name: string;
  /** Its sign, for a coin without a logo. */
  sign: string;
  /** What a search finds it by, in small letters, beside its code and name. */
  words: string;
}

/** By their code (ISO 4217), in the order the app names them: the dollar first, then those with the most pools. */
export const CURRENCIES: Readonly<Record<string, Currency>> = {
  USD: { name: 'Dollar', sign: '$', words: 'us-dollar' },
  EUR: { name: 'Euro', sign: '€', words: '' },
  CHF: { name: 'Franken', sign: 'Fr', words: 'schweizer schweiz swiss franc' },
  GBP: { name: 'Pfund', sign: '£', words: 'britisches britische pound sterling england' },
  JPY: { name: 'Yen', sign: '¥', words: 'japanischer japan' },
  AUD: { name: 'Austral. Dollar', sign: 'A$', words: 'australischer australien' },
  CAD: { name: 'Kanad. Dollar', sign: 'C$', words: 'kanadischer kanada' },
  NZD: { name: 'Neuseeland-Dollar', sign: 'N$', words: 'neuseeländischer' },
  SGD: { name: 'Singapur-Dollar', sign: 'S$', words: 'singapurischer' },
  HKD: { name: 'Hongkong-Dollar', sign: 'H$', words: '' },
  CNY: { name: 'Yuan', sign: '¥', words: 'chinesischer china renminbi cnh' },
  KRW: { name: 'Won', sign: '₩', words: 'koreanischer südkoreanischer korea' },
  INR: { name: 'Ind. Rupie', sign: '₹', words: 'indische indien' },
  IDR: { name: 'Rupiah', sign: 'Rp', words: 'indonesische indonesien' },
  MYR: { name: 'Ringgit', sign: 'RM', words: 'malaysischer malaysia' },
  PHP: { name: 'Philipp. Peso', sign: '₱', words: 'philippinischer philippinen' },
  THB: { name: 'Baht', sign: '฿', words: 'thailändischer thailand' },
  VND: { name: 'Dong', sign: '₫', words: 'vietnamesischer vietnam' },
  BRL: { name: 'Real', sign: 'R$', words: 'brasilianischer brasilien' },
  MXN: { name: 'Mexik. Peso', sign: 'M$', words: 'mexikanischer mexiko' },
  ARS: { name: 'Argent. Peso', sign: 'A$', words: 'argentinischer argentinien' },
  COP: { name: 'Kolumb. Peso', sign: 'C$', words: 'kolumbianischer kolumbien' },
  CLP: { name: 'Chilen. Peso', sign: 'C$', words: 'chilenischer chile' },
  PEN: { name: 'Peruan. Sol', sign: 'S/', words: 'peruanischer peru' },
  UYU: { name: 'Urug. Peso', sign: '$U', words: 'uruguayischer uruguay' },
  BOB: { name: 'Boliviano', sign: 'Bs', words: 'bolivien' },
  TRY: { name: 'Türk. Lira', sign: '₺', words: 'türkische türkei' },
  PLN: { name: 'Złoty', sign: 'zł', words: 'zloty polnischer polen' },
  UAH: { name: 'Hrywnja', sign: '₴', words: 'ukrainische ukraine' },
  ZAR: { name: 'Rand', sign: 'R', words: 'südafrikanischer südafrika' },
  NGN: { name: 'Naira', sign: '₦', words: 'nigerianischer nigeria' },
  KES: { name: 'Kenia-Schilling', sign: 'KSh', words: 'kenianischer kenia' },
  GHS: { name: 'Cedi', sign: '₵', words: 'ghanaischer ghana' },
  AED: { name: 'Dirham', sign: 'Dh', words: 'emirate' },
  ILS: { name: 'Schekel', sign: '₪', words: 'israelischer israel' },
};

export const CURRENCY_CODES: readonly string[] = Object.keys(CURRENCIES);

export const isCurrency = (code: string): boolean => CURRENCY_CODES.includes(code);

/** "Franken (CHF)"; the code alone for one without a name here. */
export const currencyLabel = (code: string): string => (isCurrency(code) ? `${CURRENCIES[code]!.name} (${code})` : code);

let table: ReadonlyMap<string, string> | undefined;

/**
 * The code of the currency a coin at this address stands for: undefined for a dollar (the list of tokens knows those)
 * and for everything else. `chainId` undefined: a mint on Solana.
 */
export function currencyAt(chainId: string | undefined, address: string | undefined): string | undefined {
  if (!address) return undefined;
  if (!table) {
    const all = new Map<string, string>();
    for (const [code, chains] of Object.entries(CURRENCY_TOKENS)) for (const [chain, tokens] of Object.entries(chains)) for (const token of tokens) all.set(`${chain}:${token}`, code);
    table = all;
  }
  return address.startsWith('0x') ? table.get(`${chainId}:${address.toLowerCase()}`) : table.get(`solana:${address}`);
}

/** The coins of other currencies than the dollar on a chain. */
export const currencyCoins = (chainId: string): string[] => Object.values(CURRENCY_TOKENS).flatMap((chains) => chains[chainId] ?? []);

const isIn = (table: Readonly<Record<string, readonly string[]>>, chainId: string | undefined, address: string | undefined): boolean => Boolean(chainId && address && table[chainId]?.includes(address.toLowerCase()));

/** Was meant to be a dollar and is worth less (USDX, MIM), as the lists of the app were made. */
export const isBrokenDollar = (chainId: string | undefined, address: string | undefined): boolean => isIn(BROKEN_DOLLARS, chainId, address);

/** Calls itself a dollar and does not count as one: broken, or nobody answers for it (no open list names its contract). */
export const isDoubtfulDollar = (chainId: string | undefined, address: string | undefined): boolean => isBrokenDollar(chainId, address) || isIn(UNPROVEN_DOLLARS, chainId, address);

/** Bears the name of a dollar and is none: FRAX, the renamed shares (FXS) of the project whose stablecoin once was called so. */
export const isNoDollar = (address: string | undefined): boolean => NO_DOLLARS.has(address?.toLowerCase() ?? '');
const NO_DOLLARS: ReadonlySet<string> = new Set(['0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0', '0xe48a3d7d0bc88d552f730b62c006bc925eadb9ee', '0x9d2f299715d94d8a7e6f5eaa8e654e8c74a988a7']);

/**
 * Names only a coin of that currency bears, for a pool or vault whose token addresses nobody told. A token that takes one
 * of them without being in the table is a stranger (fund-tokens.ts).
 */
const SYMBOLS: ReadonlyMap<string, string> = new Map(
  (
    'EUR:EURC,EURCV,EURE,EURS,EURI,EURQ,EUROP,EURA,EURR,EUR0,EURAU,EUROE,EUROC,AGEUR,CEUR,DEURO,VEUR,JEUR CHF:ZCHF,VCHF,XCHF,CHFAU GBP:TGBP,GBPA,GBPE,VGBP JPY:JPYC,GYEN,JPYSC ' +
    'AUD:AUDD,AUDF,AUDM,AUDX CAD:CADC,CADD,QCAD SGD:XSGD HKD:HKDAP CNY:CNHT,AXCNH KRW:KRW1,KRWQ IDR:IDRX,IDRT,XIDR MYR:MYRC PHP:PHPC VND:VNDC ' +
    'BRL:BRZ,BRLA,BRLV,WBRL MXN:MXNB,MXNT,MXNE,WMXN ARS:WARS COP:COPM,WCOP CLP:WCLP PEN:WPEN UYU:WUYU TRY:TRYB ZAR:ZARP,ZARU NGN:CNGN'
  )
    .split(' ')
    .flatMap((part) => {
      const [code, names] = part.split(':') as [string, string];
      return names.split(',').map((name) => [name, code] as const);
    }),
);

/** A symbol as the lists write it: no difference between CNH₮ and CNHT, EURØP and EUROP. */
const plainName = (symbol: string): string => symbol.trim().toUpperCase().replaceAll('₮', 'T').replaceAll('Ø', 'O');

/** The currency a symbol names; only where the address is not known (anyone can call a token EURC). */
export const currencyNamed = (symbol: string): string | undefined => SYMBOLS.get(plainName(symbol));

/** What a search finds a currency by: its code, its names and the words for all of them. */
export function currencyWords(code: string): string {
  const { name, words } = CURRENCIES[code] ?? { name: '', words: '' };
  return `${code} ${name} ${words} ${code === 'USD' ? '' : 'fremdwährung fremdwährungen'} währung währungen devisen forex fiat`.toLowerCase().replace(/\s+/g, ' ').trim();
}
