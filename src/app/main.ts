// Start of the app page: loads settings and key, shows the setup or the overview and runs the bot.
// On Android the page lives in a background service, so the bot keeps running when the app is closed.
import './old-webview.ts';
import { positionLabel } from '../fables.ts';
import { Questions } from './questions.ts';
import { SolanaDappWallet } from './solana-dapp-wallet.ts';
import { BrowserWallet } from './browser-wallet.ts';
import { type AppPlatform, StorageError, nativePlatform } from './device.ts';
import { type CycleHost, CycleDriver, Engine, LogBuffer } from './engine.ts';
import { chainLabel } from '../chains.ts';
import { COINBASE_CHAIN } from '../coinbase-tokens.ts';
import { type DexId, dexContracts } from '../dexes.ts';
import { MAX_HOOK_SWAP_COST_PIPS, UniswapV4, hookLeavesLiquidityAlone } from '../uniswap-v4.ts';
import type { V4PoolInfo } from '../pool-sources.ts';
import {
  type AppSettings,
  UnmanageableError,
  defaultSettings,
  knownChainIds,
  loadContracts,
  loadSettings,
  rpcFallbacksOf,
  rpcUrlOf,
  saveSettings,
  stateKey,
} from './settings.ts';
import { ChainPools, gaugeTargets } from './chain-pools.ts';
import { PostRpcProvider } from './platform.ts';
import { pastNodes } from './wallet-home.ts';
import { knownWeth } from '../prices.ts';
import { FABLES_CHAIN_ID, FablesLedger } from '../fables.ts';
import { FablesPools } from './fables-pools.ts';
import { PoolFinder } from './pool-finder.ts';
import { DexPages } from './dex-pages.ts';
import { PoolListing } from './pool-listing.ts';
import { PoolLookup } from './pool-lookup.ts';
import { V4Keys } from './v4-keys.ts';
import { PoolVerifier } from '../pool-verify.ts';
import { CatalogPools } from './catalog-pools.ts';
import { StockMarket } from './stock-market.ts';
import { JupiterAccess } from './jupiter.ts';
import { HlFunds } from './hl-funds.ts';
import { AppUi, errorText, runningLabel } from './ui.ts';
import { RESTART_NOTE_KEY } from './tools-ui.ts';
import { frozenNote } from './web-operation.ts';
import { unpackKeys } from './vault-secret.ts';
import { rememberAddressHashes } from '../address-hash.ts';
import { sleep, useDelay } from '../timers.ts';

/** What the Java side calls on the page. */
interface AppApi {
  /** The alarm of the background service: check the positions now. */
  onAlarm(): void;
  /** The app came to the front again (or a permission changed). */
  onResume(): void;
  /** The app went to the background (from version 1.2.4 on). */
  onPause?(): void;
  /** Web app: the page did not run from `from` to `to` (iOS stops a web app that is not in front). */
  onFrozen?(from: number, to: number): void;
  /** Back button: true if the page closed a dialog. */
  onBack(): boolean;
  /** The app was opened with a link, a shortcut or a shared text (platform.takeLink). */
  onLink?(): void;
  /** Something the user did in the wallet browser (BrowserPane.java). */
  onBrowserEvent?(kind: string, url: string, detail: string): void;
  /** Wallet request of aero.xyz in the app's browser; answered with AeroNative.walletRespond(id, …). */
  walletRequest?(id: number, origin: string, request: string, tab?: number): void;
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

/** Coming back to the app after this long reads the pool list again. */
const POOLS_ON_RESUME_MS = 5 * 60_000;
/** So long the end of the bot waits for the pass that runs. */
const LAST_PASS_MS = 10_000;
/** Longest pause between two looks at transactions of the browser that could not be read (no network), and with the app on the screen. */
const RECHECK_MAX_MS = 5 * 60_000;
const RECHECK_SHOWN_MS = 15_000;

/** Set by scripts/build-web.mjs for the web app: there web-main.ts starts the app once the vault is open. */
declare const __AERO_WEB__: boolean | undefined;

export function start(): void {
  rememberAddressHashes();
  window.__aeroStarted = true;
  const root = document.getElementById('app');
  if (!root) return;
  root.textContent = '';
  const platform = nativePlatform();
  if (!platform) {
    root.textContent = 'Diese Seite ist Teil der Android-App „Conan Money“ und läuft nur dort.';
    return;
  }
  try {
    run(root, platform);
  } catch (error) {
    // e.g. the app data cannot be read right now: never go on with empty settings (they would overwrite the saved
    // ones); the next alarm or visit of the app starts the page again
    root.textContent = `Die App konnte nicht starten: ${errorText(error).replace(/[.\s]*$/, '.')} Sie versucht es beim nächsten Weckruf erneut.`;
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
  // the bot waits on the phone's clock: the WebView throttles the page's timers while the app is closed
  useDelay(platform.delay);
  log.push('info', undefined, `App gestartet (Version ${platform.appVersion()}).`);
  const restartNote = platform.takeRestartNote?.();
  if (restartNote) {
    log.push(
      'warnung',
      undefined,
      `${restartNote}. Die App hat die Seite des Bots neu gestartet; ein offener Rebalance geht vom gespeicherten Stand aus weiter.`,
    );
  }
  log.flush();

  let engine: Engine | undefined;
  let driver: CycleDriver | undefined;
  const save = () => saveSettings(platform.storage, settings);
  /**
   * Ends the bot before the page starts anew. The pass that runs now may hang on slow nodes for minutes; it dies with the
   * page anyway, and the user waits for a key to be deleted.
   */
  const stopBot = async () => {
    await Promise.race([driver?.stop(), sleep(LAST_PASS_MS)]);
    engine?.stop();
  };

  const syncBackground = () => platform.setBotEnabled(settings.running, settings.keepAwake);

  /**
   * Web app: tells the platform whether an operation of the bot is open (a rebalance whose tokens are out of the
   * position), so the screen stays on and the user gets a reminder when the app leaves the front.
   */
  let operationKey = '';
  const syncOperation = () => {
    if (!platform.setOperation) return;
    const open = [
      ...(engine?.rebalanceOpen() ? engine.openOperations() : []).map((op) => `${runningLabel(op.rebalance)} ${op.pair ?? op.label}`),
      ...ui.solanaOperations(),
    ];
    const text = open.join(' und ');
    const key = open.length ? `open:${text}` : '';
    if (key === operationKey) return;
    operationKey = key;
    platform.setOperation(open.length > 0, text);
  };
  // a rebalance starts in the middle of a check: looked at every 2 s, and at each change
  if (platform.setOperation) setInterval(syncOperation, 2000);

  const host: CycleHost = {
    begin: () => {
      platform.cycleBegin();
      syncOperation();
    },
    end: (seconds, summary) => {
      platform.cycleEnd(seconds, summary);
      if (settings.running) ui.beat();
      syncOperation();
      ui.update();
    },
  };

  /** A button asked for a check soon: a cycle if the bot runs, otherwise only reading. */
  const wake = () => {
    if (settings.running) driver?.trigger();
    else void engine?.refreshAll().then(() => ui.update());
  };

  /** The open app reads the positions again: like wake, but never a second pass while one runs or waits. */
  let reading = false;
  const checkNow = () => {
    const current = engine;
    if (!current) return;
    if (settings.running) {
      if (!driver?.busy) driver?.trigger();
      return;
    }
    if (reading) return;
    reading = true;
    void current
      .refreshAll()
      .catch(() => undefined) // each position reports its own problem
      .finally(() => {
        reading = false;
        ui.update();
      });
  };

  let recheckTimer: ReturnType<typeof setTimeout> | undefined;
  /** Transactions of the browser could not be read the last time: looked at again soon after the app comes to the front. */
  let recheckOpen = false;
  const startEngine = (privateKey: string): Engine => {
    engine?.stop();
    engine = new Engine(privateKey, {
      platform,
      settings,
      contracts,
      log,
      onWake: wake,
      onChange: () => {
        syncOperation();
        ui.update();
      },
      // what an exit, decrease or claim paid out: swapped into the token the user chose (zap out)
      onPayout: (payout) => ui.takePayout(payout),
      // a protection that has reached its limit: no rebalance any more, it closes the position
      guarded: (slotId) => ui.guarded(slotId),
      // rebalanced on another device: the bots of the position follow it
      onSuccessor: (before, now) => ui.succeeded(before, now.id, `${now.pair ? `${now.pair.symbols.join('/')} ` : ''}${now.label}`),
      sending: (chainId) => ui.sendingOn(chainId),
      // every transaction the chain took, for the history as a table
      onTransaction: (chainId, hash, name) => ui.tracked(chainId, hash, name),
      // HyperEVM: the wallet moves to the big blocks for a transaction larger than a small block holds
      coreRequest: platform.request ? (request, timeoutMs) => platform.request!(request, timeoutMs) : undefined,
      // Fables' proofs and indexer: Android reaches them; the web app not (no CORS), it reads the copy of the proofs on GitHub
      apiRequest: platform.request ? (request, timeoutMs) => platform.request!(request, timeoutMs) : undefined,
      fablesDirect: !platform.backgroundStatus()?.web,
    });
    // the app's bots (tab "Bots") run after each pass over the positions
    driver = new CycleDriver(engine, host, () => ui.runBots());
    syncBackground();
    if (settings.running) driver.trigger();
    // after the first check has the chains connected
    scheduleRecheck(5000);
    return engine;
  };

  // key of a Uniswap V4 pool by its id, from its chain's position manager (no wallet needed), and what its hook takes
  const v4Readers = new Map<string, UniswapV4>();
  const readers = new Map<string, PostRpcProvider>();
  /** Reads a chain, with the node of the settings and its stand-ins (no wallet needed). */
  const chainReader = (chainId: string): PostRpcProvider => {
    const url = rpcUrlOf(settings, chainId);
    const key = `${chainId}|${url}`;
    const reader = readers.get(key) ?? new PostRpcProvider(url, platform.post, BigInt(chainId), { fallbacks: rpcFallbacksOf(settings, chainId) });
    readers.set(key, reader);
    return reader;
  };
  const v4Pool = async (chainId: string, poolId: string): Promise<V4PoolInfo> => {
    const contracts = dexContracts('uniswap-v4', chainId);
    if (!contracts?.stateView) throw new Error('Uniswap V4 gibt es dort nicht');
    const url = rpcUrlOf(settings, chainId);
    let reader = v4Readers.get(`${chainId}|${url}`);
    if (!reader) {
      reader = new UniswapV4({ ...contracts, stateView: contracts.stateView }, chainReader(chainId));
      v4Readers.set(`${chainId}|${url}`, reader);
    }
    const key = await reader.poolKey(poolId.toLowerCase());
    if (!hookLeavesLiquidityAlone(key.hooks)) return key;
    const hook = await reader.hookFee(key);
    return hook && hook.totalPips <= MAX_HOOK_SWAP_COST_PIPS ? { ...key, hook } : key;
  };
  // the pool finder reads its list at every start of the app (and when the app comes back after a while)
  // the app's own directory of pools: what was found of all sources, with the numbers of the last 24 hours; without one of
  // the day the pools the app was made with are read one by one
  const poolListing = new PoolListing(platform);
  const catalogPools = new CatalogPools(platform, undefined, undefined, v4Pool, poolListing);
  // the prices of the tokenized funds, metals and stocks (read when the tab "ETF" is shown, kept an hour); Base itself
  // tells what the pools there hold and, once a day, how many tokens Coinbase has made (not in the tests, whose chains
  // have none of these tokens)
  const baseCall = async (to: string, data: string): Promise<string> => {
    const base = new PostRpcProvider(rpcUrlOf(settings, COINBASE_CHAIN), platform.post, BigInt(COINBASE_CHAIN), { fallbacks: rpcFallbacksOf(settings, COINBASE_CHAIN), timeoutMs: 10_000 });
    try {
      return await base.call({ to, data });
    } finally {
      base.destroy();
    }
  };
  // one door to Jupiter for the whole app: it knows whether the free one is closed and how much it takes
  const jupiter = platform.request ? new JupiterAccess((request, timeoutMs) => platform.request!(request, timeoutMs), () => settings.jupiterApiKey) : undefined;
  const stockMarket = new StockMarket(
    { storage: platform.storage, request: jupiter?.request },
    (inTurn) => (inTurn ? ui.updateInTurn() : ui.update()),
    contracts.pagePauseMs,
    contracts.rewardToken ? undefined : baseCall,
    () => poolListing.counted(),
  );
  // Hyperliquid's stock, index, ETF, commodity, currency and interest-rate markets (read when the tab "ETF" is shown,
  // kept 15 minutes)
  const hlFunds = new HlFunds(platform, () => ui.update(), contracts.pagePauseMs);
  // all pools with a gauge of Aero and up., straight from the chains (DefiLlama lists only the bigger ones)
  const chainPools = new ChainPools(
    () => gaugeTargets(settings, contracts),
    (chainId) =>
      new PostRpcProvider(rpcUrlOf(settings, chainId), platform.post, BigInt(chainId), {
        fallbacks: rpcFallbacksOf(settings, chainId),
      }),
    // the wallet's oracle prices a farm's reward the farms themselves do not (called once the list is read)
    (chainId: string, token: string): Promise<number | undefined> => ui.tokenUsd(chainId, token),
    pastNodes(settings, platform.post),
  );
  // GeckoTerminal's pages of the DEXes DefiLlama has no pools of
  const dexPages = new DexPages(platform, v4Pool, contracts.pagePauseMs === undefined ? undefined : { between: contracts.pagePauseMs, retry: contracts.pagePauseMs });
  // what unstaked ranges of Fables' pools earn; not in the tests, whose chains have no Fables
  const fablesPools = new FablesPools(
    platform,
    () =>
      contracts.rewardToken || !knownChainIds(settings).includes(FABLES_CHAIN_ID)
        ? undefined
        : new PostRpcProvider(rpcUrlOf(settings, FABLES_CHAIN_ID), platform.post, BigInt(FABLES_CHAIN_ID), { fallbacks: rpcFallbacksOf(settings, FABLES_CHAIN_ID) }),
    (provider) => new FablesLedger(provider).pools(),
    knownWeth(FABLES_CHAIN_ID),
  );
  const poolFinder = new PoolFinder(platform, (inTurn) => (inTurn ? ui.updateInTurn() : ui.update()), catalogPools, chainPools, v4Pool, dexPages, fablesPools, undefined, poolListing);
  // the pools of a token or an address the user searches for, looked up and checked by the app itself
  const verifier = new PoolVerifier(chainReader, (chainId, poolId, tokens, createdAt) => v4Keys.of(chainId, poolId, tokens, createdAt));
  const v4Keys: V4Keys = new V4Keys(platform.request && ((request, timeoutMs) => platform.request!(request, timeoutMs)), (chainId) => verifier.v4On(chainId));
  const poolLookup = new PoolLookup(platform, verifier, poolFinder, () => ui.update(), {
    provider: chainReader,
    usd: (chainId, token) => ui.tokenUsd(chainId, token),
    listed: () => poolListing.fresh(),
    solana: (address) => ui.solanaPlace(address),
  });
  const ui: AppUi = new AppUi(root, {
    poolFinder,
    poolLookup,
    poolListing,
    v4Keys,
    catalogPools,
    hlFunds,
    stockMarket,
    jupiter,
    contracts,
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
    checkNow,
    updateAppSettings: (patch) => {
      engine?.updateSettings(patch);
      syncBackground();
    },
    halt: async () => {
      await stopBot();
      driver = undefined;
    },
    removeWallet: async () => {
      settings.running = false;
      save();
      syncBackground();
      await stopBot();
      engine?.forgetRemoved();
      for (const slot of settings.slots) platform.storage.remove(stateKey(slot.id));
      settings.slots = [];
      save();
      log.clear();
      platform.vault.clear();
      engine = undefined;
      driver = undefined;
      ui.showSetup();
    },
  });

  // ---------------------------------------------------------------- browser (aero.xyz, app.uniswap.org, pancake.xyz, www.sushi.com)

  /** A position the user opened in the browser: into the app, then the dialog asks how the bot should manage it. */
  const adoptMinted = async (chainId: string, tokenId: string, dex: DexId) => {
    for (let attempt = 1; ; attempt++) {
      const current = engine;
      // (the search for the wallet's positions may have been faster: then it is taken over from there)
      if (!current || (current.manages(chainId, tokenId, dex) && !current.cameBySearch(chainId, tokenId, dex))) return;
      try {
        const slot = await current.addPosition(chainId, tokenId, dex);
        platform.toast(`Position #${positionLabel(tokenId)} (${slot.chainName}) ist jetzt in der App. Lege dort fest, wie sie rebalanced wird.`);
        ui.newPosition(slot.id);
        return;
      } catch (error) {
        // a position the bot does not manage (pool with a hook, ETH/WETH): say why, once
        if (error instanceof UnmanageableError) {
          log.push('info', undefined, `Neue Position #${positionLabel(tokenId)} bleibt außerhalb der App: ${errorText(error)}`);
          log.flush();
          platform.toast(`Position #${positionLabel(tokenId)}: ${errorText(error)}`);
          return;
        }
        // the node of the app may not know the new block yet
        if (attempt >= 4) {
          log.push('warnung', undefined, `Neue Position #${positionLabel(tokenId)} konnte nicht übernommen werden: ${errorText(error)}`);
          log.flush();
          platform.toast(`Position #${positionLabel(tokenId)} konnte nicht übernommen werden. Füge sie in der App von Hand hinzu.`);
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

  /** Questions of all pages come one after the other. */
  const questions = new Questions();
  const browserWallets = new Map<number, BrowserWallet>();
  // one for each tab: a page that changes the chain changes it for itself, not for the page beside it
  const newBrowserWallet = () => new BrowserWallet({
    questions,
    // the account the user chose: pages in the app's browser work with it, too
    engine: () => ui.pageSigner() ?? engine,
    allowed: (origin) => ui.browserView.sites.has(origin),
    usd: (chainId, token) => ui.dollarsOf(chainId, token),
    settings,
    contracts,
    post: platform.post,
    confirm: (request) => platform.walletConfirm(request),
    minted: (chainId, tokenId, dex) => void adoptMinted(chainId, tokenId, dex),
    checked: markChecked,
    approved: (note) => ui.approvalNotes.add(note),
    log: (text, warning) => {
      log.push(warning ? 'warnung' : 'info', undefined, text);
      log.flush();
    },
    solana: new SolanaDappWallet({
      questions,
      wallet: () => ui.solanaWallet(),
      confirm: (request) => platform.walletConfirm(request),
      log: (text, warning) => {
        log.push(warning ? 'warnung' : 'info', undefined, text);
        log.flush();
      },
    }),
  });

  const rechecker = newBrowserWallet();

  // WalletConnect: pages outside the app's browser (Safari on the iPhone) with the same checks and the app's own dialog
  const logLine = (text: string, warning?: boolean) => {
    log.push(warning ? 'warnung' : 'info', undefined, text);
    log.flush();
  };
  ui.attachWalletConnect({
    evm: (confirm) =>
      new BrowserWallet({
        engine: () => engine,
        usd: (chainId, token) => ui.dollarsOf(chainId, token),
        settings,
        contracts,
        post: platform.post,
        confirm,
        minted: (chainId, tokenId, dex) => void adoptMinted(chainId, tokenId, dex),
        checked: markChecked,
        approved: (note) => ui.approvalNotes.add(note),
        log: logLine,
        anyPage: true,
      }),
    solana: (confirm) => new SolanaDappWallet({ wallet: () => ui.solanaWallet(), confirm, log: logLine }),
  });

  /**
   * Transactions of the browser from the log of the last days whose outcome the app did not see (it was closed
   * while they were mined, or an older version missed positions staked in the same step): positions they created
   * come into the app now.
   */
  const recheckBrowserTransactions = async (retryMs = 15_000) => {
    let missed = false;
    const since = Date.now() - 7 * 24 * 60 * 60_000;
    for (const entry of log.since(0)) {
      if (entry.at < since) continue;
      const match = /^Browser: Transaktion auf (.+) gesendet \(.*\): (0x[0-9a-fA-F]{64})$/s.exec(entry.text);
      if (!match || checkedTx.includes(match[2]!.toLowerCase())) continue;
      const chainId = knownChainIds(settings).find((id) => chainLabel(id) === match[1]);
      if (!chainId) continue;
      try {
        await rechecker.recheck(chainId, match[2]!);
      } catch {
        missed = true; // no network
      }
    }
    // the app often starts before the phone has a network: not only at the next start again
    // (who looks at the app waits for the position)
    recheckOpen = missed;
    if (missed) scheduleRecheck(ui.hidden() ? retryMs : Math.min(retryMs, RECHECK_SHOWN_MS), Math.min(retryMs * 2, RECHECK_MAX_MS));
  };
  function scheduleRecheck(delayMs: number, retryMs?: number): void {
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(() => void recheckBrowserTransactions(retryMs), delayMs);
  }

  const walletRequest = (id: number, origin: string, text: string, tab = 0) => {
    let request: { id?: unknown; method?: unknown; params?: unknown } = {};
    try {
      request = JSON.parse(text) as typeof request;
    } catch {
      // answered with an error below
    }
    let wallet = browserWallets.get(tab);
    if (!wallet) {
      wallet = newBrowserWallet();
      browserWallets.set(tab, wallet);
    }
    void wallet.handle(origin, String(request.method ?? ''), request.params).then((answer) => {
      platform.walletRespond(id, JSON.stringify({ ...answer, id: request.id }));
    });
  };

  /** The key from the vault; `vaultFailed` if it exists but cannot be read now (Keystore not ready, broken). */
  let vaultFailed = false;
  const loadKey = (): string | undefined => {
    try {
      const secret = platform.vault.load();
      vaultFailed = false;
      // the vault may hold the Solana key too (vault-secret.ts); the engine only gets the EVM key
      return secret ? unpackKeys(secret).evm || undefined : undefined;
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
    onResume: () => {
      ui.resumed();
      if (recheckOpen) scheduleRecheck(1000);
      poolFinder.refreshIfOlder(POOLS_ON_RESUME_MS);
    },
    onPause: () => ui.pausedByHost(),
    onFrozen: (from, to) => {
      // iOS stopped the page: the positions in the middle of an operation say so in their log
      const open = engine?.openOperations((rb) => frozenNote(from, to, `${runningLabel(rb)}, Schritt „${rb.stepName}“`)) ?? [];
      if (open.length) ui.update();
    },
    onBack: () => ui.back(),
    onLink: () => ui.openedLink(),
    walletRequest,
    onBrowserClosed: () => {
      if (!ui.browserView.background()) browserWallets.clear();
      ui.browserClosed();
    },
    onBrowserEvent: (kind, url, detail) => ui.browserEvent(kind, url, detail),
    onUpdate: () => ui.updateChanged(),
  };
  window.addEventListener('error', (event) => {
    log.push('warnung', undefined, `Fehler in der App: ${event.message}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    log.push('warnung', undefined, `Fehler in der App: ${errorText(event.reason)}`);
  });

  // not when an alarm starts the page in the background: the list is several megabytes
  if (platform.backgroundStatus()?.appVisible !== false) void poolFinder.refresh();

  const restored = platform.storage.get(RESTART_NOTE_KEY);
  if (restored) {
    platform.storage.remove(RESTART_NOTE_KEY);
    log.push('info', undefined, restored);
  }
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
  else if (restored) ui.toast(restored);
}

if (typeof __AERO_WEB__ === 'undefined' || !__AERO_WEB__) start();
