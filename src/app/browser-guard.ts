// What the wallet browser gets to know about the wallet's keys, so that it can keep them from being typed into a page
// (src/inpage/guard.ts): salted hashes, new for every time the browser opens.
import { sha256Hex } from '../inpage/sha256.ts';
import type { VaultKeys } from './vault-secret.ts';

export function guardConfig(keys: VaultKeys | undefined, random: () => string = randomSalt): { salt: string; keys: string[]; word: string } {
  const salt = random();
  const secrets = keys ? [keys, ...(keys.accounts ?? [])].flatMap((account) => [account.evm.replace(/^0x/i, '').toLowerCase(), ...(account.solana ? [account.solana] : [])]) : [];
  return { salt, keys: [...new Set(secrets)].map((secret) => sha256Hex(salt + secret)), word: random() };
}

function randomSalt(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
