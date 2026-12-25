// Checksummed addresses. ethers hashes every address it is given; the scans of pools meet the same ones again and again.
import { getAddress } from 'ethers';

const MAX = 20_000;
const known = new Map<string, string>();

/** `getAddress` with a memory. */
export function checksum(address: string): string {
  let found = known.get(address);
  if (found === undefined) {
    found = getAddress(address);
    if (known.size >= MAX) known.clear();
    known.set(address, found);
  }
  return found;
}

/** The address in the first word of an answer (undefined: none, or not one). */
export function addressIn(data: string | undefined): string | undefined {
  return data !== undefined && /^0x0{24}[0-9a-fA-F]{40}/.test(data) ? checksum(`0x${data.slice(26, 66)}`) : undefined;
}

/** The unsigned number in the first word of an answer. */
export function uintIn(data: string | undefined): bigint | undefined {
  return data !== undefined && /^0x[0-9a-fA-F]{64}/.test(data) ? BigInt(data.slice(0, 66)) : undefined;
}
