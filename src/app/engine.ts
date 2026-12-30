// Runs the rebalancer for every position of the app, one after the other. The positions can be on several chains;
// each chain has its own connection and its own nonce sequence of the one wallet.
// A cycle is one pass over all positions; the host (Android alarms or a timer) decides when the next one runs.
import { savedEntries } from '../saved.ts';
import { Contract, type JsonRpcApiProvider, Wallet, ZeroAddress, formatEther, getAddress, parseEther } from 'ethers';
import { ERC20_ABI, V4_POSITION_MANAGER_ABI } from '../abis.ts';
import { dexAdapter, factoryOf } from '../dex-adapter.ts';
import { BOT_DEX_IDS, type DexId, dexInfo, isDexId } from '../dexes.ts';
import { type BigBlockSwitch, Chain, SendLock, describeError, gasAmountText } from '../chain.ts';
import { CHAINS, chainInfo, chainLabel } from '../chains.ts';
import { readable } from '../readable.ts';
import { type Config, ConfigError } from '../config.ts';
import { isInRange } from '../math.ts';
import { type CoreRequest, HyperBigBlocks } from '../hypercore-blocks.ts';
import { MULTICALL3 } from '../multicall.ts';
import { farmedPositions } from '../masterchef.ts';
import { type PoolListMemory, stakedPositions } from '../staked-positions.ts';
import { hybraStakedPositions } from '../hybra.ts';
import { type Notifier, sendTelegram, timestamp } from '../notify.ts';
import { type Opening, type PositionResult, type ResultSources, type ResultTotal, closeRecord, finalResult, positionResult, resultTotal, settleGas, successorScore, withRebalances } from '../pnl.ts';
import { type AprView, type BotStatus, NotInWalletError, PositionGoneError, Rebalancer, historyView, watchDelay } from '../rebalancer.ts';
import { type HistoryEntry, type KnownPair, type PaidToken, type Payout, StateStore, type Stats, knownPair } from '../state.ts';
import { type OwnedPositions, UniswapV4, findOwnedPositions, hookProblem, isNativeCurrency } from '../uniswap-v4.ts';
import { type OwnerScan, parseOwnerScan, scanOwnedIds } from '../owner-scan.ts';
import {
  FABLES_INDEXER_URL,
  FablesLedger,
  type FablesLogScan,
  positionLabel,
  type FetchJson,
  parseIndexerRanges,
  parseLogScan,
  scanFablesRanges,
  FABLES_MIRROR_APR_URL,
  fablesAprUrl,
  fablesEpoch,
  parseStakedApr,
} from '../fables.ts';
import type { ApiGet } from '../nest.ts';
import type { HttpResponse } from '../http.ts';
import type { ApiRequest } from './device.ts';
import { KyberClient, type SwapAggregator } from './aggregator.ts';
import { PairVolatility } from './pair-volatility.ts';
import { VeloraClient } from './velora.ts';
import { type KeyValueStorage, type Platform, PostRpcProvider, fetchChainId, hostOf } from './platform.ts';
import {
  type AppSettings,
  type ContractSettings,
  type SlotSettings,
  UnmanageableError,
  ValidationError,
  applyChainPatch,
  applyGlobalPatch,
  applySlotPatch,
  dexChainIds,
  dexContractsOn,
  newSlot,
  parseChainId,
  parsePositionId,
  resolveLegacyChain,
  privateRouteFor,
  publicRpcsOnly,
  rpcFallbacksOf,
  rpcUrlOf,
  saveSettings,
  slotConfig,
  slotDex,
  stateKey,
} from './settings.ts';

export type LogLevel = 'info' | 'warnung' | 'meldung';

export interface LogEntry {
  id: number;
  at: number;
  level: LogLevel;
  /** Slot id, or undefined for messages about the app itself. */
  slot?: string;
  /** Name of the position when the entry was written (shown once the position is no longer in the app). */
  label?: string;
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
        this.entries = savedEntries<LogEntry>(JSON.parse(text), { id: 'number', at: 'number', level: 'string', text: 'string' }).slice(-max);
        this.nextId = (this.entries[this.entries.length - 1]?.id ?? 0) + 1;
      } catch {
        this.entries = [];
      }
    }
  }

  push(level: LogLevel, slot: string | undefined, text: string, label?: string): void {
    this.entries.push({ id: this.nextId++, at: Date.now(), level, slot, label, text: readable(text) });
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
  /** The position seems to be gone from the wallet; the slot is removed once that is confirmed. */
  ending?: Ending;
  busy: boolean;
  /** Record saved before this start, for the result until the bot is loaded (read once). */
  saved?: { stats?: Stats; history?: HistoryEntry[]; pair?: KnownPair; tokenId?: string };
}

/** A position that is no longer the wallet's to manage: burned, emptied or sent away (seen in `checks` checks). */
interface Ending {
  since: number;
  checks: number;
  reason: string;
}

/**
 * A position that seems gone is removed only after this many checks in a row over at least this long: right after a
 * rebalance a node that lags behind may not know the new position yet, and a hiccup must never remove a position.
 */
const ENDING_CHECKS = 3;
const ENDING_CONFIRM_SECONDS = 180;

export interface SlotStatus {
  id: string;
  chainId: string;
  chainName: string;
  label: string;
  settings: SlotSettings;
  busy: boolean;
  error?: string;
  lastError?: string;
  /** The position seems to be gone (why, since when); the app removes it on its own once confirmed (not before `removeAfter`). */
  ending?: { reason: string; since: number; removeAfter: number };
  bot?: BotStatus;
  /** Its tokens as last read, also in an earlier run of the app. */
  pair?: KnownPair;
  /** What was done with it, newest first, also right after a start of the app. */
  history: BotStatus['history'];
  /**
   * Profit or loss since the record began, across all rebalances. Always there once a value was recorded: right after
   * a start of the app, while the chain does not answer and during a rebalance with the last value known (`asOf`).
   */
  result?: PositionResult;
}

/** Closed, emptied or sent away outside the app: nothing in it is the wallet's any more (in a rebalance it is only on its way). */
export function isGone({ bot, ending }: Pick<SlotStatus, 'bot' | 'ending'>): boolean {
  const view = bot?.position;
  return !bot?.rebalance && (ending !== undefined || Boolean(view && (view.empty || !view.inWallet)));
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
  /** Last time all positions were read (cycle of the bot, or reading only). */
  lastReadAt?: number;
  slots: SlotStatus[];
  /** Positions that left the app (closed, sent away or removed by hand), newest first. */
  ended: EndedStatus[];
  /**
   * Profit and loss of all positions together, also of the ones that ended (only positions valued in dollars).
   * `positions`: managed now, `ended`: ended positions in it, `older`: positions in it with their last value known
   * (not read yet since the start of the app, or in the middle of a rebalance).
   */
  total?: ResultTotal;
}

/** A position that left the app, kept for profit and loss and the history ("beendet" in the storage). */
export interface EndedPosition {
  id: string;
  chainId: string;
  label: string;
  /** DEX, pool and number at the end (since 1.63.0): a position that takes its place goes on with its record. */
  dex?: DexId;
  pool?: string;
  tokenId?: string;
  /** "USDC/ORCLc", if the bot had read the position. */
  pair?: string;
  addedAt: number;
  endedAt: number;
  reason: string;
  /** Value samples up to the last value read with liquidity in the position. */
  stats?: Stats;
  history: BotStatus['history'];
  /** Closed by the bot (exit): the tokens it brought to the wallet (raw), for the pool switcher. */
  paid?: PaidToken[];
}

export interface EndedStatus extends Omit<EndedPosition, 'stats'> {
  chainName: string;
  unit?: string;
  /** From the first to the last value read (plus payouts, minus gas). */
  result?: ReturnType<typeof finalResult>;
}

const ENDED_KEY = 'beendet';
/** Ended positions kept (the oldest go first). */
const MAX_ENDED = 100;
/** Positions removed from the app by hand (per wallet): the search for the wallet's positions leaves them out. */
const REMOVED_KEY = 'entfernt';
/** Storage key prefix: the app moved the wallet to a chain's big blocks and moves it back. */
const BIG_BLOCKS_KEY = 'grosseBloecke';
/** Where the search for the wallet's Fables ranges in the logs ended, and what it found (per wallet). */
const FABLES_SCAN_KEY = 'fablesSuche';
const V4_SCAN_KEY = 'v4Suche';
const MAX_REMOVED = 300;

interface RemovedPosition {
  chainId: string;
  dex: DexId;
  /** The position's numbers while the app had it (a rebalance gives it a new one). */
  ids: string[];
  at: number;
}

export interface FoundPosition {
  dex: DexId;
  chainId: string;
  chainName: string;
  id: string;
  pair: string;
  inRange: boolean;
  /** In a gauge of Aero or up. (the gauge holds the NFT). */
  staked?: boolean;
}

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
  /** Something the user should see happened (a message of a bot): the app shows the new state. */
  onChange?: () => void;
  /** An exit, decrease or claim paid out tokens the user wants in another token (zap out): the app swaps them. */
  onPayout?: (payout: PositionPayout) => void;
  /** Asked right before an automatic rebalance of a position: its protection is about to close it. */
  guarded?: (slotId: string) => boolean;
  /** A transaction of the wallet was mined (the ledger reads what it moved); `name`: what it was, once that is known. */
  onTransaction?: (chainId: string, hash: string, name?: { kind: string; title?: string }) => void;
  /** HTTP to HyperCore (platform.request): lets the app move the wallet to HyperEVM's big blocks when needed. */
  coreRequest?: CoreRequest;
  /**
   * HTTP to the APIs of the DEXes (platform.request): Fables' proofs of the FABLES rewards and its indexer, which lists
   * the ranges of a wallet.
   */
  apiRequest?: (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;
  /**
   * False: the app cannot reach fables.fi and its proofs on S3 (they allow no other site; the web app): FABLES come from
   * the copy of the proofs on GitHub, and the search does not ask fables.fi's indexer. Alandale's server (no CORS
   * either) is not asked then: its LUTE stay claimable on app.alandale.xyz.
   */
  fablesDirect?: boolean;
}

/** What a position paid out for the swap into another token, with where it comes from. */
export interface PositionPayout extends Payout {
  chainId: string;
  /** "WETH/USDC #123", for the messages. */
  position: string;
}

export class Engine {
  private readonly connections = new Map<string, Connection>();
  private readonly slots = new Map<string, Slot>();
  /** Pools of the gauge factories, for the search of staked positions (a factory only adds pools). */
  private readonly poolLists: PoolListMemory = new Map();
  /** Problem with the own RPC URL of version 1 whose chain is not known yet. */
  private legacyError?: string;
  private lastCycleAt?: number;
  private lastReadAt?: number;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly signer: Wallet;
  private ended: EndedPosition[];
  private removed: RemovedPosition[];
  /** Per chain with big blocks (HyperEVM): moves the wallet there for a transaction that needs them. */
  private readonly bigBlockSwitches = new Map<string, HyperBigBlocks>();

  constructor(
    privateKey: string,
    private readonly opts: EngineOptions,
  ) {
    this.signer = new Wallet(privateKey);
    for (const settings of opts.settings.slots) this.slots.set(settings.id, this.createSlot(settings));
    this.ended = loadEnded(opts.platform.storage);
    this.removed = loadRemoved(opts.platform.storage, this.removedKey());
  }

  get address(): string {
    return this.signer.address;
  }

  private get endingConfirmMs(): number {
    return (this.opts.contracts.endingConfirmSeconds ?? ENDING_CONFIRM_SECONDS) * 1000;
  }

  /** Last time all positions were read (by a cycle or by reading only). */
  get lastRead(): number | undefined {
    return this.lastReadAt;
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
      this.continueRecords();
      this.lastReadAt = Date.now();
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
    // back to HyperEVM's small blocks where the app moved the wallet for a transaction that is mined by now
    for (const [chainId, blocks] of this.bigBlockSwitches) {
      if (blocks.movedByApp) await blocks.release(this.connections.get(chainId)?.provider);
    }
    this.continueRecords();
    this.lastCycleAt = Date.now();
    this.lastReadAt = this.lastCycleAt;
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
      ending: slot.ending && {
        reason: slot.ending.reason,
        since: slot.ending.since,
        removeAfter: slot.ending.since + this.endingConfirmMs,
      },
      ...this.botAndResult(slot),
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
      lastReadAt: this.lastReadAt,
      slots,
      ended: this.ended.map(({ stats, ...entry }) => ({
        ...entry,
        chainName: chainLabel(entry.chainId || '0'),
        unit: stats?.unit,
        result: stats && finalResult(stats),
      })),
      total: resultTotal(this.resultSources(slots), Date.now()),
    };
  }

  /** The bot's status, and the result also before the bot is loaded (from the record saved before this start). */
  private botAndResult(slot: Slot): Pick<SlotStatus, 'bot' | 'result' | 'pair' | 'history'> {
    const bot = slot.bot?.status();
    if (bot) return { bot, result: bot.result, pair: bot.known, history: bot.history };
    const { stats, history = [], pair } = this.savedOf(slot);
    return { result: withRebalances(positionResult(stats, Date.now()), history), pair, history: historyView(history) };
  }

  private savedOf(slot: Slot): NonNullable<Slot['saved']> {
    if (!slot.saved) {
      let state: { stats?: Stats; history?: unknown; pair?: unknown; tokenId?: unknown } | undefined;
      try {
        state = this.storedState(slot.settings.id) as typeof state;
      } catch {
        // the storage does not answer: without a result until the bot is loaded
      }
      slot.saved = {
        stats: Array.isArray(state?.stats?.samples) && state.stats.samples.length ? state.stats : undefined,
        history: savedEntries<HistoryEntry>(state?.history, { at: 'number' }),
        pair: knownPair(state?.pair),
        tokenId: typeof state?.tokenId === 'string' && /^\d+$/.test(state.tokenId) ? state.tokenId : undefined,
      };
    }
    return slot.saved;
  }

  /** What the total of all positions is made of, for a total with others (the positions on Solana). */
  resultSources(slots: SlotStatus[] = this.status().slots): ResultSources {
    const sources: ResultSources = { list: [], value: 0, positions: 0, ended: 0, skipped: 0, older: 0 };
    for (const status of slots) {
      const slot = this.slots.get(status.id);
      const stats = status.bot?.stats ?? (slot && !slot.bot ? this.savedOf(slot).stats : undefined);
      const { result } = status;
      if (!stats || !result || result.unit !== 'USD') {
        if (status.bot?.position) sources.skipped++;
        continue;
      }
      sources.list.push({ stats, current: result.value, coin: chainInfo(status.chainId)?.gasSymbol ?? 'ETH' });
      if (isGone(status)) continue; // only its result still counts
      sources.value += result.value;
      sources.positions++;
      if (result.asOf !== undefined) sources.older++;
    }
    for (const entry of this.ended) {
      if (entry.stats?.unit !== 'USD' || !entry.stats.samples.length) continue;
      sources.list.push({ stats: entry.stats, coin: chainInfo(entry.chainId)?.gasSymbol ?? 'ETH' });
      sources.ended++;
    }
    return sources;
  }

  /**
   * A rebalance or compound is open on the chain: between its steps the withdrawn tokens lie in the wallet, so the
   * app's other bots wait until it is done.
   */
  chainBusy(chainId: string): boolean {
    return this.slotsOn(chainId).some((slot) => this.slotRebalanceOpen(slot));
  }

  /**
   * True if every open operation on the chain waits for its gas coin (too little in the wallet, no top-up from the
   * budget possible): a gas bot may buy it then, though the chain is busy (its budget is reserved, see walletTokens).
   */
  chainWaitsForGas(chainId: string): boolean {
    const open = this.slotsOn(chainId).filter((slot) => this.slotRebalanceOpen(slot));
    return open.length > 0 && open.every((slot) => slot.bot?.waitsForGas() === true);
  }

  /** Tokens of the positions on a chain (lower-case address) and what the position bots keep of each in the wallet. */
  positionTokensOn(chainId: string): Map<string, bigint> {
    const out = new Map<string, bigint>();
    for (const slot of this.slotsOn(chainId)) {
      for (const { token, reserved } of slot.bot?.walletTokens() ?? []) {
        const key = token.toLowerCase();
        out.set(key, (out.get(key) ?? 0n) + reserved);
      }
    }
    return out;
  }

  /** True if any position is in the middle of a rebalance or compound (tokens may be in the wallet). */
  rebalanceOpen(): boolean {
    return [...this.slots.values()].some((slot) => this.slotRebalanceOpen(slot));
  }

  /**
   * The operations that run now, one per position: what they are (for the reminder of the web app) and a note in the
   * position's log, if `note` gives one (the web app after iOS stopped it).
   */
  openOperations(note?: (rebalance: NonNullable<BotStatus['rebalance']>) => string): { label: string; pair?: string; rebalance: NonNullable<BotStatus['rebalance']> }[] {
    const out: { label: string; pair?: string; rebalance: NonNullable<BotStatus['rebalance']> }[] = [];
    for (const slot of this.slots.values()) {
      if (!slot.bot?.rebalanceOpen) continue;
      const status = slot.bot.status();
      if (!status.rebalance) continue;
      out.push({ label: this.label(slot), pair: status.pair, rebalance: status.rebalance });
      if (note) this.slotLog(slot, 'warnung', note(status.rebalance));
    }
    if (note && out.length) this.opts.log.flush();
    return out;
  }

  stop(): void {
    for (const conn of this.connections.values()) {
      conn.provider?.destroy();
      conn.provider = undefined;
    }
    for (const slot of this.slots.values()) slot.bot = slot.saved = undefined;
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

  /** True if the app manages this position (or a successor of it) of this DEX on this chain. */
  manages(chainId: string, positionId: string, dex: DexId = 'aero'): boolean {
    return [...this.slots.values()].some(
      (slot) => slotDex(slot.settings) === dex && slot.settings.chainId === chainId && this.slotTokenIds(slot).includes(positionId),
    );
  }

  /** True if the user took this position out of the app by hand: the search does not bring it back. */
  removedByHand(chainId: string, positionId: string, dex: DexId = 'aero'): boolean {
    return this.removed.some((entry) => entry.dex === dex && entry.chainId === chainId && entry.ids.includes(positionId));
  }

  /** The wallet goes: its list of positions removed by hand goes with it. */
  forgetRemoved(): void {
    this.removed = [];
    this.opts.platform.storage.remove(this.removedKey());
    for (const chainId of this.bigBlockSwitches.keys()) this.opts.platform.storage.remove(this.bigBlocksKey(chainId));
    this.opts.platform.storage.remove(this.fablesScanKey());
    for (const { id } of CHAINS) this.opts.platform.storage.remove(this.v4ScanKey(id));
  }

  /** Where the search of the wallet's Uniswap V4 positions keeps what it read (src/owner-scan.ts). */
  private v4ScanKey(chainId: string): string {
    return `${V4_SCAN_KEY}:${chainId}:${this.address.toLowerCase()}`;
  }

  private fablesScanKey(): string {
    return `${FABLES_SCAN_KEY}:${this.address.toLowerCase()}`;
  }

  private bigBlocksKey(chainId: string): string {
    return `${BIG_BLOCKS_KEY}:${chainId}:${this.address.toLowerCase()}`;
  }

  /**
   * What moves the wallet to the chain's big blocks for a transaction too large for a small one (HyperEVM); undefined
   * on chains without big blocks and in an app that cannot reach HyperCore. Shared by the bots and the browser.
   */
  bigBlockSwitch(chainId: string): BigBlockSwitch | undefined {
    const request = this.opts.coreRequest;
    if (!request || chainInfo(chainId)?.bigBlockGasLimit === undefined) return undefined;
    let blocks = this.bigBlockSwitches.get(chainId);
    if (!blocks) {
      const storage = this.opts.platform.storage;
      const key = this.bigBlocksKey(chainId);
      blocks = new HyperBigBlocks({
        chainId,
        address: this.address,
        signer: this.signer,
        lock: this.connection(chainId).lock,
        request,
        log: (level, message) => {
          this.appLog(level === 'warn' ? 'warnung' : level === 'notify' ? 'meldung' : 'info', message);
          if (level === 'notify') this.opts.platform.notify(`HyperCore · ${chainLabel(chainId)}`, message);
        },
        memory: { get: () => storage.get(key) === '1', set: (on) => (on ? storage.set(key, '1') : storage.remove(key)) },
      });
      this.bigBlockSwitches.set(chainId, blocks);
    }
    return blocks;
  }

  /** The user switched HyperEVM's blocks by hand: the app does not switch them back. */
  bigBlocksSetByHand(chainId: string): void {
    this.opts.platform.storage.remove(this.bigBlocksKey(chainId));
  }

  private removedKey(): string {
    return `${REMOVED_KEY}:${this.address.toLowerCase()}`;
  }

  // ---------------------------------------------------------------- actions from the app

  /** `opening`: the app just opened it, and this is what that took out of the wallet. */
  addPosition(chainInput: unknown, input: unknown, dexInput: unknown = 'aero', opening?: Opening): Promise<SlotStatus> {
    const chainId = parseChainId(this.opts.settings, chainInput);
    const positionId = parsePositionId(input);
    if (!isDexId(dexInput)) throw new ValidationError('Unbekannte DEX.');
    const dex = dexInput;
    if (!dexChainIds(this.opts.settings, dex, this.opts.contracts).includes(chainId)) {
      throw new ValidationError(`${dexInfo(dex).name} unterstützt die App auf ${chainLabel(chainId)} nicht.`);
    }
    return this.exclusive(() => this.add(chainId, positionId, dex, opening));
  }

  private async add(chainId: string, positionId: string, dex: DexId, opening?: Opening): Promise<SlotStatus> {
    if (this.manages(chainId, positionId, dex)) {
      throw new ValidationError(`Position #${positionLabel(positionId)} auf ${chainLabel(chainId)} wird schon verwaltet.`);
    }
    const conn = this.connection(chainId);
    if (!conn.provider || conn.reconnect) {
      await this.connect(conn).catch((error) => {
        throw new ValidationError(`Keine Verbindung zu ${chainLabel(chainId)} (${describeError(error)}). Prüfe die RPC-URL.`);
      });
    }
    const settings = newSlot(chainId, positionId, dex);
    const storage = this.opts.platform.storage;
    storage.remove(stateKey(settings.id)); // left over from an earlier entry of the same position
    const slot = this.createSlot(settings);
    try {
      slot.bot = this.createBot(slot);
      await slot.bot.init();
      if (opening) slot.bot.opened(opening);
    } catch (error) {
      storage.remove(stateKey(settings.id));
      if (error instanceof ConfigError) throw new UnmanageableError(error.message);
      throw new ValidationError(`Position konnte nicht geladen werden: ${describeError(error)}`);
    }
    this.slots.set(settings.id, slot);
    this.opts.settings.slots.push(settings);
    this.saveSettings();
    if (this.removedByHand(chainId, positionId, dex)) {
      // added again: the search may find it from now on
      this.removed = this.removed.filter((entry) => !(entry.dex === dex && entry.chainId === chainId && entry.ids.includes(positionId)));
      this.opts.platform.storage.set(this.removedKey(), JSON.stringify(this.removed));
    }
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
          : range.art === 'auto'
            ? 'Range beim Rebalance: automatisch (die Breite mit der besten Netto-APR nach den Kosten der Rebalances).'
            : `Range beim Rebalance: −${formatNumber(range.unten)} % / +${formatNumber(range.oben)} % um den Preis.`,
      );
    }
    if ('compoundHours' in patch) {
      const hours = slot.settings.compoundHours;
      this.slotLog(
        slot,
        'info',
        slot.settings.compoundAuto
          ? 'Auto-Compound automatisch: sobald die Erträge den besten Punkt für das Gas erreichen (frühestens alle 4 h).'
          : hours > 0
            ? `Auto-Compound spätestens alle ${hours} h.`
            : 'Auto-Compound aus.',
      );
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
    // the search for the wallet's positions (at every start) must not bring it back
    this.removed.unshift({ chainId: slot.settings.chainId, dex: slotDex(slot.settings), ids: this.slotTokenIds(slot), at: Date.now() });
    this.removed = this.removed.slice(0, MAX_REMOVED);
    this.opts.platform.storage.set(this.removedKey(), JSON.stringify(this.removed));
    this.forget(slot, 'von Hand aus der App entfernt');
    this.appLog('info', `${this.label(slot)} wird nicht mehr verwaltet.`);
    this.opts.log.flush();
  }

  /**
   * Takes the position out of the app (settings and saved state); on the chain nothing changes. Its value history
   * and rebalances move to the ended positions: their profit or loss stays in the total.
   */
  private forget(slot: Slot, reason: string): void {
    const id = slot.settings.id;
    this.archive(slot, reason);
    this.slots.delete(id);
    this.opts.settings.slots = this.opts.settings.slots.filter((entry) => entry.id !== id);
    this.saveSettings();
    this.opts.platform.storage.remove(stateKey(id));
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

  /**
   * Stake switch on the position card: staked earns the gauge's reward token (AERO), unstaked the trading fees.
   * A fixed choice in the settings ("staken" or "nicht staken") follows it, so the next rebalance keeps it.
   */
  requestStake(id: string, stake: boolean): string {
    const slot = this.activeSlot(id);
    const view = slot.bot!.status().position;
    if (view && !view.hasGauge) {
      throw new ValidationError(
        view.farming
          ? 'Der Pool hat gerade keine Farm, die Position kann nicht gestakt werden.'
          : 'Für diesen Pool gibt es kein Gauge, die Position kann nicht gestakt werden.',
      );
    }
    try {
      slot.bot!.requestStake(stake);
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    const live = slot.settings.mode === 'automatisch';
    if (live && slot.settings.stake !== 'auto' && slot.settings.stake !== (stake ? 'ja' : 'nein')) {
      applySlotPatch(slot.settings, { stake: stake ? 'ja' : 'nein' });
      Object.assign(slot.cfg, slotConfig(this.opts.settings, slot.settings, this.opts.contracts));
      this.saveSettings();
      this.slotLog(
        slot,
        'info',
        view?.farming
          ? `Erträge beim Rebalance: ${stake ? 'in die Farm (Rewards)' : 'nicht farmen'}.`
          : `Erträge beim Rebalance: ${stake ? 'staken (Rewards)' : 'nicht staken (Gebühren)'}.`,
      );
    }
    this.wake();
    if (!live) return 'Vorschau angefordert. Sie erscheint gleich im Protokoll, es wird nichts gesendet.';
    if (view?.farming) {
      return `${stake ? 'Farmen' : 'Verlassen der Farm'} angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).`;
    }
    return stake
      ? 'Staken angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).'
      : 'Entstaken angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).';
  }

  /**
   * Closes a position: out of the gauge or farm, all liquidity, fees and rewards out, and with `to` (a token of
   * the pool, a stablecoin usually) the other token swapped into it. Runs in every mode, right at the next check.
   * `reason` names who asked (a protection bot) in the messages.
   */
  requestExit(id: string, to?: string, reason?: string, zapTo?: string): string {
    const slot = this.userSlot(id);
    try {
      slot.bot!.requestExit(to, reason, zapTo);
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.slotLog(slot, 'info', `Auflösen angefordert${reason ? ` (${reason})` : ''}.`);
    this.wake();
    return 'Auflösen angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).';
  }

  /**
   * Pays tokens of the wallet into the position (raw units of its two tokens): swapped to the ratio of the range, with
   * open fees and the leftovers. Runs in every mode, right at the next check. `now`: also inside the minimum stake
   * time of an Aero gauge (the rewards since the stake are forfeited); without it the increase waits for its end.
   */
  requestIncrease(id: string, amount0: bigint, amount1: bigint, now = false): string {
    const slot = this.userSlot(id);
    try {
      slot.bot!.requestIncrease(amount0, amount1, { now });
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.slotLog(slot, 'info', 'Erhöhen angefordert.');
    this.wake();
    return 'Erhöhen angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).';
  }

  /**
   * Takes `share` percent of the liquidity out (1 to 99), with all open fees. `to`: a token of the pool the other one
   * is swapped into; `zapTo`: another token (or "native") the app swaps the payout into afterwards.
   */
  requestDecrease(id: string, share: number, options: { to?: string; zapTo?: string; now?: boolean } = {}): string {
    const slot = this.userSlot(id);
    try {
      slot.bot!.requestDecrease(share, options);
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.slotLog(slot, 'info', `Verringern um ${share} % angefordert.`);
    this.wake();
    return 'Verringern angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).';
  }

  /** Pays the open fees and rewards to the wallet (nothing is reinvested); `zapTo` as for requestDecrease. */
  requestClaim(id: string, zapTo?: string): string {
    const slot = this.userSlot(id);
    try {
      slot.bot!.requestClaim({ zapTo });
    } catch (error) {
      throw new ValidationError((error as Error).message);
    }
    this.slotLog(slot, 'info', 'Abholen der Erträge angefordert.');
    this.wake();
    return 'Abholen angefordert. Der Bot beginnt sofort (Fortschritt im Protokoll).';
  }

  /** Drops an increase, decrease or claim that waits (for the end of the minimum stake time, say). */
  cancelRequest(id: string): string {
    const slot = this.slot(id);
    if (!slot.bot?.cancelRequest()) throw new ValidationError('Es wartet kein Auftrag für diese Position.');
    this.slotLog(slot, 'info', 'Wartender Auftrag abgebrochen.');
    this.opts.onChange?.();
    return 'Auftrag abgebrochen.';
  }

  /** A position the user can act on in every mode (exit, increase, decrease, claim): read, not stopped, not empty. */
  private userSlot(id: string): Slot {
    const slot = this.slot(id);
    if (slot.error) throw new ValidationError(`Die Position ist angehalten: ${slot.error}`);
    if (!slot.bot) throw new ValidationError('Die Position ist noch nicht gelesen. Gleich noch einmal versuchen.');
    const view = slot.bot.status().position;
    if (view?.empty) throw new ValidationError('Die Position ist schon leer.');
    return slot;
  }

  /** An exit of the position is asked for or runs. */
  exitPending(id: string): boolean {
    return this.slots.get(id)?.bot?.exitPending ?? false;
  }

  /** An automatic rebalance of the position waits until `until` (a protection bot confirms its limit first). */
  holdRebalance(id: string, until: number | undefined): void {
    this.slots.get(id)?.bot?.holdRebalance(until);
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
      'Conan Money: Testnachricht aus der App ✅',
      (message) => this.appLog('warnung', message),
      this.opts.platform.post,
    );
  }

  /**
   * Positions of the wallet with liquidity on all chains of one DEX: those in the wallet and, for Aero and up., those
   * staked in a gauge. `failed`: chains that could not be asked. `partial`: chains where not all were found (Uniswap
   * V4: only the recent blocks can be searched, older positions go by number).
   */
  async findPositions(dex: DexId = 'aero'): Promise<{ found: FoundPosition[]; failed: string[]; partial: string[] }> {
    const found: FoundPosition[] = [];
    const failed: string[] = [];
    const partial: string[] = [];
    // all chains at once, the results in the order of the chains
    const chainIds = dexChainIds(this.opts.settings, dex, this.opts.contracts);
    const results = await Promise.allSettled(chainIds.map((chainId) => this.findOn(chainId, dex)));
    results.forEach((result, index) => {
      const label = chainLabel(chainIds[index]!);
      if (result.status === 'rejected') {
        failed.push(label);
        return;
      }
      found.push(...result.value.found);
      if (!result.value.complete) partial.push(label);
    });
    return { found, failed, partial };
  }

  /**
   * All positions of the wallet the bot can manage, on every DEX and chain (also staked ones) that the app does not
   * manage yet: a new installation (the web app next to the Android app) finds them itself. One DEX after the other,
   * its chains at once.
   */
  async findAllPositions(): Promise<{ found: FoundPosition[]; failed: string[]; partial: string[] }> {
    const found: FoundPosition[] = [];
    const failed = new Set<string>();
    const partial = new Set<string>();
    for (const dex of BOT_DEX_IDS) {
      const result = await this.findPositions(dex);
      found.push(...result.found);
      for (const label of result.failed) failed.add(label);
      for (const label of result.partial) partial.add(label);
    }
    return { found, failed: [...failed], partial: [...partial] };
  }

  private async findOn(chainId: string, dex: DexId): Promise<{ found: FoundPosition[]; complete: boolean }> {
    const conn = this.connection(chainId);
    // connecting replaces the provider of the bots: never in the middle of a cycle
    if (!conn.provider) {
      await this.exclusive(async () => {
        if (!conn.provider) await this.connect(conn);
      });
    }
    const provider = conn.provider!;
    const contracts = dexContractsOn(dex, chainId, this.opts.contracts);
    const npmAddress = contracts.positionManager;
    if (!npmAddress || (await provider.getCode(npmAddress)) === '0x') return { found: [], complete: true };
    // the reads below go out together (the provider batches them): one round per kind, not one per position
    const symbols = new Map<string, Promise<string>>();
    const symbol = (address: string): Promise<string> => {
      if (isNativeCurrency(address)) return Promise.resolve(chainInfo(chainId)?.gasSymbol ?? 'ETH');
      let text = symbols.get(address);
      if (!text) {
        // a token without a string symbol: the start of its address
        text = new Contract(address, ERC20_ABI, provider).symbol().then(String, () => `${address.slice(0, 6)}…`);
        symbols.set(address, text);
      }
      return text;
    };
    if (dex === 'fables') return { found: await this.findFables(chainId, provider, symbol), complete: true };
    if (dex === 'uniswap-v4') {
      // V4 positions cannot be listed by index: the owners are read from the manager's storage (src/owner-scan.ts)
      if (!contracts.stateView) return { found: [], complete: true };
      const v4 = new UniswapV4(
        { positionManager: npmAddress, stateView: contracts.stateView, quoter: contracts.quoter, swapRouter: contracts.swapRouter },
        provider,
      );
      const { ids, complete } = await this.ownedV4(chainId, provider, npmAddress);
      const open = ids.filter((tokenId) => !this.manages(chainId, tokenId.toString(), dex) && !this.removedByHand(chainId, tokenId.toString(), dex));
      const positions = await Promise.all(open.map((tokenId) => v4.position(tokenId)));
      // pools with a hook that may change amounts are not for the bot
      const live = positions.filter((position) => position && position.liquidity > 0n && !hookProblem(position.key.hooks));
      const found = await Promise.all(
        live.map(async (position): Promise<FoundPosition> => {
          const [slot0, symbol0, symbol1] = await Promise.all([
            v4.slot0(position!.poolId),
            symbol(position!.key.currency0),
            symbol(getAddress(position!.key.currency1)),
          ]);
          return {
            dex,
            chainId,
            chainName: chainLabel(chainId),
            id: position!.tokenId.toString(),
            pair: `${symbol0}/${symbol1}`,
            inRange: isInRange(slot0.tick, position!.tickLower, position!.tickUpper),
          };
        }),
      );
      return { found, complete };
    }
    const adapter = dexAdapter(dex);
    const npm = new Contract(npmAddress, adapter.positionManagerAbi, provider);
    const [balance, factoryAddress] = await Promise.all([npm.balanceOf(this.address), factoryOf(adapter, npmAddress, provider)]);
    const count = Number(balance);
    const factory = new Contract(getAddress(factoryAddress), adapter.factoryAbi, provider);
    // every rebalance leaves an empty NFT behind: the newest 100 (they are appended at the end), newest first
    const indexes = Array.from({ length: Math.min(count, 100) }, (_, i) => count - 1 - i);
    const [ids, staked] = await Promise.all([
      Promise.all(indexes.map((index) => npm.tokenOfOwnerByIndex(this.address, index))) as Promise<bigint[]>,
      // Aero and up.: a staked position's NFT lies in the gauge, every gauge lists its depositors' ids; PancakeSwap: a
      // farmed one lies in the MasterChef, which lists them per wallet
      adapter.masterChef && contracts.masterChef
        ? farmedPositions(contracts.masterChef, provider, this.address).then((ids) => ids.map((tokenId) => ({ tokenId })))
        : adapter.hybraGauges
          ? // Hybra: the gauges do not list their depositors; the NFTs they hold, asked as this wallet (src/hybra.ts)
            hybraStakedPositions((data) => provider.call({ to: MULTICALL3, data }), provider, getAddress(factoryAddress), npmAddress, this.address, this.poolLists)
          : adapter.gauges
            ? stakedPositions((data) => provider.call({ to: MULTICALL3, data }), getAddress(factoryAddress), this.address, this.poolLists)
            : Promise.resolve([]),
    ]);
    const entries = [...ids.map((tokenId) => ({ tokenId, staked: false })), ...staked.map(({ tokenId }) => ({ tokenId, staked: true }))];
    const open = entries.filter(
      ({ tokenId }) => !this.manages(chainId, tokenId.toString(), dex) && !this.removedByHand(chainId, tokenId.toString(), dex),
    );
    const positions = await Promise.all(open.map(({ tokenId }) => npm.positions(tokenId)));
    const live = open.flatMap((entry, i) => (positions[i].liquidity === 0n ? [] : [{ ...entry, position: positions[i] }]));
    const found = await Promise.all(
      live.map(async ({ tokenId, staked: inGauge, position }): Promise<FoundPosition | undefined> => {
        const poolAddress = await adapter.poolOf(factory, position.token0, position.token1, adapter.positionKey(position));
        // a pool the bot does not know (Algebra Integral: its own deployer) is not for the bot
        if (poolAddress === ZeroAddress) return undefined;
        const [slot0, symbol0, symbol1] = await Promise.all([
          adapter.pool(poolAddress, provider).slot0(),
          symbol(getAddress(position.token0)),
          symbol(getAddress(position.token1)),
        ]);
        return {
          dex,
          chainId,
          chainName: chainLabel(chainId),
          id: tokenId.toString(),
          pair: `${symbol0}/${symbol1}`,
          inRange: isInRange(Number(slot0.tick), Number(position.tickLower), Number(position.tickUpper)),
          ...(inGauge ? { staked: true } : {}),
        };
      }),
    );
    return { found: found.filter((position): position is FoundPosition => position !== undefined), complete: true };
  }

  /**
   * The wallet's Uniswap V4 positions on a chain, all of them: the ids read from the manager's storage, newest first.
   * A search that ran out of time goes on at the next one. An RPC that cannot run that read: the Transfer logs of the
   * recent blocks.
   */
  private async ownedV4(chainId: string, provider: JsonRpcApiProvider, npmAddress: string): Promise<OwnedPositions> {
    const npm = new Contract(npmAddress, V4_POSITION_MANAGER_ABI, provider);
    const [balance, next] = (await Promise.all([npm.balanceOf(this.address), npm.nextTokenId()])) as [bigint, bigint];
    const count = Number(balance);
    const key = this.v4ScanKey(chainId);
    const storage = this.opts.platform.storage;
    if (count === 0) {
      if (storage.get(key) !== undefined) storage.remove(key);
      return { ids: [], complete: true };
    }
    let kept: OwnerScan | undefined;
    try {
      kept = parseOwnerScan(JSON.parse(storage.get(key) ?? 'null'));
    } catch {
      kept = undefined;
    }
    try {
      return await scanOwnedIds(provider, npmAddress, this.address, {
        count,
        next: Number(next),
        kept,
        stillOwned: async (ids) => {
          const owners = await Promise.all(ids.map((id) => npm.ownerOf(id).then(getAddress, () => undefined)));
          return ids.filter((_, index) => owners[index] === this.address);
        },
        keep: (scan) => storage.set(key, JSON.stringify(scan)),
      });
    } catch {
      return findOwnedPositions(provider, npmAddress, this.address);
    }
  }

  /**
   * Fables keeps positions as shares of a range in its hooks, not as NFTs. The ranges of the wallet come from the
   * hooks' share transfers in the logs (every app, also the web app; the search goes on from where the last one ended)
   * and, where the app may ask fables.fi (Android, the bot on a computer), from its indexer too. Every range is read
   * on-chain: the hook that knows it and the shares the wallet holds. A wallet that never sent a transaction on the
   * chain cannot have deposited: then nothing is searched.
   */
  private async findFables(chainId: string, provider: JsonRpcApiProvider, symbol: (address: string) => Promise<string>): Promise<FoundPosition[]> {
    if ((await provider.getTransactionCount(this.address)) === 0) return [];
    const candidates = new Map<string, { rangeId: bigint; hooks?: string[] }>();
    const [logs, indexer] = await Promise.allSettled([this.fablesFromLogs(chainId), this.fablesFromIndexer()]);
    if (logs.status === 'rejected' && (indexer.status === 'rejected' || this.opts.fablesDirect === false || !this.opts.apiRequest)) {
      throw logs.reason;
    }
    if (indexer.status === 'fulfilled') for (const { rangeId } of indexer.value) candidates.set(rangeId.toString(), { rangeId });
    if (logs.status === 'fulfilled') {
      for (const { id, hook } of logs.value.ranges) candidates.set(id, { rangeId: BigInt(id), hooks: [hook] });
    }
    const ledger = new FablesLedger(provider);
    const contracts = dexContractsOn('fables', chainId, this.opts.contracts);
    const v4 = new UniswapV4(
      { positionManager: contracts.positionManager, stateView: contracts.stateView!, quoter: contracts.quoter, swapRouter: contracts.swapRouter },
      provider,
    );
    const open = [...candidates.values()].filter(
      ({ rangeId }) => !this.manages(chainId, rangeId.toString(), 'fables') && !this.removedByHand(chainId, rangeId.toString(), 'fables'),
    );
    const found = await Promise.all(
      open.map(async ({ rangeId, hooks }): Promise<FoundPosition | undefined> => {
        const range = (hooks && (await ledger.range(rangeId, hooks))) || (await ledger.range(rangeId));
        if (!range) return undefined;
        const holding = await ledger.holding(range, this.address);
        if (holding.shares === 0n) return undefined;
        const [slot0, symbol0, symbol1] = await Promise.all([
          v4.slot0(range.poolId),
          symbol(getAddress(range.key.currency0)),
          symbol(getAddress(range.key.currency1)),
        ]);
        return {
          dex: 'fables',
          chainId,
          chainName: chainLabel(chainId),
          id: rangeId.toString(),
          pair: `${symbol0}/${symbol1}`,
          inRange: isInRange(slot0.tick, range.tickLower, range.tickUpper),
          ...(holding.staked > 0n ? { staked: true } : {}),
        };
      }),
    );
    return found.filter((position): position is FoundPosition => position !== undefined);
  }

  /**
   * The wallet's ranges from the hooks' logs; the search is kept, so the next one only reads the new blocks. The
   * requests go through a provider of their own: if the RPC limits them, it pauses only the search, not the bots on
   * the chain (the next search goes on where this one stopped).
   */
  private async fablesFromLogs(chainId: string): Promise<FablesLogScan> {
    const provider = new PostRpcProvider(rpcUrlOf(this.opts.settings, chainId), this.opts.platform.post, BigInt(chainId), {
      fallbacks: rpcFallbacksOf(this.opts.settings, chainId),
      batchCalls: false,
    });
    const storage = this.opts.platform.storage;
    const key = this.fablesScanKey();
    let kept: FablesLogScan | undefined;
    try {
      kept = parseLogScan(JSON.parse(storage.get(key) ?? 'null'));
    } catch {
      kept = undefined;
    }
    const latest = await provider.getBlockNumber();
    const scan = await scanFablesRanges(
      async (filter) => provider.getLogs({ address: filter.address, topics: filter.topics, fromBlock: filter.fromBlock, toBlock: filter.toBlock }),
      this.address,
      latest,
      kept,
      // a search the RPC stopped keeps what it read: the next one goes on from there
      { keep: (partial) => storage.set(key, JSON.stringify(partial)) },
    );
    storage.set(key, JSON.stringify(scan));
    return scan;
  }

  /** The wallet's ranges as fables.fi's indexer lists them (only where the app may ask fables.fi). */
  private async fablesFromIndexer(): Promise<{ rangeId: bigint; poolId: string }[]> {
    const request = this.opts.apiRequest;
    if (!request || this.opts.fablesDirect === false) return [];
    const candidates: { rangeId: bigint; poolId: string }[] = [];
    for (let page = 0; page < 5; page++) {
      const response = await request(
        {
          method: 'POST',
          url: FABLES_INDEXER_URL,
          body: JSON.stringify({ op: 'ranges', address: this.address.toLowerCase(), off: String(page * 1000) }),
          headers: { 'content-type': 'application/json' },
        },
        30_000,
      );
      if (response.status !== 200) throw new Error(`fables.fi antwortet mit HTTP ${response.status}`);
      const ranges = parseIndexerRanges(JSON.parse(response.body));
      candidates.push(...ranges);
      if (ranges.length < 1000) break;
    }
    return candidates;
  }

  /** Fetches JSON over apiRequest; one function for all bots, so they share Fables' proofs file. */
  private fablesFetch?: FetchJson;
  private fetchJson(): FetchJson | undefined {
    const request = this.opts.apiRequest;
    if (!request) return undefined;
    this.fablesFetch ??= async (url) => {
      const response = await request({ method: 'GET', url }, 60_000);
      if (response.status !== 200) throw new Error(`${new URL(url).host} antwortet mit HTTP ${response.status}`);
      return JSON.parse(response.body) as unknown;
    };
    return this.fablesFetch;
  }

  /** Fables: what staked liquidity in range earned per pool in the last settled week (fables.fi), once a week. */
  private fablesAprs?: { epoch: number; markets: Map<string, number> };
  private fablesAprAsked = 0;

  /**
   * Fables: the APR staked liquidity in range of a pool earned in the last settled week, from fables.fi (what the
   * stream paid, not an estimate). Undefined until it is read (it is fetched in the background, the app redraws then).
   * The web app may not ask fables.fi (no CORS): it reads the copy scripts/fables-spiegel.mjs publishes.
   */
  fablesStakedApr(poolId: string): number | undefined {
    const epoch = fablesEpoch() - 1;
    const known = this.fablesAprs;
    const request = this.opts.apiRequest;
    const mirror = this.opts.fablesDirect === false;
    if (known?.epoch !== epoch && request && Date.now() - this.fablesAprAsked > 10 * 60_000) {
      this.fablesAprAsked = Date.now();
      void request({ method: 'GET', url: mirror ? FABLES_MIRROR_APR_URL : fablesAprUrl(epoch) }, 30_000)
        .then((response) => {
          if (response.status !== 200) return;
          const body = JSON.parse(response.body) as unknown;
          // the copy of another week (fables.fi settled the last one just now): the finder's number until it is there
          if (mirror && (body as { epoch?: unknown })?.epoch !== epoch) return;
          const markets = parseStakedApr(body);
          if (!markets.size) return;
          this.fablesAprs = { epoch, markets };
          this.opts.onChange?.();
        })
        .catch(() => undefined);
    }
    return known?.markets.get(poolId.toLowerCase());
  }

  /** GET over apiRequest with status and body (Nest: the server answers 400 for a wallet without NEST); shared by all bots. */
  private nestGet?: ApiGet;
  private apiGet(): ApiGet | undefined {
    const request = this.opts.apiRequest;
    if (!request) return undefined;
    this.nestGet ??= async (url) => {
      const response = await request({ method: 'GET', url }, 30_000);
      return { status: response.status, body: response.body };
    };
    return this.nestGet;
  }

  // ---------------------------------------------------------------- cycle

  private nextDelay(now = Date.now()): number {
    let delay = this.opts.settings.intervalSeconds;
    for (const slot of this.slots.values()) {
      if (slot.error) continue;
      // an open rebalance waits for a transaction or a calmer price: look again soon (or when its pause ends)
      if (slot.bot?.rebalanceOpen) {
        const retryAt = slot.bot.rebalanceRetryAt;
        delay = Math.min(delay, retryAt && retryAt > now ? Math.max(20, (retryAt - now) / 1000 + 1) : 20);
      }
      // a position that seems gone is confirmed (or found again) within minutes, not after a long interval
      else if (slot.ending) delay = Math.min(delay, 60);
      else if (slot.bot && slot.settings.mode === 'automatisch') {
        delay = Math.min(delay, watchDelay(slot.bot.status(), slot.settings.waitSeconds, now));
      }
    }
    return Math.max(1, Math.ceil(delay));
  }

  private connection(chainId: string): Connection {
    let conn = this.connections.get(chainId);
    if (!conn) {
      conn = { id: chainId, chainId: BigInt(chainId), lock: new SendLock(), lastError: '', lowBalanceWarned: false, reconnect: false };
      conn.lock.report = (hash, name) => this.opts.onTransaction?.(chainId, hash, name);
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
    // (what is saved is read anew: the bot has written since)
    for (const slot of this.slotsOn(conn.id)) slot.bot = slot.saved = undefined;
    const url = rpcUrlOf(this.opts.settings, conn.id);
    const fallbacks = rpcFallbacksOf(this.opts.settings, conn.id);
    let actual: bigint | undefined;
    try {
      actual = await fetchChainId(url, this.opts.platform.post);
    } catch (error) {
      // no answer now (rate limit, outage): the backup RPCs can serve until it is back
      if (!fallbacks.length) throw error;
      this.appLog('info', `${chainLabel(conn.chainId)}: ${describeError(error)} Ich nutze vorübergehend eine Ersatz-RPC.`);
    }
    if (actual !== undefined && actual !== conn.chainId) {
      throw new Error(`Die RPC-URL ${hostOf(url)} gehört zu ${chainLabel(actual)}, nicht zu ${chainLabel(conn.chainId)}. Prüfe sie unter Optionen → Netzwerke.`);
    }
    const chain = chainLabel(conn.chainId);
    conn.provider = new PostRpcProvider(url, this.opts.platform.post, conn.chainId, {
      fallbacks,
      relayTransactions: publicRpcsOnly(this.opts.settings, conn.id),
      privateRoute: () => privateRouteFor(this.opts.settings, conn.id),
      onPrivate: (nonce) => conn.lock.sentPrivately(nonce),
      ownTxBlock: () => this.sendLock(conn.id).readTag,
      firstChecked: actual !== undefined,
      onSwitch: (message) => this.appLog('info', `${chain}: ${message}`),
    });
    if (actual !== undefined) this.appLog('info', `Verbunden mit ${chain} über ${hostOf(url)}.`);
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
      `Wenig ${symbol} für Gas auf ${name} (${gasAmountText(conn.balance, symbol)}). ` +
      `Schick etwas ${symbol} auf ${name} an die Wallet, sonst kann der Bot dort bald nicht mehr rebalancen.`;
    this.appLog('meldung', message);
    this.opts.platform.notify(`Conan Money: wenig ${symbol} auf ${name}`, message);
  }

  /** One position: acts on it, or (readOnly, mode "aus") only reads it. */
  private async check(slot: Slot, readOnly = false): Promise<void> {
    if (slot.error || !slot.settings.chainId || !this.connection(slot.settings.chainId).provider) return;
    slot.busy = true;
    const started = Date.now();
    /** The chain answered: the position is there (no `ended`) or no longer the wallet's (why, and what else happened). */
    let answer: { ended?: string; note?: string } | undefined;
    try {
      if (!slot.bot) {
        const bot = this.createBot(slot);
        await bot.init();
        slot.bot = bot;
      }
      // what the user (or a protection bot) asked for runs whatever the mode: exit, increase, decrease, claim
      if ((readOnly || slot.settings.mode === 'aus') && !slot.bot.userPending) await slot.bot.refresh();
      else await slot.bot.tick();
      slot.lastError = undefined;
      answer = { ended: endedReason(slot.bot, started) };
    } catch (error) {
      const message = describeError(error);
      const chain = chainLabel(slot.settings.chainId);
      if (error instanceof PositionGoneError) {
        slot.lastError = undefined;
        answer = { ended: `Position #${positionLabel(error.tokenId)} gibt es auf ${chain} nicht mehr (auf aero.xyz geschlossen).`, note: error.note };
      } else if (error instanceof NotInWalletError) {
        slot.lastError = undefined;
        answer = { ended: notInWallet(error.tokenId) };
      } else if (error instanceof ConfigError) {
        slot.error = message;
        await this.notifier(slot).notify(`Position angehalten: ${message}`);
      } else {
        if (message !== slot.lastError) this.slotLog(slot, 'warnung', `Fehler beim Durchlauf: ${message}`);
        slot.lastError = message;
      }
    } finally {
      slot.busy = false;
    }
    // before the position may leave the app (an exit): what it paid out goes to the swap into the chosen token
    this.handOverPayout(slot);
    if (answer) await this.watchEnding(slot, answer.ended, answer.note);
  }

  /** Passes what an exit, decrease or claim paid out to the app (onPayout), once. */
  private handOverPayout(slot: Slot): void {
    const bot = slot.bot;
    if (!bot || !this.opts.onPayout) return;
    let payout: Payout | undefined;
    try {
      payout = bot.takePayout();
    } catch (error) {
      this.slotLog(slot, 'warnung', `Auszahlung für den Tausch nicht übernommen: ${describeError(error)}`);
      return;
    }
    if (!payout) return;
    const status = bot.status();
    this.opts.onPayout({
      ...payout,
      chainId: slot.settings.chainId,
      position: `${status.pair ?? 'Position'} #${positionLabel(status.tokenId ?? slot.settings.positionId)}`,
    });
  }

  /**
   * A position that was closed, emptied or sent away on aero.xyz leaves the app on its own: once the chain says so in
   * several checks over a few minutes, never during an open rebalance or compound. Found again: nothing happens.
   */
  private async watchEnding(slot: Slot, reason: string | undefined, note?: string): Promise<void> {
    if (!reason || this.slotRebalanceOpen(slot)) {
      if (slot.ending) {
        slot.ending = undefined;
        this.slotLog(slot, 'info', 'Die Position ist wieder da, der Bot verwaltet sie weiter.');
      }
      return;
    }
    const now = Date.now();
    // closed by the bot itself (exit): nothing to confirm, it leaves the list at once
    if (slot.bot?.status().exited) {
      this.forget(slot, reason);
      return;
    }
    const ending = slot.ending;
    if (!ending) {
      slot.ending = { since: now, checks: 1, reason };
      this.slotLog(
        slot,
        'warnung',
        `${reason}${note ? ` ${note}` : ''} Ich prüfe das noch ein paar Minuten. Bestätigt es sich, nehme ich die Position aus der App.`,
      );
      return;
    }
    ending.checks++;
    ending.reason = reason;
    if (ending.checks < ENDING_CHECKS || now - ending.since < this.endingConfirmMs) return;
    this.forget(slot, reason);
    await this.notifier(slot).notify(
      `🗑️ ${reason} Ich habe sie aus der App genommen. Tokens in deinem Wallet bleiben, wie sie sind.`,
    );
  }

  private wake(): void {
    this.opts.onWake?.();
  }

  private archive(slot: Slot, reason: string): void {
    const bot = slot.bot;
    let stats = bot?.finalStats();
    let history = bot?.status().history ?? [];
    if (!bot) {
      // bot not loaded (no network, error at start): what is saved
      try {
        const text = this.opts.platform.storage.get(stateKey(slot.settings.id));
        const saved = text ? (JSON.parse(text) as { stats?: Stats; history?: HistoryEntry[] } | null) ?? {} : {};
        stats = saved.stats?.samples?.length ? closeRecord(saved.stats) : undefined;
        history = historyView(savedEntries<HistoryEntry>(saved.history, { at: 'number' }));
      } catch {
        // unreadable: nothing to keep
      }
    }
    const status = bot?.status();
    const paid = status?.exited?.paid;
    if (!stats && !history.length && !paid) return;
    const pair = status ? status.pair : this.savedOf(slot).pair?.symbols.join('/');
    this.ended.unshift({
      id: slot.settings.id,
      chainId: slot.settings.chainId,
      label: this.label(slot),
      dex: slotDex(slot.settings),
      pool: status?.position?.pool,
      tokenId: this.slotTokenIds(slot).pop(),
      pair,
      addedAt: slot.settings.addedAt,
      endedAt: Date.now(),
      reason,
      stats,
      history,
      ...(paid ? { paid } : {}),
    });
    this.ended = this.ended.slice(0, MAX_ENDED);
    this.opts.platform.storage.set(ENDED_KEY, JSON.stringify(this.ended));
  }

  /** Ended positions have no bot any more to price their open gas (`settleGas`). `usdOf`: dollars per gas coin of a chain. */
  priceEndedGas(usdOf: (chainId: string) => number | undefined): void {
    let changed = false;
    for (const { stats, chainId } of this.ended) {
      const usd = stats?.gasOpen ? usdOf(chainId) : undefined;
      if (usd !== undefined && settleGas(stats!, usd)) changed = true;
    }
    if (changed) this.opts.platform.storage.set(ENDED_KEY, JSON.stringify(this.ended));
  }

  /** The position `id` took the place of `before` (moved to another pool): it goes on with its profit or loss. */
  follow(id: string, before: string): void {
    this.slot(id).settings.follows = before;
    this.saveSettings();
  }

  /**
   * Positions that took the place of one that ended go on with its record, so their profit or loss does not start
   * from zero: moved by the pool switcher, added again after they had left the app, or opened anew outside this app (a
   * rebalance on another device or on the DEX's page shows here as an empty position and a new one).
   */
  private continueRecords(): void {
    for (;;) {
      if (!this.ended.length) return;
      let best: { slot: Slot; entry: EndedPosition; score: number; moved: boolean } | undefined;
      for (const slot of this.slots.values()) {
        const status = slot.bot?.status();
        const first = status?.stats?.samples[0];
        if (!status?.position || !first) continue;
        for (const entry of this.ended) {
          const moved = slot.settings.follows === entry.id;
          // opened in the app with money of its own: not the ended one opened anew
          if (!moved && status.stats!.opened && entry.id !== slot.settings.id) continue;
          const score = moved ? -1 : succeeds(entry, slot.settings, status, this.slotTokenIds(slot), first);
          if (score !== undefined && entry.stats?.unit === status.stats!.unit && (!best || score < best.score)) best = { slot, entry, score, moved };
        }
      }
      if (!best) return;
      const { slot, entry, moved } = best;
      const joined = slot.bot!.continueRecord({ stats: entry.stats!, history: entry.history, tokenId: entry.tokenId }, moved);
      if (moved) {
        slot.settings.follows = undefined;
        this.saveSettings();
      }
      // a move whose records do not fit: the old one stays in the list, nothing to look at again
      if (!joined && !moved) return;
      if (!joined) continue;
      this.ended = this.ended.filter((other) => other !== entry);
      this.opts.platform.storage.set(ENDED_KEY, JSON.stringify(this.ended));
      this.slotLog(slot, 'info', `Führt ${entry.label} fort: Gewinn/Verlust und Verlauf laufen weiter seit ${new Date(entry.stats!.samples[0]!.t).toLocaleDateString('de-DE')}.`);
    }
  }

  /** Takes an ended position out of the list (and out of the total). */
  removeEnded(id: string, endedAt: number): void {
    this.ended = this.ended.filter((entry) => !(entry.id === id && entry.endedAt === endedAt));
    this.opts.platform.storage.set(ENDED_KEY, JSON.stringify(this.ended));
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
    chain.bigBlocks = this.bigBlockSwitch(conn.id);
    const storage = this.opts.platform.storage;
    const key = stateKey(slot.settings.id);
    const store = new StateStore({ read: () => storage.get(key), write: (text) => storage.set(key, text) });
    return new Rebalancer(slot.cfg, chain, store, out, this.address, {
      ui: 'app',
      fetchJson: this.fetchJson(),
      apiGet: this.apiGet(),
      aggregators: this.aggregators(),
      volatility: (symbol0, symbol1) => this.pairVolatility()?.of(symbol0, symbol1) ?? Promise.resolve(undefined),
      guarded: () => this.opts.guarded?.(slot.settings.id) ?? false,
      ...(this.opts.contracts.wrappedGas && chainInfo(slot.settings.chainId)?.gasSymbol === 'ETH' ? { wrappedGas: this.opts.contracts.wrappedGas } : {}),
      ...(this.opts.fablesDirect === false ? { fablesSources: ['mirror'] as const, inBrowser: true } : {}),
    });
  }

  /** Volatility of a pair from Hyperliquid's candles (range optimizer, table "Range & APR"); shared by all bots. */
  private volatilities?: PairVolatility;
  pairVolatility(): PairVolatility | undefined {
    const request = this.opts.apiRequest;
    if (!request) return undefined;
    this.volatilities ??= new PairVolatility(request);
    return this.volatilities;
  }

  /** KyberSwap and Velora for the reward swaps of the bots (over apiRequest); shared by all bots. */
  private rewardAggregators?: readonly SwapAggregator[];
  private aggregators(): readonly SwapAggregator[] {
    const request = this.opts.apiRequest;
    if (!request) return [];
    this.rewardAggregators ??= [new KyberClient(request), new VeloraClient(request)];
    return this.rewardAggregators;
  }

  private notifier(slot: Slot): Notifier {
    return {
      log: (message) => this.slotLog(slot, 'info', message),
      warn: (message) => this.slotLog(slot, 'warnung', message),
      notify: async (message) => {
        this.slotLog(slot, 'meldung', message);
        this.opts.log.flush();
        const pair = slot.bot?.status().pair;
        const what = `${pair ? `${pair} ` : ''}${this.label(slot)}`;
        // the title says what happened, the position and the chain: "✅ Rebalanced · WETH/USDC #5 · Base"
        const title = `${notificationKind(message)} · ${what}${slot.settings.chainId ? ` · ${chainLabel(slot.settings.chainId)}` : ''}`;
        this.opts.platform.notify(title, message);
        // the open app shows it at once (e.g. the new position after a rebalance), not only after the cycle
        this.opts.onChange?.();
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
    const current = slot.bot?.currentTokenId ?? this.savedOf(slot).tokenId ?? slot.settings.positionId;
    return current === slot.settings.positionId ? `#${positionLabel(current)}` : `#${positionLabel(current)} (vorher #${positionLabel(slot.settings.positionId)})`;
  }

  /** " (Base)" when positions are on more than one chain. */
  private chainSuffix(slot: Slot): string {
    return this.chainsInUse().length > 1 && slot.settings.chainId ? ` (${chainLabel(slot.settings.chainId)})` : '';
  }

  private slotLog(slot: Slot, level: LogLevel, text: string): void {
    this.opts.log.push(level, slot.settings.id, text, `${this.label(slot)}${slot.settings.chainId ? ` (${chainLabel(slot.settings.chainId)})` : ''}`);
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
    /** Runs after each pass over the positions (the app's other bots); seconds until it wants to look again. */
    private readonly afterCycle?: () => Promise<number | undefined>,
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
    let next = 60;
    try {
      do {
        this.again = false;
        // each pass anew: the host keeps the phone awake and looks after this pass (not the one before it)
        this.host.begin();
        next = await this.engine.runCycle();
        if (this.afterCycle && !this.stopped) {
          try {
            const wanted = await this.afterCycle();
            if (wanted !== undefined) next = Math.max(1, Math.min(next, Math.ceil(wanted)));
          } catch (error) {
            console.error(error);
          }
        }
      } while (this.again && !this.stopped);
    } catch (error) {
      console.error(error);
    } finally {
      this.running = false;
      this.host.end(next, this.engine.summary());
    }
  }
}

/**
 * Whether the position of a slot is the ended one opened anew (undefined: no), the smaller the number the better: the
 * same number (added again), or the same pool of the same DEX soon afterwards with a similar value. One the bot closed
 * for good (exit) or the user took out of the app has no successor but itself.
 */
export function succeeds(
  entry: EndedPosition,
  settings: Pick<SlotSettings, 'chainId' | 'dex' | 'id'>,
  status: Pick<BotStatus, 'pair' | 'position'>,
  tokenIds: string[],
  first: { t: number; v: number },
): number | undefined {
  const last = entry.stats?.samples[entry.stats.samples.length - 1];
  const dex = entry.dex ?? /^pos-(?:([a-z0-9-]+)-)?\d+-[^-]+$/.exec(entry.id)?.[1] ?? 'aero';
  if (!last || entry.chainId !== settings.chainId || dex !== slotDex(settings) || first.t < last.t) return undefined;
  if (entry.id === settings.id || (entry.tokenId !== undefined && tokenIds.includes(entry.tokenId))) return 0;
  if (entry.paid || /aufgelöst|von Hand|nicht mehr in deiner Wallet/.test(entry.reason)) return undefined;
  if (entry.pool ? entry.pool !== status.position?.pool : !entry.pair || entry.pair !== status.pair) return undefined;
  return successorScore(last, first);
}

function loadRemoved(storage: KeyValueStorage, key: string): RemovedPosition[] {
  try {
    const parsed = JSON.parse(storage.get(key) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is RemovedPosition =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as RemovedPosition).chainId === 'string' &&
        typeof (entry as RemovedPosition).dex === 'string' &&
        Array.isArray((entry as RemovedPosition).ids),
    );
  } catch {
    return [];
  }
}

export function loadEnded(storage: KeyValueStorage): EndedPosition[] {
  try {
    // (its result counts in the total: what an older version did not save yet is filled in, never a reason to lose it)
    return savedEntries<EndedPosition>(JSON.parse(storage.get(ENDED_KEY) ?? '[]'), { id: 'string', chainId: 'string' }).map((entry) => ({
      ...entry,
      label: typeof entry.label === 'string' ? entry.label : entry.id,
      reason: typeof entry.reason === 'string' ? entry.reason : '',
      endedAt: Number.isFinite(entry.endedAt) ? entry.endedAt : 0,
      addedAt: Number.isFinite(entry.addedAt) ? entry.addedAt : Number.isFinite(entry.endedAt) ? entry.endedAt : 0,
      history: savedEntries<EndedPosition['history'][number]>(entry.history, { at: 'number' }),
      stats: Array.isArray(entry.stats?.samples) ? entry.stats : undefined,
    }));
  } catch {
    return [];
  }
}

const MODE_NAMES = { aus: 'Aus', beobachten: 'Nur beobachten', automatisch: 'Automatisch' } as const;

function notInWallet(tokenId: string): string {
  return `Position #${positionLabel(tokenId)} liegt nicht mehr in deiner Wallet (an eine andere Adresse geschickt oder für eine andere gestakt).`;
}

/**
 * Why the position the check just read (after `since`) is no longer the bot's to manage: emptied by hand, or in
 * another wallet. Undefined while a rebalance or compound is open or if the check did not read it.
 */
export function endedReason(bot: Rebalancer, since: number): string | undefined {
  if (bot.rebalanceOpen) return undefined;
  const view = bot.status().position;
  if (!view || view.tokenId !== bot.currentTokenId || view.updatedAt < since) return undefined;
  if (!view.inWallet) return notInWallet(view.tokenId);
  const exited = bot.status().exited;
  if (view.empty && exited) return `Position #${positionLabel(view.tokenId)} ist aufgelöst${exited.reason ? ` (${exited.reason})` : ''}.`;
  if (view.empty) return `Position #${positionLabel(view.tokenId)} ist leer: ihre ganze Liquidität wurde abgezogen (z. B. auf aero.xyz geschlossen).`;
  return undefined;
}

function formatNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

/** First words of a notification: what happened (the bot's messages start with these signs). */
export function notificationKind(message: string): string {
  if (message.startsWith('✅ Rebalance')) return '✅ Rebalanced';
  if (message.startsWith('✅ Compound')) return '✅ Compound fertig';
  if (message.startsWith('🔄')) return '🔄 Rebalance startet';
  if (message.startsWith('🔁')) return '🔁 Compound startet';
  if (message.startsWith('🚪')) return '🚪 Position wird aufgelöst';
  if (message.startsWith('✅ Position') && message.includes('aufgelöst')) return '✅ Aufgelöst';
  if (message.startsWith('❌')) return '❌ Angehalten';
  if (message.startsWith('🗑️')) return '🗑️ Entfernt';
  if (message.startsWith('⚠️') && message.includes('aus dem Bereich')) return '⚠️ Außerhalb der Range';
  if (message.startsWith('⚠️')) return '⚠️ Achtung';
  return 'Conan Money';
}
