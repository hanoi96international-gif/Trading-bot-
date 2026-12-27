// How the words of a search are found in a text, the same for every list of tokens.

/** The words of a search, in small letters. */
export function searchWords(query: string | undefined): string[] {
  return (query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
}

const FILLERS = /^(wrapped|tokenized|tokenisiert\w*|tokens?|pools?|lp)$/i;
/** The words that say which token is meant: without "Pool", "wrapped" … ("wrapped SPY"), unless that is all there is. */
export function meaningWords(words: readonly string[]): readonly string[] {
  const kept = words.filter((word) => !FILLERS.test(word));
  return kept.length ? kept : words;
}

/** Up to this many letters a word counts only where a word of the text begins. */
const SHORT_WORD = 4;
/** The longest word of a text that is no address (those have 32 characters and more). */
const LONGEST_WORD = 30;

/**
 * Whether every word is in `text` (small letters): a short one (up to four characters) only at the start of a word,
 * a longer one anywhere. "dax" is no "nvdax", "meta" no "edelmetall". An address in the text is found by an address alone:
 * the letters a to f are in them everywhere ("abb", "ada").
 */
export function matchesWords(text: string, words: readonly string[]): boolean {
  if (!words.length) return true;
  const plain = text
    .split(/\s+/)
    .filter((part) => part.length <= LONGEST_WORD)
    .join(' ');
  return words.every((word) => (word.startsWith('0x') || word.length > LONGEST_WORD ? text.includes(word) : word.length > SHORT_WORD ? plain.includes(word) : beginsWord(plain, word)));
}

function beginsWord(text: string, start: string): boolean {
  for (let at = text.indexOf(start); at >= 0; at = text.indexOf(start, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!)) return true;
  }
  return false;
}
