// The simplest questions to contracts, written and read by hand: one or two words in, one or two out. The finder and the
// prices ask them by the thousand (which pool has this pair, its price, its liquidity, a balance), and with a contract object
// of ethers each took a phone about a millisecond of pure arithmetic (1 January 2027: the APR by range came after 20 seconds
// and more, and the processor never rested). Errors are those of ethers (isDefinite, isNoAnswer in apr.ts and chain.ts).
import { type Contract, type Interface, type Provider, getAddress, makeError } from 'ethers';
import type { AtBlock, PoolContract } from './dex-adapter.ts';

const WORD = 64;
export type Caller = Pick<Provider, 'call'>;

export function addressWord(address: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`Keine Adresse: ${String(address).slice(0, 60)}`);
  return address.slice(2).toLowerCase().padStart(WORD, '0');
}

/** A number as a word (negative ones as the contracts write them). */
export const numberWord = (value: bigint | number): string => BigInt.asUintN(256, BigInt(value)).toString(16).padStart(WORD, '0');

/** The first `count` words of the answer; what is shorter is no answer of such a contract. */
export async function readWords(from: Caller, to: string, name: string, data: string, count: number, blockTag?: bigint | number | string): Promise<string[]> {
  const result = await from.call({ to, data, ...(blockTag !== undefined ? { blockTag } : {}) });
  if (result.length < 2 + count * WORD) throw strange(name, result);
  return Array.from({ length: count }, (_, i) => result.slice(2 + i * WORD, 2 + (i + 1) * WORD));
}

/** (`info.method` is how the app tells a contract that answers strangely from a node that does: isDefinite.) */
const strange = (name: string, value: string) => makeError('could not decode result data', 'BAD_DATA', { value, info: { method: name, signature: `${name}()` } });

export const unsigned = (word: string, bits = 256): bigint => BigInt.asUintN(bits, BigInt(`0x${word}`));
export const signed = (word: string, bits: number): bigint => BigInt.asIntN(bits, BigInt(`0x${word}`));
export function addressIn(word: string, name: string): string {
  if (!/^0{24}/.test(word)) throw strange(name, `0x${word}`);
  return getAddress(`0x${word.slice(24)}`);
}

/** Whom a contract object asks, and where; undefined: one of a test, or one that cannot read. */
export function plainly(contract: Contract): { from: Caller; to: string } | undefined {
  const { target, runner } = contract as Partial<Contract>;
  return typeof target === 'string' && /^0x[0-9a-fA-F]{40}$/.test(target) && typeof runner?.call === 'function' ? { from: runner as Caller, to: target } : undefined;
}

const BALANCE_OF = '0x70a08231';
export async function balanceOf(from: Caller, token: string, holder: string): Promise<bigint> {
  const [amount] = await readWords(from, token, 'balanceOf', BALANCE_OF + addressWord(holder), 1);
  return unsigned(amount!);
}

/** The pool of a pair and key (fee or tick spacing, as the ABI of the factory has it) at a V3-style factory. */
export async function v3PoolOf(factory: Contract, tokenA: string, tokenB: string, key: number): Promise<string> {
  const plain = plainly(factory);
  const selector = plain && getPoolSelector(factory.interface);
  if (!plain || !selector) return getAddress(await factory.getPool(tokenA, tokenB, key));
  const [pool] = await readWords(plain.from, plain.to, 'getPool', selector + addressWord(tokenA) + addressWord(tokenB) + numberWord(key), 1);
  return addressIn(pool!, 'getPool');
}

const selectors = new WeakMap<Interface, string | undefined>();
function getPoolSelector(abi: Interface): string | undefined {
  if (!selectors.has(abi)) selectors.set(abi, abi.getFunction('getPool')?.selector);
  return selectors.get(abi);
}

/** The functions of COMMON_POOL_ABI, which every such pool answers with the same first words. */
export function v3Pool(address: string, provider: Provider): PoolContract {
  const read = async (name: string, selector: string, at?: AtBlock) => (await readWords(provider, address, name, selector, 1, at?.blockTag))[0]!;
  return {
    slot0: async () => {
      const [price, tick] = await readWords(provider, address, 'slot0', '0x3850c7bd', 2);
      return { sqrtPriceX96: unsigned(price!, 160), tick: signed(tick!, 24) };
    },
    fee: async () => unsigned(await read('fee', '0xddca3f43'), 24),
    liquidity: async (at) => unsigned(await read('liquidity', '0x1a686502', at), 128),
    token0: async () => addressIn(await read('token0', '0x0dfe1681'), 'token0'),
    token1: async () => addressIn(await read('token1', '0xd21220a7'), 'token1'),
    tickSpacing: async () => signed(await read('tickSpacing', '0xd0c93a7c'), 24),
    feeGrowthGlobal0X128: async (at) => unsigned(await read('feeGrowthGlobal0X128', '0xf3058399', at)),
    feeGrowthGlobal1X128: async (at) => unsigned(await read('feeGrowthGlobal1X128', '0x46141319', at)),
  };
}

/** Price and liquidity of a Uniswap V4 pool at the chain's StateView. */
export async function v4SqrtPrice(view: Contract, id: string): Promise<bigint> {
  const plain = plainly(view);
  if (!plain || !/^0x[0-9a-fA-F]{64}$/.test(id)) return (await view.getSlot0(id)).sqrtPriceX96 as bigint;
  return unsigned((await readWords(plain.from, plain.to, 'getSlot0', `0xc815641c${id.slice(2)}`, 1))[0]!, 160);
}
export async function v4Liquidity(view: Contract, id: string): Promise<bigint> {
  const plain = plainly(view);
  if (!plain || !/^0x[0-9a-fA-F]{64}$/.test(id)) return (await view.getLiquidity(id)) as bigint;
  return unsigned((await readWords(plain.from, plain.to, 'getLiquidity', `0xfa6793d5${id.slice(2)}`, 1))[0]!, 128);
}
