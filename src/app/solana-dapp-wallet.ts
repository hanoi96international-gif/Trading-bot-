// Solana wallet of the app's browser: answers the Wallet Standard requests (connect, signTransaction,
// signAndSendTransaction, signMessage) of Solana pages such as orca.so, raydium.io, jup.ag and PancakeSwap with the
// app's Solana key. A page's transaction cannot be decoded like an EVM call to a known router, so the wallet runs it
// in a simulation on the chain first and shows what it does to the wallet's SOL and tokens; it refuses transactions
// that would hand the wallet or one of its token accounts to someone else, and warns about allowances. Every
// transaction and message needs the user's OK in a dialog of the app.
import { formatUnits } from 'ethers';
import { decodeBase64, encodeBase64 } from '../solana/base.ts';
import { messageFee } from '../solana/guard.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  MEMO_PROGRAM,
  MEMO_PROGRAM_V1,
  SOL_DECIMALS,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  isTokenProgram,
  parseTokenAccount,
} from '../solana/programs.ts';
import type { RawAccount } from '../solana/rpc.ts';
import { type ParsedTransaction, instructionPrograms, parseMessage, parseTransaction, transactionId } from '../solana/tx.ts';
import type { SolanaWallet } from './solana-wallet.ts';

/** What the dialog of the app shows (the same shape as the EVM side's). */
export interface SolanaConfirmRequest {
  title: string;
  lines: string[];
  warning?: string;
  action: string;
}

export interface SolanaDappHooks {
  /** The app's Solana wallet, undefined until it is set up. */
  wallet(): SolanaWallet | undefined;
  /** Shows the dialog; resolves true if the user agreed. */
  confirm(request: SolanaConfirmRequest): Promise<boolean>;
  log(text: string, warning?: boolean): void;
}

/** Error codes of the Wallet Standard / Solana wallets (the same as EIP-1193's). */
export const SOLANA_USER_REJECTED = 4001;
export const SOLANA_UNAUTHORIZED = 4100;
export const SOLANA_UNSUPPORTED = 4200;
export const SOLANA_INVALID = -32602;

export class SolanaDappError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** Programs the dialog names (others are shown by their address). */
const PROGRAM_NAMES: Record<string, string> = {
  [SYSTEM_PROGRAM]: 'System',
  [TOKEN_PROGRAM]: 'Token',
  [TOKEN_2022_PROGRAM]: 'Token-2022',
  [ASSOCIATED_TOKEN_PROGRAM]: 'Token-Konten',
  [COMPUTE_BUDGET_PROGRAM]: 'Gebühr',
  [MEMO_PROGRAM]: 'Memo',
  [MEMO_PROGRAM_V1]: 'Memo',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca Whirlpools',
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'Raydium CLMM',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM',
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: 'Raydium CPMM',
  routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS: 'Raydium Router',
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter',
  j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X: 'Jupiter Limit Order',
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'Meteora DLMM',
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: 'Meteora DAMM v2',
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: 'Metaplex',
};

export function programName(program: string): string {
  return PROGRAM_NAMES[program] ?? `${program.slice(0, 4)}…${program.slice(-4)}`;
}

/** What a simulation did to the wallet: SOL and tokens by mint, things that are refused and things to look at twice. */
export interface DappEffects {
  /** Lamports (negative: paid), wrapped SOL of the wallet included. */
  solChange: bigint;
  tokenChanges: Map<string, bigint>;
  /** The transaction would take the wallet or one of its token accounts away: refused. */
  dangers: string[];
  warnings: string[];
}

/**
 * Compares the watched accounts before and after a simulation. `addresses[0]` is the wallet; the others are the
 * accounts the transaction can write. Only the wallet and token accounts that belong (or belonged) to it count.
 */
export function dappEffects(owner: string, addresses: string[], before: (RawAccount | undefined)[], after: (RawAccount | undefined)[]): DappEffects {
  const effects: DappEffects = { solChange: 0n, tokenChanges: new Map(), dangers: [], warnings: [] };
  const wallet = after[0];
  if (wallet && wallet.owner !== SYSTEM_PROGRAM) effects.dangers.push('Die Transaktion würde die Wallet einem Programm übergeben.');
  effects.solChange = (wallet?.lamports ?? 0n) - (before[0]?.lamports ?? 0n);
  for (let i = 1; i < addresses.length; i++) {
    const old = before[i] && isTokenProgram(before[i]!.owner) ? parseTokenAccount(before[i]!.data) : undefined;
    const now = after[i] && isTokenProgram(after[i]!.owner) ? parseTokenAccount(after[i]!.data) : undefined;
    const wasOurs = old?.owner === owner;
    const isOurs = now?.owner === owner;
    if (!wasOurs && !isOurs) continue;
    if (wasOurs && now && !isOurs) effects.dangers.push('Die Transaktion würde ein Token-Konto der Wallet jemand anderem geben.');
    if (isOurs && now!.delegate && now!.delegate !== old?.delegate) {
      effects.warnings.push(`Die Transaktion erlaubt ${now!.delegate.slice(0, 4)}…, Token der Wallet auszugeben (Delegate).`);
    }
    if (isOurs && now!.closeAuthority && now!.closeAuthority !== old?.closeAuthority && now!.closeAuthority !== owner) {
      effects.warnings.push('Die Transaktion erlaubt jemand anderem, ein Token-Konto der Wallet zu schließen.');
    }
    const mint = now?.mint ?? old!.mint;
    if (mint === WSOL_MINT) {
      effects.solChange += (after[i]?.lamports ?? 0n) - (before[i]?.lamports ?? 0n);
      continue;
    }
    const change = (isOurs ? now!.amount : 0n) - (wasOurs ? old!.amount : 0n);
    if (change !== 0n) effects.tokenChanges.set(mint, (effects.tokenChanges.get(mint) ?? 0n) + change);
  }
  return effects;
}

/** Text of a message for the dialog: as it is if it reads as text, else hex (shortened). */
export function messageText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = '';
  }
  // eslint-disable-next-line no-control-regex
  if (text && !/[\u0000-\u0008\u000e-\u001f]/.test(text)) return text.length > 600 ? `${text.slice(0, 600)}…` : text;
  const hex = [...bytes.slice(0, 64)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `0x${hex}${bytes.length > 64 ? '…' : ''} (${bytes.length} Byte, kein Text)`;
}

/** True if the bytes are a Solana transaction or its message: signing them as a "message" would sign a transaction. */
export function looksLikeTransaction(bytes: Uint8Array): boolean {
  for (const parse of [parseMessage, parseTransaction]) {
    try {
      parse(bytes);
      return true;
    } catch {
      // not this form
    }
  }
  return false;
}

function bytesOf(param: unknown, name: string): Uint8Array {
  const text = (param as Record<string, unknown> | null)?.[name];
  if (typeof text !== 'string' || !text) throw new SolanaDappError(SOLANA_INVALID, `${name} fehlt.`);
  try {
    return decodeBase64(text);
  } catch {
    throw new SolanaDappError(SOLANA_INVALID, `${name} ist kein Base64.`);
  }
}

function amount(value: bigint, decimals: number): string {
  const text = Number(formatUnits(value < 0n ? -value : value, decimals)).toLocaleString('de-DE', { maximumSignificantDigits: 6 });
  return `${value < 0n ? '−' : '+'}${text}`;
}

export class SolanaDappWallet {
  /** One dialog at a time (pages send several transactions at once). */
  private dialogs: Promise<unknown> = Promise.resolve();

  constructor(private readonly hooks: SolanaDappHooks) {}

  /** One request of a page (method without the "solana_" prefix); throws SolanaDappError. */
  async handle(method: string, param: unknown, origin: string): Promise<unknown> {
    switch (method) {
      case 'connect': {
        const wallet = this.requireWallet();
        return { address: wallet.address };
      }
      case 'account': {
        const wallet = this.hooks.wallet();
        return wallet ? { address: wallet.address } : null;
      }
      case 'disconnect':
        return null;
      case 'signTransaction':
        return { transaction: encodeBase64(await this.signTransaction(bytesOf(param, 'transaction'), origin, false)) };
      case 'signAndSendTransaction':
        return { signature: await this.signAndSend(bytesOf(param, 'transaction'), origin) };
      case 'signMessage':
        return { signature: encodeBase64(await this.signMessage(bytesOf(param, 'message'), origin)) };
      default:
        throw new SolanaDappError(SOLANA_UNSUPPORTED, `solana_${method} unterstützt die App nicht.`);
    }
  }

  private requireWallet(): SolanaWallet {
    const wallet = this.hooks.wallet();
    if (!wallet) {
      throw new SolanaDappError(SOLANA_UNAUTHORIZED, 'Die App hat noch keine Solana-Wallet. Richte sie in der Übersicht unter „Solana“ ein.');
    }
    return wallet;
  }

  private ask(request: SolanaConfirmRequest): Promise<void> {
    const run = this.dialogs.then(async () => {
      if (!(await this.hooks.confirm(request))) throw new SolanaDappError(SOLANA_USER_REJECTED, 'Abgelehnt.');
    });
    this.dialogs = run.catch(() => undefined);
    return run;
  }

  /** Checks, simulates and shows the transaction; signs the wallet's slot after the user's OK. */
  private async signTransaction(bytes: Uint8Array, origin: string, sending: boolean): Promise<Uint8Array> {
    const wallet = this.requireWallet();
    let transaction: ParsedTransaction;
    try {
      transaction = parseTransaction(bytes);
    } catch (error) {
      throw new SolanaDappError(SOLANA_INVALID, `Die Transaktion ist nicht lesbar: ${(error as Error).message}`);
    }
    const { message } = transaction;
    const signers = message.staticKeys.slice(0, message.numRequiredSignatures);
    if (!signers.includes(wallet.address)) throw new SolanaDappError(SOLANA_INVALID, 'Die Transaktion ist nicht für diese Wallet.');

    const programs = [...new Set(instructionPrograms(message))];
    const lines = [`Seite: ${hostOf(origin)}`, `Programme: ${programs.map(programName).join(', ')}`];
    const warnings: string[] = [];
    if (message.staticKeys[0] !== wallet.address) lines.push(`Zahler der Gebühr: ${message.staticKeys[0]!.slice(0, 4)}… (nicht diese Wallet)`);
    else lines.push(`Gebühr: etwa ${formatUnits(messageFee(message), SOL_DECIMALS)} SOL`);
    if (signers.length > 1) lines.push(`Weitere Unterschriften: ${signers.length - 1} (von der Seite)`);

    // what it does to the wallet: the wallet and every account the transaction can write, before and after
    const writable = await wallet.writableAccounts(message).catch(() => [] as string[]);
    const watched = [wallet.address, ...writable.filter((address) => address !== wallet.address)];
    let effects: DappEffects | undefined;
    try {
      const [before, simulation] = await Promise.all([wallet.rpc.accounts(watched), wallet.rpc.simulate(bytes, watched)]);
      if (simulation.err) {
        warnings.push(`In der Simulation scheitert die Transaktion (${simulationReason(simulation.err, simulation.logs)}).`);
      } else {
        effects = dappEffects(wallet.address, watched, before, simulation.accounts);
      }
    } catch (error) {
      warnings.push(`Die Simulation ging nicht (${(error as Error).message}); was die Transaktion tut, ist unbekannt.`);
    }
    if (effects?.dangers.length) {
      this.hooks.log(`Browser (Solana): Transaktion von ${hostOf(origin)} abgelehnt: ${effects.dangers.join(' ')}`, true);
      throw new SolanaDappError(SOLANA_USER_REJECTED, effects.dangers.join(' '));
    }
    if (effects) {
      lines.push(`SOL: ${amount(effects.solChange, SOL_DECIMALS)}`);
      const mints = [...effects.tokenChanges.keys()];
      const infos = mints.length ? await wallet.tokens.info(mints).catch(() => new Map()) : new Map();
      for (const mint of mints) {
        const info = infos.get(mint);
        const decimals = info?.decimals ?? (await wallet.rpc.mintInfo(mint).catch(() => undefined))?.decimals ?? 0;
        lines.push(`${info?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`}: ${amount(effects.tokenChanges.get(mint)!, decimals)}`);
      }
      warnings.push(...effects.warnings);
    }
    const unknown = programs.filter((program) => !PROGRAM_NAMES[program]);
    if (unknown.length) warnings.push(`Programme, die die App nicht kennt: ${unknown.map(programName).join(', ')}.`);
    await this.ask({
      title: sending ? 'Solana-Transaktion senden?' : 'Solana-Transaktion unterschreiben?',
      lines,
      warning: warnings.join(' ') || undefined,
      action: sending ? 'Senden' : 'Unterschreiben',
    });
    return wallet.signOwn(transaction);
  }

  private async signAndSend(bytes: Uint8Array, origin: string): Promise<string> {
    const wallet = this.requireWallet();
    const signed = await this.signTransaction(bytes, origin, true);
    const empty = parseTransaction(signed).signatures.some((signature) => signature.every((byte) => byte === 0));
    if (empty) throw new SolanaDappError(SOLANA_INVALID, 'Der Transaktion fehlt eine Unterschrift der Seite.');
    const signature = transactionId(signed);
    try {
      await wallet.rpc.send(signed);
    } catch (error) {
      throw new SolanaDappError(-32603, `Senden fehlgeschlagen: ${(error as Error).message}`);
    }
    this.hooks.log(`Browser (Solana): Transaktion von ${hostOf(origin)} gesendet: ${signature}`);
    return signature;
  }

  private async signMessage(message: Uint8Array, origin: string): Promise<Uint8Array> {
    const wallet = this.requireWallet();
    if (looksLikeTransaction(message)) {
      throw new SolanaDappError(SOLANA_INVALID, 'Die „Nachricht“ ist eine Transaktion. So etwas unterschreibt die App nicht als Nachricht.');
    }
    await this.ask({
      title: 'Nachricht unterschreiben?',
      lines: [`Seite: ${hostOf(origin)}`, `Wallet: ${wallet.address}`, messageText(message)],
      warning: 'Unterschreibe nur, was du verstehst. Eine Nachricht bewegt kein Geld, kann aber als Anmeldung gelten.',
      action: 'Unterschreiben',
    });
    return wallet.signMessage(message);
  }
}

function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

function simulationReason(err: unknown, logs: string[]): string {
  const line = [...logs].reverse().find((entry) => /Error Message:|Error: |failed:|insufficient/i.test(entry));
  const text = line?.replace(/^Program log: /, '') ?? JSON.stringify(err);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}
