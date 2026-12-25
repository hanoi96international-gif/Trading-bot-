// The accounts of the wallet. The first is the bot's: every bot, position and running operation belongs to it and it
// never changes while they run. Further accounts are for the wallet only (send, receive, pages): they come from the
// same seed phrase or from a private key of their own, and no bot ever touches them.
import { Mnemonic, Wallet, type JsonRpcApiProvider } from 'ethers';
import { SendLock } from '../chain.ts';
import { exportPrivateKey, solanaFromMnemonic, solanaFromPrivateKey } from '../solana/keys.ts';
import { WalletInputError, accountFromPrivateKey, accountFromSeed, parseSeedPhrase } from '../wallet.ts';
import type { KeyValueStorage } from './platform.ts';
import { type StoredAccount, type VaultKeys, packKeys, unpackKeys } from './vault-secret.ts';

/** What the wallet needs to know to act for an account: the bot's engine has it, and so has every further account. */
export interface WalletSigner {
  readonly address: string;
  signerOn(provider: JsonRpcApiProvider): Wallet;
  sendLock(chainId: string): SendLock;
}

export interface Account {
  address: string;
  name: string;
  /** The account of the bots. */
  bot: boolean;
  /** Address on Solana, if it has a key there. */
  solana?: string;
  /** Its number in the seed phrase; undefined: entered by its key. */
  index?: number;
}

const NAMES_KEY = 'kontonamen';
const ACTIVE_KEY = 'aktivesKonto';
export const MAX_ACCOUNTS = 20;
export const MAX_ACCOUNT_NAME = 24;

/** A further account, able to sign. Its sending order is its own, apart from the bot's. */
class SideAccount implements WalletSigner {
  private readonly locks = new Map<string, SendLock>();
  readonly address: string;
  private readonly wallet: Wallet;

  constructor(key: string) {
    this.wallet = new Wallet(key);
    this.address = this.wallet.address;
  }

  signerOn(provider: JsonRpcApiProvider): Wallet {
    return this.wallet.connect(provider);
  }

  sendLock(chainId: string): SendLock {
    let lock = this.locks.get(chainId);
    if (!lock) this.locks.set(chainId, (lock = new SendLock()));
    return lock;
  }
}

interface Hooks {
  vault: { load(): string | undefined | null; save(secret: string): void };
  storage: KeyValueStorage;
}

export class Accounts {
  private keys: VaultKeys | undefined;
  private readonly signers = new Map<string, SideAccount>();
  private found: Omit<Account, 'name'>[] = [];
  private names: Record<string, string> = {};
  private chosen: string | undefined;

  constructor(private readonly hooks: Hooks) {
    try {
      const names = JSON.parse(hooks.storage.get(NAMES_KEY) ?? '{}') as Record<string, unknown>;
      for (const [address, name] of Object.entries(names)) if (typeof name === 'string') this.names[address] = name;
    } catch {
      // the accounts get their usual names again
    }
    this.chosen = hooks.storage.get(ACTIVE_KEY) || undefined;
  }

  /** Reads the vault again (after the start, a setup or a change). Throws what the vault throws. */
  read(): void {
    const secret = this.hooks.vault.load();
    this.keys = secret ? unpackKeys(secret) : undefined;
    // (addresses are worked out here and once: the page asks for the accounts at every drawing, and a phone takes
    // a while to get an address from a key)
    const known = new Map(this.signers);
    this.signers.clear();
    for (const account of this.keys?.accounts ?? []) {
      const fresh = new SideAccount(account.evm);
      // one that stays keeps its order of sending
      const signer = known.get(fresh.address) ?? fresh;
      this.signers.set(signer.address, signer);
    }
    this.found = !this.keys?.evm
      ? []
      : [
          { address: accountFromPrivateKey(this.keys.evm).address, bot: true, solana: solanaOf(this.keys.solana), ...(this.keys.phrase ? { index: this.keys.phraseIndex ?? 0 } : {}) },
          ...(this.keys.accounts ?? []).map((account) => ({ address: accountFromPrivateKey(account.evm).address, bot: false, solana: solanaOf(account.solana), ...(account.index !== undefined ? { index: account.index } : {}) })),
        ];
  }

  list(): Account[] {
    return this.found.map((account, i) => ({ ...account, name: this.names[account.address] ?? (account.bot ? 'Bot-Konto' : `Konto ${i + 1}`) }));
  }

  /** The account the wallet shows and acts for. */
  active(): Account | undefined {
    const all = this.list();
    return all.find((account) => account.address === this.chosen) ?? all[0];
  }

  /** The signer of a further account; undefined for the bot's (its engine signs). */
  signer(address: string): WalletSigner | undefined {
    return this.signers.get(address);
  }

  choose(address: string): void {
    if (!this.list().some((account) => account.address === address)) throw new WalletInputError('Dieses Konto gibt es in der App nicht.');
    this.chosen = address;
    this.hooks.storage.set(ACTIVE_KEY, address);
  }

  rename(address: string, name: string): void {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, MAX_ACCOUNT_NAME);
    if (clean) this.names[address] = clean;
    else delete this.names[address];
    this.hooks.storage.set(NAMES_KEY, JSON.stringify(this.names));
  }

  /** Can the next account come from the wallet's own phrase? */
  hasPhrase(): boolean {
    return Boolean(this.keys?.phrase);
  }

  /** The next account of the wallet's phrase (the number after the highest one used). */
  addFromPhrase(): Account {
    const keys = this.require();
    if (!keys.phrase) throw new WalletInputError('Zu dieser Wallet kennt die App keine Seed-Phrase. Füge ein Konto mit seinem privaten Schlüssel hinzu.');
    const phrase = parseSeedPhrase(keys.phrase);
    const used = [keys.phraseIndex ?? 0, ...(keys.accounts ?? []).flatMap((account) => (account.index === undefined ? [] : [account.index]))];
    // (one that was entered by its key before is passed over: it would stand in the way for good)
    const known = new Set(this.list().map((account) => account.address));
    let index = Math.max(...used) + 1;
    while (known.has(accountFromSeed(phrase, index).address)) index++;
    return this.add({ evm: accountFromSeed(phrase, index).privateKey, solana: exportPrivateKey(solanaFromMnemonic(phrase, index)), index });
  }

  addFromKey(input: string): Account {
    return this.add({ evm: accountFromPrivateKey(input).privateKey });
  }

  /** Takes a further account out of the app. Its money stays where it is; without its key nobody reaches it. */
  remove(address: string): void {
    const keys = this.require();
    const rest = (keys.accounts ?? []).filter((account) => accountFromPrivateKey(account.evm).address !== address);
    if (rest.length === (keys.accounts ?? []).length) throw new WalletInputError('Nur weitere Konten lassen sich einzeln entfernen.');
    this.save({ ...keys, accounts: rest });
    this.rename(address, '');
    if (this.chosen === address) {
      this.chosen = undefined;
      this.hooks.storage.set(ACTIVE_KEY, '');
    }
  }

  /** The keys of one account, to be shown after fingerprint or PIN. */
  secretsOf(address: string): { evm: string; solana?: string } {
    const keys = this.require();
    const stored = [{ evm: keys.evm, solana: keys.solana }, ...(keys.accounts ?? [])].find((account) => accountFromPrivateKey(account.evm).address === address);
    if (!stored) throw new WalletInputError('Dieses Konto gibt es in der App nicht.');
    return { evm: accountFromPrivateKey(stored.evm).privateKey, ...(stored.solana ? { solana: stored.solana } : {}) };
  }

  /** The wallet's phrase, to be shown after fingerprint or PIN; undefined: the app does not know it. */
  phrase(): string | undefined {
    return this.require().phrase;
  }

  /** Forgets the phrase (it is on paper); the accounts stay. */
  forgetPhrase(): void {
    const { phrase: _phrase, phraseIndex: _index, ...keys } = this.require();
    this.save(keys);
  }

  /** Names and the choice, once the wallet is gone from the app (the vault is cleared elsewhere). */
  forgetAll(): void {
    this.keys = undefined;
    this.found = [];
    this.signers.clear();
    this.names = {};
    this.chosen = undefined;
    this.hooks.storage.remove(NAMES_KEY);
    this.hooks.storage.remove(ACTIVE_KEY);
  }

  private add(account: StoredAccount): Account {
    const keys = this.require();
    const { address } = accountFromPrivateKey(account.evm);
    if (this.list().some((known) => known.address === address)) throw new WalletInputError('Dieses Konto ist schon in der App.');
    if ((keys.accounts ?? []).length + 1 >= MAX_ACCOUNTS) throw new WalletInputError(`Mehr als ${MAX_ACCOUNTS} Konten nimmt die App nicht auf.`);
    this.save({ ...keys, accounts: [...(keys.accounts ?? []), account] });
    return this.list().find((known) => known.address === address)!;
  }

  private save(keys: VaultKeys): void {
    this.hooks.vault.save(packKeys(keys));
    this.read();
  }

  /** The keys as the vault has them now: what is written back must hold everything (a vault that cannot be read throws). */
  private require(): VaultKeys {
    this.read();
    if (!this.keys?.evm) throw new WalletInputError('Richte zuerst die Wallet in der App ein.');
    return this.keys;
  }
}

function solanaOf(key: string | undefined): string | undefined {
  if (!key) return undefined;
  try {
    return solanaFromPrivateKey(key).address;
  } catch {
    return undefined;
  }
}

/** Twelve new words from the device's own random numbers. */
export function newPhrase(): string {
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  try {
    return Mnemonic.fromEntropy(random).phrase;
  } finally {
    random.fill(0);
  }
}

/** Which words the user has to pick to show that the phrase is on paper: `count` different places, in order. */
export function quizPlaces(length: number, count = 3, random: () => number = Math.random): number[] {
  const places = Array.from({ length }, (_, i) => i);
  for (let i = places.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [places[i], places[j]] = [places[j]!, places[i]!];
  }
  return places.slice(0, count).sort((a, b) => a - b);
}
