// The app in a browser: the iPhone and iPad version (a web app on the home screen, see anleitung/iphone-und-ipad.md).
// A browser has no Java side, so this file plays it: it builds the same object `AeroNative` that
// NativeBridge.java offers, and the rest of the app runs unchanged.
//
// What differs from Android:
// - Storage in IndexedDB (read into memory at the start, written right after each change).
// - The private key is encrypted with the user's password or passkey (web-vault.ts), not with the Android Keystore.
// - No background: the bot checks while the app is open. "Bildschirm anlassen" keeps the screen on (Wake Lock).
// - No browser with the app's wallet: DEX pages open in Safari.
// - Updates come with the service worker (sw.js), not as an APK.
import type { AeroNativeBridge, LockStatus, UpdateStatus } from './device.ts';
import { h } from './dom.ts';
import { setLogoService } from './logos.ts';
import { setPictureService } from './nft-ui.ts';
import { BEAT_MS, OperationWatch } from './web-operation.ts';
import {
  type OpenVault,
  type VaultRecord,
  VaultError,
  checkPassword,
  createVault,
  fromBase64,
  isVaultRecord,
  newDeviceKey,
  openWithDeviceKey,
  openWithPassword,
  openWithPrf,
  toBase64,
  withDeviceKey,
  withPasskey,
  withSecret,
} from './web-vault.ts';

/** Version of this build, set by scripts/build-web.mjs. */
declare const __AERO_VERSION__: { name: string; code: number } | undefined;

const DB_NAME = 'conan-money';
const KV = 'kv';
const VAULT = 'vault';
const VAULT_KEY = 'record';
/** The device key of a vault on a device without PRF (a CryptoKey the browser stores, see web-vault.ts). */
const DEVICE_KEY = 'device-key';
/** What the dialogs call the device's own unlocking (the web cannot tell Face ID from Touch ID). */
const BIOMETRIC = 'Face ID / Touch ID';
/** kv: the user does not want Face ID / Touch ID for the vault (not offered again after unlocking). */
const BIOMETRIC_DECLINED = '__webBiometricDeclined';
/** Lock settings of the web app (kv). */
const LOCK_KEY = '__webLock';
/**
 * Same as API_HOSTS in Http.java: the only hosts `httpRequest` may reach (a test compares the two). Not here, since they
 * allow no other site (no CORS): Fables' fables-proofs.s3.amazonaws.com and www.fables.fi, of whose proofs the web app
 * reads the copy on raw.githubusercontent.com (main.ts, `fablesDirect`), Alandale's app.alandale.xyz, and PancakeSwap's
 * sol-explorer.pancakeswap.com, whose pools on Solana it takes from the directory and the chain (solana-positions.ts).
 */
export const API_HOSTS = new Set([
  'raw.githubusercontent.com',
  'api.relay.link',
  'aggregator-api.kyberswap.com',
  'yields.llama.fi',
  'earn-service.kyberswap.com',
  'api.merkl.xyz',
  'api.geckoterminal.com',
  'api.dexscreener.com',
  'api.paraswap.io',
  'api.gopluslabs.io',
  'lite-api.jup.ag',
  'api.jup.ag',
  'transaction-v1.raydium.io',
  'api-v3.raydium.io',
  'api.orca.so',
  'dlmm.datapi.meteora.ag',
  'api.hyperliquid.xyz',
  'app.usenest.xyz',
  'api.routescan.io',
  'ipfs.filebase.io',
  'arweave.net',
]);
const YIELDS_URL = 'https://yields.llama.fi/pools';

// ------------------------------------------------------------------ IndexedDB

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

function openDb(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
    if (!db.objectStoreNames.contains(VAULT)) db.createObjectStore(VAULT);
  };
  return request(req);
}

async function readAll(db: IDBDatabase): Promise<Map<string, string>> {
  const store = db.transaction(KV, 'readonly').objectStore(KV);
  const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
  const map = new Map<string, string>();
  keys.forEach((key, index) => {
    if (typeof key === 'string' && typeof values[index] === 'string') map.set(key, values[index] as string);
  });
  return map;
}

function write(db: IDBDatabase, storeName: string, key: string, value: unknown | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (value === undefined) store.delete(key);
    else store.put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB abgebrochen'));
  });
}

/**
 * Key-value storage: answers from memory at once (the app reads synchronously, like from Storage.java) and writes
 * each change to IndexedDB right away, in order. IndexedDB commits within milliseconds; the bot's next step after a
 * write is a request over the network, which takes longer.
 */
class WebStore {
  private queue: Promise<void> = Promise.resolve();
  private failed = false;

  constructor(
    private readonly db: IDBDatabase,
    readonly data: Map<string, string>,
    private readonly onError: (message: string) => void,
  ) {}

  get(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }

  set(key: string, value: string): boolean {
    if (this.failed) return false;
    this.data.set(key, value);
    this.enqueue(key, value);
    return true;
  }

  remove(key: string): void {
    this.data.delete(key);
    this.enqueue(key, undefined);
  }

  /** Everything written so far is in IndexedDB. */
  flushed(): Promise<void> {
    return this.queue;
  }

  private enqueue(key: string, value: string | undefined): void {
    this.queue = this.queue
      .then(() => write(this.db, KV, key, value))
      .catch((error: unknown) => {
        // the next write reports it to the bot (storageSet false): it must not send what it could not store
        this.failed = true;
        this.onError(`Speichern fehlgeschlagen (${key}): ${error instanceof Error ? error.message : String(error)}`);
      });
  }
}

// ------------------------------------------------------------------ DefiLlama's yields list (as Yields.java)

/** Same limits as Yields.java (MIN_TVL_USD, MIN_VAULT_TVL_USD, MAX_POOLS). */
const MIN_TVL_USD = 1_000;
const MIN_VAULT_TVL_USD = 100_000;
const MAX_POOLS = 20_000;
const YIELD_STRINGS = ['pool', 'chain', 'project', 'symbol', 'poolMeta', 'exposure', 'ilRisk'];
const YIELD_NUMBERS = [
  'tvlUsd',
  'apy',
  'apyBase',
  'apyReward',
  'apyMean30d',
  'apyBase7d',
  'apyPct1D',
  'apyPct7D',
  'apyPct30D',
  'volumeUsd1d',
  'volumeUsd7d',
  'sigma',
  'il7d',
  'count',
];

/**
 * The pools of DefiLlama's list the finders may show, with the fields they read: liquidity pools of two or more
 * tokens with enough TVL, single-token vaults and markets with more TVL and a yield. Same rules as Yields.java.
 */
export function filterYields(body: string): unknown[] {
  const parsed = JSON.parse(body) as { data?: unknown };
  const result: Record<string, unknown>[] = [];
  if (!Array.isArray(parsed.data)) return result;
  for (const item of parsed.data as Record<string, unknown>[]) {
    if (result.length >= MAX_POOLS) break;
    if (typeof item !== 'object' || item === null) continue;
    const pool: Record<string, unknown> = {};
    for (const name of YIELD_STRINGS) if (typeof item[name] === 'string') pool[name] = item[name];
    for (const name of YIELD_NUMBERS) if (typeof item[name] === 'number' && Number.isFinite(item[name])) pool[name] = item[name];
    if (Array.isArray(item.underlyingTokens)) pool.underlyingTokens = item.underlyingTokens.filter((token) => typeof token === 'string');
    for (const name of ['stablecoin', 'outlier']) if (typeof item[name] === 'boolean') pool[name] = item[name];
    if (typeof pool.pool !== 'string' || typeof pool.symbol !== 'string') continue;
    const tvl = typeof pool.tvlUsd === 'number' ? pool.tvlUsd : -1;
    const apy = typeof pool.apy === 'number' ? pool.apy : -1;
    if (pool.exposure === 'single') {
      if (tvl >= MIN_VAULT_TVL_USD && apy > 0.05) result.push(pool);
      continue;
    }
    if (pool.exposure !== undefined && pool.exposure !== 'multi') continue;
    if (tvl < MIN_TVL_USD) continue;
    result.push(pool);
  }
  return result;
}

// ------------------------------------------------------------------ small screens of their own

const root = () => document.getElementById('app')!;

function screen(...children: (Node | string | null)[]): HTMLElement {
  const box = h('main', { class: 'web-boot' }, ...children);
  const app = root();
  app.textContent = '';
  app.appendChild(box);
  return box;
}

function brand(): HTMLElement {
  return h('h1', { class: 'brand' }, h('img', { class: 'brand-logo', src: 'icon-192.png', alt: '' }), 'Conan Money');
}

function passwordInput(label: string, autocomplete: string): HTMLInputElement {
  return h('input', { type: 'password', autocomplete, 'aria-label': label, placeholder: label }) as HTMLInputElement;
}

function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function standalone(): boolean {
  return (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

/** In Safari, not yet on the home screen: how to get it there (storage and notifications need that on iOS). */
function homeScreenHint(): HTMLElement | null {
  if (!isIos() || standalone()) return null;
  return h(
    'section',
    { class: 'card warn-card web-install' },
    h('h2', {}, 'Zum Home-Bildschirm hinzufügen'),
    h(
      'p',
      { class: 'small' },
      'Tippe in Safari unten auf „Teilen“ (Quadrat mit Pfeil) und dann auf „Zum Home-Bildschirm“. Öffne Conan Money danach nur noch über das neue Symbol: Nur dort bleiben Daten dauerhaft gespeichert und Benachrichtigungen sind möglich.',
    ),
  );
}

// ------------------------------------------------------------------ passkey (Face ID / Touch ID) with PRF

interface PrfResults {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
}

async function passkeyPossible(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Face ID / Touch ID: the PRF output of the passkey `id` for `salt`, or an error the user can read. */
async function passkeyPrf(id: string, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: fromBase64(id) }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (error) {
    throw new VaultError(`${BIOMETRIC} abgebrochen (${error instanceof Error ? error.name : 'Fehler'}).`);
  }
  const first = (credential?.getClientExtensionResults() as PrfResults | undefined)?.prf?.results?.first;
  if (!first) throw new VaultError('Dieses Gerät gibt für den Passkey keinen Schlüssel heraus (PRF). Entsperre mit dem Passwort.');
  return new Uint8Array(first);
}

/** Face ID / Touch ID confirms the passkey `id` (devices without PRF: this check releases the device key). */
async function passkeyCheck(id: string): Promise<void> {
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: fromBase64(id) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
  } catch (error) {
    throw new VaultError(`${BIOMETRIC} abgebrochen (${error instanceof Error ? error.name : 'Fehler'}).`);
  }
  if (!credential) throw new VaultError(`${BIOMETRIC} abgebrochen.`);
}

/** True or false where the browser says whether passkeys can give a key (PRF); undefined where it cannot tell. */
async function prfSupported(): Promise<boolean | undefined> {
  try {
    const caps = await (PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }).getClientCapabilities?.();
    const value = caps?.['extension:prf'];
    return typeof value === 'boolean' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A new passkey for the vault and, where the device can, its PRF output for `salt` (asked again if the creation does
 * not give it). `prf` is undefined on devices without PRF: the passkey then guards the device key.
 */
async function createPasskey(salt: Uint8Array<ArrayBuffer>, askPrf: boolean): Promise<{ id: string; prf?: Uint8Array<ArrayBuffer> }> {
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Conan Money' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Conan Money Tresor', displayName: 'Conan Money Tresor' },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
        timeout: 60_000,
        ...(askPrf ? { extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs } : {}),
      },
    })) as PublicKeyCredential | null;
  } catch (error) {
    throw new VaultError(`Passkey nicht angelegt (${error instanceof Error ? error.name : 'Fehler'}).`);
  }
  if (!credential) throw new VaultError('Passkey nicht angelegt.');
  const id = toBase64(new Uint8Array(credential.rawId));
  if (!askPrf) return { id };
  const results = credential.getClientExtensionResults() as PrfResults;
  const first = results.prf?.results?.first;
  if (first) return { id, prf: new Uint8Array(first) };
  // the creation said nothing or "no": the device key takes over; a "yes" without output is asked once more
  if (results.prf?.enabled !== true) return { id };
  try {
    return { id, prf: await passkeyPrf(id, salt) };
  } catch {
    return { id };
  }
}

/** Opens the vault with Face ID / Touch ID: the passkey's PRF key, or the device key after the passkey's check. */
async function openByDevice(db: IDBDatabase, record: VaultRecord): Promise<OpenVault> {
  if (record.passkey) return openWithPrf(record, await passkeyPrf(record.passkey.id, fromBase64(record.passkey.salt)));
  if (!record.device) throw new VaultError(`Für diesen Tresor ist kein ${BIOMETRIC} eingerichtet.`);
  await passkeyCheck(record.device.id);
  const key = await request(db.transaction(VAULT, 'readonly').objectStore(VAULT).get(DEVICE_KEY));
  if (!(key instanceof CryptoKey)) throw new VaultError('Der Geräte-Schlüssel fehlt auf diesem Gerät. Entsperre mit dem Passwort.');
  return openWithDeviceKey(record, key);
}

// ------------------------------------------------------------------ the bridge

interface WebState {
  db: IDBDatabase;
  store: WebStore;
  vault: OpenVault;
}

interface LockSettings {
  enabled: boolean;
  timeoutSeconds: number;
  confirmTransactions: boolean;
}

/** The automatic look for a new version: a few seconds after the start, then at most every 5 min (on return). */
const UPDATE_FIRST_LOOK_MS = 4_000;
const UPDATE_LOOK_MS = 5 * 60_000;

function appApi(): { onAlarm?(): void; onResume?(): void; onPause?(): void; onUpdate?(): void; onFrozen?(from: number, to: number): void } | undefined {
  return (window as unknown as { aeroApp?: { onAlarm?(): void; onResume?(): void; onPause?(): void; onUpdate?(): void } }).aeroApp;
}

function toast(text: string): void {
  let box = document.querySelector('.web-toasts');
  if (!box) {
    box = h('div', { class: 'toasts web-toasts', role: 'status' });
    document.body.appendChild(box);
  }
  const item = h('div', { class: 'toast' }, text);
  box.appendChild(item);
  setTimeout(() => item.remove(), 4500);
}

async function fetchText(url: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // (only Arweave may send on, to a file's own name under its own: Gateways.hop)
    const redirect = new URL(url).hostname === 'arweave.net' ? 'follow' : 'error';
    const response = await fetch(url, { ...init, signal: controller.signal, credentials: 'omit', redirect, referrerPolicy: 'no-referrer' });
    if (response.redirected && !/^https:\/\/[^/:@]+\.arweave\.net\//.test(response.url)) throw new Error('unerwartete Weiterleitung');
    return { status: response.status, body: await response.text() };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Zeitüberschreitung');
    // a browser does not tell why (no network, refused, CORS): the same wording for all
    throw new Error(`Keine Verbindung zu ${new URL(url).host} (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    clearTimeout(timer);
  }
}

/** Secure origins only: https, or http to the own computer and the home network (as the settings allow). */
function allowedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname));
  } catch {
    return false;
  }
}

function makeBridge(state: WebState, version: { name: string; code: number }): AeroNativeBridge {
  const answer = (id: number, promise: Promise<{ status: number; body: string }>) => {
    promise.then(
      (response) => window.__aeroHttp?.(id, response.status, response.body, null),
      (error: unknown) => window.__aeroHttp?.(id, 0, null, error instanceof Error ? error.message : String(error)),
    );
  };
  const later = (fn: () => void) => setTimeout(fn, 0);

  // background: only while the page runs; the alarm of the next check is a timer of the page
  let botEnabled = false;
  let keepAwake = false;
  let alarm: ReturnType<typeof setTimeout> | undefined;
  let alarmAt = 0;
  let wakeLock: { release(): Promise<void> } | undefined;
  let wakeLockWanted = false;
  const setScreenOn = async (on: boolean) => {
    wakeLockWanted = on;
    if (!on) {
      void wakeLock?.release().catch(() => undefined);
      wakeLock = undefined;
      return;
    }
    if (wakeLock) return;
    try {
      const sentinel = await (navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void>; addEventListener(type: string, fn: () => void): void }> } }).wakeLock?.request('screen');
      if (!sentinel) return;
      if (!wakeLockWanted) {
        void sentinel.release().catch(() => undefined);
        return;
      }
      wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLock === sentinel) wakeLock = undefined;
      });
    } catch {
      // not allowed right now (low battery mode, page in the background): asked again when the page is shown
    }
  };
  const reminderOf = async (tag: string) => {
    const registration = await navigator.serviceWorker?.getRegistration();
    return registration ? { registration, open: await registration.getNotifications({ tag }) } : undefined;
  };
  // iOS stops the page as soon as it leaves the front: the screen stays on while an operation of the bot is open, a
  // reminder goes out when the app leaves the front in the middle of one, and the log says afterwards how long it waited
  const watch = new OperationWatch({
    now: () => Date.now(),
    botEnabled: () => botEnabled,
    keepAwake: () => keepAwake,
    visible: () => document.visibilityState === 'visible',
    setScreenOn: (on) => void setScreenOn(on),
    remind: (title, text, tag) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      void reminderOf(tag)
        .then((found) => found?.registration.showNotification(title, { body: text, icon: 'icon-192.png', tag }))
        .catch(() => undefined);
    },
    forget: (tag) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      void reminderOf(tag)
        .then((found) => found?.open.forEach((notification) => notification.close()))
        .catch(() => undefined);
    },
    frozen: (from, to) => appApi()?.onFrozen?.(from, to),
  });
  setInterval(() => watch.beat(), BEAT_MS);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      watch.shown();
      appApi()?.onResume?.();
      // timers of a page in the background stop: a check that was due runs now
      if (botEnabled && alarmAt && Date.now() >= alarmAt) {
        clearTimeout(alarm);
        alarmAt = 0;
        appApi()?.onAlarm?.();
      }
      if (lockOnReturn(hiddenAt)) void showLock();
    } else {
      hiddenAt = Date.now();
      watch.hidden();
      appApi()?.onPause?.();
    }
  });

  const lockSettings = (): LockSettings => {
    try {
      const parsed = JSON.parse(state.store.get(LOCK_KEY) ?? '') as LockSettings;
      if (typeof parsed.enabled === 'boolean') return parsed;
    } catch {
      // the defaults below
    }
    return { enabled: true, timeoutSeconds: 60, confirmTransactions: true };
  };
  const lockOnReturn = (since: number) => {
    const lock = lockSettings();
    return lock.enabled && since > 0 && Date.now() - since >= lock.timeoutSeconds * 1000;
  };
  /** Password or passkey again; resolves true when one opened the vault. */
  const confirmOwner = (title: string, full: boolean) =>
    new Promise<boolean>((resolve) => {
      const record = state.vault.record;
      const password = passwordInput('Passwort des Tresors', 'current-password');
      const message = h('p', { class: 'error small', role: 'alert' });
      let box: HTMLElement;
      const done = (ok: boolean) => {
        box.remove();
        resolve(ok);
      };
      const tryPassword = async () => {
        message.textContent = '';
        try {
          await openWithPassword(record, password.value);
          done(true);
        } catch (error) {
          message.textContent = error instanceof Error ? error.message : String(error);
        }
      };
      const tryPasskey = async () => {
        message.textContent = '';
        try {
          await openByDevice(state.db, record);
          done(true);
        } catch (error) {
          message.textContent = error instanceof Error ? error.message : String(error);
        }
      };
      password.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void tryPassword();
      });
      box = h(
        'div',
        { class: `overlay web-lock${full ? ' full' : ''}` },
        h(
          'div',
          { class: 'dialog', role: 'dialog', 'aria-label': title },
          h('h2', {}, title),
          record.passkey || record.device
            ? h('button', { type: 'button', class: 'primary web-passkey', onclick: () => void tryPasskey() }, `Mit ${BIOMETRIC} bestätigen`)
            : null,
          h('label', { class: 'field' }, h('span', {}, 'Passwort'), password),
          message,
          h(
            'div',
            { class: 'actions end' },
            full ? null : h('button', { type: 'button', class: 'secondary', onclick: () => done(false) }, 'Abbrechen'),
            h('button', { type: 'button', class: record.passkey || record.device ? 'secondary' : 'primary', onclick: () => void tryPassword() }, 'Bestätigen'),
          ),
        ),
      );
      document.body.appendChild(box);
      if (!record.passkey && !record.device) password.focus();
    });
  let locked = false;
  const showLock = async () => {
    if (locked) return;
    locked = true;
    await confirmOwner('Conan Money ist gesperrt', true);
    locked = false;
  };

  // updates: the service worker keeps the app; version.json next to it says what is new
  let update: UpdateStatus = { currentCode: version.code, currentName: version.name, notes: [], available: false, state: 'idle', progress: 0 };
  const changed = (next: Partial<UpdateStatus>) => {
    update = { ...update, ...next };
    appApi()?.onUpdate?.();
  };

  /**
   * Looks at version.json next to the app. `quiet` (the automatic look at the start, on return and hourly, like
   * Updater.java on Android): no message unless there is a new version, and errors are kept to itself.
   */
  let lookedAt = 0;
  const checkForUpdate = (quiet: boolean) => {
    if (update.state !== 'idle') return;
    lookedAt = Date.now();
    if (!quiet) changed({ state: 'checking', error: undefined, message: undefined });
    fetchText(`version.json?t=${Date.now()}`, { method: 'GET', cache: 'no-store' }, 20_000)
      .then((response) => {
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        const latest = JSON.parse(response.body) as { versionCode?: number; versionName?: string; notes?: string[] };
        const code = Number(latest.versionCode ?? 0);
        const available = code > version.code;
        if (quiet && !available) return;
        // the service worker of the new version starts loading its files now: "Jetzt aktualisieren" is quick then
        if (available) void navigator.serviceWorker?.getRegistration().then((registration) => registration?.update()).catch(() => undefined);
        changed({
          state: 'idle',
          checkedAt: Date.now(),
          latestCode: code,
          latestName: latest.versionName,
          notes: Array.isArray(latest.notes) ? latest.notes.filter((note) => typeof note === 'string') : [],
          available,
          message: available ? undefined : 'Du hast die neueste Version.',
        });
      })
      .catch((error: unknown) => {
        if (!quiet) changed({ state: 'idle', error: `Keine Antwort beim Suchen nach Updates: ${error instanceof Error ? error.message : String(error)}` });
      });
  };
  const lookForUpdate = () => {
    if (Date.now() - lookedAt >= UPDATE_LOOK_MS) checkForUpdate(true);
  };
  setTimeout(lookForUpdate, UPDATE_FIRST_LOOK_MS);
  setInterval(lookForUpdate, UPDATE_LOOK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') lookForUpdate();
  });

  const saveVault = (open: OpenVault) => {
    state.vault = open;
    write(state.db, VAULT, VAULT_KEY, open.record).catch((error: unknown) =>
      toast(`Der Schlüssel konnte nicht gespeichert werden: ${error instanceof Error ? error.message : String(error)}`),
    );
  };

  return {
    storageGet: (key) => state.store.get(key),
    storageSet: (key, value) => state.store.set(key, value),
    storageRemove: (key) => state.store.remove(key),
    vaultLoad: () => state.vault.secret ?? null,
    vaultSave: (secret) => {
      state.vault = { ...state.vault, secret };
      withSecret(state.vault, secret).then(saveVault, (error: unknown) => toast(`Verschlüsseln fehlgeschlagen: ${String(error)}`));
      return true;
    },
    vaultClear: () => {
      state.vault = { ...state.vault, secret: undefined };
      withSecret(state.vault, undefined).then(saveVault, () => undefined);
    },
    httpPost: (id, url, body, timeoutMs) => {
      if (!allowedUrl(url)) {
        later(() => window.__aeroHttp?.(id, 0, null, 'Nur https-Adressen (oder http zum eigenen Rechner).'));
        return;
      }
      answer(id, fetchText(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body }, timeoutMs));
    },
    yieldPools: (id, timeoutMs) => {
      answer(
        id,
        fetchText(YIELDS_URL, { method: 'GET', headers: { accept: 'application/json' } }, timeoutMs).then((response) =>
          response.status === 200 ? { status: 200, body: JSON.stringify(filterYields(response.body)) } : { status: response.status, body: '' },
        ),
      );
    },
    httpRequest: (id, method, url, body, headersJson, timeoutMs) => {
      let host = '';
      try {
        host = new URL(url).host;
      } catch {
        // refused below
      }
      if (!url.startsWith('https://') || !API_HOSTS.has(host)) {
        later(() => window.__aeroHttp?.(id, 0, null, `Adresse nicht erlaubt: ${host || url}`));
        return;
      }
      let headers: Record<string, string> = {};
      try {
        headers = JSON.parse(headersJson || '{}') as Record<string, string>;
      } catch {
        // no headers
      }
      const init: RequestInit = { method, headers: { accept: 'application/json', ...headers } };
      if (method === 'POST') {
        init.body = body;
        (init.headers as Record<string, string>)['content-type'] = 'application/json';
      }
      answer(id, fetchText(url, init, timeoutMs));
    },
    notify: (title, text) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      void navigator.serviceWorker?.ready
        .then((registration) => registration.showNotification(title, { body: text, icon: 'icon-192.png', tag: title.slice(0, 40) }))
        .catch(() => undefined);
    },
    backgroundStatus: () =>
      JSON.stringify({
        notifications: typeof Notification !== 'undefined' && Notification.permission === 'granted',
        batteryOptimizationOff: true,
        exactAlarms: true,
        serviceRunning: botEnabled && document.visibilityState === 'visible',
        sdk: 0,
        appVisible: document.visibilityState === 'visible',
        web: true,
        notificationsPossible: typeof Notification !== 'undefined' && (standalone() || !isIos()),
      }),
    requestNotifications: () => {
      if (typeof Notification === 'undefined') {
        toast(isIos() ? 'Benachrichtigungen gibt es nur, wenn die App über das Symbol auf dem Home-Bildschirm geöffnet ist.' : 'Dieser Browser kann keine Benachrichtigungen.');
        return;
      }
      void Notification.requestPermission().then(() => appApi()?.onUpdate?.());
    },
    requestBatteryExemption: () => undefined,
    requestExactAlarms: () => undefined,
    openAppSettings: () => toast('Auf dem iPhone: Einstellungen → Mitteilungen → Conan Money.'),
    setBotEnabled: (enabled, awake) => {
      botEnabled = enabled;
      keepAwake = awake;
      if (!enabled) {
        clearTimeout(alarm);
        alarmAt = 0;
      }
      watch.sync();
    },
    setOperation: (open, text) => watch.setOperation(open, text),
    cycleBegin: () => undefined,
    cycleEnd: (seconds) => {
      clearTimeout(alarm);
      if (!botEnabled) return;
      alarmAt = Date.now() + seconds * 1000;
      alarm = setTimeout(() => {
        alarmAt = 0;
        appApi()?.onAlarm?.();
      }, seconds * 1000);
    },
    timer: (id, ms) => {
      setTimeout(() => window.__aeroTimer?.(id), ms);
    },
    takeRestartNote: () => null,
    setSecure: () => undefined,
    openUrl: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    share: typeof navigator.share === 'function' ? (text) => void navigator.share({ text }).catch(() => undefined) : undefined,
    copyText: (text) => {
      void navigator.clipboard?.writeText(text).catch(() => toast('Kopieren ging nicht.'));
    },
    saveFile: (id, name, mime, text) => answer(id, saveFile(name, mime, text)),
    openFile: (id) => answer(id, openFile()),
    restart: () => void state.store.flushed().finally(() => location.reload()),
    appVersion: () => version.name,
    openBrowser: (url) => {
      toast('Auf dem iPhone öffnet sich die Seite in Safari, ohne die Wallet der App.');
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    walletRespond: () => undefined,
    walletConfirm: (id) => later(() => window.__aeroConfirm?.(id, false)),
    toast,
    updateStatus: () => JSON.stringify(update),
    updateCheck: () => checkForUpdate(false),
    updateInstall: () => {
      changed({ state: 'installing', progress: 50 });
      void installUpdate().catch((error: unknown) =>
        changed({ state: 'idle', error: `Update ging nicht: ${error instanceof Error ? error.message : String(error)}` }),
      );
    },
    lockStatus: () => JSON.stringify({ available: true, ...lockSettings() } satisfies LockStatus),
    setLock: (enabled, timeoutSeconds, confirmTransactions) => {
      state.store.set(LOCK_KEY, JSON.stringify({ enabled, timeoutSeconds, confirmTransactions }));
    },
    authenticate: (id, title) => {
      if (!lockSettings().confirmTransactions && !/Sperre|Wallet entfernen/i.test(title)) {
        later(() => window.__aeroConfirm?.(id, true));
        return;
      }
      void confirmOwner(title, false).then((ok) => window.__aeroConfirm?.(id, ok));
    },
  };
}

/** iOS shows its share sheet ("In Dateien sichern"), other browsers download the file. 204: the user went back. */
async function saveFile(name: string, mime: string, text: string): Promise<{ status: number; body: string }> {
  const file = new File([text], name, { type: mime });
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return { status: 200, body: '' };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return { status: 204, body: '' };
      // e.g. the tap is too long ago for the share sheet: download it
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return { status: 200, body: '' };
}

/** The browser's own file dialog. */
function openFile(): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) resolve({ status: 204, body: '' });
      else file.text().then((body) => resolve({ status: 200, body }), () => reject(new Error('Die Datei ließ sich nicht lesen.')));
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve({ status: 204, body: '' });
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** The new service worker takes over, then the page loads again with the new files. */
async function installUpdate(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) {
    location.reload();
    return;
  }
  await registration.update();
  const worker = registration.waiting ?? registration.installing;
  if (!worker) {
    location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  const activate = () => worker.postMessage({ type: 'skipWaiting' });
  if (worker.state === 'installed') activate();
  else worker.addEventListener('statechange', () => worker.state === 'installed' && activate());
}

// ------------------------------------------------------------------ start

/** Asks for the password (or Face ID / Touch ID) until the vault opens; a new vault the first time. */
async function unlock(db: IDBDatabase, record: VaultRecord | undefined): Promise<OpenVault> {
  if (!record) return firstVault(db);
  return new Promise((resolve) => {
    const password = passwordInput('Passwort', 'current-password');
    const message = h('p', { class: 'error', role: 'alert' });
    const busy = (on: boolean) => buttons.forEach((button) => (button.disabled = on));
    const open = async (how: () => Promise<OpenVault>) => {
      message.textContent = '';
      busy(true);
      try {
        resolve(await how());
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : String(error);
        busy(false);
      }
    };
    const byPassword = () => open(() => openWithPassword(record, password.value));
    const byPasskey = () => open(() => openByDevice(db, record));
    password.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') void byPassword();
    });
    const biometric = Boolean(record.passkey || record.device);
    const passkeyButton = biometric ? h('button', { type: 'button', class: 'primary web-passkey', onclick: () => void byPasskey() }, `Mit ${BIOMETRIC} entsperren`) : null;
    const passwordButton = h('button', { type: 'button', class: biometric ? 'secondary' : 'primary', onclick: () => void byPassword() }, 'Entsperren');
    const buttons = [passkeyButton, passwordButton].filter((button): button is HTMLButtonElement => button !== null);
    const reset = h('button', { type: 'button', class: 'link web-reset' }, 'Passwort vergessen?');
    reset.addEventListener('click', () => {
      if (
        confirm(
          'Tresor löschen? Der verschlüsselte Schlüssel wird von diesem Gerät gelöscht. Danach legst du ein neues Passwort fest und trägst die Wallet neu ein (privater Schlüssel oder Seed-Phrase). Guthaben und Positionen auf der Chain bleiben.',
        )
      ) {
        void Promise.all([write(db, VAULT, VAULT_KEY, undefined), write(db, VAULT, DEVICE_KEY, undefined)]).then(() => resolve(firstVault(db)));
      }
    });
    screen(
      brand(),
      homeScreenHint(),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Entsperren'),
        h('p', { class: 'small muted' }, 'Der Schlüssel der Wallet liegt verschlüsselt auf diesem Gerät.'),
        passkeyButton,
        h('label', { class: 'field' }, h('span', {}, 'Passwort'), password),
        message,
        h('div', { class: 'actions' }, passwordButton),
        reset,
      ),
    );
    if (!biometric) password.focus();
  });
}

/** The first start on this device: a password for the vault, Face ID / Touch ID if wanted. */
async function firstVault(db: IDBDatabase): Promise<OpenVault> {
  return new Promise((resolve) => {
    const password = passwordInput('Neues Passwort', 'new-password');
    const repeat = passwordInput('Passwort wiederholen', 'new-password');
    const message = h('p', { class: 'error', role: 'alert' });
    const create = h('button', { type: 'button', class: 'primary' }, 'Tresor anlegen');
    create.addEventListener('click', async () => {
      message.textContent = '';
      try {
        checkPassword(password.value, repeat.value);
      } catch (error) {
        message.textContent = (error as Error).message;
        return;
      }
      create.disabled = true;
      create.textContent = 'Wird verschlüsselt …';
      try {
        const open = await createVault(password.value);
        await write(db, VAULT, VAULT_KEY, open.record);
        resolve(await offerPasskey(db, open));
      } catch (error) {
        message.textContent = `Ging nicht: ${error instanceof Error ? error.message : String(error)}`;
        create.disabled = false;
        create.textContent = 'Tresor anlegen';
      }
    });
    screen(
      brand(),
      homeScreenHint(),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Passwort für den Tresor'),
        h(
          'p',
          { class: 'small' },
          'Auf dem iPhone und iPad gibt es keinen Android-Schlüsselspeicher. Deshalb verschlüsselt Conan Money den Schlüssel deiner Wallet mit einem Passwort, das nur du kennst. Ohne Passwort (oder Face ID / Touch ID) lässt er sich nicht lesen, auch nicht von anderen Seiten im Browser.',
        ),
        h('label', { class: 'field' }, h('span', {}, 'Passwort (mindestens 8 Zeichen)'), password),
        h('label', { class: 'field' }, h('span', {}, 'Wiederholen'), repeat),
        message,
        h('div', { class: 'actions' }, create),
        h(
          'p',
          { class: 'small muted' },
          'Passwort vergessen heißt: Wallet neu eintragen. Halte deine Seed-Phrase oder den privaten Schlüssel bereit.',
        ),
      ),
    );
    password.focus();
  });
}

/**
 * Face ID / Touch ID as a second way to open the vault, where the device has it: a passkey with PRF (iOS 18 and later),
 * else a passkey whose check releases the device key (web-vault.ts).
 */
async function offerPasskey(db: IDBDatabase, open: OpenVault, decline?: () => void): Promise<OpenVault> {
  if (!(await passkeyPossible())) return open;
  const prf = await prfSupported();
  return new Promise((resolve) => {
    const message = h('p', { class: 'error', role: 'alert' });
    const add = h('button', { type: 'button', class: 'primary web-passkey' }, `${BIOMETRIC} einrichten`);
    add.addEventListener('click', async () => {
      message.textContent = '';
      add.disabled = true;
      try {
        const salt = crypto.getRandomValues(new Uint8Array(32));
        const passkey = await createPasskey(salt, prf !== false);
        let next: OpenVault;
        if (passkey.prf) {
          next = await withPasskey(open, passkey.id, salt, passkey.prf);
          await write(db, VAULT, DEVICE_KEY, undefined);
        } else {
          const key = await newDeviceKey();
          await write(db, VAULT, DEVICE_KEY, key);
          next = await withDeviceKey(open, passkey.id, key);
        }
        await write(db, VAULT, VAULT_KEY, next.record);
        resolve(next);
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : String(error);
        add.disabled = false;
      }
    });
    screen(
      brand(),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, `Mit ${BIOMETRIC} entsperren?`),
        h(
          'p',
          { class: 'small' },
          'Die App legt dafür einen Passkey an (iCloud-Schlüsselbund). Ab iOS 18 öffnet er den Tresor mit einem eigenen Schlüssel. Auf älteren Geräten gibt Face ID / Touch ID einen Geräte-Schlüssel frei, den Safari selbst schützt und nicht herausgibt. Das Passwort bleibt der zweite Weg.',
        ),
        message,
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => resolve(open) }, 'Später'), add),
        decline
          ? h(
              'button',
              {
                type: 'button',
                class: 'link web-no-biometric',
                onclick: () => {
                  decline();
                  resolve(open);
                },
              },
              'Nicht mehr fragen',
            )
          : null,
      ),
    );
  });
}

// ------------------------------------------------------------------ one copy at a time

const APP_LOCK = 'conan-money-app';
const APP_CHANNEL = 'conan-money-app';
/** How long a running copy has to answer before a new one takes over (a frozen or old window does not answer). */
const ALIVE_WAIT_MS = 1_500;

interface AppLocks {
  request(name: string, options: { ifAvailable?: boolean; steal?: boolean }, fn: (lock: unknown) => Promise<void>): Promise<void>;
}

/**
 * Takes the app's lock and holds it as long as the page lives; resolves false if another copy holds it (without
 * `steal`). If another copy takes it later, this one reloads: it then finds the other one alive and shows the card.
 */
function holdLock(locks: AppLocks, steal: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    locks
      .request(APP_LOCK, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock === null ? Promise.resolve() : new Promise<void>(() => undefined);
      })
      .catch((error: unknown) => {
        if ((error as { name?: string } | null)?.name === 'AbortError') {
          // another copy took over: stop here at once (no further check of the bot runs in this window)
          location.reload();
          return;
        }
        resolve(true);
      });
  });
}

/** The copy that holds the lock answers the question of a new one. */
function answerOthers(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(APP_CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if ((event.data as { type?: string } | null)?.type === 'alive?') channel.postMessage({ type: 'alive' });
  };
}

/** True if a running copy answers (a frozen one, e.g. an old window after an update, does not). */
function otherAlive(): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(true);
  const channel = new BroadcastChannel(APP_CHANNEL);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      channel.close();
      resolve(false);
    }, ALIVE_WAIT_MS);
    channel.onmessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== 'alive') return;
      clearTimeout(timer);
      channel.close();
      resolve(true);
    };
    channel.postMessage({ type: 'alive?' });
  });
}

/**
 * One copy of the app at a time: two tabs would run the bot twice (and send twice). A copy that does not answer is
 * taken over at once; a running one only when the user says so here ("Hier öffnen"), which stops the other one.
 */
async function onlyCopy(): Promise<void> {
  const locks = (navigator as { locks?: AppLocks }).locks;
  if (!locks) return;
  if (await holdLock(locks, false)) {
    answerOthers();
    return;
  }
  if (await otherAlive()) {
    await new Promise<void>((resolve) => {
      const here = h('button', { type: 'button', class: 'primary web-take-over' }, 'Hier öffnen');
      here.addEventListener('click', () => resolve());
      screen(
        brand(),
        h(
          'section',
          { class: 'card warn-card' },
          h('h2', {}, 'Schon geöffnet'),
          h(
            'p',
            { class: 'small' },
            'Conan Money läuft schon in einem anderen Tab oder Fenster. Zweimal gleichzeitig würde der Bot doppelt handeln. Mit „Hier öffnen“ läuft die App hier weiter, das andere Fenster hält an.',
          ),
          h('div', { class: 'actions' }, here),
        ),
      );
    });
    root().textContent = '';
  }
  await holdLock(locks, true);
  answerOthers();
}

/** Starts the web app: storage, vault, bridge, then the app itself (`start` of main.ts). */
export async function bootWebApp(start: () => void): Promise<void> {
  const version = typeof __AERO_VERSION__ === 'undefined' ? { name: 'web', code: 0 } : __AERO_VERSION__;
  setLogoService('logo');
  setPictureService('bild');
  await onlyCopy();
  if ('serviceWorker' in navigator) void navigator.serviceWorker.register('sw.js').catch(() => undefined);
  void (navigator.storage as { persist?: () => Promise<boolean> } | undefined)?.persist?.().catch(() => false);
  let db: IDBDatabase;
  let data: Map<string, string>;
  let record: VaultRecord | undefined;
  try {
    db = await openDb();
    data = await readAll(db);
    const stored = await request(db.transaction(VAULT, 'readonly').objectStore(VAULT).get(VAULT_KEY));
    record = isVaultRecord(stored) ? stored : undefined;
  } catch (error) {
    screen(
      brand(),
      h(
        'section',
        { class: 'card warn-card' },
        h('h2', {}, 'Speicher nicht verfügbar'),
        h('p', { class: 'small' }, `Der Browser lässt die App nichts speichern (${error instanceof Error ? error.message : String(error)}). Privates Surfen aus? Über das Symbol auf dem Home-Bildschirm öffnen.`),
      ),
    );
    return;
  }
  let vault = await unlock(db, record);
  // a vault from before (or after "Später"): Face ID / Touch ID offered again, until set up or declined
  if (record && !vault.record.passkey && !vault.record.device && data.get(BIOMETRIC_DECLINED) !== '1') {
    vault = await offerPasskey(db, vault, () => {
      data.set(BIOMETRIC_DECLINED, '1');
      void write(db, KV, BIOMETRIC_DECLINED, '1').catch(() => undefined);
    });
  }
  const store = new WebStore(db, data, (message) => toast(message));
  window.AeroNative = makeBridge({ db, store, vault }, version);
  root().textContent = '';
  start();
}
