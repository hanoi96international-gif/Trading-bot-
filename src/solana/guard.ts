// Checks a Solana transaction an API built (swap, bridge) before the wallet signs it: who pays, which programs it
// calls, and what the simulation does to the wallet's accounts. A Solana transaction cannot be decoded like an EVM
// call to a known router, so the wallet compares its accounts before and after a simulation on the chain.
import type { RawAccount } from './rpc.ts';
import { WSOL_MINT, parseTokenAccount } from './programs.ts';
import { COMPUTE_BUDGET_PROGRAM, SIGNATURE_FEE, SYSTEM_PROGRAM as SYSTEM, isTokenProgram as isToken } from './programs.ts';
import { instructionPrograms, type ParsedMessage } from './tx.ts';

/** Fee the transaction pays: 5000 lamports per signature and the priority fee (unit price × unit limit). */
export function messageFee(message: ParsedMessage): bigint {
  let limit: bigint | undefined;
  let price = 0n;
  let others = 0;
  for (const instruction of message.instructions) {
    const data = instruction.data;
    if (message.staticKeys[instruction.programIdIndex] !== COMPUTE_BUDGET_PROGRAM) {
      others++;
      continue;
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data[0] === 2 && data.length >= 5) limit = BigInt(view.getUint32(1, true));
    if (data[0] === 3 && data.length >= 9) price = view.getBigUint64(1, true);
  }
  const units = limit ?? BigInt(Math.min(1_400_000, 200_000 * others));
  return SIGNATURE_FEE * BigInt(message.numRequiredSignatures) + (price * units + 999_999n) / 1_000_000n;
}

/** The check refused the transaction (text for the user). */
export class SolanaGuardError extends Error {}

export interface GuardExpectation {
  owner: string;
  /** Programs the transaction may call directly. */
  programs: ReadonlySet<string>;
  /** Mint that may leave the wallet (undefined: SOL, `none`: nothing but the fee); a list for several tokens. */
  spend?: { mint?: string; amount: bigint } | { mint?: string; amount: bigint }[] | 'none';
  /** Mint that must arrive (undefined mint: SOL) and the minimum. */
  receive?: { mint?: string; minimum: bigint };
  /** Most SOL the wallet may pay on top of a SOL amount it spends: fees and new token accounts (rent). */
  maxSolCost: bigint;
  /** Fee of the transaction (see `messageFee`): counts as paid when SOL must arrive. */
  networkFee: bigint;
}

export interface GuardResult {
  /** Change of the wallet's SOL (lamports, negative = paid). */
  solChange: bigint;
  /** Change per mint over all token accounts of the wallet that were watched. */
  tokenChanges: Map<string, bigint>;
}

/**
 * Static checks: the wallet pays, signs alone (or with keys the app made for this transaction, `extraSigners`) and
 * only known programs are called.
 */
export function checkMessage(message: ParsedMessage, owner: string, programs: ReadonlySet<string>, extraSigners: string[] = []): void {
  if (message.staticKeys[0] !== owner) throw new SolanaGuardError('Die Transaktion lässt nicht diese Wallet zahlen.');
  const signers = message.staticKeys.slice(1, message.numRequiredSignatures);
  if (message.numRequiredSignatures !== 1 + extraSigners.length || signers.some((key) => !extraSigners.includes(key))) {
    throw new SolanaGuardError('Die Transaktion braucht weitere Unterschriften; die App unterschreibt nur allein.');
  }
  const unknown = instructionPrograms(message).filter((program) => !programs.has(program));
  if (unknown.length) throw new SolanaGuardError(`Die Transaktion ruft ein unbekanntes Programm auf (${[...new Set(unknown)].join(', ')}).`);
}

/**
 * Compares the watched accounts before and after the simulation. `addresses[0]` must be the wallet itself, the rest
 * its token accounts (also those that do not exist yet).
 */
export function checkSimulation(
  addresses: string[],
  before: (RawAccount | undefined)[],
  after: (RawAccount | undefined)[],
  expect: GuardExpectation,
): GuardResult {
  if (addresses[0] !== expect.owner || after.length !== addresses.length) {
    throw new SolanaGuardError('Die Simulation hat nicht alle Konten der Wallet gezeigt.');
  }
  const wallet = after[0];
  if (wallet && wallet.owner !== SYSTEM) throw new SolanaGuardError('Die Transaktion würde die Wallet einem Programm übergeben.');
  let solChange = (wallet?.lamports ?? 0n) - (before[0]?.lamports ?? 0n);
  const tokenChanges = new Map<string, bigint>();
  let newRent = 0n;
  for (let i = 1; i < addresses.length; i++) {
    if (!before[i] && after[i] && parseTokenAccount(after[i]!.data)?.mint !== WSOL_MINT) newRent += after[i]!.lamports;
    const old = before[i] && isToken(before[i]!.owner) ? parseTokenAccount(before[i]!.data) : undefined;
    const now = after[i] && isToken(after[i]!.owner) ? parseTokenAccount(after[i]!.data) : undefined;
    if (now) {
      if (now.owner !== expect.owner) throw new SolanaGuardError('Die Transaktion würde ein Token-Konto der Wallet jemand anderem geben.');
      if (now.delegate && now.delegate !== old?.delegate) {
        throw new SolanaGuardError('Die Transaktion würde jemandem erlauben, Token der Wallet auszugeben.');
      }
      if (now.closeAuthority && now.closeAuthority !== old?.closeAuthority) {
        throw new SolanaGuardError('Die Transaktion würde jemandem erlauben, ein Token-Konto der Wallet zu schließen.');
      }
    }
    const mint = now?.mint ?? old?.mint;
    if (!mint) continue;
    if (mint === WSOL_MINT) {
      // wrapped SOL is SOL of the wallet: all lamports of the account count (amount and rent come back on closing)
      solChange += (after[i]?.lamports ?? 0n) - (before[i]?.lamports ?? 0n);
      continue;
    }
    // a closed account (wrapped SOL after a swap) has 0; its lamports went back to the wallet
    const change = (now?.amount ?? 0n) - (old?.amount ?? 0n);
    tokenChanges.set(mint, (tokenChanges.get(mint) ?? 0n) + change);
  }

  const spends = expect.spend === 'none' || expect.spend === undefined ? [] : Array.isArray(expect.spend) ? expect.spend : [expect.spend];
  const spentSol = spends.find((entry) => entry.mint === undefined)?.amount ?? 0n;
  if (-solChange > spentSol + expect.maxSolCost) {
    throw new SolanaGuardError(`Die Transaktion würde mehr SOL kosten als erwartet (${-solChange} statt höchstens ${spentSol + expect.maxSolCost} Lamports).`);
  }
  for (const [mint, change] of tokenChanges) {
    if (change >= 0n) continue;
    const allowed = spends.find((entry) => entry.mint === mint)?.amount ?? 0n;
    if (-change > allowed) throw new SolanaGuardError('Die Transaktion würde mehr Token aus der Wallet nehmen als angegeben.');
  }
  if (expect.receive) {
    // SOL that arrives: the change plus what the wallet paid for the fee and new token accounts
    const got =
      expect.receive.mint === undefined ? solChange + spentSol + expect.networkFee + newRent : (tokenChanges.get(expect.receive.mint) ?? 0n);
    if (got < expect.receive.minimum) {
      throw new SolanaGuardError('In der Simulation käme weniger an als das angezeigte Minimum. Bitte neu berechnen.');
    }
  }
  return { solChange, tokenChanges };
}
