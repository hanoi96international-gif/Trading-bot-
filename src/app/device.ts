// The phone side of the app. On Android the Java part offers the object `AeroNative` to the page: storage in
// app files, the key vault (Android Keystore), HTTP requests, notifications and the background service.
import { readable } from '../readable.ts';
import type { ConfirmRequest } from './browser-wallet.ts';
import { NoConnectionError } from '../no-connection.ts';
import type { HttpResponse, KeyValueStorage, Platform, PostFn } from './platform.ts';

export interface BackgroundStatus {
  notifications: boolean;
  batteryOptimizationOff: boolean;
  exactAlarms: boolean;
  serviceRunning: boolean;
  sdk: number;
  /** The app is on the screen (from version 1.2.4 on; older Java sides leave it out). */
  appVisible?: boolean;
  /** The web app (iPhone, iPad): no background, the bot checks while the app is open. */
  web?: boolean;
  /** Web app: the browser can show notifications here (on iOS only from the home screen). */
  notificationsPossible?: boolean;
}

/** Update of the app from GitHub (Updater.java). */
export interface UpdateStatus {
  currentCode: number;
  currentName: string;
  latestCode?: number;
  latestName?: string;
  /** What is new, a few lines. */
  notes: string[];
  /** Size of the APK in bytes. */
  size?: number;
  /** Last successful look (ms). */
  checkedAt?: number;
  /** A newer version for this phone is there. */
  available: boolean;
  /** permission: waits for "Apps aus dieser Quelle installieren"; installing: the Android installer has it. */
  state: 'idle' | 'checking' | 'downloading' | 'installing' | 'permission';
  /** Download in percent. */
  progress: number;
  error?: string;
  message?: string;
}

/** App lock (AppLock.java): fingerprint, face or the screen lock PIN of the phone. */
export interface LockStatus {
  /** The phone has a screen lock (without one Android cannot check who uses the app). */
  available: boolean;
  /** The app asks at the start and after `timeoutSeconds` in the background. */
  enabled: boolean;
  timeoutSeconds: number;
  /** Transfers, transactions of the browser and removing the wallet need fingerprint or PIN too. */
  confirmTransactions: boolean;
}

export interface ApiRequest {
  method: 'GET' | 'POST';
  url: string;
  /** JSON body of a POST. */
  body?: string;
  headers?: Record<string, string>;
}

/** The private key of the bot wallet, encrypted on the phone. */
export interface KeyVault {
  load(): string | undefined;
  save(privateKey: string): void;
  clear(): void;
}

export type Haptic = 'tick' | 'ok' | 'error';

/** What the wallet browser has open while the app is in front of it (BrowserPane.publish). */
export interface BrowserState {
  tabs: number;
  /** The page that comes back first. */
  host: string;
  title: string;
  /** A page wants to ask the user something. */
  asks: boolean;
}

export interface AppPlatform extends Platform {
  vault: KeyVault;
  backgroundStatus(): BackgroundStatus | undefined;
  requestNotifications(): void;
  requestBatteryExemption(): void;
  requestExactAlarms(): void;
  openAppSettings(): void;
  /** Starts or stops the background service and its alarms. */
  setBotEnabled(enabled: boolean, keepAwake: boolean): void;
  /** A check starts: keep the phone awake until cycleEnd. */
  cycleBegin(): void;
  /** A check ended: wake the app again in `seconds`, show `summary` in the notification. */
  cycleEnd(seconds: number, summary: string): void;
  /**
   * Waits on the phone's clock as well as the page's (whichever ends first): the WebView throttles the page's
   * timers while the app is closed. Unset in app versions without it.
   */
  delay?(ms: number): Promise<void>;
  /** Why the app started the page again (a check that hung), once. */
  takeRestartNote?(): string | undefined;
  /**
   * An operation of the bot is open (a rebalance, its tokens out of the position) or ended; `text` says which ("Rebalance
   * USDC/ANTc"). The web app keeps the screen on meanwhile and reminds the user if it leaves the front (iOS stops it).
   * Unset on Android: the background service goes on there.
   */
  setOperation?(open: boolean, text: string): void;
  /** Blocks screenshots and the preview in the app switcher (while a key is typed in). */
  setSecure(secure: boolean): void;
  openUrl(url: string): void;
  /** The clipboard for a key or a seed phrase: hidden in its preview, gone after a minute. Unset in older versions. */
  copySecret?(text: string): void;
  /** "Teilen" of the system. */
  share?(text: string): void;
  /** The link, shortcut or shared text the app was opened with, once. */
  takeLink?(): string | undefined;
  /** A short feel of the phone: a choice, something done, something refused. */
  haptic?(kind: Haptic): void;
  /** Pool finder: DefiLlama's yields list, filtered by the Java side (JSON array); unset in old app versions. */
  yieldPools?(timeoutMs: number): Promise<HttpResponse>;
  /** GET or POST (JSON) to an API: bridge quotes (Relay), swap routes (KyberSwap); unset before version 1.8. */
  request?(request: ApiRequest, timeoutMs: number): Promise<HttpResponse>;
  copyText(text: string): void;
  appVersion(): string;
  /** Opens the app's browser (aero.xyz) over the app. */
  openBrowser(url: string): void;
  /** The wallet browser (BrowserPane.java): its page and what may use the wallet, as JSON. Android only. */
  openWalletBrowser?(config: string): void;
  /** What is let in or starred changed while it is open. */
  updateWalletBrowser?(config: string): void;
  /** The browser that stands behind the app with its pages open; undefined when there is none. */
  walletBrowser?(): BrowserState | undefined;
  closeWalletBrowser?(): void;
  /** What the user keeps in it, sealed with a key of its own. */
  browserMemory?(): string | undefined;
  saveBrowserMemory?(text: string): boolean;
  /** Answer to a wallet request of the browser (JSON of a WalletAnswer). */
  walletRespond(id: number, answer: string): void;
  /** Dialog of the app over the browser; resolves true if the user agreed. */
  walletConfirm(request: ConfirmRequest): Promise<boolean>;
  /** Saves a text file where the user says; false: they went back. Unset in app versions without it. */
  saveFile?(name: string, mime: string, text: string): Promise<boolean>;
  /** Text of a file the user chooses; undefined: they went back. */
  openFile?(): Promise<string | undefined>;
  /** Starts the page again once everything stored is written (after a restore). */
  restart(): void;
  /** Short message at the bottom of the screen (also over the browser). */
  toast(text: string): void;
  /** Update state, undefined where the app cannot update itself. */
  updateStatus(): UpdateStatus | undefined;
  /** App lock; undefined in app versions without it. */
  lockStatus(): LockStatus | undefined;
  setLock(lock: Omit<LockStatus, 'available'>): void;
  /**
   * Asks for fingerprint, face or PIN (true: the owner confirmed). True without asking when the phone has no
   * screen lock: Android has nothing to check then.
   */
  authenticate(title: string): Promise<boolean>;
  /** Looks for a new version now; the answer comes through aeroApp.onUpdate. */
  updateCheck(): void;
  /** Downloads, checks and installs the new version (the user confirms in the Android installer). */
  updateInstall(): void;
}

/** What the Java side offers (android/app/src/main/java/.../NativeBridge.java). */
export interface AeroNativeBridge {
  storageGet(key: string): string | null;
  storageSet(key: string, value: string): boolean;
  storageRemove(key: string): void;
  vaultLoad(): string | null;
  vaultSave(secret: string): boolean;
  vaultClear(): void;
  /** Answers later through window.__aeroHttp(id, status, body, error). */
  httpPost(id: number, url: string, body: string, timeoutMs: number): void;
  /** The pools of DefiLlama's yields list for the pool finder (Yields.java), answered like httpPost. */
  yieldPools?(id: number, timeoutMs: number): void;
  /** GET or POST to an API, answered like httpPost (from version 1.8 on). */
  httpRequest?(id: number, method: string, url: string, body: string, headersJson: string, timeoutMs: number): void;
  notify(title: string, text: string): void;
  backgroundStatus(): string;
  requestNotifications(): void;
  requestBatteryExemption(): void;
  requestExactAlarms(): void;
  openAppSettings(): void;
  setBotEnabled(enabled: boolean, keepAwake: boolean): void;
  cycleBegin(): void;
  cycleEnd(seconds: number, summary: string): void;
  /** Answers through window.__aeroTimer(id) after `ms` (from version 1.11.1 on). */
  timer?(id: number, ms: number): void;
  takeRestartNote?(): string | null;
  /** See AppPlatform.setOperation (web app only). */
  setOperation?(open: boolean, text: string): void;
  setSecure(secure: boolean): void;
  openUrl(url: string): void;
  copyText(text: string): void;
  /** Answered like httpPost: 200 saved, 204 when the user went back (from version 1.64 on). */
  saveFile?(id: number, name: string, mime: string, text: string): void;
  /** Answered like httpPost: 200 with the text, 204 when the user went back. */
  openFile?(id: number): void;
  /** Web app: the page again, once IndexedDB has everything. */
  restart?(): void;
  appVersion(): string;
  openBrowser(url: string): void;
  openWalletBrowser?(config: string): void;
  updateWalletBrowser?(config: string): void;
  walletBrowserState?(): string | null;
  closeWalletBrowser?(): void;
  browserMemory?(): string | null;
  saveBrowserMemory?(text: string): boolean;
  walletRespond(id: number, answer: string): void;
  /** Answers later through window.__aeroConfirm(id, approved). */
  walletConfirm(id: number, request: string): void;
  toast(text: string): void;
  copySecret?(text: string): void;
  share?(text: string): void;
  takeLink?(): string | null;
  haptic?(kind: string): void;
  updateStatus?(): string;
  updateCheck?(): void;
  updateInstall?(): void;
  lockStatus?(): string;
  setLock?(enabled: boolean, timeoutSeconds: number, confirmTransactions: boolean): void;
  /** Answers later through window.__aeroConfirm(id, approved). */
  authenticate?(id: number, title: string): void;
}

type HttpCallback = (id: number, status: number, body: string | null, error: string | null) => void;

declare global {
  interface Window {
    AeroNative?: AeroNativeBridge;
    __aeroHttp?: HttpCallback;
    __aeroConfirm?: (id: number, approved: boolean) => void;
    __aeroTimer?: (id: number) => void;
  }
}

export class StorageError extends Error {}

/** How long the user may look for a place in the file dialog. */
const FILE_DIALOG_MS = 15 * 60_000;

/** The platform of the Android app, or undefined outside of it. */
export function nativePlatform(bridge: AeroNativeBridge | undefined = window.AeroNative): AppPlatform | undefined {
  if (!bridge) return undefined;

  const storage: KeyValueStorage = {
    get: (key) => {
      let text: string | null;
      try {
        text = bridge.storageGet(key);
      } catch {
        // a read error is not "nothing saved": the caller must not go on with an empty state
        throw new StorageError(`Gespeicherte Daten nicht lesbar (${key}).`);
      }
      return text ?? undefined;
    },
    set: (key, value) => {
      // the bot keeps signed transactions here before it sends them: a failed write must stop it
      if (!bridge.storageSet(key, value)) throw new StorageError(`Speichern fehlgeschlagen (${key}). Ist der Speicher voll?`);
    },
    remove: (key) => bridge.storageRemove(key),
  };

  const pending = new Map<number, { resolve: (response: HttpResponse) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let nextId = 1;
  window.__aeroHttp = (id, status, body, error) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    if (error !== null && error !== undefined) request.reject(new Error(error));
    else request.resolve({ status, body: body ?? '' });
  };
  /** What Http.java itself refuses is a mistake of the app, everything else a line without an answer. */
  const failure = (text: string) => (/nicht erlaubt|^nur |zu groß/i.test(text) ? new Error(text) : new NoConnectionError(text));
  /** A request to a server: an error is "no answer", never an answer (isSilentService). */
  const ask = (send: (id: number) => void, timeoutMs: number) => call(send, timeoutMs).catch((error: unknown) => Promise.reject(failure((error as Error).message)));
  /** A request of the Java side that answers through window.__aeroHttp. */
  const call = (send: (id: number) => void, timeoutMs: number) =>
    new Promise<HttpResponse>((resolve, reject) => {
      const id = nextId++;
      // the Java side has its own timeouts; this one only guards against a lost answer
      const timer = setTimeout(() => {
        if (pending.delete(id)) reject(new Error('Zeitüberschreitung'));
      }, timeoutMs + 15_000);
      pending.set(id, { resolve, reject, timer });
      try {
        send(id);
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error as Error);
      }
    });
  const post: PostFn = (url, body, timeoutMs) => ask((id) => bridge.httpPost(id, url, body, timeoutMs), timeoutMs);

  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  window.__aeroTimer = (id) => timers.get(id)?.();
  /** The phone's timer and the page's, whichever ends first (the page's alone if the app has no timer). */
  const delay = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = nextTimer++;
      const done = () => {
        if (!timers.delete(id)) return;
        clearTimeout(own);
        resolve();
      };
      const own = setTimeout(done, ms);
      timers.set(id, done);
      try {
        bridge.timer!(id, ms);
      } catch {
        // the page's timer still ends the wait
      }
    });

  const confirms = new Map<number, (approved: boolean) => void>();
  let nextConfirm = 1;
  window.__aeroConfirm = (id, approved) => {
    const done = confirms.get(id);
    confirms.delete(id);
    done?.(approved === true);
  };

  return {
    storage,
    post,
    yieldPools: bridge.yieldPools
      ? (timeoutMs) => ask((id) => bridge.yieldPools!(id, timeoutMs), timeoutMs)
      : undefined,
    request: bridge.httpRequest
      ? (request, timeoutMs) =>
          ask(
            (id) => bridge.httpRequest!(id, request.method, request.url, request.body ?? '', JSON.stringify(request.headers ?? {}), timeoutMs),
            timeoutMs,
          )
      : undefined,
    notify: (title, text) => bridge.notify(title, readable(text)),
    vault: {
      load: () => bridge.vaultLoad() ?? undefined,
      save: (privateKey) => {
        if (!bridge.vaultSave(privateKey)) throw new StorageError('Der Schlüssel konnte nicht sicher gespeichert werden.');
      },
      clear: () => bridge.vaultClear(),
    },
    backgroundStatus: () => {
      try {
        return JSON.parse(bridge.backgroundStatus()) as BackgroundStatus;
      } catch {
        return undefined;
      }
    },
    requestNotifications: () => bridge.requestNotifications(),
    requestBatteryExemption: () => bridge.requestBatteryExemption(),
    requestExactAlarms: () => bridge.requestExactAlarms(),
    openAppSettings: () => bridge.openAppSettings(),
    setBotEnabled: (enabled, keepAwake) => bridge.setBotEnabled(enabled, keepAwake),
    cycleBegin: () => bridge.cycleBegin(),
    cycleEnd: (seconds, summary) => bridge.cycleEnd(Math.max(5, Math.round(seconds)), summary),
    delay: typeof bridge.timer === 'function' ? delay : undefined,
    takeRestartNote: () => {
      if (typeof bridge.takeRestartNote !== 'function') return undefined;
      try {
        return bridge.takeRestartNote() ?? undefined;
      } catch {
        return undefined;
      }
    },
    setOperation: typeof bridge.setOperation === 'function' ? (open, text) => bridge.setOperation!(open, text) : undefined,
    setSecure: (secure) => bridge.setSecure(secure),
    openUrl: (url) => {
      if (/^https:\/\//.test(url)) bridge.openUrl(url);
    },
    copyText: (text) => bridge.copyText(text),
    copySecret: typeof bridge.copySecret === 'function' ? (text) => bridge.copySecret!(text) : undefined,
    share: typeof bridge.share === 'function' ? (text) => bridge.share!(text) : undefined,
    takeLink: typeof bridge.takeLink === 'function' ? () => bridge.takeLink!() ?? undefined : undefined,
    haptic: typeof bridge.haptic === 'function' ? (kind) => bridge.haptic!(kind) : undefined,
    saveFile: bridge.saveFile
      ? async (name, mime, text) => (await call((id) => bridge.saveFile!(id, name, mime, text), FILE_DIALOG_MS)).status === 200
      : undefined,
    openFile: bridge.openFile
      ? async () => {
          const answer = await call((id) => bridge.openFile!(id), FILE_DIALOG_MS);
          return answer.status === 200 ? answer.body : undefined;
        }
      : undefined,
    restart: () => (bridge.restart ? bridge.restart() : location.reload()),
    appVersion: () => bridge.appVersion(),
    openWalletBrowser: typeof bridge.openWalletBrowser === 'function' ? (config) => bridge.openWalletBrowser!(config) : undefined,
    updateWalletBrowser: typeof bridge.updateWalletBrowser === 'function' ? (config) => bridge.updateWalletBrowser!(config) : undefined,
    walletBrowser: typeof bridge.walletBrowserState === 'function' ? () => browserState(bridge.walletBrowserState!()) : undefined,
    closeWalletBrowser: typeof bridge.closeWalletBrowser === 'function' ? () => bridge.closeWalletBrowser!() : undefined,
    browserMemory: typeof bridge.browserMemory === 'function' ? () => bridge.browserMemory!() ?? undefined : undefined,
    saveBrowserMemory: typeof bridge.saveBrowserMemory === 'function' ? (text) => bridge.saveBrowserMemory!(text) : undefined,
    openBrowser: (url) => {
      if (/^https:\/\//.test(url)) bridge.openBrowser(url);
    },
    walletRespond: (id, answer) => bridge.walletRespond(id, answer),
    walletConfirm: (request) =>
      new Promise<boolean>((resolve) => {
        const id = nextConfirm++;
        confirms.set(id, resolve);
        try {
          bridge.walletConfirm(id, JSON.stringify(request));
        } catch {
          confirms.delete(id);
          resolve(false);
        }
      }),
    toast: (text) => bridge.toast(text),
    updateStatus: () => {
      if (typeof bridge.updateStatus !== 'function') return undefined;
      try {
        return JSON.parse(bridge.updateStatus()) as UpdateStatus;
      } catch {
        return undefined;
      }
    },
    updateCheck: () => bridge.updateCheck?.(),
    updateInstall: () => bridge.updateInstall?.(),
    lockStatus: () => {
      if (typeof bridge.lockStatus !== 'function') return undefined;
      try {
        return JSON.parse(bridge.lockStatus()) as LockStatus;
      } catch {
        return undefined;
      }
    },
    setLock: (lock) => bridge.setLock?.(lock.enabled, Math.max(0, Math.round(lock.timeoutSeconds)), lock.confirmTransactions),
    authenticate: (title) =>
      new Promise<boolean>((resolve) => {
        if (typeof bridge.authenticate !== 'function') {
          resolve(true);
          return;
        }
        const id = nextConfirm++;
        confirms.set(id, resolve);
        try {
          bridge.authenticate(id, title);
        } catch {
          confirms.delete(id);
          resolve(false);
        }
      }),
  };
}

function browserState(text: string | null): BrowserState | undefined {
  try {
    const state = JSON.parse(text ?? 'null') as Partial<BrowserState> | null;
    return state && typeof state.tabs === 'number' && state.tabs > 0
      ? { tabs: state.tabs, host: String(state.host ?? ''), title: String(state.title ?? ''), asks: state.asks === true }
      : undefined;
  } catch {
    return undefined;
  }
}
