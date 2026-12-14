// Start of the app page: loads settings and key, shows the setup or the overview and runs the bot.
// On Android the page lives in a background service, so the bot keeps running when the app is closed.
import { BrowserWallet } from './browser-wallet.ts';
import { type AppPlatform, StorageError, nativePlatform } from './device.ts';
import { type CycleHost, CycleDriver, Engine, LogBuffer } from './engine.ts';
import { chainLabel } from '../chains.ts';
import { type AppSettings, defaultSettings, knownChainIds, loadContracts, loadSettings, saveSettings, stateKey } from './settings.ts';
import { AppUi, errorText } from './ui.ts';

/** What the Java side calls on the page. */
interface AppApi {
  /** The alarm of the background service: check the positions now. */
  onAlarm(): void;
  /** The app came to the front again (or a permission changed). */
  onResume(): void;
  /** Back button: true if the page closed a dialog. */
  onBack(): boolean;
  /** Wallet request of aero.xyz in the app's browser; answered with AeroNative.walletRespond(id, …). */
  walletRequest?(id: number, origin: string, request: string): void;
  /** The browser was closed (back to the app). */
  onBrowserClosed?(): void;
  /** Updater.java: new version found, download progress, installer answer. */
  onUpdate?(): void;
}

declare global {
  interface Window {
    aeroApp?: AppApi;
    __aeroStarted?: boolean;
  }
}

function start(): void {
  window.__aeroStarted = true;
  const root = document.getElementById('app');
  if (!root) return;
  root.textContent = '';
  const platform = nativePlatform();
  if (!platform) {
    root.textContent = 'Diese Seite ist Teil der Android-App „Aero-Bot“ und läuft nur dort.';
    return;
  }
  try {
    run(root, platform);
  } catch (error) {
    // e.g. the app data cannot be read right now: never go on with empty settings (they would overwrite the saved
    // ones); the next alarm or visit of the app starts the page again
    root.textContent = `Die App konnte nicht starten: ${errorText(error)} Sie versucht es beim nächsten Weckruf erneut.`;
    window.aeroApp = { onAlarm: () => location.reload(), onResume: () => location.reload(), onBack: () => false };
  }
}

function run(root: HTMLElement, platform: AppPlatform): void {
  const log = new LogBuffer(platform.storage);
  let settings: AppSettings;
  let startProblem: string | undefined;
  try {
    settings = loadSettings(platform.storage);
  } catch (error) {
    if (error instanceof StorageError) throw error;
    // keep the unreadable text for a look later, then start with defaults
    const text = platform.storage.get('einstellungen');
    if (text) platform.storage.set('einstellungen-defekt', text);
    settings = defaultSettings();
    startProblem = `Die gespeicherten Einstellungen waren nicht lesbar (${errorText(error)}). Die App startet neu eingerichtet.`;
    log.push('warnung', undefined, startProblem);
  }
  const contracts = loadContracts(platform.storage);
  log.push('info', undefined, `App gestartet (Version ${platform.appVersion()}).`);
  log.flush();

  let engine: Engine | undefined;
  let driver: CycleDriver | undefined;
  const save = () => saveSettings(platform.storage, settings);
  const syncBackground = () => platform.setBotEnabled(settings.running, settings.keepAwake);

  const host: CycleHost = {
    begin: () => platform.cycleBegin(),
    end: (seconds, summary) => {
      platform.cycleEnd(seconds, summary);
      ui.update();
    },
  };

  /** A button asked for a check soon: a cycle if the bot runs, otherwise only reading. */
  const wake = () => {
    if (settings.running) driver?.trigger();
    else void engine?.refreshAll().then(() => ui.update());
  };

  const startEngine = (privateKey: string): Engine => {
    engine?.stop();
    engine = new Engine(privateKey, { platform, settings, contracts, log, onWake: wake });
    driver = new CycleDriver(engine, host);
    syncBackground();
    if (settings.running) driver.trigger();
    // after the first check has the chains connected
    setTimeout(() => void recheckBrowserTransactions().then(() => findAndAdopt()), 5000);
    return engine;
  };

  const ui = new AppUi(root, {
    platform,
    settings,
    log,
    saveSettings: save,
    startEngine,
    setRunning: (running) => {
      engine?.updateSettings({ running });
      syncBackground();
      if (running) driver?.trigger();
    },
    updateAppSettings: (patch) => {
      engine?.updateSettings(patch);
      syncBackground();
    },
    removeWallet: async () => {
      settings.running = false;
      save();
      syncBackground();
      await driver?.stop();
      engine?.stop();
      for (const slot of settings.slots) platform.storage.remove(stateKey(slot.id));
      // what belonged to this wallet: removed positions, looked-at browser transactions
      platform.storage.remove('ausgeblendet');
      platform.storage.remove(CHECKED_KEY);
      checkedTx.length = 0;
      settings.slots = [];
      save();
      log.clear();
      platform.vault.clear();
      engine = undefined;
      driver = undefined;
      ui.showSetup();
    },
  });

  // ---------------------------------------------------------------- browser (aero.xyz)

  /** A position the user opened in the browser: into the app, then the dialog asks how the bot should manage it. */
  const adoptMinted = async (chainId: string, tokenId: string) => {
    for (let attempt = 1; ; attempt++) {
      const current = engine;
      if (!current || current.manages(chainId, tokenId)) return;
      try {
        const slot = await current.addPosition(chainId, tokenId);
        platform.toast(`Position #${tokenId} (${slot.chainName}) ist jetzt in der App. Lege dort fest, wie sie rebalanced wird.`);
        ui.newPosition(slot.id);
        return;
      } catch (error) {
        // the node of the app may not know the new block yet
        if (attempt >= 4) {
          log.push('warnung', undefined, `Neue Position #${tokenId} konnte nicht übernommen werden: ${errorText(error)}`);
          log.flush();
          platform.toast(`Position #${tokenId} konnte nicht übernommen werden. Füge sie in der App von Hand hinzu.`);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
      }
    }
  };

  // transactions of the browser whose outcome was looked at: not again after a restart
  const CHECKED_KEY = 'browser-geprueft';
  const checkedTx: string[] = (() => {
    try {
      const list = JSON.parse(platform.storage.get(CHECKED_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((hash): hash is string => typeof hash === 'string') : [];
    } catch {
      return [];
    }
  })();
  const markChecked = (hash: string) => {
    const key = hash.toLowerCase();
    if (checkedTx.includes(key)) return;
    checkedTx.push(key);
    if (checkedTx.length > 200) checkedTx.splice(0, checkedTx.length - 200);
    platform.storage.set(CHECKED_KEY, JSON.stringify(checkedTx));
  };

  const wallet = new BrowserWallet({
    engine: () => engine,
    settings,
    contracts,
    post: platform.post,
    confirm: (request) => platform.walletConfirm(request),
    minted: (chainId, tokenId) => void adoptMinted(chainId, tokenId),
    checked: markChecked,
    log: (text, warning) => {
      log.push(warning ? 'warnung' : 'info', undefined, text);
      log.flush();
    },
  });

  /**
   * Transactions of the browser from the log of the last days whose outcome the app did not see (it was closed
   * while they were mined, or an older version missed positions staked in the same step): positions they created
   * come into the app now.
   */
  const recheckBrowserTransactions = async () => {
    const since = Date.now() - 7 * 24 * 60 * 60_000;
    for (const entry of log.since(0)) {
      if (entry.at < since) continue;
      const match = /^Browser: Transaktion auf (.+) gesendet \(.*\): (0x[0-9a-fA-F]{64})$/s.exec(entry.text);
      if (!match || checkedTx.includes(match[2]!.toLowerCase())) continue;
      const chainId = knownChainIds(settings).find((id) => chainLabel(id) === match[1]);
      if (!chainId) continue;
      try {
        await wallet.recheck(chainId, match[2]!);
      } catch {
        // network: again at the next start
      }
    }
  };

  /**
   * All open positions of the wallet on all chains, staked or not, however old: the ones the app does not
   * manage yet come in (mode "Nur beobachten") and the dialog asks how the bot should manage them. Positions
   * the user removed from the app stay out (the search on the tab "Positionen" still lists them).
   */
  let finding: Promise<void> | undefined;
  let findAgain = false;
  const findAndAdopt = (): Promise<void> => {
    if (finding) {
      // asked again while a search runs (the browser was closed meanwhile): once more afterwards
      findAgain = true;
      return finding;
    }
    finding = (async () => {
      const current = engine;
      if (!current) return;
      const { found, failed } = await current.findPositions();
      const added: string[] = [];
      for (const entry of found) {
        if (engine !== current || current.isHidden(entry.chainId, entry.id) || current.manages(entry.chainId, entry.id)) continue;
        try {
          const slot = await current.addPosition(entry.chainId, entry.id);
          added.push(`${entry.pair} #${entry.id} (${entry.chainName}${entry.staked ? ', gestaked' : ''})`);
          ui.newPosition(slot.id);
        } catch (error) {
          log.push('warnung', undefined, `Gefundene Position #${entry.id} (${entry.chainName}) nicht übernommen: ${errorText(error)}`);
        }
      }
      if (added.length) {
        log.push('info', undefined, `Positionen der Wallet gefunden und übernommen: ${added.join(', ')}.`);
        platform.toast(
          added.length === 1
            ? `Position ${added[0]} gefunden und in die App übernommen.`
            : `${added.length} Positionen gefunden und in die App übernommen.`,
        );
      }
      if (failed.length) {
        log.push('warnung', undefined, `Positionssuche: ${failed.join(', ')} nicht vollständig erreichbar. Nächster Versuch beim nächsten Start.`);
      }
      log.flush();
    })()
      .catch((error) => {
        log.push('warnung', undefined, `Positionssuche fehlgeschlagen: ${errorText(error)}`);
        log.flush();
      })
      .finally(() => {
        finding = undefined;
        if (findAgain) {
          findAgain = false;
          void findAndAdopt();
        }
      });
    return finding;
  };

  const walletRequest = (id: number, origin: string, text: string) => {
    let request: { id?: unknown; method?: unknown; params?: unknown } = {};
    try {
      request = JSON.parse(text) as typeof request;
    } catch {
      // answered with an error below
    }
    void wallet.handle(origin, String(request.method ?? ''), request.params).then((answer) => {
      platform.walletRespond(id, JSON.stringify({ ...answer, id: request.id }));
    });
  };

  /** The key from the vault; `vaultFailed` if it exists but cannot be read now (Keystore not ready, broken). */
  let vaultFailed = false;
  const loadKey = (): string | undefined => {
    try {
      const key = platform.vault.load();
      vaultFailed = false;
      return key;
    } catch (error) {
      vaultFailed = true;
      log.push('warnung', undefined, `Der gespeicherte Schlüssel ist gerade nicht lesbar (${errorText(error)}).`);
      return undefined;
    }
  };
  const KEY_RETRY_SECONDS = 300;

  window.aeroApp = {
    onAlarm: () => {
      if (!engine && vaultFailed && settings.running) {
        // the bot was on: keep trying instead of giving up (a Keystore that is not ready yet recovers)
        const key = loadKey();
        if (key) {
          log.push('info', undefined, 'Der Schlüssel ist wieder lesbar, der Bot läuft weiter.');
          ui.showDashboard(startEngine(key));
        } else {
          platform.cycleEnd(KEY_RETRY_SECONDS, 'Schlüssel nicht lesbar – bitte die App öffnen');
        }
        log.flush();
        return;
      }
      if (settings.running) driver?.trigger();
      else syncBackground(); // the service should not run: tell it again
    },
    onResume: () => ui.update(true),
    onBack: () => ui.back(),
    walletRequest,
    onBrowserClosed: () => {
      ui.browserClosed();
      // whatever was opened or staked on aero.xyz, however it got there
      void findAndAdopt();
    },
    onUpdate: () => ui.updateChanged(),
  };
  window.addEventListener('error', (event) => {
    log.push('warnung', undefined, `Fehler in der App: ${event.message}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    log.push('warnung', undefined, `Fehler in der App: ${errorText(event.reason)}`);
  });

  const privateKey = loadKey();
  log.flush();
  if (privateKey) {
    ui.showDashboard(startEngine(privateKey));
  } else if (vaultFailed) {
    // the key exists but cannot be read now: the bot stays on and tries again with each alarm
    syncBackground();
    if (settings.running) platform.cycleEnd(KEY_RETRY_SECONDS, 'Schlüssel nicht lesbar – bitte die App öffnen');
    ui.showSetup();
    startProblem =
      'Der gespeicherte Schlüssel ist gerade nicht lesbar. ' +
      (settings.running ? 'Ich versuche es alle 5 Minuten erneut. ' : '') +
      'Klappt es nicht, trage die Wallet hier neu ein.';
  } else {
    // without a key nothing can run in the background
    if (settings.running) {
      settings.running = false;
      save();
    }
    syncBackground();
    ui.showSetup();
  }
  if (startProblem) ui.toast(startProblem, true);
}

start();
