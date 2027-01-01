// Reading account data and writing instruction data of Solana programs (little-endian, Borsh-like).
import { concatBytes, encodeBase58, publicKeyBytes } from './base.ts';
import { sha256 } from '@noble/hashes/sha256';

/** Fixed-size fields of an account at known offsets; throws on data that is too short. */
export class Layout {
  private readonly view: DataView;

  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  private need(offset: number, size: number): void {
    if (offset + size > this.data.length) throw new RangeError(`Konto zu kurz (${this.data.length} Bytes, gelesen bis ${offset + size})`);
  }

  u8(offset: number): number {
    this.need(offset, 1);
    return this.data[offset];
  }

  u16(offset: number): number {
    this.need(offset, 2);
    return this.view.getUint16(offset, true);
  }

  u32(offset: number): number {
    this.need(offset, 4);
    return this.view.getUint32(offset, true);
  }

  i32(offset: number): number {
    this.need(offset, 4);
    return this.view.getInt32(offset, true);
  }

  i64(offset: number): bigint {
    this.need(offset, 8);
    return this.view.getBigInt64(offset, true);
  }

  u64(offset: number): bigint {
    this.need(offset, 8);
    return this.view.getBigUint64(offset, true);
  }

  u128(offset: number): bigint {
    this.need(offset, 16);
    return this.view.getBigUint64(offset, true) | (this.view.getBigUint64(offset + 8, true) << 64n);
  }

  i128(offset: number): bigint {
    const value = this.u128(offset);
    return value >= 1n << 127n ? value - (1n << 128n) : value;
  }

  key(offset: number): string {
    this.need(offset, 32);
    return encodeBase58(this.data.subarray(offset, offset + 32));
  }

  /** True if the 8 bytes at the start are this discriminator. */
  is(discriminator: Uint8Array): boolean {
    if (this.data.length < 8) return false;
    for (let i = 0; i < 8; i++) if (this.data[i] !== discriminator[i]) return false;
    return true;
  }
}

/** Anchor's 8-byte discriminator of an instruction ("global:<name>") or account ("account:<Name>"). */
export function anchorDiscriminator(kind: 'global' | 'account', name: string): Uint8Array {
  return sha256(new TextEncoder().encode(`${kind}:${name}`)).slice(0, 8);
}

/** Instruction data: discriminator, then the arguments in order. */
export class Writer {
  private readonly parts: Uint8Array[] = [];

  bytes(value: Uint8Array): this {
    this.parts.push(value);
    return this;
  }

  u8(value: number): this {
    return this.bytes(Uint8Array.of(value));
  }

  bool(value: boolean): this {
    return this.u8(value ? 1 : 0);
  }

  u16(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new RangeError('u16 außerhalb des Bereichs');
    const out = new Uint8Array(2);
    new DataView(out.buffer).setUint16(0, value, true);
    return this.bytes(out);
  }

  i64(value: bigint): this {
    if (value < -(1n << 63n) || value >= 1n << 63n) throw new RangeError('i64 außerhalb des Bereichs');
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigInt64(0, value, true);
    return this.bytes(out);
  }

  i32(value: number): this {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setInt32(0, value, true);
    return this.bytes(out);
  }

  u64(value: bigint): this {
    if (value < 0n || value >= 1n << 64n) throw new RangeError('u64 außerhalb des Bereichs');
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, value, true);
    return this.bytes(out);
  }

  u128(value: bigint): this {
    if (value < 0n || value >= 1n << 128n) throw new RangeError('u128 außerhalb des Bereichs');
    const out = new Uint8Array(16);
    const view = new DataView(out.buffer);
    view.setBigUint64(0, value & ((1n << 64n) - 1n), true);
    view.setBigUint64(8, value >> 64n, true);
    return this.bytes(out);
  }

  key(address: string): this {
    return this.bytes(publicKeyBytes(address));
  }

  /** Borsh Option: 0, or 1 and the value. */
  option<T>(value: T | undefined, write: (writer: this, value: T) => void): this {
    if (value === undefined) return this.u8(0);
    this.u8(1);
    write(this, value);
    return this;
  }

  done(): Uint8Array {
    return concatBytes(...this.parts);
  }
}

/** Big-endian i32 (Raydium's seeds of tick arrays). */
export function i32BigEndian(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, false);
  return out;
}
