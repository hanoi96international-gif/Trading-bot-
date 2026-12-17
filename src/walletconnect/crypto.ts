// The cryptography of WalletConnect v2 (Sign API) for the wallet side: the pairing link a page shows, the keys of a
// session (X25519, HKDF-SHA256), the envelopes the relay carries (ChaCha20-Poly1305, type 0) and the JWT that signs
// the connection to the relay (Ed25519, did:key). Written after @walletconnect/utils and @walletconnect/relay-auth;
// the tests compare it with values those libraries produce.
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { concatBytes, decodeBase64, encodeBase58, encodeBase64 } from '../solana/base.ts';

export class WalletConnectError extends Error {}

/** What a pairing link ("wc:…@2?relay-protocol=irn&symKey=…") holds. */
export interface PairingUri {
  topic: string;
  symKey: string;
  relayProtocol: string;
  /** Seconds; the page made a new link after it. */
  expiryTimestamp?: number;
  methods?: string[];
}

const HEX_32 = /^[0-9a-f]{64}$/;

/**
 * Reads a pairing link as pages show it ("wc:", "wc://", in a link of a wallet app such as
 * "https://…/wc?uri=wc%3A…"). Throws with a text for people if it is none.
 */
export function parsePairingUri(text: string): PairingUri {
  let value = text.trim();
  // a link of a wallet app or a deep link carries the pairing link as its parameter "uri"
  const inside = /[?&]uri=([^&#\s]+)/.exec(value);
  if (inside && !/^wc:/i.test(value)) {
    try {
      value = decodeURIComponent(inside[1]!);
    } catch {
      // not encoded: as it is
      value = inside[1]!;
    }
  }
  const match = /^wc:(?:\/\/)?([0-9a-fA-F]{64})@(\d+)\??(.*)$/.exec(value);
  if (!match) throw new WalletConnectError('Das ist kein WalletConnect-Link (er beginnt mit „wc:“).');
  if (match[2] !== '2') throw new WalletConnectError(`WalletConnect ${match[2]} kennt die App nicht (nur Version 2).`);
  const params = new URLSearchParams(match[3]);
  const symKey = (params.get('symKey') ?? '').toLowerCase();
  if (!HEX_32.test(symKey)) throw new WalletConnectError('Dem Link fehlt der Schlüssel (symKey). Bitte den ganzen Link kopieren.');
  const relayProtocol = params.get('relay-protocol') ?? 'irn';
  if (relayProtocol !== 'irn') throw new WalletConnectError(`Das Relay-Protokoll ${relayProtocol} kennt die App nicht.`);
  const expiry = Number(params.get('expiryTimestamp'));
  const methods = params.get('methods');
  return {
    topic: match[1]!.toLowerCase(),
    symKey,
    relayProtocol,
    ...(Number.isFinite(expiry) && expiry > 0 ? { expiryTimestamp: expiry } : {}),
    ...(methods ? { methods: methods.split(',').filter(Boolean) } : {}),
  };
}

export interface KeyPair {
  privateKey: string;
  publicKey: string;
}

/** A new X25519 key pair (hex), one per session. */
export function newKeyPair(): KeyPair {
  const privateKey = x25519.utils.randomPrivateKey();
  return { privateKey: bytesToHex(privateKey), publicKey: bytesToHex(x25519.getPublicKey(privateKey)) };
}

/** The session key both sides derive: HKDF-SHA256 over the X25519 shared secret, no salt, no info, 32 bytes. */
export function deriveSymKey(privateKey: string, peerPublicKey: string): string {
  if (!HEX_32.test(peerPublicKey)) throw new WalletConnectError('Der öffentliche Schlüssel der Seite ist ungültig.');
  const shared = x25519.getSharedSecret(hexToBytes(privateKey), hexToBytes(peerPublicKey));
  return bytesToHex(hkdf(sha256, shared, undefined, undefined, 32));
}

/** The topic of a session: SHA-256 of its key. */
export function topicOf(symKey: string): string {
  return bytesToHex(sha256(hexToBytes(symKey)));
}

/** A message for the relay: type 0 envelope (type byte, 12 bytes nonce, sealed text), base64. */
export function seal(symKey: string, message: string, iv: Uint8Array = randomBytes(12)): string {
  const sealed = chacha20poly1305(hexToBytes(symKey), iv).encrypt(utf8ToBytes(message));
  return encodeBase64(concatBytes(Uint8Array.of(0), iv, sealed));
}

/** Opens an envelope of type 0 (type 1 carries the sender's key in front; the same key opens it here). */
export function open(symKey: string, envelope: string): string {
  const bytes = decodeBase64(envelope);
  const type = bytes[0];
  let offset: number;
  if (type === 0) offset = 1;
  else if (type === 1) offset = 1 + 32;
  else throw new WalletConnectError(`Umschlag vom Typ ${String(type)} kennt die App nicht.`);
  const iv = bytes.slice(offset, offset + 12);
  const sealed = bytes.slice(offset + 12);
  const plain = chacha20poly1305(hexToBytes(symKey), iv).decrypt(sealed);
  return new TextDecoder().decode(plain);
}

/** "did:key:z6Mk…" of an Ed25519 public key (multicodec 0xed01, base58btc). */
export function didKey(publicKey: Uint8Array): string {
  return `did:key:z${encodeBase58(concatBytes(Uint8Array.of(0xed, 0x01), publicKey))}`;
}

function base64url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The JWT the relay wants in the URL ("auth"): signed with the client's Ed25519 key (a seed kept by the app, it says
 * nothing about the wallet), audience the relay's URL. `iat` and `ttl` in seconds.
 */
export function relayJwt(seed: string, audience: string, iat: number, subject: string = bytesToHex(randomBytes(32)), ttl = 86_400): string {
  const secret = hexToBytes(seed);
  const header = { alg: 'EdDSA', typ: 'JWT' };
  const payload = { iss: didKey(ed25519.getPublicKey(secret)), sub: subject, aud: audience, iat, exp: iat + ttl };
  const data = `${base64url(utf8ToBytes(JSON.stringify(header)))}.${base64url(utf8ToBytes(JSON.stringify(payload)))}`;
  return `${data}.${base64url(ed25519.sign(utf8ToBytes(data), secret))}`;
}

/** A new random seed (hex) for the relay key. */
export function newSeed(): string {
  return bytesToHex(randomBytes(32));
}

let lastId = 0;
/** JSON-RPC ids as the WalletConnect libraries make them: milliseconds × 1000 plus a random part, rising. */
export function payloadId(now = Date.now()): number {
  let id = now * 1000 + Math.floor(Math.random() * 1000);
  if (id <= lastId) id = lastId + 1;
  lastId = id;
  return id;
}

/** SHA-256 (hex) of a relay message: the relay may deliver one twice. */
export function messageHash(message: string): string {
  return bytesToHex(sha256(utf8ToBytes(message)));
}
