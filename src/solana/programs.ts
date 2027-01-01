// Programs of Solana the wallet calls itself (transfers, token accounts, compute budget) and the well-known tokens.
import { concatBytes, encodeBase58, findProgramAddress, publicKeyBytes, readU64, u64Bytes } from './base.ts';
import type { Instruction } from './tx.ts';

export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const ASSOCIATED_TOKEN_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
export const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const MEMO_PROGRAM_V1 = 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo';

/** Wrapped SOL; the APIs name native SOL by this mint (Relay by the system program). */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
/** Dollar stablecoins on Solana: worth a dollar when Jupiter names no price (USDC, USDT, USDG, PYUSD, USD1). */
export const SOLANA_DOLLARS: ReadonlySet<string> = new Set([
  USDC_MINT,
  USDT_MINT,
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',
]);
/** Native SOL in the app (same as Relay): the address of the system program. */
export const NATIVE_SOL = SYSTEM_PROGRAM;
export const SOL_DECIMALS = 9;
/** Solana mainnet in Relay's numbering. */
export const RELAY_SOLANA_CHAIN_ID = 792703809;
/** Lamports a token account must hold to exist (165 bytes, rent exempt). */
export const TOKEN_ACCOUNT_RENT = 2_039_280n;
/** Base fee of one signature. */
export const SIGNATURE_FEE = 5_000n;

export function isTokenProgram(program: string): boolean {
  return program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM;
}

/** The token account of `owner` for `mint` that wallets use (associated token account). */
export function associatedTokenAddress(owner: string, mint: string, tokenProgram = TOKEN_PROGRAM): string {
  return findProgramAddress([publicKeyBytes(owner), publicKeyBytes(tokenProgram), publicKeyBytes(mint)], ASSOCIATED_TOKEN_PROGRAM)[0];
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

export function transferSol(from: string, to: string, lamports: bigint): Instruction {
  return {
    programId: SYSTEM_PROGRAM,
    keys: [
      { pubkey: from, isSigner: true, isWritable: true },
      { pubkey: to, isSigner: false, isWritable: true },
    ],
    data: concatBytes(u32(2), u64Bytes(lamports)),
  };
}

/** Creates the associated token account if it is missing (does nothing if it exists). */
export function createAssociatedTokenAccountIdempotent(payer: string, owner: string, mint: string, tokenProgram: string): Instruction {
  return {
    programId: ASSOCIATED_TOKEN_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedTokenAddress(owner, mint, tokenProgram), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Uint8Array.of(1),
  };
}

export function transferChecked(
  source: string,
  mint: string,
  destination: string,
  owner: string,
  amount: bigint,
  decimals: number,
  tokenProgram: string,
): Instruction {
  return {
    programId: tokenProgram,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: concatBytes(Uint8Array.of(12), u64Bytes(amount), Uint8Array.of(decimals)),
  };
}

/** Makes a wrapped SOL account's token amount follow its lamports (after SOL was sent into it). */
export function syncNative(account: string): Instruction {
  return { programId: TOKEN_PROGRAM, keys: [{ pubkey: account, isSigner: false, isWritable: true }], data: Uint8Array.of(17) };
}

/** Closes a token account; its lamports (for wrapped SOL also the SOL in it) go to `destination`. */
export function closeTokenAccount(account: string, destination: string, owner: string, tokenProgram = TOKEN_PROGRAM): Instruction {
  return {
    programId: tokenProgram,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.of(9),
  };
}

export function setComputeUnitLimit(units: number): Instruction {
  return { programId: COMPUTE_BUDGET_PROGRAM, keys: [], data: concatBytes(Uint8Array.of(2), u32(units)) };
}

export function setComputeUnitPrice(microLamports: bigint): Instruction {
  return { programId: COMPUTE_BUDGET_PROGRAM, keys: [], data: concatBytes(Uint8Array.of(3), u64Bytes(microLamports)) };
}

/**
 * The factor between a Token-2022 mint's amounts and those wallets show (extension `ScaledUiAmount`, type 25: authority
 * 32 bytes, multiplier f64, the time a new multiplier takes over i64, new multiplier f64; read on SPYx on 19.12.2026).
 * xStocks use it for splits and dividends (SPYx then 1.00977: 1 token in the account shows as 1.00977). Undefined for
 * every other mint (also Token-2022 without the extension).
 */
export function mintUiMultiplier(owner: string, data: Uint8Array, nowSec: number): number | undefined {
  if (owner !== TOKEN_2022_PROGRAM || data.length <= 166 || data[165] !== 1) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // after the base mint and its padding: the account type (1 = mint), then type-length-value extensions
  let at = 166;
  while (at + 4 <= data.length) {
    const type = view.getUint16(at, true);
    const length = view.getUint16(at + 2, true);
    const body = at + 4;
    if (body + length > data.length || (type === 0 && length === 0)) break;
    if (type === 25 && length >= 56) {
      const multiplier = view.getFloat64(body + 32, true);
      const switchAt = Number(view.getBigInt64(body + 40, true));
      const next = view.getFloat64(body + 48, true);
      const value = nowSec >= switchAt ? next : multiplier;
      return Number.isFinite(value) && value > 0 ? value : undefined;
    }
    at = body + length;
  }
  return undefined;
}

/** What a Token-2022 mint keeps of every transfer, in hundredths of a percent (extension type 1: the fee of now and the one that follows it, the higher one); 0 for every other mint. */
export function mintTransferFeeBps(owner: string, data: Uint8Array): number {
  if (owner !== TOKEN_2022_PROGRAM || data.length <= 166 || data[165] !== 1) return 0;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 166;
  while (at + 4 <= data.length) {
    const type = view.getUint16(at, true);
    const length = view.getUint16(at + 2, true);
    const body = at + 4;
    if (body + length > data.length || (type === 0 && length === 0)) break;
    if (type === 1 && length >= 108) return Math.max(view.getUint16(body + 88, true), view.getUint16(body + 106, true));
    at = body + length;
  }
  return 0;
}

/** A token's own account (its mint), not one that holds some of it: those of Token-2022 say which they are after the base account. */
export const isMintAccount = ({ owner, data }: { owner: string; data: Uint8Array }): boolean =>
  isTokenProgram(owner) && (data.length === 82 || (owner === TOKEN_2022_PROGRAM && data.length > 165 && data[165] === 1));

/** A single piece that cannot be divided: an NFT, such as a position of Orca or Raydium. */
export const isNftMint = (data: Uint8Array): boolean => data[44] === 0 && new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(36, true) === 1n;

/** Fields of a token account (165 bytes, also the base of a Token-2022 account). */
export interface TokenAccountData {
  mint: string;
  owner: string;
  amount: bigint;
  delegate?: string;
  closeAuthority?: string;
  /** 1 initialized, 2 frozen. */
  state: number;
}

/** Reads a token account (Token or Token-2022; extensions after byte 165 are ignored). */
export function parseTokenAccount(data: Uint8Array): TokenAccountData | undefined {
  if (data.length < 165) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const key = (offset: number) => encodeBase58(data.slice(offset, offset + 32));
  return {
    mint: key(0),
    owner: key(32),
    amount: readU64(data, 64),
    delegate: view.getUint32(72, true) === 1 ? key(76) : undefined,
    state: data[108],
    closeAuthority: view.getUint32(129, true) === 1 ? key(133) : undefined,
  };
}
