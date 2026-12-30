// Settings of the app: networks, notifications, limits and one entry per managed position.
import { isPlain, savedEntries } from '../saved.ts';
import { type BotSettings, loadBots } from '../bots.ts';
import { CHAINS, chainInfo, chainLabel } from '../chains.ts';
import { AERO_METAQUOTER, AERO_POSITION_MANAGER, AERO_SWAP_ROUTER, type Config, type StakeMode } from '../config.ts';
import { type DexContracts, type DexId, dexContracts, dexInfo, isDexId } from '../dexes.ts';
import { typedNumber } from '../numbers.ts';
import { type PrivateRoute, privateRouteOf } from '../private-rpc.ts';
import type { KeyValueStorage } from './platform.ts';

const SETTINGS_KEY = 'einstellungen';
/** Contract addresses for tests against a local chain (never set in the normal app). */
const CONTRACTS_KEY = 'vertraege';

export type SlotMode = 'aus' | 'beobachten' | 'automatisch';

/** "start": every rebalance keeps the width of the start position; "manuell": distances below and above the price. */
export type RangeSetting = { art: 'start' } | { art: 'manuell'; unten: number; oben: number } | { art: 'auto' };

export interface SlotSettings {
  id: string;
  /** DEX of the position; unset (positions of 1.3 and older): Aero. */
  dex?: DexId;
  /** Chain of the position (decimal chain id); '' for a position of version 1 until its chain is known. */
  chainId: string;
  /** Number of the position the user added. After rebalances the bot manages its successors. */
  positionId: string;
  mode: SlotMode;
  range: RangeSetting;
  stake: StakeMode;
  /** Fees and rewards go back into the position at least this often (hours); 0: off. */
  compoundHours: number;
  /**
   * "Automatisch (nach Gas)" (since 1.57.0, the default of new positions): compound when the earnings reach the best
   * point for the gas (src/compound-timing.ts); `compoundHours` is then only the schedule while a price is missing.
   */
  compoundAuto?: boolean;
  /** Seconds out of range without a break before a rebalance (up to 1.2.3: waitMinutes). */
  waitSeconds: number;
  slippagePercent: number;
  addedAt: number;
  /** Id of the slot this position was moved out of (pool switcher): it goes on with that one's record once read. */
  follows?: string;
}

/** Own settings for one chain; unset values are the chain's defaults (chains.ts). */
export interface ChainSettings {
  /** Own RPC URL instead of the public one. */
  rpcUrl?: string;
  /** Highest base fee in gwei for a rebalance or compound (0: no limit). */
  maxGasGwei?: number;
}

export interface AppSettings {
  version: 2;
  /** The bot runs in the background (Android: foreground service and alarms). */
  running: boolean;
  telegramToken?: string;
  telegramChatId?: string;
  /** Key of the Relay API (bridge): with it the app asks /quote/v3, without it the older /quote/v2. */
  relayApiKey?: string;
  /** Key of the Jupiter API (Solana: prices, holdings, swaps): with it the app asks api.jup.ag (src/app/jupiter.ts). */
  jupiterApiKey?: string;
  /** Project id of WalletConnect (Reown): the relay over which pages outside the app's browser reach the wallet. */
  walletConnectProjectId?: string;
  /** Amounts are shown in euros instead of dollars (src/currency.ts); the bots go on in dollars. */
  euro?: boolean;
  intervalSeconds: number;
  maxRebalancesPerDay: number;
  /** Android: keep the processor awake while the bot runs (reacts at once even in deep sleep, uses more battery). */
  keepAwake: boolean;
  /** By chain id. Positions can be on several chains at once. */
  chains: Record<string, ChainSettings>;
  /** Own RPC URL of version 1 (one network for everything): its chain is asked at the next connection. */
  legacyRpcUrl?: string;
  legacyMaxGasGwei?: number;
  slots: SlotSettings[];
  /** The app's other bots (savings plan, price orders, gas, vaults, rewards): see src/bots.ts. */
  bots?: BotSettings[];
  /** Hour of the daily summary (0 to 23, local time; −1: off, unset: REPORT_HOUR). */
  reportHour?: number;
  /** Address of a watchdog service (healthchecks.io and the like): the app calls it after each good check, src/app/heartbeat.ts. */
  heartbeatUrl?: string;
  /** False: swaps on Ethereum and the BNB Chain go to the public RPCs like everywhere else (src/private-rpc.ts). */
  privateSend?: boolean;
  /** False: no message when money arrives in the wallet (src/app/incoming.ts). */
  arrivals?: boolean;
  /** Emergency stop: no bot of the tab "Bots" acts while it is set (their settings and state stay). */
  botsHalted?: boolean;
  /** Positions with the old default waiting time (60 s) got the new one (30 s) once. */
  waitDefault30?: boolean;
  /** Positions with the old default compound (every 24 h) got "Automatisch (nach Gas)" once (1.57.0). */
  compoundAutoDefault?: boolean;
}

/** Contract addresses and swap fee; the defaults are Aero's, a local test chain overrides them. */
export interface ContractSettings {
  positionManager: string;
  swapRouter: string;
  quoter: string;
  swapPriorityFeeGwei: number;
  /** Token the gauges pay out; known per chain, only needed for test chains. */
  rewardToken?: string;
  /** Only for tests: how long a position must look gone before the app removes it (default 180 s). */
  endingConfirmSeconds?: number;
  /** Only for tests: false leaves the search for the wallet's positions to the button (a test adds them one by one). */
  findPositions?: boolean;
  /** Only for tests: Uniswap V3 contracts of the local chain (otherwise the ones of dexes.ts per chain). */
  uniswap?: DexContracts;
  /** Only for tests: PancakeSwap V3 contracts of the local chain. */
  pancake?: DexContracts;
  /** Only for tests: SushiSwap V3, Uniswap V4 and Algebra (QuickSwap V3) contracts of the local chain. */
  sushi?: DexContracts;
  uniswapV4?: DexContracts;
  algebra?: DexContracts;
  /** Only for tests: Merkl's Distributor on the local chain. */
  merklDistributor?: string;
  /** Only for tests: the local chain's WETH, which the portfolio trader buys for ETH (the chain's own has no code there). */
  wrappedGas?: string;
  /** Only for tests: how long another pool must stay better before the pool switcher moves (a day in the app). */
  switchHoldSeconds?: number;
  /** Only for tests: the pause between two calls for GeckoTerminal's DEX pages, the stocks and Hyperliquid's markets. */
  pagePauseMs?: number;
}

export const DEFAULT_CONTRACTS: ContractSettings = {
  positionManager: AERO_POSITION_MANAGER,
  swapRouter: AERO_SWAP_ROUTER,
  quoter: AERO_METAQUOTER,
  swapPriorityFeeGwei: 0,
};

/** Aero's contracts, or the ones a test stored for its local chain. */
export function loadContracts(storage: KeyValueStorage): ContractSettings {
  const text = storage.get(CONTRACTS_KEY);
  if (!text) return { ...DEFAULT_CONTRACTS };
  let own: unknown;
  try {
    own = JSON.parse(text);
  } catch {
    // unreadable: the app's own contracts
  }
  return { ...DEFAULT_CONTRACTS, ...(isPlain(own) ? (own as Partial<ContractSettings>) : {}) };
}

export class ValidationError extends Error {}

/** A position the bot does not manage at all (e.g. a Uniswap V4 pool with a hook): trying again does not help. */
export class UnmanageableError extends ValidationError {}

/**
 * A position must stay out of range this long without a break before the bot rebalances it: 30 s since 1.54.0
 * (60 s before; out of range a position earns nothing, and narrow ranges are left often).
 */
export const DEFAULT_WAIT_SECONDS = 30;
/** The default of 1.2.4 to 1.53.0: positions that still have it get the new one once (waitDefault30). */
const OLD_DEFAULT_WAIT_SECONDS = 60;
/** The compound default up to 1.56.0: positions that still have it compound by the gas from 1.57.0 (compoundAutoDefault). */
const OLD_DEFAULT_COMPOUND_HOURS = 24;

export function defaultSettings(): AppSettings {
  return {
    version: 2,
    running: false,
    intervalSeconds: 60,
    maxRebalancesPerDay: 6,
    keepAwake: false,
    chains: {},
    slots: [],
  };
}

export function newSlot(chainId: string, positionId: string, dex: DexId = 'aero'): SlotSettings {
  return {
    // position numbers repeat across chains and DEXes (every one has its own position manager); Aero keeps the
    // ids of older versions
    id: dex === 'aero' ? `pos-${chainId}-${positionId}` : `pos-${dex}-${chainId}-${positionId}`,
    ...(dex === 'aero' ? {} : { dex }),
    chainId,
    positionId,
    mode: 'beobachten',
    range: { art: 'start' },
    stake: 'auto',
    compoundHours: OLD_DEFAULT_COMPOUND_HOURS,
    compoundAuto: true,
    waitSeconds: DEFAULT_WAIT_SECONDS,
    slippagePercent: 0.5,
    addedAt: Date.now(),
  };
}

export function loadSettings(storage: KeyValueStorage): AppSettings {
  const text = storage.get(SETTINGS_KEY);
  if (text === undefined) return defaultSettings();
  const parsed = JSON.parse(text) as Partial<AppSettings>;
  const version = (parsed as { version?: unknown } | null)?.version;
  if (version === 1) return fromVersion1(parsed as unknown as SettingsV1);
  if (version !== 2) throw new Error('Unbekanntes Format der gespeicherten Einstellungen.');
  const settings = { ...defaultSettings(), ...parsed } as AppSettings;
  // a bot this version does not know (or a broken entry) is left out, never a reason not to start
  settings.bots = loadBots(settings.bots);
  // positions saved by an older version lack newer fields (a missing compoundAuto is not the new default: see below)
  // (the same for a broken position: the others and all settings stay)
  settings.chains = isPlain(settings.chains) ? settings.chains : {};
  settings.slots = savedEntries<SlotSettings>(settings.slots, { id: 'string', chainId: 'string', positionId: 'string' }).map((slot) =>
    upgradeSlot({
      ...newSlot(slot.chainId, slot.positionId, isDexId(slot.dex) ? slot.dex : 'aero'),
      ...slot,
      compoundAuto: slot.compoundAuto === true,
    }),
  );
  if (!settings.waitDefault30) {
    // the old default becomes the new one (a waiting time chosen by hand stays)
    for (const slot of settings.slots) if (slot.waitSeconds === OLD_DEFAULT_WAIT_SECONDS) slot.waitSeconds = DEFAULT_WAIT_SECONDS;
    settings.waitDefault30 = true;
  }
  if (!settings.compoundAutoDefault) {
    // the old default (every 24 h) compounds by the gas from now on; other hours and "aus" were chosen by hand and stay
    for (const slot of settings.slots) if (slot.compoundHours === OLD_DEFAULT_COMPOUND_HOURS) slot.compoundAuto = true;
    settings.compoundAutoDefault = true;
  }
  return settings;
}

/**
 * Up to 1.2.3 the waiting time was in minutes, 5 by default. The old default becomes the new one (60 s: a position
 * out of range earns nothing), a waiting time the user chose stays as long as it was.
 */
function upgradeSlot(slot: SlotSettings & { waitMinutes?: number }): SlotSettings {
  const { waitMinutes, ...rest } = slot;
  if (waitMinutes === undefined) return rest;
  return { ...rest, waitSeconds: waitMinutes === 5 ? DEFAULT_WAIT_SECONDS : Math.round(waitMinutes * 60) };
}

/** Settings of app version 1.0: one network (RPC URL) and one gas limit for all positions. */
interface SettingsV1 {
  running?: boolean;
  rpcUrl?: string;
  telegramToken?: string;
  telegramChatId?: string;
  intervalSeconds?: number;
  maxGasGwei?: number;
  maxRebalancesPerDay?: number;
  keepAwake?: boolean;
  slots?: (Partial<SlotSettings> & { id: string; positionId: string })[];
}

function fromVersion1(old: SettingsV1): AppSettings {
  const settings = defaultSettings();
  for (const key of ['running', 'telegramToken', 'telegramChatId', 'intervalSeconds', 'maxRebalancesPerDay', 'keepAwake'] as const) {
    if (old[key] !== undefined) (settings as unknown as Record<string, unknown>)[key] = old[key];
  }
  const known = CHAINS.find((chain) => sameUrl(chain.rpcUrl, old.rpcUrl));
  let chainId = '';
  if (known) {
    chainId = known.id;
    if (old.maxGasGwei !== undefined && old.maxGasGwei !== known.maxGasGwei) settings.chains[chainId] = { maxGasGwei: old.maxGasGwei };
  } else if (old.rpcUrl) {
    // an own RPC URL: which chain it serves is asked when the app connects (resolveLegacyChain)
    settings.legacyRpcUrl = old.rpcUrl;
    settings.legacyMaxGasGwei = old.maxGasGwei;
  }
  // the slots keep their ids, so their bot state (stored under the id) stays theirs
  settings.slots = (old.slots ?? []).map((slot) => upgradeSlot({ ...newSlot(chainId, slot.positionId), ...slot, chainId }));
  return settings;
}

/** The own RPC URL of version 1 serves `chainId`: it becomes that chain's RPC, its positions get the chain. */
export function resolveLegacyChain(settings: AppSettings, chainId: string): void {
  const url = settings.legacyRpcUrl;
  if (!url) return;
  const own: ChainSettings = { ...settings.chains[chainId] };
  if (!sameUrl(url, chainInfo(chainId)?.rpcUrl)) own.rpcUrl = url;
  const maxGas = settings.legacyMaxGasGwei;
  if (maxGas !== undefined && maxGas !== chainInfo(chainId)?.maxGasGwei) own.maxGasGwei = maxGas;
  if (own.rpcUrl !== undefined || own.maxGasGwei !== undefined) settings.chains[chainId] = own;
  for (const slot of settings.slots) if (!slot.chainId) slot.chainId = chainId;
  delete settings.legacyRpcUrl;
  delete settings.legacyMaxGasGwei;
}

function sameUrl(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  return a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase();
}

/** RPC URL for a chain: the own one, or the chain's public one. */
export function rpcUrlOf(settings: AppSettings, chainId: string): string {
  const url = settings.chains[chainId]?.rpcUrl ?? chainInfo(chainId)?.rpcUrl;
  if (!url) throw new ValidationError(`Für ${chainLabel(chainId)} ist keine RPC-URL eingestellt.`);
  return url;
}

/** Backup RPCs of a chain: with an own RPC also the public one, then the chain's further public RPCs. */
export function rpcFallbacksOf(settings: AppSettings, chainId: string): string[] {
  const info = chainInfo(chainId);
  if (!info) return [];
  const own = settings.chains[chainId]?.rpcUrl;
  return [...(own ? [info.rpcUrl] : []), ...(info.fallbackRpcUrls ?? [])].filter((url) => !sameUrl(url, own));
}

/** The public node to ask for the state of yesterday where the chain's usual one is too slow at it (src/pool-books.ts). */
export function pastRpcOf(settings: AppSettings, chainId: string): string | undefined {
  return publicRpcsOnly(settings, chainId) ? chainInfo(chainId)?.pastRpcUrl : undefined;
}

/** True if the app sends to the chain's public RPCs only (no own RPC URL): signed transactions may go to all of them. */
export function publicRpcsOnly(settings: AppSettings, chainId: string): boolean {
  return !settings.chains[chainId]?.rpcUrl;
}

/** Where signed transactions go first on this chain; undefined: the usual way (an own RPC URL is the user's choice). */
export function privateRouteFor(settings: AppSettings, chainId: string): PrivateRoute | undefined {
  return settings.privateSend !== false && publicRpcsOnly(settings, chainId) ? privateRouteOf(chainId) : undefined;
}

export function maxGasOf(settings: AppSettings, chainId: string): number {
  return settings.chains[chainId]?.maxGasGwei ?? chainInfo(chainId)?.maxGasGwei ?? 0;
}

/** Aero's chains and the ones with an own RPC URL (a local test chain). */
export function knownChainIds(settings: AppSettings): string[] {
  const ids = CHAINS.map((chain) => chain.id);
  for (const [id, own] of Object.entries(settings.chains)) if (own.rpcUrl && !ids.includes(id)) ids.push(id);
  return ids;
}

export function parseChainId(settings: AppSettings, value: unknown): string {
  const text = String(value ?? '').trim();
  if (!/^\d{1,12}$/.test(text) || !knownChainIds(settings).includes(BigInt(text).toString())) {
    throw new ValidationError('Wähle das Netzwerk, auf dem die Position liegt.');
  }
  return BigInt(text).toString();
}

export function saveSettings(storage: KeyValueStorage, settings: AppSettings): void {
  storage.set(SETTINGS_KEY, JSON.stringify(settings));
}

/** Bot configuration for one position, built from the app settings. */
export function slotConfig(app: AppSettings, slot: SlotSettings, contracts: ContractSettings): Config {
  return {
    rpcUrl: slot.chainId ? rpcUrlOrEmpty(app, slot.chainId) : app.legacyRpcUrl ?? '',
    positionId: BigInt(slot.positionId),
    range: slot.range.art === 'manuell' ? { below: slot.range.unten, above: slot.range.oben } : undefined,
    autoRange: slot.range.art === 'auto' || undefined,
    // "automatisch" keeps a schedule for the time without prices (24 h if the hours were off)
    compoundHours: slot.compoundAuto && slot.compoundHours <= 0 ? OLD_DEFAULT_COMPOUND_HOURS : slot.compoundHours,
    compoundAuto: slot.compoundAuto === true || undefined,
    slippagePercent: slot.slippagePercent,
    waitSeconds: slot.waitSeconds,
    intervalSeconds: app.intervalSeconds,
    maxRebalancesPerDay: app.maxRebalancesPerDay,
    maxGasGwei: slot.chainId ? maxGasOf(app, slot.chainId) : app.legacyMaxGasGwei ?? 1,
    stake: slot.stake,
    testMode: slot.mode !== 'automatisch',
    stateFile: stateKey(slot.id),
    ...slotContracts(slot, contracts),
    swapPriorityFeeGwei: contracts.swapPriorityFeeGwei,
    rewardToken: contracts.rewardToken,
    dex: slotDex(slot),
  };
}

export function slotDex(slot: Pick<SlotSettings, 'dex'>): DexId {
  return isDexId(slot.dex) ? slot.dex : 'aero';
}

/**
 * Position manager, router and quoter of the slot's DEX on its chain. A chain without the DEX gets empty addresses:
 * the bot then says that there is no position manager.
 */
export function slotContracts(slot: Pick<SlotSettings, 'dex' | 'chainId'>, contracts: ContractSettings): DexContracts {
  return dexContractsOn(slotDex(slot), slot.chainId, contracts);
}

/** Contracts of a DEX on a chain, or the ones a test stored for its local chain. */
export function dexContractsOn(dex: DexId, chainId: string, contracts: ContractSettings): DexContracts {
  if (dex === 'aero') {
    return { positionManager: contracts.positionManager, swapRouter: contracts.swapRouter, quoter: contracts.quoter };
  }
  return testContracts(dex, contracts) ?? dexContracts(dex, chainId) ?? { positionManager: '', swapRouter: '', quoter: '' };
}

function testContracts(dex: DexId, contracts: ContractSettings): DexContracts | undefined {
  switch (dex) {
    case 'uniswap-v3':
      return contracts.uniswap;
    case 'pancake-v3':
      return contracts.pancake;
    case 'sushi-v3':
      return contracts.sushi;
    case 'uniswap-v4':
      return contracts.uniswapV4;
    case 'quickswap-v3':
      return contracts.algebra;
    default:
      return undefined;
  }
}

/** Chains on which the app can manage positions of this DEX (all chains for a test chain's own contracts). */
export function dexChainIds(settings: AppSettings, dex: DexId, contracts: ContractSettings): string[] {
  // Aero on its own chains (and a test chain), the others where dexes.ts has their contracts
  if (dex === 'aero') return knownChainIds(settings).filter((id) => chainInfo(id)?.aero !== false);
  return knownChainIds(settings).filter(
    (id) => dexInfo(dex).chains[id] !== undefined || testContracts(dex, contracts) !== undefined,
  );
}

function rpcUrlOrEmpty(app: AppSettings, chainId: string): string {
  try {
    return rpcUrlOf(app, chainId);
  } catch {
    return '';
  }
}

/** Storage key of the bot state of one position. */
export function stateKey(slotId: string): string {
  return `position/${slotId}`;
}

// ------------------------------------------------------------------ validation of input from the app

export function parsePositionId(value: unknown): string {
  const text = String(value ?? '').trim().replace(/^#/, '');
  // Fables names a position by the id of its range (up to 78 digits, fables.fi shows it in hex with 0x)
  if (!/^(\d{1,78}|0x[0-9a-fA-F]{1,64})$/.test(text)) throw new ValidationError('Die Positionsnummer besteht nur aus Ziffern (z. B. 12345).');
  return BigInt(text).toString();
}

/** A pasted Relay API key without line breaks, quotation marks or the header's name around it ('' for none). */
export function cleanJupiterKey(value: unknown): string {
  const key = String(value ?? '')
    .replace(/\s+/g, '')
    .replace(/^x-api-key[:=]/i, '')
    .replace(/^["'„“”]+|["'„“”]+$/g, '');
  if (/\.{2,}|[…•●*]/.test(key)) throw new ValidationError('Das ist nur die gekürzte Anzeige des Schlüssels. Auf developers.jup.ag/portal auf das Kopier-Symbol daneben tippen und den ganzen Schlüssel einfügen.');
  if (key && !/^[\w.-]{8,200}$/.test(key)) throw new ValidationError('Der Jupiter-API-Schlüssel enthält Zeichen, die nicht passen.');
  return key;
}

export function cleanRelayKey(value: unknown): string {
  const key = String(value ?? '')
    .replace(/\s+/g, '')
    .replace(/^x-api-key[:=]/i, '')
    .replace(/^["'„“”]+|["'„“”]+$/g, '');
  // what else the dashboard shows there: ids, and the key cut short
  if (/^(?:app|key)_id_/i.test(key)) {
    throw new ValidationError('Das ist nur eine Kennung („…_id_…“), nicht der Schlüssel. Im Relay-Dashboard unter „API keys“ auf das Kopier-Symbol neben dem Schlüssel tippen.');
  }
  if (/\.{2,}|[…•●*]/.test(key)) {
    throw new ValidationError('Das ist nur die gekürzte Anzeige des Schlüssels. Im Relay-Dashboard auf das Kopier-Symbol daneben tippen und den ganzen Schlüssel einfügen.');
  }
  if (key && !/^[\w.-]{8,200}$/.test(key)) throw new ValidationError('Der Relay-API-Schlüssel enthält Zeichen, die nicht passen.');
  return key;
}

export function parseRpcUrl(value: unknown): string {
  const text = String(value ?? '').trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new ValidationError('Die RPC-URL ist ungültig (Beispiel: https://mainnet.base.org).');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ValidationError('Die RPC-URL muss mit https:// beginnen.');
  }
  // unencrypted, anyone in the same WLAN could feed the bot false prices (and the swap limits made from them)
  if (url.protocol === 'http:' && !isLocalHost(url.hostname)) {
    throw new ValidationError(
      'Ohne Verschlüsselung (http://) nur für eine eigene Node im Heimnetz: sonst könnte jemand im WLAN dem Bot ' +
        'falsche Preise unterschieben. Nimm eine https://-Adresse.',
    );
  }
  return text;
}

/** This device or a private network (own node at home). */
function isLocalHost(hostname: string): boolean {
  const name = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (name === 'localhost' || name.endsWith('.local') || name === '::1') return true;
  const parts = name.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false;
  const [a, b] = parts.map(Number) as [number, number];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Applies the changes the app sent for one position. Unknown or broken values are refused. */
export function applySlotPatch(slot: SlotSettings, patch: Record<string, unknown>): void {
  const next = copy(slot);
  for (const [key, value] of Object.entries(patch)) {
    switch (key) {
      case 'mode':
        if (value !== 'aus' && value !== 'beobachten' && value !== 'automatisch') {
          throw new ValidationError('Unbekannter Modus.');
        }
        next.mode = value;
        break;
      case 'range':
        next.range = parseRange(value);
        break;
      case 'stake':
        if (value !== 'auto' && value !== 'ja' && value !== 'nein') throw new ValidationError('Staken: auto, ja oder nein.');
        next.stake = value;
        break;
      case 'compoundHours':
        // 'auto': by the gas ("Automatisch (nach Gas)"), the hours stay the schedule while a price is missing
        if (value === 'auto') {
          next.compoundAuto = true;
          if (next.compoundHours <= 0) next.compoundHours = OLD_DEFAULT_COMPOUND_HOURS;
          break;
        }
        next.compoundHours = Math.round(
          numberIn(value, 0, 168, 'Auto-Compound: automatisch, 0 (aus) oder 1 bis 168 Stunden.'),
        );
        next.compoundAuto = false;
        break;
      case 'waitSeconds':
        next.waitSeconds = Math.round(numberIn(value, 0, 86_400, 'Die Wartezeit muss zwischen 0 und 86400 Sekunden (1 Tag) liegen.'));
        break;
      case 'slippagePercent':
        next.slippagePercent = numberIn(value, 0.01, 5, 'Die Slippage muss zwischen 0,01 und 5 % liegen.');
        break;
      default:
        throw new ValidationError(`Unbekannte Einstellung: ${key}`);
    }
  }
  Object.assign(slot, next);
}

function parseRange(value: unknown): RangeSetting {
  const range = value as { art?: unknown; unten?: unknown; oben?: unknown } | null;
  if (range?.art === 'start') return { art: 'start' };
  if (range?.art === 'auto') return { art: 'auto' };
  if (range?.art === 'manuell') {
    return {
      art: 'manuell',
      unten: numberIn(range.unten, 0.01, 90, 'Der Abstand nach unten muss zwischen 0,01 und 90 % liegen.'),
      oben: numberIn(range.oben, 0.01, 1000, 'Der Abstand nach oben muss zwischen 0,01 und 1000 % liegen.'),
    };
  }
  throw new ValidationError('Range: „wie beim Start“, „automatisch“ oder „manuell“.');
}

/** Own RPC URL and gas limit of one chain; an empty value goes back to the chain's default. */
export function applyChainPatch(settings: AppSettings, chainId: string, patch: Record<string, unknown>): void {
  const own: ChainSettings = { ...settings.chains[chainId] };
  for (const [key, value] of Object.entries(patch)) {
    const empty = String(value ?? '').trim() === '';
    switch (key) {
      case 'rpcUrl':
        if (empty || sameUrl(String(value), chainInfo(chainId)?.rpcUrl)) {
          if (!chainInfo(chainId)) throw new ValidationError('Diese Chain braucht eine eigene RPC-URL.');
          delete own.rpcUrl;
        } else {
          own.rpcUrl = parseRpcUrl(value);
        }
        break;
      case 'maxGasGwei':
        if (empty) delete own.maxGasGwei;
        else own.maxGasGwei = numberIn(value, 0, 10_000, 'Der maximale Gaspreis muss zwischen 0 und 10000 gwei liegen.');
        if (own.maxGasGwei === chainInfo(chainId)?.maxGasGwei) delete own.maxGasGwei;
        break;
      default:
        throw new ValidationError(`Unbekannte Einstellung: ${key}`);
    }
  }
  if (own.rpcUrl === undefined && own.maxGasGwei === undefined) delete settings.chains[chainId];
  else settings.chains[chainId] = own;
}

export function applyGlobalPatch(settings: AppSettings, patch: Record<string, unknown>): void {
  // only the changed values: the slots and chains stay the same objects (the engine holds them; a copy here would
  // let later changes of a position go to the old objects and never be saved)
  const next: Partial<AppSettings> = {};
  for (const [key, value] of Object.entries(patch)) {
    switch (key) {
      case 'telegramToken': {
        // undefined keeps the stored token, '' deletes it
        const token = String(value ?? '').trim();
        if (token && !/^\d+:[\w-]{20,}$/.test(token)) {
          throw new ValidationError('Der Telegram-Token sieht anders aus (Beispiel: 123456789:AAH…).');
        }
        next.telegramToken = token || undefined;
        break;
      }
      case 'telegramChatId': {
        const chatId = String(value ?? '').trim();
        if (chatId && !/^-?\d{1,20}$/.test(chatId)) throw new ValidationError('Die Telegram-Chat-ID besteht aus Ziffern.');
        next.telegramChatId = chatId || undefined;
        break;
      }
      case 'walletConnectProjectId': {
        const id = String(value ?? '').trim().toLowerCase();
        if (id && !/^[0-9a-f]{32}$/.test(id)) throw new ValidationError('Die Projekt-ID von WalletConnect hat 32 Zeichen (0–9, a–f).');
        next.walletConnectProjectId = id || undefined;
        break;
      }
      case 'jupiterApiKey': {
        next.jupiterApiKey = cleanJupiterKey(value) || undefined;
        break;
      }
      case 'relayApiKey': {
        next.relayApiKey = cleanRelayKey(value) || undefined;
        break;
      }
      case 'reportHour': {
        const hour = Number(value);
        if (!Number.isInteger(hour) || hour < -1 || hour > 23) throw new ValidationError('Die Uhrzeit muss zwischen 0 und 23 Uhr liegen.');
        next.reportHour = hour;
        break;
      }
      case 'heartbeatUrl': {
        const url = String(value ?? '').trim();
        if (url && !/^https:\/\/[\w.-]+\.[a-z]{2,}(?::\d+)?\/\S+$/i.test(url)) {
          throw new ValidationError('Die Adresse beginnt mit https:// (Beispiel: https://hc-ping.com/…).');
        }
        next.heartbeatUrl = url || undefined;
        break;
      }
      case 'arrivals':
        next.arrivals = value ? undefined : false;
        break;
      case 'privateSend':
        if (typeof value !== 'boolean') throw new ValidationError('Privat senden: an oder aus?');
        next.privateSend = value ? undefined : false;
        break;
      case 'running':
        if (typeof value !== 'boolean') throw new ValidationError('An oder aus?');
        next.running = value;
        break;
      case 'euro':
        next.euro = value === true || undefined;
        break;
      case 'keepAwake':
        if (typeof value !== 'boolean') throw new ValidationError('Wach halten: an oder aus?');
        next.keepAwake = value;
        break;
      case 'intervalSeconds':
        next.intervalSeconds = numberIn(value, 30, 3600, 'Das Prüfintervall muss zwischen 30 und 3600 Sekunden liegen.');
        break;
      case 'maxRebalancesPerDay':
        next.maxRebalancesPerDay = Math.floor(
          numberIn(value, 0, 1000, 'Die Rebalances pro Tag müssen zwischen 0 und 1000 liegen.'),
        );
        break;
      default:
        throw new ValidationError(`Unbekannte Einstellung: ${key}`);
    }
  }
  Object.assign(settings, next);
}

/** Deep copy of plain settings data (structuredClone needs a newer WebView than the app supports). */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function numberIn(value: unknown, min: number, max: number, message: string): number {
  // empty is not 0: for several settings 0 means "no limit"
  const parsed = typeof value === 'number' ? value : typedNumber(String(value ?? ''));
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new ValidationError(message);
  return parsed;
}
