// The year for a tax return, worked out from the ledger (src/app/ledger.ts): what was sold and what it had cost (first in,
// first out), how long it was held, what came in as rewards and interest, and the fees. Pure rules, no advice: how
// positions in a pool are taxed is not settled in Germany. The careful view counts here: putting money into a position
// sells both tokens at their price then, taking it out buys them anew. What cannot be told is listed, never guessed.
import { csvCell } from './csv.ts';
import { chainInfo } from './chains.ts';
import { amountHint, parseDecimal } from './numbers.ts';
import { isDollarToken } from './pegs.ts';
import type { LedgerEntry, LedgerMove } from './app/ledger.ts';

/** Private sales within a year of buying are free up to this in total (Germany, § 23 EStG, since 2024), euros. */
export const FREE_SALES_EUR = 1_000;
/** Other income like rewards and interest (§ 22 Nr. 3 EStG), euros. */
export const FREE_INCOME_EUR = 256;

/** What the user knows of a token the app never saw bought. */
export interface KnownCost {
  /** Euros per token. */
  price: number;
  /** Bought more than a year before it was sold. */
  long?: boolean;
}

export interface TaxOptions {
  /** Dollars per euro where the ledger has no rate of its own (before 1.69.0). */
  usdPerEur: number;
  /** By token symbol. */
  known?: Readonly<Record<string, KnownCost>>;
}

/** One sale, or a part of it when the token was bought at several times. */
export interface TaxSale {
  at: number;
  asset: string;
  amount: number;
  /** Euros. */
  proceeds: number;
  cost: number;
  gain: number;
  /** When it was bought (undefined: by the user's own word). */
  boughtAt?: number;
  /** Held for more than a year. */
  long: boolean;
  title: string;
  hash: string;
  chainId: string;
}

export interface TaxIncome {
  at: number;
  asset: string;
  amount: number;
  /** Euros; undefined: it had no price. */
  value?: number;
  title: string;
  hash: string;
  chainId: string;
}

export interface TaxReport {
  year: number;
  sales: TaxSale[];
  income: TaxIncome[];
  /** Gains less losses of sales within a year (positions included), and the tax-free ones after more than a year. */
  shortGain: number;
  longGain: number;
  /** Of `shortGain`: positions in pools, what came out less what went in. */
  positionGain: number;
  incomeEur: number;
  /** Network fees. */
  feesEur: number;
  /** Transactions whose gas had no price: not in `feesEur`. */
  feesUnpriced: number;
  /** Tokens sold whose buying the app does not know: by token, amount and what they brought. Not in the gains. */
  unknown: { asset: string; amount: number; proceeds: number }[];
  /** Still in positions at the end of the year: what went in and did not come back yet. */
  inPositionsEur: number;
  /** Transactions nobody can sort by themselves (one way only, or without prices). */
  unclear: { at: number; title: string; kind: string; hash: string; chainId: string }[];
  /** Sent away (no sale: to an own wallet or as a gift). */
  sentEur: number;
  bridges: number;
  /** Transactions of the year, and how many of them had no euro rate of their own. */
  count: number;
  withoutRate: number;
}

/** What is left of a buy. */
export interface OpenLot {
  /** When it was bought. */
  at?: number;
  amount: number;
  /** Euros for all of it. */
  cost: number;
}

/** A pool the wallet has money in: what went in less what came out. */
interface Pool {
  cost: number;
  open: number;
  /** All that ever went in and came out: much more out than in means a position the app did not see opened. */
  in: number;
  out: number;
  /** Money came out of a position that is being closed; settled once nothing more comes. */
  closing?: { at: number; entry: LedgerEntry };
}

/** The steps of an exit follow each other within this time. */
const EXIT_MS = 60 * 60_000;
/** More than this times what went in, and part of it was put in without the app. */
const PLAUSIBLE = 1.5;
/** A sale of this little more than was bought is rounding (share of the amount). */
const ROUNDING = 0.002;
/** A token called like a dollar and sold within this share of one was a dollar (small ones trade up to 2 % below it). */
const DOLLAR_BAND = 0.05;

const SWAPS = new Set(['Tausch', 'Rewards getauscht', 'Tausch für Gas', 'Umgewandelt', 'Verzinsung']);
const QUIET = new Set(['Freigabe', 'Freigabe entzogen', 'Gestakt']);

/** The coin behind its wrapped form: WETH is ETH, WSOL is SOL. */
export function assetOf(chainId: string, move: Pick<LedgerMove, 'token' | 'symbol'>): string {
  const gas = chainId === '792703809' ? 'SOL' : chainInfo(chainId)?.gasSymbol;
  return move.token === 'native' || (gas && move.symbol.toUpperCase() === `W${gas.toUpperCase()}`) ? (gas ?? move.symbol) : move.symbol;
}

/**
 * More than a year between buying and selling, as German law counts it (§§ 187, 188 BGB): by whole days. The day of the
 * buy does not count, the year ends with its anniversary, a sale is free from the day after. What was bought on 29
 * February has its year over at the end of February.
 */
export function overAYear(boughtAt: number, soldAt: number): boolean {
  return soldAt >= freeFrom(boughtAt);
}

/** The first moment a sale is free. */
export function freeFrom(boughtAt: number): number {
  const bought = new Date(boughtAt);
  const [year, month] = [bought.getFullYear() + 1, bought.getMonth()];
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(bought.getDate(), last) + 1).getTime();
}

/** "WETH/USDC" as the title names it, and the same for both orders (pools list their tokens differently). */
const pairName = (text: string): string | undefined => /[^\s/()]+\/[^\s/()]+/.exec(text)?.[0];
const pairOf = (text: string): string | undefined => pairName(text)?.split('/').sort().join('/');
const operationOf = (title: string): string => /^(Rebalance|Compound|Auflösen|Erhöhen|Verringern|Abholen|Anlegen)\b/.exec(title)?.[1] ?? '';

/** The years the ledger has transactions of, the newest first. */
export function taxYears(entries: readonly LedgerEntry[]): number[] {
  return [...new Set(entries.map((entry) => new Date(entry.at).getFullYear()))].sort((a, b) => b - a);
}

/** Works out a year. `entries`: everything the ledger has, from its beginning (what was bought earlier counts). */
export function taxReport(entries: readonly LedgerEntry[], year: number, options: TaxOptions): TaxReport {
  return workOut(entries, year, options).report;
}

/** What the wallet holds now, by asset (assetOf): each buy that is not sold yet, the first one first. */
export function openLots(entries: readonly LedgerEntry[], options: TaxOptions, now: number): ReadonlyMap<string, readonly OpenLot[]> {
  return workOut(entries, new Date(now).getFullYear(), options).lots;
}

function workOut(entries: readonly LedgerEntry[], year: number, options: TaxOptions): { report: TaxReport; lots: ReadonlyMap<string, readonly OpenLot[]> } {
  const report: TaxReport = { year, sales: [], income: [], shortGain: 0, longGain: 0, positionGain: 0, incomeEur: 0, feesEur: 0, feesUnpriced: 0, unknown: [], inPositionsEur: 0, unclear: [], sentEur: 0, bridges: 0, count: 0, withoutRate: 0 };
  const lots = new Map<string, OpenLot[]>();
  const pools = new Map<string, Pool>();
  const unknown = new Map<string, { asset: string; amount: number; proceeds: number }>();
  const inYear = (at: number) => new Date(at).getFullYear() === year;
  const end = new Date(year + 1, 0, 1).getTime();

  /** Takes `amount` of an asset out of what was bought first; what is missing comes without a cost. */
  const take = (asset: string, amount: number): { parts: OpenLot[]; missing: number } => {
    const list = lots.get(asset) ?? [];
    const parts: OpenLot[] = [];
    let left = amount;
    while (left > 0 && list.length) {
      const lot = list[0]!;
      const used = Math.min(left, lot.amount);
      const cost = lot.amount > 0 ? (lot.cost * used) / lot.amount : 0;
      parts.push({ at: lot.at, amount: used, cost });
      lot.amount -= used;
      lot.cost -= cost;
      left -= used;
      if (lot.amount <= 1e-12 * Math.max(1, amount)) list.shift();
    }
    return { parts, missing: left <= amount * ROUNDING && parts.length ? 0 : left };
  };
  const buy = (asset: string, amount: number, cost: number, at: number) => {
    const list = lots.get(asset) ?? [];
    list.push({ at, amount, cost });
    lots.set(asset, list);
  };
  const book = (entry: LedgerEntry, sale: Omit<TaxSale, 'gain' | 'title' | 'hash' | 'chainId' | 'at'>, position = false) => {
    if (!inYear(entry.at)) return;
    const gain = sale.proceeds - sale.cost;
    report.sales.push({ ...sale, at: entry.at, gain, title: entry.title || entry.kind, hash: entry.hash, chainId: entry.chainId });
    if (sale.long) report.longGain += gain;
    else report.shortGain += gain;
    if (position) report.positionGain += gain;
  };
  const rateOf = (entry: LedgerEntry): number => (entry.eur && entry.eur > 0 ? entry.eur : options.usdPerEur);
  const sell = (entry: LedgerEntry, asset: string, amount: number, proceeds: number) => {
    const { parts, missing } = take(asset, amount);
    const held = amount - missing;
    for (const part of parts) {
      const share = held > 0 ? (proceeds * (held / amount) * part.amount) / parts.reduce((sum, each) => sum + each.amount, 0) : 0;
      book(entry, { asset, amount: part.amount, proceeds: share, cost: part.cost, boughtAt: part.at, long: part.at !== undefined && overAYear(part.at, entry.at) });
    }
    if (!(missing > 0)) return;
    const rest = (proceeds * missing) / amount;
    const known = options.known?.[asset];
    // a dollar the app did not see coming in cost a dollar; what is only called so tells by its price (FRAX at 0.24, a "CASH")
    if (isDollarToken(asset) && Math.abs((rest * rateOf(entry)) / missing - 1) <= DOLLAR_BAND) return;
    if (known && known.price > 0) book(entry, { asset, amount: missing, proceeds: rest, cost: missing * known.price, long: Boolean(known.long) });
    else if (inYear(entry.at)) {
      const line = unknown.get(asset) ?? { asset, amount: 0, proceeds: 0 };
      line.amount += missing;
      line.proceeds += rest;
      unknown.set(asset, line);
    }
  };
  /** A position is closed for good: what never came back is a loss. */
  const settle = (pool: Pool) => {
    if (!pool.closing) return;
    const { entry } = pool.closing;
    pool.closing = undefined;
    pool.open = Math.max(0, pool.open - 1);
    if (pool.open > 0 || !(pool.cost > 0)) return;
    book(entry, { asset: `Position ${pairName(entry.title) ?? ''}`.trim(), amount: 1, proceeds: 0, cost: pool.cost, long: false }, true);
    pool.cost = 0;
  };

  for (const entry of entries) {
    if (entry.at >= end) break;
    const rate = rateOf(entry);
    const counted = inYear(entry.at);
    if (counted) {
      report.count++;
      if (!entry.eur && entry.moves.length) report.withoutRate++;
    }
    for (const pool of pools.values()) if (pool.closing && entry.at - pool.closing.at > EXIT_MS) settle(pool);
    if (entry.gas?.amount) {
      if (counted) {
        report.feesEur += (entry.gas.amount * (entry.gas.usd ?? 0)) / rate;
        if (entry.gas.usd === undefined) report.feesUnpriced += 1;
      }
      // the coin is gone with its cost, without a sale of its own
      take(entry.chainId === '792703809' ? 'SOL' : entry.gas.symbol, entry.gas.amount);
    }
    if (QUIET.has(entry.kind)) continue;
    // both forms of a coin are one: wrapping moves nothing
    const net = new Map<string, { amount: number; usd?: number }>();
    for (const move of entry.moves) {
      const asset = assetOf(entry.chainId, move);
      const line = net.get(asset) ?? { amount: 0 };
      line.amount += move.amount;
      line.usd ??= move.usd;
      net.set(asset, line);
    }
    const sides = [...net].filter(([, line]) => Math.abs(line.amount) > 1e-12).map(([asset, line]) => ({ asset, amount: line.amount, value: line.usd === undefined ? undefined : (Math.abs(line.amount) * line.usd) / rate }));
    const outs = sides.filter((side) => side.amount < 0);
    const ins = sides.filter((side) => side.amount > 0);
    if (!sides.length) continue;
    const worth = (list: typeof sides) => (list.length && list.every((side) => side.value !== undefined) ? list.reduce((sum, side) => sum + side.value!, 0) : undefined);
    const unclear = () => {
      if (counted) report.unclear.push({ at: entry.at, title: entry.title, kind: entry.kind, hash: entry.hash, chainId: entry.chainId });
    };
    if (entry.kind === 'Bridge') {
      // the same token on another chain: neither sold nor bought (its arrival is no transaction of the app)
      if (counted) report.bridges++;
      continue;
    }
    if (entry.kind === 'Gesendet') {
      for (const side of outs) take(side.asset, -side.amount);
      if (counted) report.sentEur += worth(outs) ?? 0;
      continue;
    }
    const operation = operationOf(entry.title);
    const pair = pairOf(entry.title);
    const puts = entry.kind === 'Position angelegt' || entry.kind === 'Position erhöht';
    const takes = entry.kind === 'Liquidität entnommen' || (entry.kind === 'Gebühren eingesammelt' && ['Rebalance', 'Auflösen', 'Verringern'].includes(operation));
    if ((puts || takes) && pair) {
      const key = `${entry.chainId}:${pair}`;
      const pool = pools.get(key) ?? { cost: 0, open: 0, in: 0, out: 0 };
      pools.set(key, pool);
      const [paid, got] = [worth(outs) ?? (outs.length ? undefined : 0), worth(ins) ?? (ins.length ? undefined : 0)];
      if (paid === undefined || got === undefined) {
        unclear();
        for (const side of outs) take(side.asset, -side.amount);
        for (const side of ins) buy(side.asset, side.amount, side.value ?? 0, entry.at);
        continue;
      }
      if (puts) {
        settle(pool);
        if (operation === '' || operation === 'Anlegen') pool.open++;
      }
      for (const side of outs) sell(entry, side.asset, -side.amount, side.value!);
      for (const side of ins) buy(side.asset, side.amount, side.value!, entry.at);
      pool.cost += paid;
      pool.in += paid;
      // a position from before the ledger, or opened on a page: what it cost is not known, so it is no gain
      const foreign = Math.max(0, pool.out + got - pool.in * PLAUSIBLE - 1) > 0 ? Math.max(0, got - pool.cost) : 0;
      if (foreign > 0 && counted) {
        const asset = `Position ${pairName(entry.title)} (Einzahlung unbekannt)`;
        const line = unknown.get(asset) ?? { asset, amount: 0, proceeds: 0 };
        line.amount++;
        line.proceeds += foreign;
        unknown.set(asset, line);
      }
      pool.out += got - foreign;
      // first what went in comes back, then it is a gain
      const back = Math.min(pool.cost, got);
      pool.cost -= back;
      if (!foreign && got - back > 0.005) book(entry, { asset: `Position ${pairName(entry.title)}`, amount: 1, proceeds: got, cost: back, long: false }, true);
      if (takes && operation === 'Auflösen') pool.closing = { at: entry.at, entry };
      continue;
    }
    if (outs.length && ins.length) {
      // a swap (also of a page in the browser): one side's price is enough
      const value = worth(outs) ?? worth(ins);
      if (value === undefined) {
        unclear();
        continue;
      }
      const spread = (list: typeof sides, side: (typeof sides)[number]) => {
        const known = worth(list);
        if (known !== undefined && known > 0) return (value * side.value!) / known;
        return list.length === 1 ? value : value / list.length;
      };
      for (const side of outs) sell(entry, side.asset, -side.amount, spread(outs, side));
      for (const side of ins) buy(side.asset, side.amount, spread(ins, side), entry.at);
      continue;
    }
    if (ins.length && !SWAPS.has(entry.kind) && entry.kind !== 'Im Browser' && entry.kind !== 'Transaktion') {
      // rewards, fees and interest: income at the price of the day, which is what they cost from then on
      for (const side of ins) {
        buy(side.asset, side.amount, side.value ?? 0, entry.at);
        if (!counted) continue;
        report.income.push({ at: entry.at, asset: side.asset, amount: side.amount, ...(side.value === undefined ? {} : { value: side.value }), title: entry.title || entry.kind, hash: entry.hash, chainId: entry.chainId });
        report.incomeEur += side.value ?? 0;
      }
      continue;
    }
    // one way only: something else than the app's own
    unclear();
    for (const side of outs) take(side.asset, -side.amount);
    for (const side of ins) buy(side.asset, side.amount, side.value ?? 0, entry.at);
  }
  for (const pool of pools.values()) settle(pool);
  report.inPositionsEur = [...pools.values()].reduce((sum, pool) => sum + pool.cost, 0);
  report.unknown = [...unknown.values()].filter((line) => line.proceeds >= 0.01).sort((a, b) => b.proceeds - a.proceeds);
  return { report, lots };
}

/** German numbers; a rest of rounding below zero is 0, not "-0". */
const german = (value: number, digits: number) => (Number(value.toFixed(digits)) === 0 ? 0 : value).toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: digits });
const day = (at: number) => {
  const date = new Date(at);
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
};
export const TAX_CSV_HEAD = ['Art', 'Datum', 'Token', 'Menge', 'Erlös EUR', 'Gekauft am', 'Kosten EUR', 'Gewinn EUR', 'Über 1 Jahr gehalten', 'Vorgang', 'Transaktion'];

/** The year as a table: every sale with its buying, every income, then the totals (semicolons, German numbers). */
export function taxCsv(report: TaxReport): string {
  const rows: string[][] = [TAX_CSV_HEAD];
  for (const sale of report.sales) {
    rows.push(['Verkauf', day(sale.at), sale.asset, german(sale.amount, 12), german(sale.proceeds, 2), sale.boughtAt === undefined ? '' : day(sale.boughtAt), german(sale.cost, 2), german(sale.gain, 2), sale.long ? 'ja' : 'nein', sale.title, sale.hash]);
  }
  for (const entry of report.income) rows.push(['Ertrag', day(entry.at), entry.asset, german(entry.amount, 12), entry.value === undefined ? 'ohne Kurs' : german(entry.value, 2), '', '', '', '', entry.title, entry.hash]);
  for (const line of report.unknown) rows.push(['Kauf unbekannt', '', line.asset, german(line.amount, 12), german(line.proceeds, 2), '', '', '', '', 'verkauft, ohne dass die App den Kauf kennt', '']);
  for (const entry of report.unclear) rows.push(['Bitte prüfen', day(entry.at), '', '', '', '', '', '', '', `${entry.kind}: ${entry.title}`, entry.hash]);
  const total = (name: string, value: number) => rows.push([name, String(report.year), '', '', '', '', '', german(value, 2), '', '', '']);
  total('Summe Gewinn bis 1 Jahr', report.shortGain);
  total('davon aus Positionen', report.positionGain);
  total('Summe Gewinn über 1 Jahr', report.longGain);
  total('Summe Erträge', report.incomeEur);
  total('Summe Netzwerkgebühren', report.feesEur);
  total('Noch in Positionen', report.inPositionsEur);
  return `\ufeff${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

/** No coin, stock or bar of gold costs this much a piece: whoever types it slipped, or meant all of it together. */
const MOST_PER_PIECE = 10_000_000;

/** What is wrong with a purchase price per piece as it was typed; undefined: nothing (an empty field takes it back). */
export function costProblem(text: string): string | undefined {
  if (!text.trim()) return undefined;
  const unclear = amountHint(text);
  if (unclear) return unclear;
  const value = parseDecimal(text);
  if (!(value > 0)) return 'Bitte einen Kurs über 0 eingeben oder das Feld leeren.';
  return value > MOST_PER_PIECE ? 'So viel kostet kein Token. Bitte den Kurs für ein einzelnes Stück eingeben.' : undefined;
}
