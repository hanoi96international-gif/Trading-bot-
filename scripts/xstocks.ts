// Which tokens on the EVM chains are genuine xStocks (Backed), by arithmetic instead of a list of somebody else. Backed's
// factories stand at the same address on every chain and make each token with CREATE2: Its address follows from its name,
// its symbol and the day it was made; that of a wrapped one from its name, its symbol and the xStock inside. Only Backed
// can call them, so a token whose address comes out right can only be theirs, and a name alone never gets one in:
// DexScreener has dozens of "Tesla xStock" nobody at Backed has ever seen. For scripts/pool-verzeichnis.ts.
import { keccak_256 } from '@noble/hashes/sha3';
import { AbiCoder, type AbstractProvider, getBytes, getCreate2Address, solidityPackedKeccak256, toUtf8String } from 'ethers';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';

const coder = AbiCoder.defaultAbiCoder();
/** Makes the plain ones: a proxy whose making already names the token. */
const PLAIN = {
  factory: '0x9768d3956a850913fb74594ebf40dff9b5b576f3',
  admin: '0x696c685a02a1fc6e2aacbe26cd6695f4f4a6a085',
  /** The logic contracts so far; the one of today is read from the factory. */
  logics: ['0x767c5ce691107e14a17c522fde50f31b3923edeb', '0xd865ce1b07540b5ede20e8298f48da69770fe22e', '0x65c40d624af3b18c109fbf87b7deff34cdc5f19b', '0x5027afed284620ff196a6fed1a608a5258900df9'],
  /** Where its code holds that of the proxy (in hex digits after 0x). */
  codeAt: 5674,
};
/** Makes the wrapped ones since the spring of 2026; the proxy starts out empty, so its code is always the same. */
const WRAPPED = { factory: '0x28b40fc9dde267a91ed739961042ca34d5a1db2a', codeHash: '0x7e31be795a415b24c55156bdb7a6a8284a587227c5e3899702748659310534c0' };
/** Made the wrapped ones before. */
const OLDER = { factory: '0x3dd6fbdecb1dee5ebeb883b12c6da4d20f45f148', admin: '0xe39fffffb0795c99869ba4bcfe3fd1759d2f0cc7', logic: '0x14f37168ab9eafcd94d5b142a00e6e9b261bad48', codeAt: 4880 };
/** The proxy's code (OpenZeppelin's TransparentUpgradeableProxy) is so many hex digits long. */
const CODE_LENGTH = 7_870;
const DAY = 86_400;
/** How often a token's multiplier may move: a day, since the summer of 2026 a week. */
const PERIODS = [DAY, 7 * DAY];
/** No xStock was made for an EVM chain before the 1st of April 2025. */
const FIRST_DAY = Date.UTC(2025, 3, 1) / 1000;

/** The hash of the proxy's code with what follows it. The code is the same each time, so it is hashed only once. */
const codeHasher = (code: string): ((rest: Uint8Array) => Uint8Array) => {
  const begun = keccak_256.create().update(getBytes(`0x${code}`));
  return (rest) => begun.clone().update(rest).digest();
};
const packed = (...texts: string[]): string => solidityPackedKeccak256(texts.map(() => 'string'), texts);
const at = (factory: string, salt: string, codeHash: Uint8Array): string => getCreate2Address(factory, salt, codeHash).toLowerCase();
/** In what a plain token is made with, the day stands behind so many bytes. */
const DAY_AT = 228;

export class XstockMakers {
  readonly #plain: (rest: Uint8Array) => Uint8Array;
  readonly #older: (rest: Uint8Array) => Uint8Array;
  readonly #logics: readonly string[];
  /** What was found out already: a token has the same address on every chain. */
  readonly #days = new Map<string, number | undefined>();
  constructor(plain: string, older: string, logics: readonly string[]) {
    this.#plain = codeHasher(plain);
    this.#older = codeHasher(older);
    this.#logics = logics;
  }
  /** Reads the factories' code on a chain that has them. */
  static async read(node: AbstractProvider): Promise<XstockMakers> {
    const [plain, older, logic] = await Promise.all([node.getCode(PLAIN.factory), node.getCode(OLDER.factory), node.call({ to: PLAIN.factory, data: '0x2f3a3d5d' })]);
    const cut = (code: string, from: number): string => {
      const part = code.slice(2 + from, 2 + from + CODE_LENGTH);
      if (part.length !== CODE_LENGTH || !part.startsWith('6080604052')) throw new Error('Die Fabrik der xStocks antwortet anders als erwartet');
      return part;
    };
    const today = `0x${logic.slice(26).toLowerCase()}`;
    return new XstockMakers(cut(plain, PLAIN.codeAt), cut(older, OLDER.codeAt), [...new Set([...PLAIN.logics, today])]);
  }
  /** What a plain token of that name is made with, the day left open. */
  #making(name: string, symbol: string, logic: string, period: number): Uint8Array {
    const data = `0x7544e6b3${coder.encode(['string', 'string', 'uint256', 'uint256', 'uint256'], [name, symbol, period, 0, 0]).slice(2)}`;
    return getBytes(coder.encode(['address', 'address', 'bytes'], [logic, PLAIN.admin, data]));
  }
  /** The day the token was made, if Backed made it. */
  made(address: string, name: string, symbol: string, now = Date.now() / 1000): number | undefined {
    const key = `${address.toLowerCase()} ${name} ${symbol}`;
    if (!this.#days.has(key)) this.#days.set(key, this.#search(address.toLowerCase(), name, symbol, now));
    return this.#days.get(key);
  }
  #search(address: string, name: string, symbol: string, now: number): number | undefined {
    const found = new Set([...this.#days.values()].filter((day) => day !== undefined));
    const days = [...found, ...Array.from({ length: Math.max(0, Math.ceil((now - FIRST_DAY) / DAY)) }, (_, at) => FIRST_DAY + at * DAY).filter((day) => !found.has(day))];
    // (thousands of days, logics and periods: written out, only the day changes from one try to the next)
    const wanted = getBytes(address);
    const making = new Uint8Array(85);
    making[0] = 0xff;
    making.set(getBytes(PLAIN.factory), 1);
    making.set(getBytes(packed(name, symbol)), 21);
    for (const period of PERIODS) {
      for (const logic of this.#logics) {
        const rest = this.#making(name, symbol, logic, period);
        const word = new DataView(rest.buffer, rest.byteOffset + DAY_AT, 32);
        for (const day of days) {
          if (day > now) continue;
          word.setUint32(28, day);
          making.set(this.#plain(rest), 53);
          const made = keccak_256(making);
          if (wanted.every((byte, index) => byte === made[index + 12])) return day;
        }
      }
    }
    return undefined;
  }
  /** Whether this is the wrapped form of the xStock inside (which has to be genuine itself). */
  wraps(address: string, name: string, symbol: string, inside: string): boolean {
    if (at(WRAPPED.factory, solidityPackedKeccak256(['string', 'string', 'address'], [name, symbol, inside]), getBytes(WRAPPED.codeHash)) === address.toLowerCase()) return true;
    const data = `0x077f224a${coder.encode(['string', 'string', 'address'], [name, symbol, inside]).slice(2)}`;
    return at(OLDER.factory, packed(name, symbol), this.#older(getBytes(coder.encode(['address', 'address', 'bytes'], [OLDER.logic, OLDER.admin, data])))) === address.toLowerCase();
  }
}

export interface NamedToken {
  address: string;
  /** Exactly as the contract writes them. */
  name: string;
  symbol: string;
  /** Missing where the contract says none. */
  decimals?: number;
}
const text = (hex: string): string => {
  try { return String(coder.decode(['string'], hex)[0]); } catch {}
  try { return hex.length === 66 ? toUtf8String(hex.replace(/(00)+$/, '')) : ''; } catch { return ''; }
};

/** Those of the tokens Backed made; a wrapped one with the xStock inside. */
export async function genuineXstocks(node: Pick<AbstractProvider, 'call'>, makers: XstockMakers, tokens: readonly NamedToken[]): Promise<(NamedToken & { inside?: NamedToken })[]> {
  const out: (NamedToken & { inside?: NamedToken })[] = [];
  const genuine = ({ address, name, symbol }: NamedToken): boolean => makers.made(address, name, symbol) !== undefined;
  const wrapped = tokens.filter(({ name, symbol }) => /^wrapped /i.test(name) && symbol.startsWith('w'));
  const insides = new Map<string, NamedToken>();
  for (let from = 0; from < wrapped.length; from += 100) {
    const part = wrapped.slice(from, from + 100);
    const assets = decodeAggregate3(await node.call({ to: MULTICALL3, data: aggregate3Data(part.map(({ address: to }) => ({ to, data: '0x38d52e0f' }))) }), part.length) ?? [];
    const held = part.flatMap((token, index) => (assets[index]?.success && assets[index]!.returnData.length === 66 ? [{ token, inside: `0x${assets[index]!.returnData.slice(26).toLowerCase()}` }] : []));
    if (!held.length) continue;
    const names = decodeAggregate3(await node.call({ to: MULTICALL3, data: aggregate3Data(held.flatMap(({ inside: to }) => [{ to, data: '0x06fdde03' }, { to, data: '0x95d89b41' }])) }), held.length * 2) ?? [];
    held.forEach(({ token, inside }, index) => insides.set(token.address, { address: inside, name: text(names[index * 2]?.returnData ?? '0x'), symbol: text(names[index * 2 + 1]?.returnData ?? '0x') }));
  }
  for (const token of tokens) {
    const inside = insides.get(token.address);
    if (inside ? makers.wraps(token.address, token.name, token.symbol, inside.address) && genuine(inside) : /xstock/i.test(token.name) && genuine(token)) out.push(inside ? { ...token, inside } : token);
  }
  return out;
}
