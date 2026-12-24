// Makes the lines of the protocol readable on a phone: links to a block explorer become a short "Tx 0x1234…abcd",
// long hashes and addresses are shortened, numbers with many decimals are rounded. Pure functions (tested in node).

export type LogPart =
  | { kind: 'text'; text: string }
  /** A link (a transaction in a block explorer or another page): the short label, the whole address in `url`. */
  | { kind: 'link'; text: string; url: string }
  /** A hash or an address, shortened; the whole value in `full`. */
  | { kind: 'hash'; text: string; full: string };

const TOKEN = /(https?:\/\/[^\s)]+)|(0x[0-9a-fA-F]{40,64})\b|(\d+\.\d{7,})/g;

/** "0x1234…abcd" for hashes and addresses. */
export function shortHex(hex: string): string {
  return hex.length > 14 ? `${hex.slice(0, 6)}…${hex.slice(-4)}` : hex;
}

function linkLabel(url: string): string {
  const tx = /\/tx\/(0x[0-9a-fA-F]{64})/.exec(url);
  if (tx) return `Tx ${shortHex(tx[1]!)}`;
  const address = /\/address\/(0x[0-9a-fA-F]{40})/.exec(url);
  if (address) return shortHex(address[1]!);
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** "9999.992675194065514519" → "9.999,9927" (German style, at most 4 decimals). */
function roundNumber(text: string): string {
  const value = Number(text);
  if (!Number.isFinite(value)) return text;
  return value.toLocaleString('de-DE', { maximumFractionDigits: value >= 1 ? 4 : 8 });
}

export function logParts(text: string): LogPart[] {
  const parts: LogPart[] = [];
  let last = 0;
  const push = (part: LogPart) => {
    const previous = parts[parts.length - 1];
    if (part.kind === 'text' && previous?.kind === 'text') previous.text += part.text;
    else parts.push(part);
  };
  for (const match of text.matchAll(TOKEN)) {
    const at = match.index ?? 0;
    if (at > last) push({ kind: 'text', text: text.slice(last, at) });
    const [whole, url, hex, number] = match;
    if (url) {
      // a sentence may end right after the link
      const clean = url.replace(/[.,;:]+$/, '');
      push({ kind: 'link', text: linkLabel(clean), url: clean });
      if (clean.length < url.length) push({ kind: 'text', text: url.slice(clean.length) });
    } else if (hex) {
      push({ kind: 'hash', text: shortHex(hex), full: hex });
    } else if (number) {
      push({ kind: 'text', text: roundNumber(number) });
    } else {
      push({ kind: 'text', text: whole });
    }
    last = at + whole.length;
  }
  if (last < text.length) push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/**
 * Amounts a source wrote with a decimal point and many decimals ("300.242842835173440355 AERO") in the German style
 * with at most 4 decimals ("300,2428 AERO"). German numbers ("1.500", "0,6999") stay: a point there is followed by
 * groups of three digits, and never by them after a leading zero ("0.02 WETH" is no German number).
 */
export function readableAmounts(text: string): string {
  return text.replace(/(?<![\d.,#x])(\d+\.\d{4,}|0\.\d{1,3}|[1-9]\d*\.\d{1,2}(?=\s[A-Za-z$₮]))(?![\d.,]\d|\d)/g, (number) => {
    const value = Number(number);
    if (!Number.isFinite(value)) return number;
    return value.toLocaleString('de-DE', { maximumFractionDigits: value >= 1 ? 4 : 6 });
  });
}
