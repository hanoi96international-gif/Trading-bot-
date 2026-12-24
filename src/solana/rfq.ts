// Offers of the traders behind Jupiter (RFQ, "JupiterZ"): a market maker names a fixed price for about a minute and
// trades from its own wallet, so funds and stocks without a pool can be bought too. Its transaction needs two
// signatures (the trader pays the fee and signs last), so it is not checked like a swap over a pool. A program on Solana
// can only use a signature of an account its instruction names: the wallet may be named in two known instructions
// alone, the one that opens its account for the token it buys and the "fill" with its own amounts. What the trader does
// for itself around it (Ondo's issues the shares in the same transaction) cannot touch the wallet then, and the
// simulation has to show the same.
import { bytesEqual, readU64, u64Bytes } from './base.ts';
import { SolanaGuardError } from './guard.ts';
import { ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, associatedTokenAddress } from './programs.ts';
import type { LookupTable, ParsedMessage } from './tx.ts';

/** Jupiter's order engine: settles an offer of a trader against the wallet that takes it. */
export const RFQ_PROGRAM = '61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH';
/** Instruction "fill" of the order engine. */
const FILL = Uint8Array.from([0xa8, 0x60, 0xb7, 0xa3, 0x5c, 0x0a, 0x28, 0xa0]);
/** fill: id, amount in, amount out, time it ends, fee (hundredths of a percent). */
const FILL_BYTES = 8 + 8 + 8 + 8 + 2;

export class SolanaRfqError extends Error {
  /** The traders of this token only answer at the hours of the exchange. */
  readonly closed: boolean;
  constructor(text: string, closed = false) {
    super(text);
    this.closed = closed;
  }
}

export interface RfqOrder {
  outAmount: bigint;
  /** What Jupiter keeps, contained in the amounts (hundredths of a percent). */
  feeBps?: number;
  requestId?: string;
  /** Base64, only when the order names the wallet that takes it. */
  transaction?: string;
  /** Seconds since 1970. */
  expireAt?: number;
  /** What both sides are worth at the market, by Jupiter (dollars). */
  usd?: { in: number; out: number };
}

/** Jupiter's answer to an order: only an offer of a trader counts (`swapType` "rfq"). */
export function parseRfqOrder(json: unknown): RfqOrder {
  const order = (json ?? {}) as Record<string, unknown>;
  const message = [order.errorMessage, order.error].find((text): text is string => typeof text === 'string' && text !== '');
  if (message && /market hours/i.test(message)) throw new SolanaRfqError('handeln gerade nicht (nur zu den Zeiten der US-Börse, Mo–Fr etwa 15:30 bis 22 Uhr)', true);
  if (typeof order.outAmount !== 'string' || !/^\d+$/.test(order.outAmount) || order.outAmount === '0' || order.swapType !== 'rfq') {
    throw new SolanaRfqError(!message || /quote|route/i.test(message) ? 'kein Angebot' : message.slice(0, 120));
  }
  const expireAt = Number(order.expireAt);
  const [inUsd, outUsd] = [Number(order.inUsdValue), Number(order.outUsdValue)];
  return {
    outAmount: BigInt(order.outAmount),
    ...(typeof order.feeBps === 'number' ? { feeBps: order.feeBps } : {}),
    ...(typeof order.requestId === 'string' ? { requestId: order.requestId } : {}),
    ...(typeof order.transaction === 'string' && order.transaction ? { transaction: order.transaction } : {}),
    ...(Number.isFinite(expireAt) && expireAt > 0 ? { expireAt } : {}),
    ...(inUsd > 0 && outUsd > 0 ? { usd: { in: inUsd, out: outUsd } } : {}),
  };
}

export interface RfqExpectation {
  owner: string;
  /** What is paid and bought: the mint of wrapped SOL for SOL. `native`: SOL of the wallet itself, not a wrapped token account. */
  input: { mint: string; program: string; native: boolean; amount: bigint };
  output: { mint: string; program: string; native: boolean; minimum: bigint };
  /** The wallet's token accounts: none may be in the transaction but the two of the trade. */
  accounts: Iterable<string>;
  /** The address lookup tables the transaction uses, as they are on the chain. */
  tables: readonly LookupTable[];
  /** Seconds since 1970. */
  now: number;
}

export interface RfqDeal {
  maker: string;
  /** What arrives, exactly. */
  out: bigint;
  /** Until when it can be settled (seconds since 1970). */
  expireAt: number;
  /** The trader's account the bought token comes from. */
  stock: string;
}

/** Every account of a transaction in the order its instructions count them; undefined when a table is missing. */
function allKeys(message: ParsedMessage, tables: readonly LookupTable[]): string[] | undefined {
  const writable: string[] = [];
  const readonly: string[] = [];
  for (const use of message.lookups) {
    const table = tables.find((entry) => entry.address === use.table);
    const pick = (indexes: readonly number[], into: string[]) => indexes.every((index) => table?.addresses[index] !== undefined && into.push(table.addresses[index]!) > 0);
    if (!pick(use.writable, writable) || !pick(use.readonly, readonly)) return undefined;
  }
  return [...message.staticKeys, ...writable, ...readonly];
}

/**
 * The wallet takes part in this transaction only with one "fill" of its own amounts (and by opening its account for the
 * token it buys); the trader pays the fee. Throws with the reason, else says who trades, what arrives and until when it
 * can be settled.
 */
export function checkRfqMessage(message: ParsedMessage, expect: RfqExpectation): RfqDeal {
  const refuse = (why: string): never => {
    throw new SolanaGuardError(`Das Angebot des Händlers ist nicht aufgebaut wie erwartet (${why}).`);
  };
  const { owner, input, output } = expect;
  if (message.numRequiredSignatures !== 2 || message.staticKeys[1] !== owner || message.staticKeys[0] === owner) refuse('Unterschriften');
  if (message.version === 1) refuse('Version');
  const keys = allKeys(message, expect.tables) ?? refuse('Adresstabellen');
  const maker = keys[0]!;
  const at = (index: number | undefined): string => (index === undefined ? refuse('Konten') : (keys[index] ?? refuse('Konten')));
  const own = (side: { mint: string; program: string; native: boolean }) => (side.native ? RFQ_PROGRAM : associatedTokenAddress(owner, side.mint, side.program));
  const payFrom = own(input);
  const payTo = own(output);
  for (const account of expect.accounts) if (account !== payFrom && account !== payTo && keys.includes(account)) refuse('ein anderes Konto dieser Wallet');
  let fill: Omit<RfqDeal, 'maker'> | undefined;
  let created = false;
  for (const instruction of message.instructions) {
    const program = at(instruction.programIdIndex);
    const accounts = instruction.accounts.map((index) => at(index));
    const { data } = instruction;
    // the trader's own business: without the wallet in it, it cannot use the wallet's signature
    if (program !== RFQ_PROGRAM && ![program, ...accounts].some((key) => key === owner || key === payFrom || key === payTo)) continue;
    if (program === ASSOCIATED_TOKEN_PROGRAM) {
      // "create if missing" for this wallet's account of the bought token
      const wanted = [owner, payTo, owner, output.mint, SYSTEM_PROGRAM, output.program];
      if (created || output.native || data.length !== 1 || data[0] !== 1 || accounts.length < 6 || wanted.some((key, i) => accounts[i] !== key)) refuse('Token-Konto');
      created = true;
      continue;
    }
    if (program !== RFQ_PROGRAM || fill) refuse('Programm');
    if (data.length < FILL_BYTES || !bytesEqual(data.slice(0, 8), FILL)) refuse('Anweisung');
    const wanted: (string | undefined)[] = [owner, maker, payFrom, undefined, payTo, undefined, input.mint, input.program, output.mint, output.program, SYSTEM_PROGRAM];
    if (accounts.length < wanted.length || wanted.some((key, i) => key !== undefined && accounts[i] !== key)) refuse('Konten');
    // the wallet signs once, as the taker, and is named nowhere else
    if (accounts.slice(1).includes(owner)) refuse('Konten');
    if (readU64(data, 8) !== input.amount) refuse('Betrag');
    const out = readU64(data, 16);
    if (out < output.minimum) throw new SolanaGuardError('Der Händler bietet jetzt weniger als das angezeigte Minimum. Bitte neu berechnen.');
    const expireAt = Number(readU64(data, 24));
    if (!(expireAt > expect.now)) throw new SolanaGuardError('Das Angebot des Händlers ist abgelaufen. Bitte neu berechnen.');
    if (expireAt > expect.now + 600) refuse('Ablauf');
    fill = { out, expireAt, stock: accounts[5]! };
  }
  if (!fill) return refuse('keine Anweisung');
  return { maker, ...fill };
}

/**
 * The same transaction with another amount out, only to simulate it: a trader without the token in stock gets it after
 * the wallet has signed, so the real one cannot be simulated before. With what lies there now, the simulation shows
 * what leaves the wallet and that the token arrives. Undefined if the amounts are not found exactly once.
 */
export function withAmountOut(messageBytes: Uint8Array, amountIn: bigint, out: bigint, instead: bigint): Uint8Array | undefined {
  const wanted = Uint8Array.from([...FILL, ...u64Bytes(amountIn), ...u64Bytes(out)]);
  const found: number[] = [];
  for (let at = 0; at + wanted.length <= messageBytes.length; at++) if (bytesEqual(messageBytes.subarray(at, at + wanted.length), wanted)) found.push(at);
  if (found.length !== 1) return undefined;
  const changed = Uint8Array.from(messageBytes);
  changed.set(u64Bytes(instead), found[0]! + 16);
  return changed;
}
