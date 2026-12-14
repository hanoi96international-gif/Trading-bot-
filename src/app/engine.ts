// Runs the rebalancer for every position of the app, one after the other. The positions can be on several chains;
// each chain has its own connection and its own nonce sequence of the one wallet.
// A cycle is one pass over all positions; the host (Android alarms or a timer) decides when the next one runs.
import { Contract, type JsonRpcApiProvider, Wallet, formatEther, getAddress, parseEther } from 'ethers';
import { POSITION_MANAGER_ABI } from '../abis.ts';
import { Chain, SendLock, describeError } from '../chain.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { type Config, ConfigError } from '../config.ts';
import { type Notifier, sendTelegram, timestamp } from '../notify.ts';
import { type PnlValue, sumProfitAndLoss } from '../pnl.ts';
import { type AprView, type BotStatus, Rebalancer } from '../rebalancer.ts';
import { StateStore } from '../state.ts';
import { type KeyValueStorage, type Platform, PostRpcProvider, fetchChainId, hostOf } from './platform.ts';
import { type ScanCache, scanOpenPositions } from './scan.ts';
import {
  type AppSettings,
  type ContractSettings,
  type SlotSettings,
  ValidationError,
  applyChainPatch,
  applyGlobalPatch,
  applySlotPatch,
  knownChainIds,
  newSlot,
  parseChainId,
  parsePositionId,
  resolveLegacyChain,
  rpcUrlOf,
  saveSettings,
  slotConfig,
  stateKey,
} from './settings.ts';

export type LogLevel = 'info' | 'warnung' | 'meldung';

export interface LogEntry {
  id: number;
  at: number;
  level: LogLevel;
  /** Slot id, or undefined for messages about the app itself. */
  slot?: string;
  text: string;
}

const LOG_KEY = 'protokoll';

/** The last messages for the app's log view, kept across restarts. */
export class LogBuffer {
  private entries: LogEntry[] = [];
  private nextId = 1;
  private dirty = false;

  constructor(
    private readonly storage?: KeyValueStorage,
    private readonly max = 400,
  ) {
    let text: string | undefined;
    try {
      text = storage?.get(LOG_KEY);
    } catch {
      // the log is not important enough to stop the app
    }
    if (text) {
      try {
        this.entries = (JSON.parse(text) as LogEntry[]).slice(-max);
        this.nextId = (this.entries[this.entries.length - 1]?.id ?? 0) + 1;
      } catch {
        this.entries = [];
      }
    }
  }

  push(level: LogLevel, slot: string | undefined, text: string): void {
    this.entries.push({ id: this.nextId++, at: Date.now(), level, slot, text });
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    this.dirty = true;
  }

  /** Id of the newest entry (0 if there is none yet). */
  lastId(): number {
    return this.nextId - 1;
  }

  since(id: number): LogEntry[] {
    return this.entries.filter((entry) => entry.id > id);
  }

  clear(): void {
    this.entries = [];
    this.dirty = true;
    this.flush();
  }

  /** Writes the log to the storage (after each cycle, not after each line). */
  flush(): void {
    if (!this.dirty || !this.storage) return;
    this.dirty = false;
    this.storage.set(LOG_KEY, JSON.stringify(this.entries));
  }
}

interface Slot {
  settings: SlotSettings;
  cfg: Config;
  bot?: Rebalancer;
  /** Problem that needs the user (wrong position, not the owner): the slot waits for "Fortsetzen". */
  error?: string;
  /** Last error of a check (network hiccups); reported once. */
  lastError?: string;
  busy: boolean;
}

export interface SlotStatus {
  id: string;
  chainId: string;
  chainName: string;
  label: string;
  settings: SlotSettings;
  busy: boolean;
  error?: string;
  lastError?: string;
  bot?: BotStatus;
}

/** One chain with positions of the app. */
export interface ChainStatus {
  id: string;
  name: string;
  gasSymbol: string;
  connected: boolean;
  error?: string;
  /** Gas balance of the wallet, whole tokens. */
  balance?: string;
  positions: number;
}

export interface EngineStatus {
  address: string;
  chains: ChainStatus[];
  /** Every chain with positions is reachable. */
  connected: boolean;
  /** Problem of the first chain that cannot be reached (with its name). */
  networkError?: string;
  lastCycleAt?: number;
  slots: SlotStatus[];
  /** Profit and loss of all positions together (only positions valued in dollars). */
  total?: { unit: string; pnl: PnlValue[]; value: number; positions: number; skipped: number };
}

export interface FoundPosition {
  chainId: string;
  chainName: string;
  id: string;
  pair: string;
  inRange: boolean;
  /** In a gauge (earns AERO) instead of in the wallet. */
  staked: boolean;
}

/** Positions the user removed from the app: the search at the start does not bring them back. */
const HIDDEN_KEY = 'ausgeblendet';
const scanKey = (chainId: string) => `positionssuche-${chainId}`;

/** Connection to one chain. Created on first use, connected when a check needs it. */
interface Connection {
  id: string;
  chainId: bigint;
  provider?: PostRpcProvider;
  /** Shared by the bots and the app's browser: one transaction at a time from fetching the nonce to sending. */
  readonly lock: SendLock;
  balance?: bigint;
  error?: string;
  lastError: string;
  lowBalanceWarned: boolean;
  reconnect: boolean;
}

export interface EngineOptions {
  platform: Platform;
  settings: AppSettings;
  contracts: ContractSettings;
  log: LogBuffer;
  /** Seconds between receipt polls (a local test chain mines at once). */
  receiptPollMs?: number;
  /** Called when something should be checked soon (a button in the app); the host starts a cycle. */
  onWake?: () => void;
}

export class Engine {
  private readonly connections = new Map<string, Connection>();
  private readonly slots = new Map<string, Slot>();
  /** Problem with the own RPC URL of version 1 whose chain is not known yet. */
  private legacyError?: string;
  private lastCycleAt?: number;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly signer: Wallet;

  constructor(
    privateKey: string,
    private readonly opts: EngineOptions,
  ) {
    this.signer = new Wallet(privateKey);
    for (const settings of opts.settings.slots) this.slots.set(settings.id, this.createSlot(settings));
  }

  get address(): string {
    return this.signer.address;
  }

  /** One pass over all positions. Returns the seconds until the next pass should start. */
  runCycle(): Promise<number> {
    return this.exclusive(() => this.cycle());
  }

  /** Reads all positions without acting on them (bot switched off, app open). */
  refreshAll(): Promise<void> {
    return this.exclusive(async () => {
      await this.resolveLegacy();
      for (const conn of this.chainsInUse()) {
        if (!(await this.prepare(conn, false))) continue;
        for (const slot of this.slotsOn(conn.id)) {
          if (slot.error || !this.slots.has(slot.settings.id) || conn.reconnect) continue;
          await this.check(slot, true);
        }
      }
      this.opts.log.flush();
    });
  }

  private async cycle(): Promise<number> {
    await this.resolveLegacy();
    for (const conn of this.chainsInUse()) {
      if (!(await this.prepare(conn, true))) continue;
      for (const slot of this.slotsOn(conn.id)) {
        if (conn.reconnect) break;
        if (!this.slots.has(slot.settings.id)) continue; // removed meanwhile
        await this.check(slot);
      }
    }
    this.lastCycleAt = Date.now();
    this.opts.log.flush();
    return this.nextDelay();
  }

  /** Connects if needed and reads the gas balance. False (and reported) if the chain cannot be reached. */
  private async prepare(conn: Connection, warnGas: boolean): Promise<boolean> {
    try {
      if (conn.reconnect || !conn.provider) await this.connect(conn);
      conn.balance = await conn.provider!.getBalance(this.address);
      conn.error = undefined;
      conn.lastError = '';
      if (warnGas) this.checkGasBalance(conn);
      return true;
    } catch (error) {
      const message = describeError(error);
      conn.error = message;
      if (message !== conn.lastError) this.appLog('warnung', `Keine Verbindung zu ${chainLabel(conn.chainId)}: ${message}`);
      conn.lastError = message;
      return false;
    }
  }

  /** Version 1 had one own RPC URL for everything: ask it which chain it serves, then its positions are on it. */
  private async resolveLegacy(): Promise<void> {
    const url = this.opts.settings.legacyRpcUrl;
    if (!url) return;
    let chainId: bigint;
    try {
      chainId = await fetchChainId(url, this.opts.platform.post);
    } catch (error) {
      const message = describeError(error);
      if (message !== this.legacyError) this.appLog('warnung', `Keine Verbindung zum Netzwerk: ${message}`);
      this.legacyError = message;
      return;
    }
    this.legacyError = undefined;
    resolveLegacyChain(this.opts.settings, chainId.toString());
    for (const slot of this.slots.values()) Object.assign(slot.cfg, slotConfig(this.opts.settings, slot.settings, this.opts.contracts));
    this.saveSettings();
    this.appLog('info', `Die eigene RPC-URL (${hostOf(url)}) gehört zu ${chainLabel(chainId)}. Sie gilt jetzt für diese Chain.`);
  }

  /** Cycles, reads and new positions run one after the other: two bots for one position must never exist. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Short text for the notification of the background service. */
  summary(): string {
    const slots = [...this.slots.values()].filter((slot) => slot.settings.mode !== 'aus');
    const offline = this.chainsInUse().filter((conn) => conn.error).map((conn) => chainLabel(conn.chainId));
    if (this.legacyError || (offline.length && offline.length === this.chainsInUse().length)) {
      return 'Keine Verbindung zum Netzwerk, neuer Versuch läuft';
    }
    if (!slots.length) return 'Keine aktive Position';
    const out = slots.filter((slot) => slot.bot?.status().position?.inRange === false).length;
    const busy = slots.filter((slot) => slot.bot?.rebalanceOpen).length;
    const parts = [`${slots.length} ${slots.length === 1 ? 'Position' : 'Positionen'}`];
    if (busy) parts.push(`${busy} in Arbeit`);
    else parts.push(out ? `${out} außerhalb der Range` : 'alle im Bereich');
    // what the positions earn right now (value-weighted; out of range counts as 0 %), refreshed every check
    let value = 0;
    let perDay = 0;
    for (const slot of slots) {
      const current = slot.bot?.status().position?.apr?.current;
      if (current?.perDayUsd === undefined || !current.valueUsd) continue;
      value += current.valueUsd;
      perDay += current.perDayUsd;
    }
    if (value > 0) {
      const apr = ((perDay * 365) / value) * 100;
      parts.push(`APR ${apr.toLocaleString('de-DE', { maximumFractionDigits: apr < 10 ? 1 : 0 })} %`);
    }
    if (offline.length) parts.push(`keine Verbindung zu ${offline.join(', ')}`);
    if (this.lastCycleAt) parts.push(`geprüft ${new Date(this.lastCycleAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`);
    return parts.join(' · ');
  }

  status(): EngineStatus {
    const slots = [...this.slots.values()].map((slot) => ({
      id: slot.settings.id,
      chainId: slot.settings.chainId,
      chainName: slot.settings.chainId ? chainLabel(slot.settings.chainId) : 'Netzwerk wird ermittelt',
      label: this.label(slot),
      settings: slot.settings,
      busy: slot.busy,
      error: slot.error,
      lastError: slot.lastError,
      bot: slot.bot?.status(),
    }));
    const chains = this.chainsInUse().map((conn) => ({
      id: conn.id,
      name: chainLabel(conn.chainId),
      gasSymbol: chainInfo(conn.chainId)?.gasSymbol ?? 'ETH',
      connected: conn.provider !== undefined && !conn.error,
      error: conn.error,
      balance: conn.balance === undefined ? undefined : formatEther(conn.balance),
      positions: this.slotsOn(conn.id).length,
    }));
    const failed = chains.find((chain) => chain.error);
    return {
      address: this.address,
      chains,
      connected: !this.legacyError && chains.every((chain) => chain.connected),
      networkError: this.legacyError ?? (failed ? `${failed.name}: ${failed.error}` : undefined),
      lastCycleAt: this.lastCycleAt,
      slots,
      total: total(slots),
    };
  }

  /** True if any position is in the middle of a rebalance or compound (tokens may be in the wallet). */
  rebalanceOpen(): boolean {
    return [...this.slots.values()].some((slot) => this.slotRebalanceOpen(slot));
  }

  stop(): void {
    for (const conn of this.connections.values()) {
      conn.provider?.destroy();
      conn.provider = undefined;
    }
    for (const slot of this.slots.values()) slot.bot = undefined;
    this.opts.log.flush();
  }

  // ---------------------------------------------------------------- for the app's browser

  /** The wallet on this provider (the browser has its own providers). */
  signerOn(provider: JsonRpcApiProvider): Wallet {
    return this.signer.connect(provider);
  }

  /** The lock every transaction of this wallet on this chain goes through (also those of the browser). */
  sendLock(chainId: string): SendLock {
    return this.connection(chainId).lock;
  }

  /** True if the app manages this position (or a successor of it) on this chain. */
  manages(chainId: string, positionId: string): boolean {
    return [...this.slots.values()].some((slot) => slot.settings.chainId === chainId && this.slotTokenIds(slot).includes(positionId));
  }

  // ---------------------------------------------------------------- actions from the app

  addPosition(chainInput: unknown, input: unknown): Promise<SlotStatus> {
    const chainId = parseChainId(this.opts.settings, chainInput);
    const positionId = parsePositionId(input);
    return this.exclusive(() => this.add(chainId, positionId));
  }

  private async add(chainId: string, positionId: string): Promise<SlotStatus> {
    if (this.manages(chainId, positionId)) {
      throw new ValidationError(`Position #${positionId} auf ${chainLabel(chainId)} wird schon verwaltet.`);
    }
    const conn = this.connection(chainId);
    if (!conn.provider || conn.reconnect) {
      await this.connect(conn).catch((error) => {
        throw new ValidationError(`Keine Verbindung zu ${chainLabel(chainId)} (${describeError(error)}). Prüfe die RPC-URL.`);
      });
    }
    const settings = newSlot(chainId, positionId);
    const storage = this.opts.platform.storage;
    storage.remove(stateKey(settings.id)); // left over from an earlier entry of the same position
    const slot = this.createSlot(settings);
    try {
      slot.bot = this.createBot(slot);
      await slot.bot.init();
    } catch (error) {
      storage.remove(stateKey(settings.id));
      if (error instanceof ConfigError) throw new ValidationError(error.message);
      throw new ValidationError(`Position konnte nicht geladen werden: ${describeError(error)}`);
    }
    this.slots.set(settings.id, slot);
    this.opts.settings.slots.push(settings);
    this.saveSettings();
    this.setHidden([`${chainId}:${positionId}`], false);
    this.opts.log.flush();
    this.wake();
    return this.status().slots.find((entry) => entry.id === settings.id)!;
  }

  updatePosition(id: string, patch: Record<string, unknown>): void {
    const slot = this.slot(id);
    applySlotPatch(slot.settings, patch);
    Object.assign(slot.cfg, slotConfig(this.opts.settings, slot.settings, this.opts.contracts));
    this.saveSettings();
    if ('mode' in patch) this.slotLog(slot, 'info', `Modus: ${MODE_NAMES[slot.settings.mode]}.`);
    if ('range' in patch) {
      const range = slot.settings.range;
      this.slotLog(
        slot,
        'info',
        range.art === 'start'
          ? 'Range beim Rebalance: wie beim Start.'
          : `Range beim Rebalance: −${formatNumber(range.unten)} % / +${formatNumber(range.oben)} % um den Preis.`,
      );
    }
    if ('compoundHours' in patch) {
      const hours = slot.settings.compoundHours;
      this.slotLog(slot, 'info', hours > 0 ? `Auto-Compound spätestens alle ${hours} h.` : 'Auto-Compound aus.');
    }
    slot.error = undefined;
    this.opts.log.flush();
    this.wake();
  }

  /** True if a rebalance or compound of this position is not finished (also when its bot is not loaded). */
  positionRebalanceOpen(id: string): boolean {
    return this.slotRebalanceOpen(this.slot(id));
  }

  /** `force`: also during an open rebalance (the user confirmed that its tokens stay in the wallet unmanaged). */
  removePosition(id: string, force = false): void {
    const slot = this.slot(id);
    if (slot.busy) throw new ValidationError('Der Bot prüft diese Position gerade. Versuch es in ein paar Sekunden noch mal.');
    if (!force && this.slotRebalanceOpen(slot)) {
      throw new ValidationError('Während eines Rebalance oder Compound kann die Position nicht entfernt werden. Lass ihn erst fertig laufen.');
    }
    this.setHidden(
      this.slotTokenIds(slot).map((tokenId) => `${slot.settings.chainId}:${tokenId}`),
      true,
    );
    this.slots.delete(id);
    this.opts.settings.slots = this.opts.settings.slots.filter((entry) => entry.id !== id);
    this.saveSettings();
    this.opts.platform.storage.remove(stateKey(id));
    this.appLog('info', `${this.label(slot)} wird nicht mehr verwaltet.`);
    this.opts.log.flush();
  }

  requestRebalance(id: string): string {
    const slot = this.activeSlot(id);
    try {
      slot.bot!.requestRebalance();
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.wake();
    return slot.settings.mode === 'automatisch'
      ? 'Rebalance angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).'
      : 'Vorschau angefordert. Sie erscheint gleich im Protokoll, es wird nichts gesendet.';
  }

  requestCompound(id: string): string {
    const slot = this.activeSlot(id);
    try {
      slot.bot!.requestCompound();
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.wake();
    return slot.settings.mode === 'automatisch'
      ? 'Compound angefordert. Der Bot beginnt sofort, falls die Position im Bereich ist.'
      : 'Vorschau angefordert. Sie erscheint gleich im Protokoll, es wird nichts gesendet.';
  }

  /** APR of the position and of ranges for the next rebalance, read again now (also for typed-in ranges). */
  async refreshApr(id: string, extra: { below: number; above: number }[] = []): Promise<AprView | undefined> {
    const slot = this.slot(id);
    if (!slot.bot && !slot.error && slot.settings.chainId) {
      await this.exclusive(async () => {
        const conn = this.connection(slot.settings.chainId);
        if (!conn.provider) await this.connect(conn);
        if (!slot.bot) await this.check(slot, true);
      });
    }
    if (!slot.bot) return undefined;
    for (const range of extra) {
      if (!(range.below > 0 && range.below < 100 && range.above > 0 && range.above <= 1000)) {
        throw new ValidationError('Range: unten zwischen 0 und 100 %, oben zwischen 0 und 1000 %.');
      }
    }
    return slot.bot.refreshApr(extra);
  }

  resume(id: string): void {
    const slot = this.slot(id);
    slot.error = undefined;
    slot.lastError = undefined;
    slot.bot?.resume();
    this.slotLog(slot, 'info', 'Fortgesetzt.');
    this.wake();
  }

  updateSettings(patch: Record<string, unknown>): void {
    applyGlobalPatch(this.opts.settings, patch);
    for (const slot of this.slots.values()) {
      Object.assign(slot.cfg, slotConfig(this.opts.settings, slot.settings, this.opts.contracts));
    }
    this.saveSettings();
  }

  /** Own RPC URL and gas limit of one chain (empty: the chain's default). */
  updateChainSettings(chainInput: unknown, patch: Record<string, unknown>): void {
    const chainId = parseChainId(this.opts.settings, chainInput);
    const oldUrl = rpcUrlOf(this.opts.settings, chainId);
    applyChainPatch(this.opts.settings, chainId, patch);
    for (const slot of this.slotsOn(chainId)) Object.assign(slot.cfg, slotConfig(this.opts.settings, slot.settings, this.opts.contracts));
    this.saveSettings();
    const url = rpcUrlOf(this.opts.settings, chainId);
    if (url !== oldUrl) {
      const conn = this.connections.get(chainId);
      if (conn) conn.reconnect = true;
      this.appLog('info', `${chainLabel(chainId)}: neue RPC-URL (${hostOf(url)}), ich verbinde neu.`);
      this.wake();
    }
  }

  async testTelegram(): Promise<boolean> {
    const { telegramToken, telegramChatId } = this.opts.settings;
    if (!telegramToken || !telegramChatId) throw new ValidationError('Trage zuerst Telegram-Token und Chat-ID ein.');
    return sendTelegram(
      telegramToken,
      telegramChatId,
      'Aero-Bot: Testnachricht aus der App ✅',
      (message) => this.appLog('warnung', message),
      this.opts.platform.post,
    );
  }

  /**
   * All open positions of the wallet (with liquidity) that the app does not manage yet, on all chains, however
   * old: in the wallet and staked in any gauge of Aero. `failed`: chains that could not be read completely.
   */
  async findPositions(): Promise<{ found: FoundPosition[]; failed: string[] }> {
    const found: FoundPosition[] = [];
    const failed: string[] = [];
    for (const chainId of knownChainIds(this.opts.settings)) {
      try {
        const { positions, unread } = await this.findOn(chainId);
        found.push(...positions);
        if (unread) failed.push(chainLabel(chainId));
      } catch {
        failed.push(chainLabel(chainId));
      }
    }
    return { found, failed };
  }

  private async findOn(chainId: string): Promise<{ positions: FoundPosition[]; unread: number }> {
    const conn = this.connection(chainId);
    // connecting replaces the provider of the bots: never in the middle of a cycle
    if (!conn.provider) {
      await this.exclusive(async () => {
        if (!conn.provider) await this.connect(conn);
      });
    }
    const storage = this.opts.platform.storage;
    let cache: ScanCache | undefined;
    try {
      cache = JSON.parse(storage.get(scanKey(chainId)) ?? 'null') ?? undefined;
    } catch {
      cache = undefined;
    }
    const result = await scanOpenPositions(conn.provider!, this.opts.contracts.positionManager, this.address, (id) => this.manages(chainId, id), cache);
    try {
      storage.set(scanKey(chainId), JSON.stringify(result.cache));
    } catch {
      // only a cache
    }
    return {
      positions: result.positions.map((position) => ({
        chainId,
        chainName: chainLabel(chainId),
        id: position.tokenId,
        pair: position.pair,
        inRange: position.inRange,
        staked: position.staked,
      })),
      unread: result.unread,
    };
  }

  /** True if the user removed this position from the app (the search at the start leaves it out). */
  isHidden(chainId: string, positionId: string): boolean {
    return this.hidden().includes(`${chainId}:${positionId}`);
  }

  private hidden(): string[] {
    try {
      const list = JSON.parse(this.opts.platform.storage.get(HIDDEN_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string') : [];
    } catch {
      return [];
    }
  }

  private setHidden(keys: string[], hide: boolean): void {
    const list = this.hidden().filter((entry) => !keys.includes(entry));
    if (hide) list.push(...keys);
    this.opts.platform.storage.set(HIDDEN_KEY, JSON.stringify(list.slice(-500)));
  }

  // ---------------------------------------------------------------- cycle

  private nextDelay(): number {
    const interval = this.opts.settings.intervalSeconds;
    // an open rebalance waits for a transaction or a calmer price: look again soon
    const open = [...this.slots.values()].some((slot) => slot.bot?.rebalanceOpen && !slot.error);
    return open ? Math.min(interval, 20) : interval;
  }

  private connection(chainId: string): Connection {
    let conn = this.connections.get(chainId);
    if (!conn) {
      conn = { id: chainId, chainId: BigInt(chainId), lock: new SendLock(), lastError: '', lowBalanceWarned: false, reconnect: false };
      this.connections.set(chainId, conn);
    }
    return conn;
  }

  /** Chains with positions of the app, in the order the positions were added. */
  private chainsInUse(): Connection[] {
    const ids: string[] = [];
    for (const slot of this.slots.values()) if (slot.settings.chainId && !ids.includes(slot.settings.chainId)) ids.push(slot.settings.chainId);
    return ids.map((id) => this.connection(id));
  }

  private slotsOn(chainId: string): Slot[] {
    return [...this.slots.values()].filter((slot) => slot.settings.chainId === chainId);
  }

  private async connect(conn: Connection): Promise<void> {
    conn.reconnect = false;
    conn.provider?.destroy();
    conn.provider = undefined;
    for (const slot of this.slotsOn(conn.id)) slot.bot = undefined;
    const url = rpcUrlOf(this.opts.settings, conn.id);
    const actual = await fetchChainId(url, this.opts.platform.post);
    if (actual !== conn.chainId) {
      throw new Error(`Die RPC-URL ${hostOf(url)} gehört zu ${chainLabel(actual)}, nicht zu ${chainLabel(conn.chainId)}. Prüfe sie in den Einstellungen.`);
    }
    conn.provider = new PostRpcProvider(url, this.opts.platform.post, conn.chainId);
    this.appLog('info', `Verbunden mit ${chainLabel(conn.chainId)} über ${hostOf(url)}.`);
  }

  private checkGasBalance(conn: Connection): void {
    if (conn.balance === undefined) return;
    const info = chainInfo(conn.chainId);
    const low = parseEther(info?.lowBalance ?? '0.0005');
    const active = this.slotsOn(conn.id).some((slot) => slot.settings.mode === 'automatisch');
    if (!active || conn.balance >= low) {
      conn.lowBalanceWarned = false;
      return;
    }
    if (conn.lowBalanceWarned) return;
    conn.lowBalanceWarned = true;
    const symbol = info?.gasSymbol ?? 'ETH';
    const name = chainLabel(conn.chainId);
    const message =
      `Wenig ${symbol} für Gas auf ${name} (${formatEther(conn.balance)} ${symbol}). ` +
      `Schick etwas ${symbol} auf ${name} an die Wallet, sonst kann der Bot dort bald nicht mehr rebalancen.`;
    this.appLog('meldung', message);
    this.opts.platform.notify(`Aero-Bot: wenig ${symbol} auf ${name}`, message);
  }

  /** One position: acts on it, or (readOnly, mode "aus") only reads it. */
  private async check(slot: Slot, readOnly = false): Promise<void> {
    if (slot.error || !slot.settings.chainId || !this.connection(slot.settings.chainId).provider) return;
    slot.busy = true;
    try {
      if (!slot.bot) {
        const bot = this.createBot(slot);
        await bot.init();
        slot.bot = bot;
      }
      if (readOnly || slot.settings.mode === 'aus') await slot.bot.refresh();
      else await slot.bot.tick();
      slot.lastError = undefined;
    } catch (error) {
      const message = describeError(error);
      if (error instanceof ConfigError) {
        slot.error = message;
        await this.notifier(slot).notify(`Position angehalten: ${message}`);
      } else {
        if (message !== slot.lastError) this.slotLog(slot, 'warnung', `Fehler beim Durchlauf: ${message}`);
        slot.lastError = message;
      }
    } finally {
      slot.busy = false;
    }
  }

  private wake(): void {
    this.opts.onWake?.();
  }

  // ---------------------------------------------------------------- helpers

  /** The bot state saved for a slot, also when its bot is not loaded (no network, error at start). */
  private storedState(id: string): { tokenId?: unknown; rebalance?: unknown } | undefined {
    const text = this.opts.platform.storage.get(stateKey(id));
    if (!text) return undefined;
    try {
      return JSON.parse(text) as { tokenId?: unknown; rebalance?: unknown };
    } catch {
      return undefined;
    }
  }

  private slotRebalanceOpen(slot: Slot): boolean {
    return slot.bot ? slot.bot.rebalanceOpen : Boolean(this.storedState(slot.settings.id)?.rebalance);
  }

  /** Position IDs a slot stands for: the one it was added with and the one it manages now. */
  private slotTokenIds(slot: Slot): string[] {
    const ids = [slot.settings.positionId];
    const current = slot.bot?.currentTokenId ?? this.storedState(slot.settings.id)?.tokenId;
    if (typeof current === 'string' && !ids.includes(current)) ids.push(current);
    return ids;
  }

  private createSlot(settings: SlotSettings): Slot {
    return { settings, cfg: slotConfig(this.opts.settings, settings, this.opts.contracts), busy: false };
  }

  private createBot(slot: Slot): Rebalancer {
    const conn = this.connection(slot.settings.chainId);
    const provider = conn.provider!;
    const out = this.notifier(slot);
    const chain = new Chain(provider, this.signer.connect(provider), conn.chainId, out.log, this.opts.receiptPollMs, conn.lock);
    const storage = this.opts.platform.storage;
    const key = stateKey(slot.settings.id);
    const store = new StateStore({ read: () => storage.get(key), write: (text) => storage.set(key, text) });
    return new Rebalancer(slot.cfg, chain, store, out, this.address, { ui: 'app' });
  }

  private notifier(slot: Slot): Notifier {
    return {
      log: (message) => this.slotLog(slot, 'info', message),
      warn: (message) => this.slotLog(slot, 'warnung', message),
      notify: async (message) => {
        this.slotLog(slot, 'meldung', message);
        this.opts.log.flush();
        const pair = slot.bot?.status().position;
        const what = `${pair ? `${pair.token0}/${pair.token1} ` : ''}${this.label(slot)}`;
        // the title says what happened, the position and the chain: "✅ Rebalanced · WETH/USDC #5 · Base"
        const title = `${notificationKind(message)} · ${what}${slot.settings.chainId ? ` · ${chainLabel(slot.settings.chainId)}` : ''}`;
        this.opts.platform.notify(title, message);
        const { telegramToken, telegramChatId } = this.opts.settings;
        if (telegramToken && telegramChatId) {
          await sendTelegram(
            telegramToken,
            telegramChatId,
            `${title}: ${message}`,
            (warning) => this.slotLog(slot, 'warnung', warning),
            this.opts.platform.post,
          );
        }
      },
    };
  }

  private label(slot: Slot): string {
    const current = slot.bot?.currentTokenId ?? slot.settings.positionId;
    return current === slot.settings.positionId ? `#${current}` : `#${current} (vorher #${slot.settings.positionId})`;
  }

  /** " (Base)" when positions are on more than one chain. */
  private chainSuffix(slot: Slot): string {
    return this.chainsInUse().length > 1 && slot.settings.chainId ? ` (${chainLabel(slot.settings.chainId)})` : '';
  }

  private slotLog(slot: Slot, level: LogLevel, text: string): void {
    this.opts.log.push(level, slot.settings.id, text);
    const line = `[${timestamp()}] [${this.label(slot)}${this.chainSuffix(slot)}] ${level === 'warnung' ? '⚠️  ' : ''}${text}`;
    if (level === 'warnung') console.warn(line);
    else console.log(line);
  }

  private appLog(level: LogLevel, text: string): void {
    this.opts.log.push(level, undefined, text);
    const line = `[${timestamp()}] ${level === 'warnung' ? '⚠️  ' : ''}${text}`;
    if (level === 'warnung') console.warn(line);
    else console.log(line);
  }

  private slot(id: string): Slot {
    const slot = this.slots.get(id);
    if (!slot) throw new ValidationError('Diese Position gibt es in der App nicht (mehr).');
    return slot;
  }

  private activeSlot(id: string): Slot {
    const slot = this.slot(id);
    if (slot.settings.mode === 'aus') throw new ValidationError('Die Position ist ausgeschaltet. Wähle erst einen Modus.');
    if (!slot.bot) throw new ValidationError('Die Position wird noch geladen. Versuch es gleich noch mal.');
    if (slot.error) throw new ValidationError(`Erst das Problem beheben: ${slot.error}`);
    return slot;
  }

  private saveSettings(): void {
    saveSettings(this.opts.platform.storage, this.opts.settings);
  }
}

/** Starts cycles one after the other: on a timer, or when the device wakes the app (Android alarm). */
export interface CycleHost {
  /** A cycle starts: keep the device awake until `end`. */
  begin(): void;
  /** A cycle ended: the next one should start in `seconds`. */
  end(seconds: number, summary: string): void;
}

export class CycleDriver {
  private running = false;
  private again = false;
  private stopped = false;
  private current?: Promise<void>;

  constructor(
    private readonly engine: Engine,
    private readonly host: CycleHost,
  ) {}

  /** Runs a cycle now, or right after the one that is running. */
  trigger(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.current = this.run();
  }

  get busy(): boolean {
    return this.running;
  }

  /** Stops after the running cycle. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.current;
  }

  private async run(): Promise<void> {
    this.running = true;
    this.host.begin();
    let next = 60;
    try {
      do {
        this.again = false;
        next = await this.engine.runCycle();
      } while (this.again && !this.stopped);
    } catch (error) {
      console.error(error);
    } finally {
      this.running = false;
      this.host.end(next, this.engine.summary());
    }
  }
}

/** Host for a browser page without the Android side: plain timers. */
export class TimerHost implements CycleHost {
  private timer?: ReturnType<typeof setTimeout>;
  driver?: CycleDriver;

  begin(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  end(seconds: number): void {
    this.timer = setTimeout(() => this.driver?.trigger(), seconds * 1000);
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

function total(slots: SlotStatus[]): EngineStatus['total'] {
  const lists: PnlValue[][] = [];
  let value = 0;
  let skipped = 0;
  for (const slot of slots) {
    const position = slot.bot?.position;
    if (!position?.pnl?.length || position.unit !== 'USD' || position.totalValue === undefined) {
      if (slot.bot?.position) skipped++;
      continue;
    }
    lists.push(position.pnl);
    value += position.totalValue;
  }
  if (!lists.length) return undefined;
  return { unit: 'USD', pnl: sumProfitAndLoss(lists), value, positions: lists.length, skipped };
}

const MODE_NAMES = { aus: 'Aus', beobachten: 'Nur beobachten', automatisch: 'Automatisch' } as const;

function formatNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

/** First words of a notification: what happened (the bot's messages start with these signs). */
export function notificationKind(message: string): string {
  if (message.startsWith('✅ Rebalance')) return '✅ Rebalanced';
  if (message.startsWith('✅ Compound')) return '✅ Compound fertig';
  if (message.startsWith('🔄')) return '🔄 Rebalance startet';
  if (message.startsWith('🔁')) return '🔁 Compound startet';
  if (message.startsWith('❌')) return '❌ Angehalten';
  if (message.startsWith('⚠️') && message.includes('aus dem Bereich')) return '⚠️ Außerhalb der Range';
  if (message.startsWith('⚠️')) return '⚠️ Achtung';
  return 'Aero-Bot';
}
