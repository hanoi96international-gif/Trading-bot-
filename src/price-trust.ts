// Whether a rebalance may put money around the price its pool has now.
//
// Once the price left a position's range, next to nobody else may have money in a small pool. Then anybody moves its price
// as far as they like for next to nothing, and a new position around that price pays them the difference: at ten times the
// real price nearly half of the money. So a price beyond the range, or away from the one the operation began at, is held
// against what the tokens cost elsewhere, and waited out while others say it is wrong. One close by is simply taken: that
// is nearly every one, it costs no question, and a wrong one could cost little there.
import { OFF_MARKET, isOffMarket, marketGap, offMarketText } from './pool-health.ts';

/**
 * Where nobody else names a price, the pool is the only market there is, and its price is taken as it is; one that jumped
 * further than this only once it stood for UNCONFIRMED_MS. (A false one would cost a tenth of the position at 25 %.)
 */
export const FAR_ALONE = 0.25;
export const UNCONFIRMED_MS = 60 * 60_000;
/** Whoever may know better does not answer: so long the bot waits for a word before it takes a nearer price without one. */
export const SILENT_MS = 10 * 60_000;

/** So long an operation pauses before it looks at such a price again. */
export const PRICE_WAIT_MS = 2 * 60_000;
/**
 * Most such prices are over with the next look (in a quick market one source is a minute behind the other): the log says
 * it at once, a message goes out only when it goes on for so long.
 */
export const PRICE_TELL_MS = 5 * 60_000;
/** Why the bot waits, and why a person had better wait too before more money goes in. */
export const PRICE_LOSS = 'Eine neue Position dort verlöre die Differenz an andere';
export const DEPOSIT_LOSS = 'Was du jetzt einzahlst, tauschen andere zu diesem Preis heraus, und du verlierst die Differenz. Besser warten, bis er wieder passt.';

/** How far a price stands beyond a range, as a share of its nearer bound; undefined where it is simply taken. */
export function strayed(price: number, lower: number, upper: number, feePips = 0): number | undefined {
  const share = price > upper ? price / upper - 1 : price < lower ? lower / price - 1 : 0;
  const fee = feePips > 0 && feePips < 1_000_000 ? feePips / 1_000_000 : 0;
  return share > OFF_MARKET + fee ? share : undefined;
}

export interface FarPrice {
  /** Whole B per whole A in the pool, how far that is beyond the range (strayed), and the pool's fee in millionths. */
  price: number;
  share: number;
  feePips?: number;
  /** The two tokens, with what the others say they cost. */
  tokens: readonly (readonly [symbol: string, usd: number | undefined])[];
  /** Somebody who may know a missing price gave no answer. */
  silent?: boolean;
}

export interface PriceDoubt {
  text: string;
  /** Once the price stood for so long it is taken all the same; undefined while others say it is wrong. */
  forMs?: number;
}

/** What speaks against a far price; undefined if others name it too, or nobody else could. */
export function farPriceDoubt({ price, share, feePips, tokens, silent }: FarPrice): PriceDoubt | undefined {
  const gap = marketGap(price, tokens[0]?.[1], tokens[1]?.[1]);
  if (gap !== undefined) return isOffMarket(gap, feePips) ? { text: offMarketText(gap) } : undefined;
  if (share <= FAR_ALONE && !silent) return undefined;
  const names = tokens.filter(([, usd]) => !usd).map(([symbol]) => symbol);
  const percent = share * 100;
  const far = percent >= 1_000 ? 'mehr als 1.000' : percent.toLocaleString('de-DE', { maximumFractionDigits: percent < 10 ? 1 : 0 });
  return {
    text:
      `Der Preis im Pool ist um etwa ${far} % weggesprungen, und ` +
      (silent ? `wer den Kurs von ${names.join(' und ')} kennt, antwortet gerade nicht` : `sonst nennt niemand einen Kurs von ${names.join(' und ')}`),
    forMs: share > FAR_ALONE ? UNCONFIRMED_MS : SILENT_MS,
  };
}

/** What stays of a doubt until the next look, over a restart of the app too: the wait must not begin anew with it. */
export interface KeptDoubt {
  since: number;
  /** What the bot waits for; unset once the price stood long enough. */
  text?: string;
  /** A message said so. */
  told?: boolean;
}

/** After another look: what stays, whether to wait (`text`: for what), and whether it is time for a message. */
export function nextDoubt(before: KeptDoubt | undefined, doubt: PriceDoubt | undefined, now: number): { kept?: KeptDoubt; text?: string; tell: boolean } {
  if (!doubt) return { tell: false };
  const since = before?.since ?? now;
  const text = doubt.forMs === undefined || now - since < doubt.forMs ? doubt.text : undefined;
  const tell = text !== undefined && !before?.told && now - since >= PRICE_TELL_MS;
  return { kept: { since, ...(text ? { text } : {}), ...(before?.told || tell ? { told: true } : {}) }, ...(text ? { text } : {}), tell };
}

/** Two looks said the same, but for the numbers in the text: nothing to save, no page to draw. */
export const sameDoubt = (a: KeptDoubt | undefined, b: KeptDoubt | undefined): boolean => a?.since === b?.since && !a?.text === !b?.text && a?.told === b?.told;
