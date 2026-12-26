// What amounts are shown in: dollars, or euros on wish (Optionen → Währung). Everything is worked out and stored in
// dollars; only `money` and its like (app/dom.ts) turn a number into euros while it is written. The bots, their limits,
// filters and Hyperliquid stay in dollars: they trade with dollar tokens.

let usdPerEuro: number | undefined;

/** Euros from now on, at this many dollars per euro; undefined: dollars. */
export function showEuros(rate: number | undefined): void {
  usdPerEuro = rate !== undefined && rate > 0 ? rate : undefined;
}

/** Dollars per euro while euros are shown. */
export const euroShown = (): number | undefined => usdPerEuro;

/** "$" or "€". */
export const shownSign = (): '$' | '€' => (usdPerEuro === undefined ? '$' : '€');

/** Dollars in the currency shown. */
export const inShown = (usd: number): number => (usdPerEuro === undefined ? usd : usd / usdPerEuro);

/** An amount of the currency shown in dollars ("Tag je 1.000 €"). */
export const fromShown = (amount: number): number => (usdPerEuro === undefined ? amount : amount * usdPerEuro);
