// Numbers typed by people: in the app's fields and in the .env file.

/**
 * Parses "0,5" and "0.5", German thousands like "1.000" or "1.000,5" and English ones like "1,000.5".
 * Spaces are ignored. NaN for empty or invalid text.
 */
export function parseDecimal(text: string): number {
  let t = text.replace(/[\s  ]/g, '');
  if (!t) return NaN;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    // both: the last one is the decimal mark, the other one groups thousands
    t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (comma >= 0) {
    if (t.indexOf(',') !== comma) return NaN; // "1,000,000" is ambiguous
    t = t.replace(',', '.');
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, ''); // "1.000", "12.500": German thousands
  }
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/** A typed amount that can be read in two ways. */
export class AmountError extends Error {}

/**
 * An amount of money as it was typed or pasted, as plain text for the chain: "1.234,5" and "1,234.5" are "1234.5",
 * "0,5" is "0.5". "1.000" is a thousand in German and one in English: money does not move on a guess, so it throws. What
 * is no number comes back as it is (the reader refuses it).
 */
export function typedAmount(text: string): string {
  const t = text.replace(/\s/g, '');
  if (/^\d{1,3}(\.\d{3})+,\d*$/.test(t)) return t.replace(/\./g, '').replace(',', '.');
  if (/^\d{1,3}(,\d{3})+\.\d*$/.test(t)) return t.replace(/,/g, '');
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(t)) return t.replace(/\./g, '');
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(t)) throw new AmountError(`„${t}“ kann zweierlei heißen. Meinst du ${t.replace('.', '')} oder ${t.replace('.', ',')}? Schreib es bitte so.`);
  return /^\d*,\d*$/.test(t) ? t.replace(',', '.') : t;
}

/**
 * A price or a share typed into a form that is about to be saved: like `parseDecimal`, but what can be read in two ways
 * is asked about ("1.234" for a coin at 1.234 $ is no 1,234 $). Budgets and limits in dollars stay with
 * `parseDecimal`: nobody means one dollar by "1.000" there.
 */
export function typedNumber(text: string): number {
  typedAmount(text);
  return parseDecimal(text);
}

/** The same as a number, to show what it is worth; undefined: none, or not clear. */
export function typedValue(text: string): number | undefined {
  try {
    const amount = typedAmount(text);
    const value = /^(\d+\.?\d*|\.\d+)$/.test(amount) ? Number(amount) : NaN;
    return value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/** What to say under the field while an unclear amount stands in it; empty: nothing. */
export function amountHint(text: string): string {
  try {
    typedAmount(text);
    return '';
  } catch (error) {
    return (error as Error).message;
  }
}

/** An amount of a token as it is shown: six digits; whole units are never rounded (1.234.567, not 1.234.570). */
export function tokenText(value: number): string {
  const size = Math.abs(value);
  return value.toLocaleString('de-DE', size >= 100_000 ? { maximumFractionDigits: 0 } : size >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 6 });
}
