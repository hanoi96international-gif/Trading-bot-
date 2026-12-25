// One cell of a table for Excel and the like. Names of tokens come from strangers: a text that starts like a formula
// ("=HYPERLINK(…)") gets an apostrophe in front, or the program would run it. Negative numbers stay numbers.
const FORMULA = /^[=+@\t\r]|^-(?![\d.,]+$)/;

export function csvCell(text: string): string {
  const safe = FORMULA.test(text) ? `'${text}` : text;
  return /["';\n\r]/.test(safe) && /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
