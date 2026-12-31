// The app's backup: settings, positions with their profit and loss, bots and the history in one encrypted file. The
// private keys are not in it: the wallet is entered anew on the new phone, then the file brings back the rest. What
// was under way when it was saved (an open rebalance, a signed transaction, leftovers in the wallet) is left out on the
// way back: the chain has moved on since, and an old step must never run again.
import { PASSWORD_ITERATIONS, fromBase64, passwordKey, random, seal, toBase64, unseal, type Sealed } from './web-vault.ts';
import { type AppSettings, stateKey } from './settings.ts';
import { APPROVALS_KEY } from './approvals.ts';
import { botStateKey, learnerKey } from './bot-runner.ts';
import type { KeyValueStorage } from './platform.ts';
import type { BasketRun, BotAction, PoolMove } from '../bots.ts';

export const BACKUP_AT_KEY = 'letzteSicherung';
export const MIN_BACKUP_PASSWORD = 8;
const APP = 'Conan Money';
const PURPOSE = 'conan-money backup';
const SETTINGS_KEY = 'einstellungen';

/** Entries that are the same for every wallet; those of a position, a bot or a month are added by their ids. */
const FIXED_KEYS = [
  SETTINGS_KEY,
  'protokoll',
  'beendet',
  'solanaPositions',
  'solanaRemoved',
  'solanaEnded',
  'walletHistory',
  'gesamtwertVerlauf',
  'walletChains',
  'stablecoinWaechter',
  'steuer',
  'myVaults',
  'poolfinder3',
  'poolFavorites',
  'adressbuch',
  'empfaenger',
  'kontonamen',
  'eigeneToken',
  'versteckteToken',
  APPROVALS_KEY,
];

export class BackupError extends Error {}

/** The file: everything but the frame is sealed with the password. */
interface BackupFile {
  app: typeof APP;
  format: 1;
  created: string;
  salt: string;
  iterations: number;
  sealed: Sealed;
}

export interface BackupContent {
  createdAt: number;
  appVersion: string;
  address: string;
  solana?: string;
  /** Storage entries by key. */
  data: Record<string, string>;
}

/** What a backup holds, for the question before it is brought back. */
export interface BackupSummary {
  positions: number;
  bots: number;
  transactions: number;
}

/** Keys of the storage a backup of these settings takes. */
export function backupKeys(settings: AppSettings, address: string, ledgerKeys: readonly string[]): string[] {
  return [
    ...FIXED_KEYS,
    `entfernt:${address.toLowerCase()}`,
    ...settings.slots.map((slot) => stateKey(slot.id)),
    ...(settings.bots ?? []).flatMap((bot) => [botStateKey(bot.id), learnerKey(bot.id)]),
    ...ledgerKeys,
  ];
}

export function collectBackup(
  storage: KeyValueStorage,
  settings: AppSettings,
  wallet: { address: string; solana?: string },
  ledgerKeys: readonly string[],
  appVersion: string,
  now = Date.now(),
): BackupContent {
  const data: Record<string, string> = {};
  for (const key of new Set(backupKeys(settings, wallet.address, ledgerKeys))) {
    const text = storage.get(key);
    if (text !== undefined) data[key] = text;
  }
  return { createdAt: now, appVersion, address: wallet.address, ...(wallet.solana ? { solana: wallet.solana } : {}), data };
}

export async function sealBackup(content: BackupContent, password: string, iterations = PASSWORD_ITERATIONS): Promise<string> {
  if (password.length < MIN_BACKUP_PASSWORD) throw new BackupError(`Das Passwort braucht mindestens ${MIN_BACKUP_PASSWORD} Zeichen.`);
  const salt = random(16);
  const key = await passwordKey(password, salt, iterations);
  const file: BackupFile = {
    app: APP,
    format: 1,
    created: new Date(content.createdAt).toISOString(),
    salt: toBase64(salt),
    iterations,
    sealed: await seal(key, new TextEncoder().encode(JSON.stringify(content)), PURPOSE),
  };
  return JSON.stringify(file);
}

export async function openBackup(text: string, password: string): Promise<BackupContent> {
  let file: Partial<BackupFile>;
  try {
    file = JSON.parse(text) as Partial<BackupFile>;
  } catch {
    throw new BackupError('Das ist keine Sicherung von Conan Money.');
  }
  if (file?.app !== APP || typeof file.salt !== 'string' || !file.sealed) throw new BackupError('Das ist keine Sicherung von Conan Money.');
  if (file.format !== 1) throw new BackupError('Diese Sicherung stammt aus einer neueren Version der App. Bitte die App zuerst aktualisieren.');
  const iterations = Number(file.iterations);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000) throw new BackupError('Die Sicherung ist beschädigt.');
  let plain: Uint8Array;
  try {
    plain = await unseal(await passwordKey(password, fromBase64(file.salt), iterations), file.sealed, PURPOSE);
  } catch {
    throw new BackupError('Das Passwort passt nicht (oder die Datei ist beschädigt).');
  }
  const content = JSON.parse(new TextDecoder().decode(plain)) as BackupContent;
  if (typeof content?.address !== 'string' || typeof content.data !== 'object' || !content.data) throw new BackupError('Die Sicherung ist beschädigt.');
  return content;
}

function parse(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? 'null') as unknown;
  } catch {
    return null;
  }
}

const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

export function backupSummary(content: BackupContent): BackupSummary {
  const settings = parse(content.data[SETTINGS_KEY]) as Partial<AppSettings> | null;
  return {
    positions: count(settings?.slots) + count(parse(content.data.solanaPositions)),
    bots: count(settings?.bots),
    transactions: Object.keys(content.data)
      .filter((key) => key.startsWith('kassenbuch/'))
      .reduce((sum, key) => sum + count(parse(content.data[key])), 0),
  };
}

export function summaryText({ positions, bots, transactions }: BackupSummary): string {
  return [
    positions === 1 ? '1 Position' : `${positions} Positionen`,
    bots === 1 ? '1 Bot' : `${bots} Bots`,
    transactions === 1 ? '1 Transaktion' : `${transactions.toLocaleString('de-DE')} Transaktionen`,
  ].join(', ');
}

/** The state of a position on the chain it was saved in the middle of something: only what stays true is kept. */
export function settledState(text: string): string {
  const state = parse(text) as Record<string, unknown> | null;
  if (!state || typeof state !== 'object') return text;
  const { rebalance: _open, payout: _payout, exited: _exited, outOfRangeSince: _since, doubt: _doubt, rewardCarry: _carry, ...rest } = state;
  return JSON.stringify({ ...rest, leftover0: '0', leftover1: '0' });
}

/** Solana positions without their open jobs; one that was only being opened has no position to come back to. */
export function settledSolana(text: string): string {
  const slots = parse(text);
  if (!Array.isArray(slots)) return text;
  return JSON.stringify(
    (slots as Record<string, unknown>[])
      .filter((slot) => slot && typeof slot === 'object' && slot.mint)
      .map(({ job: _job, exitAsked: _asked, leftoverA: _a, leftoverB: _b, retryAt: _retry, failures: _failures, lastError: _error, flowFrom: _flow, flowEarned: _earned, costs: _costs, doubt: _doubt, ...slot }) => slot),
  );
}

/**
 * A bot's state without what it was in the middle of: a move of the pool switcher would open a position with money of
 * the wallet, a buy that waited would be sent at the price of long ago, and the rest of a basket has most likely been
 * bought by the other phone since. What it only looks up (a transaction that was
 * out, a bridge on its way) and what it holds stays. A move left out is named in the bot's history.
 */
export function settledBot(text: string, savedAt: number): string {
  const state = parse(text) as Record<string, unknown> | null;
  if (!state || typeof state !== 'object') return text;
  const { move, run, pending: _pending, toSwap: _swaps, armedAt: _armed, trade, note: _note, ...rest } = state;
  const history = Array.isArray(rest.history) ? (rest.history as BotAction[]) : [];
  const left = move as PoolMove | undefined;
  const told: BotAction[] = left
    ? [{ at: savedAt, test: false, ok: false, text: `Umzug ${left.title} war beim Sichern noch nicht fertig und wird nicht fortgesetzt. Sieh nach, ob die neue Position da ist oder die Token im Wallet liegen.` }]
    : [];
  if ((run as BasketRun | undefined)?.parts?.some((part) => part.state === 'open')) {
    told.push({ at: savedAt, test: false, ok: false, text: 'Ein Kauf des Korbs war beim Sichern noch nicht fertig und wird nicht fortgesetzt, damit nichts doppelt gekauft wird. Der nächste Kauf kommt zum gewohnten Termin.' });
  }
  return JSON.stringify({
    ...rest,
    // a sale that waited goes on: it only sells what the bot still holds
    ...((trade as { action?: string } | undefined)?.action === 'exit' ? { trade } : {}),
    history: [...told, ...history],
  });
}

/**
 * Writes a backup into the storage in one go. The bot stays off and the other bots halted until the user looked: a
 * price order that has bought since the backup would buy again.
 */
export function restoreBackup(storage: KeyValueStorage, content: BackupContent, address: string, solana?: string): void {
  if (content.address.toLowerCase() !== address.toLowerCase()) {
    throw new BackupError(`Diese Sicherung gehört zu einer anderen Wallet (${content.address}). Trage zuerst deren Schlüssel in die App ein.`);
  }
  const settings = parse(content.data[SETTINGS_KEY]) as AppSettings | null;
  if (settings?.version !== 2 || !Array.isArray(settings.slots)) throw new BackupError('Die Sicherung enthält keine lesbaren Einstellungen.');
  const allowed = new Set(backupKeys(settings, address, Object.keys(content.data).filter((key) => /^kassenbuch(-offen|\/\d{4}-\d{2})?$/.test(key))));
  const entries = Object.entries(content.data).filter(([key, value]) => allowed.has(key) && typeof value === 'string');
  const states = new Set(settings.slots.map((slot) => stateKey(slot.id)));
  const bots = new Set((settings.bots ?? []).map((bot) => botStateKey(bot.id)));
  for (const [key, value] of entries) {
    if (key === SETTINGS_KEY) continue;
    if (states.has(key)) storage.set(key, settledState(value));
    else if (bots.has(key)) storage.set(key, settledBot(value, content.createdAt));
    else if (key === 'solanaPositions') {
      // without the same Solana wallet these are someone else's
      if (content.solana && content.solana === solana) storage.set(key, settledSolana(value));
    } else storage.set(key, value);
  }
  // last: the settings name everything else
  storage.set(SETTINGS_KEY, JSON.stringify({ ...settings, running: false, ...(settings.bots?.length ? { botsHalted: true } : {}) }));
}

/** "Conan-Money-Sicherung-2026-12-22.json" */
export function backupName(now = Date.now()): string {
  const date = new Date(now);
  return `Conan-Money-Sicherung-${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}.json`;
}
