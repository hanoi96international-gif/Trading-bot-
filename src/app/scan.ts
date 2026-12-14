// Finds every open position of a wallet on one chain, however old: the ones in the wallet and the ones staked in
// the gauge of any pool of the Aero CL factory (a staked position belongs to the gauge, only the gauge knows
// whose it is). Many reads go out bundled through Multicall3 where the chain has it, else a few at a time.
import { type JsonRpcApiProvider, Interface, type InterfaceAbi, ZeroAddress, getAddress } from 'ethers';
import { ERC20_ABI, FACTORY_ABI, GAUGE_ABI, POOL_ABI, POSITION_MANAGER_ABI } from '../abis.ts';
import { isInRange } from '../math.ts';

/** Multicall3: the same address on nearly every EVM chain. */
export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

const MULTICALL = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const NPM = new Interface(POSITION_MANAGER_ABI as unknown as InterfaceAbi);
const FACTORY = new Interface([
  ...FACTORY_ABI,
  'function allPoolsLength() view returns (uint256)',
  'function allPools(uint256 index) view returns (address)',
] as unknown as InterfaceAbi);
const POOL = new Interface(POOL_ABI as unknown as InterfaceAbi);
const GAUGE = new Interface(GAUGE_ABI as unknown as InterfaceAbi);
const ERC20 = new Interface(ERC20_ABI as unknown as InterfaceAbi);

interface Call {
  target: string;
  data: string;
}

/** Many read calls; undefined where one failed (a network error of the whole bundle is thrown). */
export class BundledReader {
  private multicall?: boolean;

  constructor(
    private readonly provider: JsonRpcApiProvider,
    private readonly bundle = 150,
  ) {}

  async all(calls: readonly Call[]): Promise<(string | undefined)[]> {
    if (this.multicall === undefined) this.multicall = (await this.provider.getCode(MULTICALL3)) !== '0x';
    const out: (string | undefined)[] = [];
    for (let start = 0; start < calls.length; start += this.bundle) {
      const part = calls.slice(start, start + this.bundle);
      if (this.multicall) {
        const data = MULTICALL.encodeFunctionData('aggregate3', [
          part.map((call) => ({ target: call.target, allowFailure: true, callData: call.data })),
        ]);
        const [results] = MULTICALL.decodeFunctionResult('aggregate3', await this.provider.call({ to: MULTICALL3, data }));
        for (const result of results as { success: boolean; returnData: string }[]) {
          out.push(result.success && result.returnData !== '0x' ? result.returnData : undefined);
        }
      } else {
        for (let i = 0; i < part.length; i += 8) {
          const answers = await Promise.all(
            part.slice(i, i + 8).map((call) => this.provider.call({ to: call.target, data: call.data }).catch(() => undefined)),
          );
          out.push(...answers.map((answer) => (answer && answer !== '0x' ? answer : undefined)));
        }
      }
    }
    return out;
  }

  /** Calls one function on many targets and decodes the answers (undefined where one failed). */
  async each<T>(iface: Interface, fn: string, items: readonly { target: string; args: readonly unknown[] }[]): Promise<(T | undefined)[]> {
    const answers = await this.all(items.map((item) => ({ target: item.target, data: iface.encodeFunctionData(fn, item.args) })));
    return answers.map((answer) => {
      if (!answer) return undefined;
      try {
        const result = iface.decodeFunctionResult(fn, answer);
        return (result.length === 1 ? result[0] : result) as T;
      } catch {
        return undefined;
      }
    });
  }
}

/** What a scan of a chain learned about its pools, so the next scan only asks about new ones. */
export interface ScanCache {
  factory: string;
  /** Pools of the factory already looked at (allPools index). */
  pools: number;
  /** Gauges of those pools. */
  gauges: string[];
  /** Pools that had no gauge yet (asked again next time). */
  waiting: string[];
}

export interface OpenPosition {
  tokenId: string;
  staked: boolean;
  pair: string;
  inRange: boolean;
}

/**
 * All positions of `account` with liquidity: in the wallet and staked for it. `skip`: positions the app manages
 * already (not read further). `unread`: gauges that did not answer (a position there may be missing).
 */
export async function scanOpenPositions(
  provider: JsonRpcApiProvider,
  positionManager: string,
  account: string,
  skip: (tokenId: string) => boolean,
  cache?: ScanCache,
): Promise<{ positions: OpenPosition[]; unread: number; cache: ScanCache }> {
  const reader = new BundledReader(provider);
  const npm = getAddress(positionManager);
  const one = async <T>(iface: Interface, target: string, fn: string, args: readonly unknown[] = []): Promise<T> => {
    const answer = await provider.call({ to: target, data: iface.encodeFunctionData(fn, args) });
    const result = iface.decodeFunctionResult(fn, answer);
    return (result.length === 1 ? result[0] : result) as T;
  };

  // in the wallet, all of them (every rebalance leaves an empty one behind, they are sorted out below)
  const count = Number(await one<bigint>(NPM, npm, 'balanceOf', [account]));
  const owned = await reader.each<bigint>(
    NPM,
    'tokenOfOwnerByIndex',
    Array.from({ length: count }, (_, index) => ({ target: npm, args: [account, index] })),
  );

  // staked: every pool of the factory, its gauge, and what that gauge holds for the wallet
  const factory = getAddress(await one<string>(NPM, npm, 'factory'));
  const length = Number(await one<bigint>(FACTORY, factory, 'allPoolsLength'));
  const known = cache && cache.factory === factory && cache.pools <= length ? cache : { factory, pools: 0, gauges: [], waiting: [] };
  const newPools = await reader.each<string>(
    FACTORY,
    'allPools',
    Array.from({ length: length - known.pools }, (_, i) => ({ target: factory, args: [known.pools + i] })),
  );
  if (newPools.some((pool) => !pool)) throw new Error('Pools der Factory nicht vollständig lesbar');
  const candidates = [...known.waiting, ...(newPools as string[])];
  const gaugeOf = await reader.each<string>(POOL, 'gauge', candidates.map((pool) => ({ target: pool, args: [] })));
  const gauges = [...known.gauges];
  const waiting: string[] = [];
  candidates.forEach((pool, index) => {
    const gauge = gaugeOf[index];
    if (gauge && gauge !== ZeroAddress) gauges.push(getAddress(gauge));
    else waiting.push(pool);
  });
  const stakes = await reader.each<bigint[]>(GAUGE, 'stakedValues', gauges.map((gauge) => ({ target: gauge, args: [account] })));
  // a gauge that did not answer could hide a position: ask those once more, one by one
  const retry = gauges.filter((_, index) => stakes[index] === undefined);
  if (retry.length) {
    const again = await new BundledReader(provider, 1).each<bigint[]>(GAUGE, 'stakedValues', retry.map((gauge) => ({ target: gauge, args: [account] })));
    retry.forEach((gauge, i) => (stakes[gauges.indexOf(gauge)] = again[i]));
  }
  const unread = stakes.filter((list) => list === undefined).length;

  const ids = new Map<string, boolean>(); // token id -> staked
  for (const id of owned) if (id !== undefined) ids.set(id.toString(), false);
  for (const list of stakes) for (const id of list ?? []) ids.set(id.toString(), true);
  const wanted = [...ids.keys()].filter((id) => !skip(id));

  type PositionData = { token0: string; token1: string; tickSpacing: bigint; tickLower: bigint; tickUpper: bigint; liquidity: bigint };
  const data = await reader.each<PositionData>(NPM, 'positions', wanted.map((id) => ({ target: npm, args: [BigInt(id)] })));
  const open = wanted
    .map((id, index) => ({ id, position: data[index] }))
    .filter((entry): entry is { id: string; position: PositionData } => Boolean(entry.position && entry.position.liquidity > 0n));

  const pools = await reader.each<string>(
    FACTORY,
    'getPool',
    open.map(({ position }) => ({ target: factory, args: [position.token0, position.token1, position.tickSpacing] })),
  );
  const slot0 = await reader.each<{ tick: bigint }>(POOL, 'slot0', pools.map((pool) => ({ target: pool ?? ZeroAddress, args: [] })));
  const tokens = [...new Set(open.flatMap(({ position }) => [getAddress(position.token0), getAddress(position.token1)]))];
  const symbols = await reader.each<string>(ERC20, 'symbol', tokens.map((token) => ({ target: token, args: [] })));
  const symbolOf = (token: string) => symbols[tokens.indexOf(getAddress(token))] ?? `${token.slice(0, 6)}…`;

  const positions = open.map(({ id, position }, index) => ({
    tokenId: id,
    staked: ids.get(id) ?? false,
    pair: `${symbolOf(position.token0)}/${symbolOf(position.token1)}`,
    inRange:
      slot0[index] !== undefined &&
      isInRange(Number(slot0[index]!.tick), Number(position.tickLower), Number(position.tickUpper)),
  }));
  // newest first: the latest positions are the most likely to be looked for
  positions.sort((a, b) => (BigInt(b.tokenId) > BigInt(a.tokenId) ? 1 : -1));
  return { positions, unread, cache: { factory, pools: length, gauges, waiting } };
}
