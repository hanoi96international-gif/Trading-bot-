// Multicall3: many read-only calls in one eth_call. The contract has the same address on almost every EVM chain
// (github.com/mds1/multicall3); where it is missing the calls go out one by one.
//
// Written and read by hand instead of with ethers: its reader copies the rest of the answer for every entry, which took
// up to a second for a large one, and nothing on the page moves meanwhile. (test/multicall-decode.test.ts compares the two.)

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

/** aggregate3((address target, bool allowFailure, bytes callData)[]) */
const AGGREGATE3 = '0x82ad56cb';
/** Hex digits of one word. */
const WORD = 64;

export interface BatchCall {
  to: string;
  data: string;
}

export interface BatchResult {
  success: boolean;
  returnData: string;
}

const word = (value: number): string => value.toString(16).padStart(WORD, '0');
const padded = (hex: string): string => (hex.length % WORD ? hex + '0'.repeat(WORD - (hex.length % WORD)) : hex);

/** Calldata of Multicall3.aggregate3 for the calls; a failing call does not stop the others. */
export function aggregate3Data(calls: readonly BatchCall[]): string {
  const offsets: string[] = [];
  const parts: string[] = [];
  let at = calls.length * 32;
  for (const { to, data } of calls) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(to) || !/^0x(?:[0-9a-fA-F]{2})*$/.test(data)) throw new Error(`Kein Aufruf für Multicall3: ${to} ${data.slice(0, 20)}`);
    const body = data.slice(2).toLowerCase();
    offsets.push(word(at));
    const part = to.slice(2).toLowerCase().padStart(WORD, '0') + word(1) + word(96) + word(body.length / 2) + padded(body);
    parts.push(part);
    at += part.length / 2;
  }
  return AGGREGATE3 + word(32) + word(calls.length) + offsets.join('') + parts.join('');
}

/**
 * Results of aggregate3, one per call; undefined if the answer is none (no Multicall3 at the address: an empty
 * answer) or does not fit.
 */
export function decodeAggregate3(result: string, count: number): BatchResult[] | undefined {
  if (typeof result !== 'string' || result.length < 2 + 2 * WORD || !/^0x(?:[0-9a-fA-F]{2})+$/.test(result)) return undefined;
  /** The number in the word at this byte of the answer; NaN if it lies outside or is far too large for one. */
  const read = (byte: number): number => {
    const from = 2 + byte * 2;
    if (!(byte >= 0) || from + WORD > result.length) return NaN;
    const digits = result.slice(from, from + WORD);
    return /^0{52}[0-9a-fA-F]{12}$/.test(digits) ? parseInt(digits.slice(52), 16) : NaN;
  };
  const list = read(0);
  if (read(list) !== count) return undefined;
  const first = list + 32;
  const rows: BatchResult[] = [];
  for (let i = 0; i < count; i++) {
    const row = first + read(first + i * 32);
    const success = read(row);
    const bytes = row + read(row + 32);
    const length = read(bytes);
    const from = 2 + (bytes + 32) * 2;
    const data = result.slice(from, from + length * 2);
    if ((success !== 0 && success !== 1) || !Number.isFinite(length) || data.length !== length * 2) return undefined;
    rows.push({ success: success === 1, returnData: `0x${data.toLowerCase()}` });
  }
  return rows;
}
