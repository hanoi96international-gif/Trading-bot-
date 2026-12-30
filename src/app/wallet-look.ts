// One small look at what the wallet has on a chain: two requests, so the app can afford it at every start and every
// minute while it is open. It answers two questions. Did anything of the wallet change there since its positions were
// last searched for (a rebalance on another device, a position opened on the page of a DEX)? And which of the
// positions the app knows are gone? Everything else is up to the search and to the bot's own reading of a position.
import { Contract, type JsonRpcApiProvider, isError } from 'ethers';
import { V4_POSITION_MANAGER_ABI } from '../abis.ts';
import { isNoAnswer } from '../chain.ts';
import { dexAdapter } from '../dex-adapter.ts';
import type { DexId } from '../dexes.ts';
import { MULTICALL3 } from '../multicall.ts';
import { isInvalidTokenRevert } from '../rebalancer.ts';

/** A position manager of a DEX on the chain. */
export interface Manager {
  dex: DexId;
  address: string;
}

/** A position the app has: which one, and the contract that keeps it. */
export interface KnownPosition extends Manager {
  tokenId: string;
}

/**
 * there: it holds liquidity. empty: everything was withdrawn. closed: its number does not exist any more. unknown: the
 * look cannot tell (Fables keeps no numbers, an answer that is none).
 */
export type Sight = 'there' | 'empty' | 'closed' | 'unknown';

export interface WalletLook {
  /**
   * Everything a change of the wallet's positions shows in: its transactions and what it holds of every position manager.
   * The same as after the last complete search: nothing to search for.
   */
  mark: string;
  /** The wallet has sent something here, or holds a position: worth a look every minute. */
  used: boolean;
  /** Time of the block the answers are from (ms). */
  at: number;
  /** One per known position, in their order. */
  sights: Sight[];
}

// ------------------------------------------------------------------ when the positions are searched for again

/** What the wallet had on a chain at the last look, and when its positions there were last searched for. */
export interface ChainMark extends Pick<WalletLook, 'mark' | 'used'> {
  /** This mark was first seen then (ms). */
  since: number;
  /** The last search in which every DEX of the chain answered began then. */
  searched?: number;
}

/** A change is searched for at once, and once more after this long: a node that lags behind does not know a new position yet. */
const SETTLED_MS = 60_000;
/** With no change at all the positions are searched for again after this long, whatever the look may have missed. */
const SEARCH_AGAIN_MS = 12 * 3_600_000;

/** What to remember after a look: a new mark starts anew. */
export function marked(kept: ChainMark | undefined, { mark, used }: Pick<WalletLook, 'mark' | 'used'>, now: number): ChainMark {
  return kept?.mark === mark && kept.used === used && kept.since <= now ? kept : { mark, used, since: now };
}

/** The wallet may have positions there the app does not know yet: they have to be searched for. */
export function searchDue({ used, since, searched }: ChainMark, now: number): boolean {
  // (nothing ever left the wallet there, and it holds no position)
  if (!used) return false;
  return searched === undefined || searched < since + SETTLED_MS || searched > now || now - searched >= SEARCH_AGAIN_MS;
}

// ------------------------------------------------------------------ is it really gone?

/** A node that said a position is gone: at the blocks from `first` to `last` (their times, ms). */
export interface Witness {
  host: string;
  first: number;
  last: number;
}

/** A block this much newer than the last time the app read the position with liquidity: that node is not behind. */
const AFTER_ALIVE_MS = 60_000;
/** One node alone has to say it at two blocks this far apart. */
const APART_MS = 20_000;

/**
 * Adds what a node said about its block of `at`. One from before the app last saw the position alive (`aliveAt`), or
 * shortly after, says nothing: that node may only be behind.
 */
export function withWitness(seen: readonly Witness[], host: string, at: number, aliveAt: number): readonly Witness[] {
  if (at < aliveAt + AFTER_ALIVE_MS) return seen;
  const known = seen.find((each) => each.host === host);
  if (!known) return [...seen, { host, first: at, last: at }];
  return seen.map((each) => (each === known ? { host, first: Math.min(each.first, at), last: Math.max(each.last, at) } : each));
}

/**
 * Two nodes say that a position is gone, or one of them twice: it is. What was withdrawn or burned does not come back by
 * itself, so nothing is left to wait for.
 */
export function provenGone(seen: readonly Witness[]): boolean {
  return seen.length > 1 || seen.some(({ first, last }) => last - first >= APART_MS);
}

// ------------------------------------------------------------------ the look

const CLOCK_ABI = ['function getChainId() view returns (uint256)', 'function getCurrentBlockTimestamp() view returns (uint256 timestamp)'] as const;
const HOLDER_ABI = ['function balanceOf(address owner) view returns (uint256)'] as const;

/** Looks at the wallet on one chain. Throws if the node does not answer, or answers for another chain. */
export async function lookAtWallet(
  provider: JsonRpcApiProvider,
  chainId: string,
  owner: string,
  managers: readonly Manager[],
  positions: readonly KnownPosition[],
): Promise<WalletLook> {
  // (the provider puts all of them but the number of transactions into one request)
  const [clock, nonce, balances, sights] = await Promise.all([
    clockOf(provider),
    provider.getTransactionCount(owner),
    Promise.all(managers.map((manager) => heldAt(provider, manager.address, owner))),
    Promise.all(positions.map((position) => sightOf(provider, position))),
  ]);
  if (clock.chainId !== chainId) throw new Error(`Der Knoten gehört zu Chain ${clock.chainId}, nicht zu ${chainId}`);
  return {
    // (with the name of each DEX: one that an update of the app brings is searched for too)
    mark: [nonce, ...managers.map(({ dex }, index) => `${dex}:${balances[index]}`)].join(' '),
    used: nonce > 0 || balances.some((held) => held !== '-' && held !== '0'),
    at: clock.at,
    sights,
  };
}

/** Which chain answers, and how old its newest block is. A chain without Multicall3 is asked the usual way. */
async function clockOf(provider: JsonRpcApiProvider): Promise<{ chainId: string; at: number }> {
  const clock = new Contract(MULTICALL3, CLOCK_ABI, provider);
  try {
    const [chainId, time] = (await Promise.all([clock.getChainId(), clock.getCurrentBlockTimestamp()])) as [bigint, bigint];
    return { chainId: chainId.toString(), at: Number(time) * 1000 };
  } catch (error) {
    if (isNoAnswer(error)) throw error;
    const [chainId, block] = await Promise.all([provider.send('eth_chainId', []) as Promise<string>, provider.getBlock('latest')]);
    return { chainId: BigInt(chainId).toString(), at: (block?.timestamp ?? 0) * 1000 };
  }
}

/** How many positions the wallet holds there ("-": no such contract on this chain). */
async function heldAt(provider: JsonRpcApiProvider, manager: string, owner: string): Promise<string> {
  try {
    return ((await new Contract(manager, HOLDER_ABI, provider).balanceOf(owner)) as bigint).toString();
  } catch (error) {
    if (isNoAnswer(error)) throw error;
    return '-';
  }
}

async function sightOf(provider: JsonRpcApiProvider, { dex, address, tokenId }: KnownPosition): Promise<Sight> {
  if (dex === 'fables') return 'unknown';
  try {
    if (dex === 'uniswap-v4') {
      // V4 answers 0 for a number that never existed too: its owner tells the two apart
      const manager = new Contract(address, V4_POSITION_MANAGER_ABI, provider);
      const [liquidity, exists] = await Promise.all([
        manager.getPositionLiquidity(tokenId) as Promise<bigint>,
        manager.ownerOf(tokenId).then(
          () => true,
          (error: unknown) => {
            if (isUnknownNumber(error)) return false;
            throw error;
          },
        ),
      ]);
      return liquidity > 0n ? 'there' : exists ? 'empty' : 'closed';
    }
    const position = await new Contract(address, dexAdapter(dex).positionManagerAbi, provider).positions(tokenId);
    return (position.liquidity as bigint) > 0n ? 'there' : 'empty';
  } catch (error) {
    if (isUnknownNumber(error)) return 'closed';
    if (isNoAnswer(error)) throw error;
    return 'unknown';
  }
}

/** Only the position manager's own words mean "no such position", never a call that merely failed. */
const isUnknownNumber = (error: unknown): boolean => isError(error, 'CALL_EXCEPTION') && isInvalidTokenRevert(error.reason);
