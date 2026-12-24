// How amounts with a sign are written, for the texts of the bots and of the pages.

/** An amount with its sign, none where it reads as zero: "+0,00 $" is no gain. `text`: the amount without a sign. */
export function signed(value: number, text: string): string {
  return /[1-9]/.test(text) ? `${value >= 0 ? '+' : '−'}${text}` : text;
}
