// The key vault of the web app (iPhone, iPad): there is no Android Keystore in a browser, so the private key is
// encrypted with a key that only the user can bring: a password (PBKDF2) or, where the device can, a passkey with
// the PRF extension (Face ID, Touch ID; iOS 18 and later). What lies in the browser's storage is useless without one
// of them.
//
// Devices without PRF (older iPads and iPhones with Touch ID) get a device key instead: a non-extractable AES key that
// the browser keeps in its own storage (Safari wraps it with a key of the device's keychain), released by the page
// only after Face ID / Touch ID confirmed a passkey of the vault. Weaker than PRF (the check guards the use of the key,
// the key does not come from the passkey), stronger than no lock; the password stays the second way.
//
// A random data key encrypts the secret; the data key itself is sealed once with the key from the password and
// once with the key from the passkey (or the device key), so either opens the vault and the secret is encrypted only
// once.

/** OWASP's count for PBKDF2 with SHA-256 (2023): about half a second on a phone. */
export const PASSWORD_ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;

export interface Sealed {
  iv: string;
  data: string;
}

export interface VaultRecord {
  v: 1;
  salt: string;
  iterations: number;
  /** The data key, sealed with the key from the password. */
  password: Sealed;
  /** The data key, sealed with the key from the passkey's PRF output. */
  passkey?: { id: string; salt: string; sealed: Sealed };
  /** Devices without PRF: the data key sealed with the device key; `id` is the passkey whose check releases it. */
  device?: { id: string; sealed: Sealed };
  /** JSON {"key": string | null}, sealed with the data key. */
  secret: Sealed;
}

export class VaultError extends Error {}

/** An open vault: the data key and the secret in memory, the record to store. */
export interface OpenVault {
  record: VaultRecord;
  dataKey: Uint8Array;
  secret: string | undefined;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function random(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function aesKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** The purpose goes in as additional data: a sealed data key cannot be passed off as the secret and so on. */
export async function seal(key: CryptoKey, plain: Uint8Array<ArrayBuffer>, purpose: string): Promise<Sealed> {
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(purpose) }, key, plain);
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

export async function unseal(key: CryptoKey, sealed: Sealed, purpose: string): Promise<Uint8Array<ArrayBuffer>> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(sealed.iv), additionalData: enc.encode(purpose) },
    key,
    fromBase64(sealed.data),
  );
  return new Uint8Array(plain);
}

export async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** The key from the 32 bytes a passkey's PRF gives for our salt. */
export async function prfKey(prfOutput: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('conan-money vault') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function sealSecret(dataKey: Uint8Array<ArrayBuffer>, secret: string | undefined): Promise<Sealed> {
  return seal(await aesKey(dataKey), enc.encode(JSON.stringify({ key: secret ?? null })), 'secret');
}

async function openSecret(dataKey: Uint8Array<ArrayBuffer>, record: VaultRecord): Promise<string | undefined> {
  const plain = await unseal(await aesKey(dataKey), record.secret, 'secret');
  const parsed = JSON.parse(dec.decode(plain)) as { key?: unknown };
  return typeof parsed.key === 'string' ? parsed.key : undefined;
}

export function checkPassword(password: string, repeat: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) throw new VaultError(`Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`);
  if (password !== repeat) throw new VaultError('Die beiden Passwörter sind nicht gleich.');
}

/** A new, empty vault behind a password. */
export async function createVault(password: string, iterations = PASSWORD_ITERATIONS): Promise<OpenVault> {
  const dataKey = random(32);
  const salt = random(16);
  const record: VaultRecord = {
    v: 1,
    salt: toBase64(salt),
    iterations,
    password: await seal(await passwordKey(password, salt, iterations), dataKey, 'data-key'),
    secret: await sealSecret(dataKey, undefined),
  };
  return { record, dataKey, secret: undefined };
}

export async function openWithPassword(record: VaultRecord, password: string): Promise<OpenVault> {
  let dataKey: Uint8Array<ArrayBuffer>;
  try {
    dataKey = await unseal(await passwordKey(password, fromBase64(record.salt), record.iterations), record.password, 'data-key');
  } catch {
    throw new VaultError('Das Passwort stimmt nicht.');
  }
  return { record, dataKey, secret: await openSecret(dataKey, record) };
}

export async function openWithPrf(record: VaultRecord, prfOutput: Uint8Array<ArrayBuffer>): Promise<OpenVault> {
  if (!record.passkey) throw new VaultError('Für diesen Tresor ist kein Passkey eingerichtet.');
  let dataKey: Uint8Array<ArrayBuffer>;
  try {
    dataKey = await unseal(await prfKey(prfOutput), record.passkey.sealed, 'data-key');
  } catch {
    throw new VaultError('Der Passkey passt nicht zu diesem Tresor.');
  }
  return { record, dataKey, secret: await openSecret(dataKey, record) };
}

/** A new device key: AES-256-GCM, not extractable (the browser stores it, the page can only use it). */
export async function newDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function openWithDeviceKey(record: VaultRecord, deviceKey: CryptoKey): Promise<OpenVault> {
  if (!record.device) throw new VaultError('Für diesen Tresor ist kein Face ID / Touch ID eingerichtet.');
  let dataKey: Uint8Array<ArrayBuffer>;
  try {
    dataKey = await unseal(deviceKey, record.device.sealed, 'data-key');
  } catch {
    throw new VaultError('Der Geräte-Schlüssel passt nicht zu diesem Tresor. Entsperre mit dem Passwort.');
  }
  return { record, dataKey, secret: await openSecret(dataKey, record) };
}

/** The record with the data key sealed with the device key (instead of a PRF passkey). */
export async function withDeviceKey(open: OpenVault, id: string, deviceKey: CryptoKey): Promise<OpenVault> {
  const sealed = await seal(deviceKey, open.dataKey as Uint8Array<ArrayBuffer>, 'data-key');
  const { passkey: _passkey, ...record } = open.record;
  return { ...open, record: { ...record, device: { id, sealed } } };
}

/** The record with a new secret (or none). */
export async function withSecret(open: OpenVault, secret: string | undefined): Promise<OpenVault> {
  const record = { ...open.record, secret: await sealSecret(open.dataKey as Uint8Array<ArrayBuffer>, secret) };
  return { record, dataKey: open.dataKey, secret };
}

/** The record with the data key sealed for a passkey too. */
export async function withPasskey(open: OpenVault, id: string, salt: Uint8Array<ArrayBuffer>, prfOutput: Uint8Array<ArrayBuffer>): Promise<OpenVault> {
  const sealed = await seal(await prfKey(prfOutput), open.dataKey as Uint8Array<ArrayBuffer>, 'data-key');
  const { device: _device, ...record } = open.record;
  return { ...open, record: { ...record, passkey: { id, salt: toBase64(salt), sealed } } };
}

export function withoutPasskey(open: OpenVault): OpenVault {
  const { passkey: _passkey, device: _device, ...record } = open.record;
  return { ...open, record };
}

/** A new password for an open vault (the secret stays sealed with the same data key). */
export async function withPassword(open: OpenVault, password: string, iterations = PASSWORD_ITERATIONS): Promise<OpenVault> {
  const salt = random(16);
  const sealed = await seal(await passwordKey(password, salt, iterations), open.dataKey as Uint8Array<ArrayBuffer>, 'data-key');
  return { ...open, record: { ...open.record, salt: toBase64(salt), iterations, password: sealed } };
}

export function isVaultRecord(value: unknown): value is VaultRecord {
  const record = value as VaultRecord;
  return (
    typeof record === 'object' &&
    record !== null &&
    record.v === 1 &&
    typeof record.salt === 'string' &&
    typeof record.iterations === 'number' &&
    typeof record.password?.iv === 'string' &&
    typeof record.secret?.data === 'string'
  );
}
