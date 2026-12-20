// Solana transactions in wire format: read (legacy and v0), build (legacy), sign. Only what the wallet of the app needs.
import {
  SolanaFormatError,
  bytesEqual,
  concatBytes,
  decodeBase58,
  decodeCompactU16,
  encodeBase58,
  encodeCompactU16,
  publicKeyBytes,
} from './base.ts';
import { type SolanaKeypair, signBytes } from './keys.ts';

export interface AccountMeta {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

export interface Instruction {
  programId: string;
  keys: AccountMeta[];
  data: Uint8Array;
}

export interface CompiledInstruction {
  programIdIndex: number;
  /** Indexes into the static keys, then the writable and readonly keys of the lookup tables. */
  accounts: number[];
  data: Uint8Array;
}

export interface LookupTableUse {
  table: string;
  writable: number[];
  readonly: number[];
}

/**
 * Settings of a version 1 message (SIMD-0385): they replace the compute budget instructions. The priority fee is a
 * total in lamports (not a price per unit).
 */
export interface V1Config {
  priorityFee?: bigint;
  computeUnitLimit?: number;
  loadedAccountsDataSize?: number;
  heapSize?: number;
}

export interface ParsedMessage {
  version: 'legacy' | 0 | 1;
  /** Version 1 only. */
  config?: V1Config;
  numRequiredSignatures: number;
  numReadonlySigned: number;
  numReadonlyUnsigned: number;
  staticKeys: string[];
  recentBlockhash: string;
  instructions: CompiledInstruction[];
  lookups: LookupTableUse[];
}

export interface ParsedTransaction {
  signatures: Uint8Array[];
  /** The bytes that are signed. */
  messageBytes: Uint8Array;
  message: ParsedMessage;
}

const SIGNATURE_BYTES = 64;
/** A transaction may have at most 1232 bytes (IPv6 MTU minus headers). */
export const MAX_TRANSACTION_BYTES = 1232;

class Reader {
  offset = 0;
  constructor(readonly bytes: Uint8Array) {}
  byte(): number {
    const value = this.bytes[this.offset++];
    if (value === undefined) throw new SolanaFormatError('Transaktion zu kurz.');
    return value;
  }
  take(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) throw new SolanaFormatError('Transaktion zu kurz.');
    const out = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return out;
  }
  length(): number {
    const [value, size] = decodeCompactU16(this.bytes, this.offset);
    this.offset += size;
    return value;
  }
  key(): string {
    return encodeBase58(this.take(32));
  }
}

/** First byte of a version 1 message (and of a version 1 transaction, whose signatures follow the message). */
export const V1_PREFIX = 0x81;
/** Bits of the config mask of a version 1 message the app knows (priority fee takes bits 0 and 1). */
const V1_PRIORITY_FEE = 0b11;
const V1_COMPUTE_UNIT_LIMIT = 0b100;
const V1_LOADED_ACCOUNTS = 0b1000;
const V1_HEAP_SIZE = 0b10000;
const V1_KNOWN_BITS = 0b11111;

/** A version 1 message (SIMD-0385): no lookup tables, fixed-size counts, settings instead of compute budget calls. */
function readV1Message(reader: Reader): ParsedMessage {
  const numRequiredSignatures = reader.byte();
  const numReadonlySigned = reader.byte();
  const numReadonlyUnsigned = reader.byte();
  const maskBytes = reader.take(4);
  const mask = new DataView(maskBytes.buffer, maskBytes.byteOffset, 4).getUint32(0, true);
  if (mask & ~V1_KNOWN_BITS) throw new SolanaFormatError('Die Transaktion nutzt Einstellungen, die die App nicht kennt.');
  const fee = mask & V1_PRIORITY_FEE;
  if (fee !== 0 && fee !== V1_PRIORITY_FEE) throw new SolanaFormatError('Die Gebühr der Transaktion ist ungültig angegeben.');
  const recentBlockhash = reader.key();
  const instructionCount = reader.byte();
  const staticKeys = Array.from({ length: reader.byte() }, () => reader.key());
  const u32 = () => {
    const bytes = reader.take(4);
    return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  };
  const config: V1Config = {};
  if (fee) {
    const bytes = reader.take(8);
    config.priorityFee = new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true);
  }
  if (mask & V1_COMPUTE_UNIT_LIMIT) config.computeUnitLimit = u32();
  if (mask & V1_LOADED_ACCOUNTS) config.loadedAccountsDataSize = u32();
  if (mask & V1_HEAP_SIZE) config.heapSize = u32();
  const headers = Array.from({ length: instructionCount }, () => {
    const programIdIndex = reader.byte();
    const accountCount = reader.byte();
    const length = reader.take(2);
    return { programIdIndex, accountCount, dataLength: length[0] | (length[1] << 8) };
  });
  const instructions = headers.map(
    (header): CompiledInstruction => ({
      programIdIndex: header.programIdIndex,
      accounts: Array.from(reader.take(header.accountCount)),
      data: reader.take(header.dataLength),
    }),
  );
  return { version: 1, config, numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned, staticKeys, recentBlockhash, instructions, lookups: [] };
}

function readMessage(reader: Reader): ParsedMessage {
  let version: ParsedMessage['version'] = 'legacy';
  let first = reader.byte();
  if (first & 0x80) {
    const number = first & 0x7f;
    if (number === 1) return readV1Message(reader);
    if (number !== 0) throw new SolanaFormatError(`Transaktionsversion ${number} kennt die App nicht.`);
    version = 0;
    first = reader.byte();
  }
  const numRequiredSignatures = first;
  const numReadonlySigned = reader.byte();
  const numReadonlyUnsigned = reader.byte();
  const staticKeys = Array.from({ length: reader.length() }, () => reader.key());
  const recentBlockhash = reader.key();
  const instructions = Array.from({ length: reader.length() }, (): CompiledInstruction => {
    const programIdIndex = reader.byte();
    const accounts = Array.from(reader.take(reader.length()));
    const data = reader.take(reader.length());
    return { programIdIndex, accounts, data };
  });
  const lookups: LookupTableUse[] = [];
  if (version === 0) {
    const count = reader.length();
    for (let i = 0; i < count; i++) {
      const table = reader.key();
      const writable = Array.from(reader.take(reader.length()));
      const readonly = Array.from(reader.take(reader.length()));
      lookups.push({ table, writable, readonly });
    }
  }
  return { version, numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned, staticKeys, recentBlockhash, instructions, lookups };
}

function checkParsed(message: ParsedMessage): ParsedMessage {
  if (message.numRequiredSignatures === 0 || message.numRequiredSignatures > message.staticKeys.length) {
    throw new SolanaFormatError('Die Transaktion nennt keinen gültigen Zahler.');
  }
  for (const instruction of message.instructions) {
    if (instruction.programIdIndex >= message.staticKeys.length) throw new SolanaFormatError('Programm einer Anweisung fehlt.');
    if (message.version === 1 && instruction.accounts.some((index) => index >= message.staticKeys.length)) {
      throw new SolanaFormatError('Konto einer Anweisung fehlt.');
    }
  }
  return message;
}

export function parseMessage(bytes: Uint8Array): ParsedMessage {
  const reader = new Reader(bytes);
  const message = readMessage(reader);
  if (reader.offset !== bytes.length) throw new SolanaFormatError('Unerwartete Daten am Ende der Transaktion.');
  return checkParsed(message);
}

export function parseTransaction(bytes: Uint8Array): ParsedTransaction {
  if (bytes[0] === V1_PREFIX) {
    // version 1: the message first, then exactly one signature per required signer (no count in front)
    const reader = new Reader(bytes);
    const message = checkParsed(readMessage(reader));
    const messageBytes = bytes.slice(0, reader.offset);
    const signatures = Array.from({ length: message.numRequiredSignatures }, () => reader.take(SIGNATURE_BYTES));
    if (reader.offset !== bytes.length) throw new SolanaFormatError('Unerwartete Daten am Ende der Transaktion.');
    return { signatures, messageBytes, message };
  }
  const [count, size] = decodeCompactU16(bytes, 0);
  const signatures: Uint8Array[] = [];
  let offset = size;
  for (let i = 0; i < count; i++) {
    if (offset + SIGNATURE_BYTES > bytes.length) throw new SolanaFormatError('Transaktion zu kurz.');
    signatures.push(bytes.slice(offset, offset + SIGNATURE_BYTES));
    offset += SIGNATURE_BYTES;
  }
  const messageBytes = bytes.slice(offset);
  const message = parseMessage(messageBytes);
  if (message.version === 1) throw new SolanaFormatError('Transaktion der Version 1 im falschen Format.');
  if (signatures.length !== message.numRequiredSignatures) {
    throw new SolanaFormatError('Die Zahl der Unterschriften passt nicht zur Transaktion.');
  }
  return { signatures, messageBytes, message };
}

export function serializeTransaction(signatures: Uint8Array[], messageBytes: Uint8Array): Uint8Array {
  // version 1 puts the signatures behind the message, without a count
  if (messageBytes[0] === V1_PREFIX) return concatBytes(messageBytes, ...signatures);
  return concatBytes(encodeCompactU16(signatures.length), ...signatures, messageBytes);
}

/** Program of each instruction (programs always are static keys, never from a lookup table). */
export function instructionPrograms(message: ParsedMessage): string[] {
  return message.instructions.map((instruction) => message.staticKeys[instruction.programIdIndex]);
}

/** True if the static key at `index` is writable (lookup table keys are not covered here). */
export function isStaticWritable(message: ParsedMessage, index: number): boolean {
  const signers = message.numRequiredSignatures;
  if (index < signers) return index < signers - message.numReadonlySigned;
  return index < message.staticKeys.length - message.numReadonlyUnsigned;
}

/**
 * Signs as `pair`: the key must be one of the required signers. All other signatures must already be there (a
 * transaction of an API that needs a second signer it has not given cannot be sent).
 */
export function signTransaction(transaction: ParsedTransaction, pair: SolanaKeypair): Uint8Array {
  const { message } = transaction;
  const index = message.staticKeys.slice(0, message.numRequiredSignatures).indexOf(pair.address);
  if (index < 0) throw new SolanaFormatError('Die Transaktion ist nicht für diese Wallet.');
  const empty = new Uint8Array(SIGNATURE_BYTES);
  const signatures = transaction.signatures.map((signature, i) => {
    if (i === index) return signBytes(pair, transaction.messageBytes);
    if (bytesEqual(signature, empty)) throw new SolanaFormatError('Die Transaktion braucht eine weitere Unterschrift, die fehlt.');
    return signature;
  });
  return serializeTransaction(signatures, transaction.messageBytes);
}

/**
 * Adds the signature of `pair` (a second signer the app made itself, e.g. the mint of a new position NFT) and leaves
 * the others as they are; the wallet signs last with `signTransaction`.
 */
export function addSignature(transaction: ParsedTransaction, pair: SolanaKeypair): ParsedTransaction {
  const { message } = transaction;
  const index = message.staticKeys.slice(0, message.numRequiredSignatures).indexOf(pair.address);
  if (index < 0) throw new SolanaFormatError('Dieser Schlüssel muss die Transaktion nicht unterschreiben.');
  const signatures = transaction.signatures.map((signature, i) => (i === index ? signBytes(pair, transaction.messageBytes) : signature));
  return parseTransaction(serializeTransaction(signatures, transaction.messageBytes));
}

/** First signature, which is the id of the transaction (base58). */
export function transactionId(signed: Uint8Array): string {
  return encodeBase58(parseTransaction(signed).signatures[0]);
}

/** Unsigned transaction with empty signatures (for a simulation or to sign later). */
export function unsignedTransaction(messageBytes: Uint8Array): Uint8Array {
  const message = parseMessage(messageBytes);
  return serializeTransaction(
    Array.from({ length: message.numRequiredSignatures }, () => new Uint8Array(SIGNATURE_BYTES)),
    messageBytes,
  );
}

/** Legacy message: payer first, then writable signers, readonly signers, writable and readonly other accounts. */
export function compileLegacyMessage(payer: string, instructions: Instruction[], recentBlockhash: string): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean; order: number }>();
  let order = 0;
  const add = (pubkey: string, signer: boolean, writable: boolean) => {
    publicKeyBytes(pubkey);
    const known = metas.get(pubkey);
    if (known) {
      known.signer ||= signer;
      known.writable ||= writable;
    } else {
      metas.set(pubkey, { signer, writable, order: order++ });
    }
  };
  add(payer, true, true);
  for (const instruction of instructions) {
    for (const key of instruction.keys) add(key.pubkey, key.isSigner, key.isWritable);
    add(instruction.programId, false, false);
  }
  const rank = (meta: { signer: boolean; writable: boolean }) => (meta.signer ? (meta.writable ? 0 : 1) : meta.writable ? 2 : 3);
  const keys = [...metas.entries()].sort(([a, ma], [b, mb]) => {
    if (a === payer) return -1;
    if (b === payer) return 1;
    return rank(ma) - rank(mb) || ma.order - mb.order;
  });
  const index = new Map(keys.map(([key], i) => [key, i]));
  const numRequiredSignatures = keys.filter(([, meta]) => meta.signer).length;
  const numReadonlySigned = keys.filter(([, meta]) => meta.signer && !meta.writable).length;
  const numReadonlyUnsigned = keys.filter(([, meta]) => !meta.signer && !meta.writable).length;
  const parts: Uint8Array[] = [
    Uint8Array.of(numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned),
    encodeCompactU16(keys.length),
    ...keys.map(([key]) => decodeBase58(key)),
    publicKeyBytes(recentBlockhash),
    encodeCompactU16(instructions.length),
  ];
  for (const instruction of instructions) {
    const accounts = instruction.keys.map((key) => index.get(key.pubkey)!);
    parts.push(
      Uint8Array.of(index.get(instruction.programId)!),
      encodeCompactU16(accounts.length),
      Uint8Array.from(accounts),
      encodeCompactU16(instruction.data.length),
      instruction.data,
    );
  }
  return concatBytes(...parts);
}

/** An address lookup table: its address and the addresses it holds. */
export interface LookupTable {
  address: string;
  addresses: string[];
}

/**
 * Accounts the transaction may write: the static ones marked writable and the writable entries of its lookup tables
 * (`tables` must hold every table it uses). Only these can change when it runs.
 */
export function writableAccounts(message: ParsedMessage, tables: LookupTable[]): Set<string> {
  const out = new Set<string>();
  message.staticKeys.forEach((key, index) => {
    if (isStaticWritable(message, index)) out.add(key);
  });
  for (const lookup of message.lookups) {
    const table = tables.find((entry) => entry.address === lookup.table);
    if (!table) throw new SolanaFormatError(`Lookup-Tabelle ${lookup.table} fehlt.`);
    for (const index of lookup.writable) {
      const address = table.addresses[index];
      if (address === undefined) throw new SolanaFormatError(`Lookup-Tabelle ${lookup.table} hat keinen Eintrag ${index}.`);
      out.add(address);
    }
  }
  return out;
}

/** Reads an address lookup table account (56-byte header, then 32 bytes per address). */
export function parseLookupTable(address: string, data: Uint8Array): LookupTable | undefined {
  if (data.length < 56 || (data.length - 56) % 32 !== 0) return undefined;
  if (new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true) !== 1) return undefined;
  const addresses: string[] = [];
  for (let offset = 56; offset < data.length; offset += 32) addresses.push(encodeBase58(data.slice(offset, offset + 32)));
  return { address, addresses };
}

/**
 * Version 0 message: signers and programs stay static, every other account found in one of `tables` is loaded from
 * it (smaller transaction). Without tables it equals the legacy message in a v0 frame.
 */
export function compileV0Message(payer: string, instructions: Instruction[], recentBlockhash: string, tables: LookupTable[]): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean; program: boolean; order: number }>();
  let order = 0;
  const add = (pubkey: string, signer: boolean, writable: boolean, program: boolean) => {
    publicKeyBytes(pubkey);
    const known = metas.get(pubkey);
    if (known) {
      known.signer ||= signer;
      known.writable ||= writable;
      known.program ||= program;
    } else {
      metas.set(pubkey, { signer, writable, program, order: order++ });
    }
  };
  add(payer, true, true, false);
  for (const instruction of instructions) {
    for (const key of instruction.keys) add(key.pubkey, key.isSigner, key.isWritable, false);
    add(instruction.programId, false, false, true);
  }
  // accounts that come from a table: no signer, no program, found in a table (the first that has it)
  const looked = new Map<string, { table: number; index: number }>();
  for (const [key, meta] of metas) {
    if (meta.signer || meta.program) continue;
    for (let t = 0; t < tables.length; t++) {
      const index = tables[t].addresses.indexOf(key);
      if (index >= 0 && index < 256) {
        looked.set(key, { table: t, index });
        break;
      }
    }
  }
  const rank = (meta: { signer: boolean; writable: boolean }) => (meta.signer ? (meta.writable ? 0 : 1) : meta.writable ? 2 : 3);
  const staticKeys = [...metas.entries()]
    .filter(([key]) => !looked.has(key))
    .sort(([a, ma], [b, mb]) => {
      if (a === payer) return -1;
      if (b === payer) return 1;
      return rank(ma) - rank(mb) || ma.order - mb.order;
    });
  const index = new Map(staticKeys.map(([key], i) => [key, i]));
  const uses = tables.map((table) => ({ table: table.address, writable: [] as [string, number][], readonly: [] as [string, number][] }));
  for (const [key, place] of looked) (metas.get(key)!.writable ? uses[place.table].writable : uses[place.table].readonly).push([key, place.index]);
  const used = uses.filter((use) => use.writable.length || use.readonly.length);
  let next = staticKeys.length;
  for (const use of used) for (const [key] of use.writable) index.set(key, next++);
  for (const use of used) for (const [key] of use.readonly) index.set(key, next++);
  if (next > 256) throw new SolanaFormatError('Zu viele Konten für eine Transaktion.');
  const numRequiredSignatures = staticKeys.filter(([, meta]) => meta.signer).length;
  const numReadonlySigned = staticKeys.filter(([, meta]) => meta.signer && !meta.writable).length;
  const numReadonlyUnsigned = staticKeys.filter(([, meta]) => !meta.signer && !meta.writable).length;
  const parts: Uint8Array[] = [
    Uint8Array.of(0x80, numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned),
    encodeCompactU16(staticKeys.length),
    ...staticKeys.map(([key]) => decodeBase58(key)),
    publicKeyBytes(recentBlockhash),
    encodeCompactU16(instructions.length),
  ];
  for (const instruction of instructions) {
    const accounts = instruction.keys.map((key) => index.get(key.pubkey)!);
    parts.push(
      Uint8Array.of(index.get(instruction.programId)!),
      encodeCompactU16(accounts.length),
      Uint8Array.from(accounts),
      encodeCompactU16(instruction.data.length),
      instruction.data,
    );
  }
  parts.push(encodeCompactU16(used.length));
  for (const use of used) {
    parts.push(
      decodeBase58(use.table),
      encodeCompactU16(use.writable.length),
      Uint8Array.from(use.writable.map(([, i]) => i)),
      encodeCompactU16(use.readonly.length),
      Uint8Array.from(use.readonly.map(([, i]) => i)),
    );
  }
  return concatBytes(...parts);
}
