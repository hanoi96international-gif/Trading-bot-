// The basket of a savings plan: several tokens (funds, shares, metals, coins) bought together, with equal shares or
// the user's own. Pure arithmetic: how much of a buy goes into which token, and how the shares stand now.

export interface BasketPart {
  /** Contract (mint on Solana), or "native" for the gas coin. */
  token: string;
  /** Share of each buy, in percent; all parts together 100. */
  weight: number;
}

export const BASKET_MIN_PARTS = 2;
export const BASKET_MAX_PARTS = 12;
/** A smaller share than this buys nothing sensible. */
export const BASKET_MIN_WEIGHT = 1;
/** The shares typed may miss 100 % by this much (three times 33.3). */
export const BASKET_SUM_SLACK = 0.2;

export const evenWeight = (parts: number): number => (parts > 0 ? 100 / parts : 0);

export const weightSum = (parts: readonly Pick<BasketPart, 'weight'>[]): number => parts.reduce((sum, part) => sum + (Number.isFinite(part.weight) ? part.weight : 0), 0);

/** What is wrong with a basket, as a sentence for the user; undefined if it can be bought. */
export function basketProblem(parts: readonly BasketPart[], payWith: string): string | undefined {
  if (parts.length < BASKET_MIN_PARTS) return `Ein Korb braucht mindestens ${BASKET_MIN_PARTS} Token.`;
  if (parts.length > BASKET_MAX_PARTS) return `Ein Korb fasst höchstens ${BASKET_MAX_PARTS} Token.`;
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part.token.toLowerCase();
    if (seen.has(key)) return 'Ein Token steht zweimal im Korb.';
    if (key === payWith.toLowerCase()) return 'Mit einem Token des Korbs lässt sich nicht zahlen: bitte einen anderen zum Zahlen wählen oder ihn aus dem Korb nehmen.';
    if (!(part.weight >= BASKET_MIN_WEIGHT)) return `Jeder Token im Korb braucht mindestens ${BASKET_MIN_WEIGHT} %.`;
    seen.add(key);
  }
  const sum = weightSum(parts);
  if (Math.abs(sum - 100) > BASKET_SUM_SLACK) return `Die Anteile ergeben zusammen ${text(sum)} % statt 100 %.`;
  return undefined;
}

const text = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/**
 * The shares after one more buy of `buyUsd`: with `valuesUsd` (what the plan bought so far is worth now) the buy goes
 * where the basket lags behind its shares, without ever selling; else by the shares themselves.
 */
export function buyShares(parts: readonly Pick<BasketPart, 'weight'>[], valuesUsd?: readonly (number | undefined)[], buyUsd?: number): number[] {
  const sum = weightSum(parts);
  const plain = parts.map((part) => (sum > 0 ? part.weight / sum : 1 / parts.length));
  if (!valuesUsd || !(buyUsd !== undefined && buyUsd > 0) || valuesUsd.some((value) => value === undefined || !(value >= 0))) return plain;
  const total = valuesUsd.reduce<number>((all, value) => all + value!, 0) + buyUsd;
  const gaps = plain.map((share, index) => Math.max(0, total * share - valuesUsd[index]!));
  const gap = gaps.reduce((all, value) => all + value, 0);
  return gap > 0 ? gaps.map((value) => value / gap) : plain;
}

/** A buy cut into its parts (base units); the last part that gets something takes the rounding, so nothing is lost. */
export function splitAmount(amount: bigint, shares: readonly number[]): bigint[] {
  const scale = 1_000_000_000n;
  const out = shares.map((share) => (amount * BigInt(Math.floor(Math.max(0, share) * Number(scale)))) / scale);
  const last = shares.reduce((found, share, index) => (share > 0 ? index : found), -1);
  if (last >= 0) out[last] = out[last]! + (amount - out.reduce((sum, part) => sum + part, 0n));
  return out;
}

/** How a basket stands: value and share of each part (shares only while every part has a price). */
export function basketStand(parts: readonly BasketPart[], valueOf: (token: string) => number | undefined): { token: string; weight: number; usd?: number; share?: number }[] {
  const values = parts.map((part) => valueOf(part.token));
  const total = values.reduce<number | undefined>((sum, value) => (sum === undefined || value === undefined ? undefined : sum + value), 0);
  return parts.map((part, index) => ({ token: part.token, weight: part.weight, usd: values[index], ...(total !== undefined && total > 0 ? { share: (values[index]! / total) * 100 } : {}) }));
}
