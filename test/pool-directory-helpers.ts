import { ZeroAddress } from 'ethers';
import type { DirectoryPool } from '../src/pool-directory.ts';
import { pairKey, poolIdOf } from '../src/uniswap-v4.ts';

/** A Uniswap V4 pool of the directory whose key only the directory names. */
export function keyOfListed(): Pick<DirectoryPool, 'address' | 'dex' | 'fee' | 'key'> {
  const tokens = ['0xe343167631d89b6ffc58b88d6b7fb0228795491d', '0xe7e553cd128f0011777323a0b44a7b96ea1cb540'] as const;
  const key = pairKey(tokens[0], tokens[1], 700, 14, ZeroAddress);
  return { address: poolIdOf(key).toLowerCase(), dex: 'uniswap-v4', fee: 700, key: { fee: 700, tickSpacing: 14, hooks: ZeroAddress } };
}
