// Solana keys: derived from a seed phrase like Phantom and Solflare (SLIP-0010 ed25519, m/44'/501'/i'/0'), imported as
// a private key in Phantom's format (base58, 64 bytes) or solana-keygen's (JSON array), or new.
import { ed25519 } from '@noble/curves/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import { type Mnemonic, getBytes } from 'ethers';
import { SolanaFormatError, bytesEqual, concatBytes, decodeBase58, encodeBase58 } from './base.ts';

export interface SolanaKeypair {
  /** Base58 address (public key). */
  address: string;
  /** 32-byte ed25519 seed (the private key). */
  secret: Uint8Array;
}

const HARDENED = 0x80000000;
const SEED_KEY = new TextEncoder().encode('ed25519 seed');

/** SLIP-0010 for ed25519: only hardened steps. */
export function deriveEd25519(seed: Uint8Array, path: number[]): Uint8Array {
  let digest = hmac(sha512, SEED_KEY, seed);
  let key = digest.slice(0, 32);
  let chain = digest.slice(32);
  for (const index of path) {
    const data = new Uint8Array(37);
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, (index | HARDENED) >>> 0, false);
    digest = hmac(sha512, chain, data);
    key = digest.slice(0, 32);
    chain = digest.slice(32);
  }
  return key;
}

export function keypairFromSecret(secret: Uint8Array): SolanaKeypair {
  if (secret.length !== 32) throw new SolanaFormatError('Ein Solana-Schlüssel hat 32 Bytes.');
  return { address: encodeBase58(ed25519.getPublicKey(secret)), secret: Uint8Array.from(secret) };
}

/** Account `index` of a seed phrase as Phantom shows it ("Account 1" = index 0): m/44'/501'/index'/0'. */
export function solanaFromMnemonic(mnemonic: Mnemonic, index = 0): SolanaKeypair {
  if (!Number.isInteger(index) || index < 0 || index > 1000) throw new SolanaFormatError('Ungültige Kontonummer.');
  const seed = getBytes(mnemonic.computeSeed());
  return keypairFromSecret(deriveEd25519(seed, [44, 501, index, 0]));
}

/**
 * A private key as Phantom exports it (base58 of 64 bytes: private and public key) or as a JSON array of 64 numbers
 * (solana-keygen). The public half must belong to the private one.
 */
export function solanaFromPrivateKey(input: string): SolanaKeypair {
  const text = input.trim();
  let bytes: Uint8Array;
  if (text.startsWith('[')) {
    let numbers: unknown;
    try {
      numbers = JSON.parse(text);
    } catch {
      throw new SolanaFormatError('Die Liste der Zahlen ist unvollständig.');
    }
    if (!Array.isArray(numbers) || !numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      throw new SolanaFormatError('Erwartet werden 64 Zahlen von 0 bis 255.');
    }
    bytes = Uint8Array.from(numbers as number[]);
  } else {
    if (/\s/.test(text) && text.split(/\s+/).length >= 12) {
      throw new SolanaFormatError('Das sieht nach einer Seed-Phrase aus. Wähle oben „Seed-Phrase“.');
    }
    if (text.startsWith('0x')) {
      throw new SolanaFormatError('Das ist ein Schlüssel für EVM-Chains. Solana-Schlüssel exportiert Phantom in Base58 (87 oder 88 Zeichen).');
    }
    bytes = decodeBase58(text);
  }
  if (bytes.length === 32) return keypairFromSecret(bytes);
  if (bytes.length !== 64) throw new SolanaFormatError(`Ein Solana-Schlüssel hat 64 Bytes, dieser hat ${bytes.length}.`);
  const pair = keypairFromSecret(bytes.slice(0, 32));
  if (!bytesEqual(decodeBase58(pair.address), bytes.slice(32))) {
    throw new SolanaFormatError('Der Schlüssel passt nicht zu seiner Adresse (Tippfehler?).');
  }
  return pair;
}

export function newSolanaKeypair(): SolanaKeypair {
  return keypairFromSecret(ed25519.utils.randomPrivateKey());
}

/** Phantom's export format: base58 of private and public key. */
export function exportPrivateKey(pair: SolanaKeypair): string {
  return encodeBase58(concatBytes(pair.secret, decodeBase58(pair.address)));
}

export function signBytes(pair: SolanaKeypair, message: Uint8Array): Uint8Array {
  return ed25519.sign(message, pair.secret);
}
