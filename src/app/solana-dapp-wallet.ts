// Solana wallet of the app's browser: answers the Wallet Standard requests (connect, signTransaction,
// signAndSendTransaction, signMessage) of Solana pages such as orca.so, raydium.io, jup.ag and PancakeSwap with the
// app's Solana key. A page's transaction cannot be decoded like an EVM call to a known router, so the wallet runs it
// in a simulation on the chain first and shows what it does to the wallet's SOL and tokens; it refuses transactions
// that would hand the wallet or one of its token accounts to someone else, and warns about allowances. Every
// transaction and message needs the user's OK in a dialog of the app.
import { formatUnits } from 'ethers';
import { decodeBase64, encodeBase64 } from '../solana/base.ts';
import { tokenText } from '../numbers.ts';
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
import { raydiumProgram } from '../solana/raydium-clmm.ts';
import { type RawAccount, sendSigned } from '../solana/rpc.ts';
import { type ParsedMessage, type ParsedTransaction, instructionPrograms, parseMessage, parseTransaction, transactionId } from '../solana/tx.ts';
import { plainLine, tokenName } from '../readable.ts';
import type { SolanaTokenInfo, SolanaWallet } from './solana-wallet.ts';
import { Questions } from './questions.ts';

/** What the dialog of the app shows (the same shape as the EVM side's). */
export interface SolanaConfirmRequest {
  title: string;
  lines: string[];
  warning?: string;
  action: string;
}

export interface SolanaDappHooks {
  /** The questions of all pages of the browser, one after the other; a wallet without it only orders its own. */
  questions?: Questions;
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
  [raydiumProgram('byreal')]: 'Byreal CLMM',
  [raydiumProgram('pancake')]: 'PancakeSwap CLMM',
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter',
  j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X: 'Jupiter Limit Order',
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'Meteora DLMM',
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: 'Meteora DAMM v2',
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: 'Metaplex',
};

/** Where paying in without getting a token back is usual (more liquidity for a position, an order). */
const DEX_PROGRAMS: ReadonlySet<string> = new Set(
  Object.entries(PROGRAM_NAMES).flatMap(([program, name]) => (/Orca|Raydium|Jupiter|Meteora|Byreal|PancakeSwap/.test(name) ? [program] : [])),
);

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

/** Fees and the deposit of a new account cost this much at most (lamports): no more than that is "giving". */
const SMALL_SOL = 10_000_000n;

/** The wallet pays with something and gets nothing for it. */
export function onlyGives(effects: Pick<DappEffects, 'solChange' | 'tokenChanges'>): boolean {
  const changes = [...effects.tokenChanges.values()];
  if (effects.solChange > 0n || changes.some((change) => change > 0n)) return false;
  return effects.solChange < -SMALL_SOL || changes.some((change) => change < 0n);
}

/** Starts with "advance nonce": such a transaction does not run out after a minute like others. */
export function usesNonce(message: Pick<ParsedMessage, 'staticKeys' | 'instructions'>): boolean {
  const first = message.instructions[0];
  if (!first || message.staticKeys[first.programIdIndex] !== SYSTEM_PROGRAM || first.data.length < 4) return false;
  return new DataView(first.data.buffer, first.data.byteOffset, 4).getUint32(0, true) === 4;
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
  if (text && !/[\u0000-\u0008\u000e-\u001f]/.test(text)) return text.length > 900 ? `${text.slice(0, 900)} … (gekürzt, ${text.length} Zeichen)` : text;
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
  const number = Number(formatUnits(value < 0n ? -value : value, decimals));
  return `${value < 0n ? '−' : '+'}${tokenText(number)}`;
}

export class SolanaDappWallet {
  private readonly questions: Questions;

  constructor(private readonly hooks: SolanaDappHooks) {
    this.questions = hooks.questions ?? new Questions();
  }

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
    return this.questions.ask(async () => {
      if (!(await this.hooks.confirm({ ...request, lines: request.lines.map(plainLine), ...(request.warning ? { warning: plainLine(request.warning) } : {}) }))) throw new SolanaDappError(SOLANA_USER_REJECTED, 'Abgelehnt.');
    });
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
        warnings.push(
          `In der Simulation scheitert die Transaktion (${simulationReason(simulation.err, simulation.logs)}). Was sie tut, ist deshalb unbekannt${sending ? '' : ', und die Seite kann sie später senden'}: Lehn sie ab, wenn die Seite dir nicht vertraut ist.`,
        );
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
      const infos = mints.length ? await wallet.tokens.info(mints).catch(() => new Map<string, SolanaTokenInfo>()) : new Map<string, SolanaTokenInfo>();
      for (const mint of mints) {
        const info = infos.get(mint);
        const decimals = info?.decimals ?? (await wallet.rpc.mintInfo(mint).catch(() => undefined))?.decimals;
        const change = effects.tokenChanges.get(mint)!;
        const short = `${mint.slice(0, 4)}…${mint.slice(-4)}`;
        // anybody can make a token and call it USDC
        const name = info ? `${tokenName(info.symbol)}${info.verified ? '' : ` (${short}, ungeprüfter Token)`}` : short;
        lines.push(`${name}: ${decimals === undefined ? `${change < 0n ? 'weniger' : 'mehr'}, Menge unbekannt` : amount(change, decimals)}`);
      }
      warnings.push(...effects.warnings);
      if (onlyGives(effects) && !programs.some((program) => DEX_PROGRAMS.has(program))) {
        warnings.push('ACHTUNG: Du gibst etwas her und bekommst nichts zurück. Lehn ab, wenn du nicht genau das wolltest.');
      }
    }
    if (usesNonce(message)) warnings.push('Diese Unterschrift verfällt nicht: Wer sie hat, kann sie auch viel später noch benutzen.');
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
      if (!(await sendSigned(wallet.rpc, signed))) this.hooks.log(`Browser (Solana): keine Antwort beim Senden, die Transaktion ist vielleicht trotzdem unterwegs: ${signature}`);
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
      lines: [`Seite: ${hostOf(origin)}`, `Wallet: ${wallet.address}`, ...messageText(message).split('\n')],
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
