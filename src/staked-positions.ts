// Positions of a wallet staked in a gauge of Aero (Metadex Slipstream) or up. (the first Slipstream): the gauge holds
// the NFT, so the wallet's balanceOf at the position manager does not show them. Every gauge keeps the ids of its
// depositors (stakedValues); the gauges come from the pools of the factory (pool.gauge()). Reads go through
// Multicall3 in large batches: a few requests per chain, the pool list is remembered (a factory only adds pools).
import { Interface, ZeroAddress, getAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { type MulticallFn, readMany } from './gauge-pools.ts';

const FACTORY = lazyInterface(['function allPoolsLength() view returns (uint256)', 'function allPools(uint256) view returns (address)']);
const POOL = lazyInterface(['function gauge() view returns (address)']);
const GAUGE = lazyInterface(['function stakedValues(address) view returns (uint256[])']);

/** Pools of a factory read before, by lower-case factory address. */
export type PoolListMemory = Map<string, string[]>;

export interface StakedPosition {
  tokenId: bigint;
  pool: string;
  gauge: string;
}

function decodeOne(iface: Interface, name: string, data: string | undefined): unknown {
  if (data === undefined) return undefined;
  try {
    return iface.decodeFunctionResult(name, data)[0];
  } catch {
    return undefined;
  }
}

/** All positions `owner` has staked in the gauges of the factory's pools. */
export async function stakedPositions(call: MulticallFn, factory: string, owner: string, memory: PoolListMemory = new Map()): Promise<StakedPosition[]> {
  const key = factory.toLowerCase();
  const [lengthAnswer] = await readMany(call, [{ to: factory, data: FACTORY.encodeFunctionData('allPoolsLength') }]);
  const length = decodeOne(FACTORY, 'allPoolsLength', lengthAnswer);
  if (typeof length !== 'bigint') throw new Error('Pools der Factory nicht lesbar');
  const known = memory.get(key) ?? [];
  if (known.length < Number(length)) {
    const indexes = Array.from({ length: Number(length) - known.length }, (_, i) => known.length + i);
    const answers = await readMany(call, indexes.map((index) => ({ to: factory, data: FACTORY.encodeFunctionData('allPools', [index]) })));
    const added = answers.map((answer) => decodeOne(FACTORY, 'allPools', answer));
    if (added.some((each) => typeof each !== 'string')) throw new Error('Pools der Factory nicht lesbar');
    memory.set(key, [...known, ...(added as string[]).map((each) => getAddress(each))]);
  }
  const pools = memory.get(key) ?? [];
  // a gauge can come later (or go): asked every time
  const gauges = (await readMany(call, pools.map((pool) => ({ to: pool, data: POOL.encodeFunctionData('gauge') })))).map((answer) => {
    const value = decodeOne(POOL, 'gauge', answer);
    return typeof value === 'string' && value !== ZeroAddress ? getAddress(value) : undefined;
  });
  const withGauge = pools.flatMap((pool, i) => (gauges[i] ? [{ pool, gauge: gauges[i]! }] : []));
  const answers = await readMany(call, withGauge.map(({ gauge }) => ({ to: gauge, data: GAUGE.encodeFunctionData('stakedValues', [owner]) })));
  const out: StakedPosition[] = [];
  withGauge.forEach(({ pool, gauge }, i) => {
    const ids = decodeOne(GAUGE, 'stakedValues', answers[i]);
    if (!Array.isArray(ids)) return;
    for (const tokenId of ids) if (typeof tokenId === 'bigint') out.push({ tokenId, pool, gauge });
  });
  return out;
}
