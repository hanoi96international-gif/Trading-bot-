// The hash behind the capital letters of an address (EIP-55), remembered. ethers checks and writes each address with it,
// wherever one goes into a call or comes out of an answer: the pool finder asks for the same few thousand over and over,
// and the hashes took a phone as long as the drawing of the page (1 January 2027: 4.5 of 38 seconds).
import { keccak256 } from 'ethers';

/** An address in small letters, without 0x. (Anything else of that length is kept the same way: the same bytes, the same hash.) */
const LETTERS = 40;
const MOST = 20_000;

/** From now on ethers asks here first. Everything that is no address is hashed as before. */
export function rememberAddressHashes(): void {
  const known = new Map<string, Uint8Array>();
  const hash = keccak256._;
  keccak256.register((data) => {
    if (data.length !== LETTERS) return hash(data);
    const key = String.fromCharCode(...data);
    const kept = known.get(key);
    if (kept) return kept.slice();
    const made = hash(data);
    if (known.size >= MOST) known.clear();
    known.set(key, made.slice());
    return made;
  });
}
