// The chains of the app as its look at the wallet and its search for positions see them (src/app/wallet-look.ts,
// Engine.compare): several nodes per chain, each of which may be behind the others or silent, and position managers of
// Uniswap V3's and V4's kind and those of the first Aerodrome and Velodrome (whose old gauges may hold a position).
import { Interface } from 'ethers';
import { CHAINS } from '../../src/chains.ts';
import { DEX_IDS, dexContracts, type DexId } from '../../src/dexes.ts';
import { MULTICALL3 } from '../../src/multicall.ts';

const views = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
  'function getChainId() view returns (uint256)',
  'function getCurrentBlockTimestamp() view returns (uint256)',
  'function getBlockNumber() view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function positions(uint256 tokenId) view returns (uint96, address, address, address, uint24, int24, int24, uint128, uint256, uint256, uint128, uint128)',
  'function getPositionLiquidity(uint256 tokenId) view returns (uint128)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function factory() view returns (address)',
  'function getPool(address, address, uint24) view returns (address)',
  'function getPool(address, address, int24) view returns (address)',
  'function gauge() view returns (address)',
  'function stakedContains(address depositor, uint256 tokenId) view returns (bool)',
  'function slot0() view returns (uint160, int24, uint16, uint16, uint16, uint8, bool)',
  'function symbol() view returns (string)',
]);
const text = new Interface(['error Error(string)']);

export const WETH = '0x4200000000000000000000000000000000000006';
export const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const FACTORY = '0x00000000000000000000000000000000000000fa';
export const POOL = '0x0000000000000000000000000000000000000fee';
const ZERO = `0x${'00'.repeat(20)}`;

/** The gauge of the pool: it holds what `HeldPosition.staker` staked there. */
export const GAUGE = '0x000000000000000000000000000000000000c1ed';

export interface HeldPosition {
  dex: DexId;
  owner: string;
  liquidity: bigint;
  /** Whose it is while the gauge holds it. */
  staker?: string;
  /** Its number, where the key of the map is another one (the same number at several position managers). */
  id?: string;
}

/** The DEXes whose positions the search finds here (the others have farms and storage of their own to read). */
const SEARCHED: readonly DexId[] = ['uniswap-v3', 'aerodrome', 'aerodrome-2', 'aerodrome-3', 'velodrome'];

/** The factory of those others: it has no pools. */
const EMPTY_FACTORY = '0x00000000000000000000000000000000000000fb';
const FACTORY_CALL = '0xc45a0155';
const NEXT_TOKEN_CALL = '0x75794a3c';
/** The contracts of the DEXes the search asks first: all of them stand on every chain the app names them for. */
const ownContract = (address: string, chainId: string) =>
  DEX_IDS.some((id) => [dexContracts(id, chainId)?.positionManager, dexContracts(id, chainId)?.masterChef].some((each) => each?.toLowerCase() === address));

/** What one node says about its chain. */
export interface ChainState {
  /** Transactions the wallet sent there. */
  nonce: number;
  /** By token id (or see `id`); a closed one is not there any more. */
  positions: Map<string, HeldPosition>;
  /** Its newest block is so much older than now (ms). */
  behind?: number;
  /** Answers nothing (HTTP 503). */
  silent?: boolean;
  /** It is a node of this chain, whatever the app believes. */
  chainId?: string;
}

export function walletChains(now: () => number) {
  const states = new Map<string, ChainState>(CHAINS.map((chain) => [chain.id, { nonce: 0, positions: new Map() }]));
  /** Nodes that say something else than the rest of their chain, by URL. */
  const own = new Map<string, ChainState>();
  const chainOf = new Map<string, string>(CHAINS.flatMap((chain) => [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])].map((url) => [url, chain.id] as const)));
  const requests: { chainId: string; url: string; method: string }[] = [];
  /** Functions asked of the contracts, by chain: how often the wallet's positions were searched for. */
  const asked: string[] = [];
  /** Called with every request, before its answer (a test stops the app right then). */
  const hooks: { onRequest?: (count: number) => void } = {};

  const searched = (address: string, chainId: string) => [...SEARCHED, 'uniswap-v4' as const].some((id) => dexContracts(id, chainId)?.positionManager.toLowerCase() === address);
  const answer = (chainId: string, state: ChainState, to: string, data: string): { ok: boolean; data: string } => {
    // the other DEXes are there as well, the wallet holds nothing at any of them
    if (to.toLowerCase() === EMPTY_FACTORY || (ownContract(to.toLowerCase(), chainId) && !searched(to.toLowerCase(), chainId))) return { ok: true, data: `0x${(data === FACTORY_CALL ? EMPTY_FACTORY.slice(2) : '').padStart(64, '0')}` };
    // (Uniswap V4 gives the next position its number: none was opened yet)
    if (data === NEXT_TOKEN_CALL) return { ok: true, data: `0x${'1'.padStart(64, '0')}` };
    const call = views.parseTransaction({ data });
    if (!call) return { ok: false, data: '0x' };
    const { name, args } = call;
    asked.push(`${chainId} ${name}`);
    const say = (...values: unknown[]) => ({ ok: true, data: views.encodeFunctionResult(name, values) });
    const revert = (reason: string) => ({ ok: false, data: text.encodeErrorResult('Error', [reason]) });
    const target = to.toLowerCase();
    if (target === MULTICALL3.toLowerCase()) {
      if (name === 'getChainId') return say(state.chainId ?? chainId);
      if (name === 'getCurrentBlockTimestamp') return say(Math.floor((now() - (state.behind ?? 0)) / 1000));
      if (name === 'getBlockNumber') return say(Math.floor((now() - (state.behind ?? 0)) / 2000));
      if (name === 'aggregate3') {
        const rows = (args[0] as [string, boolean, string][]).map(([each, , callData]) => {
          const result = answer(chainId, state, each, callData);
          return [result.ok, result.data];
        });
        return say(rows);
      }
    }
    if (target === FACTORY.toLowerCase()) return { ok: true, data: views.encodeFunctionResult(call.signature, [POOL]) };
    if (target === GAUGE.toLowerCase()) return say([...state.positions].some(([key, held]) => held.staker === String(args[0]) && (held.id ?? key) === String(args[1])));
    if (target === POOL.toLowerCase()) return name === 'gauge' ? say(GAUGE) : say(2n ** 96n, 0, 0, 0, 0, 0, true);
    if (target === WETH) return say('WETH');
    if (target === USDC.toLowerCase()) return say('USDC');
    const dex = [...SEARCHED, 'uniswap-v4' as const].find((id) => dexContracts(id, chainId)?.positionManager.toLowerCase() === target);
    if (!dex) return { ok: true, data: '0x' }; // no such contract on this chain
    const held = [...state.positions].filter(([, position]) => position.dex === dex).map(([key, position]) => [position.id ?? key, position] as const);
    if (name === 'factory') return say(FACTORY);
    const mine = held.filter(([, position]) => position.owner === String(args[0]));
    if (name === 'balanceOf') return say(mine.length);
    if (name === 'tokenOfOwnerByIndex') return say(mine[Number(args[1])]![0]);
    const position = held.find(([id]) => id === String(args[0]))?.[1];
    if (name === 'getPositionLiquidity') return say(position?.liquidity ?? 0n);
    if (name === 'ownerOf') return position ? say(position.owner) : revert('NOT_MINTED');
    if (name === 'positions') return position ? say(0, ZERO, WETH, USDC, 500, -1000, 1000, position.liquidity, 0, 0, 0, 0) : revert('Invalid token ID');
    return { ok: false, data: '0x' };
  };

  const post = async (url: string, body: string): Promise<{ status: number; body: string }> => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ to: string; data: string }] };
    const chainId = chainOf.get(url);
    const state = own.get(url) ?? (chainId === undefined ? undefined : states.get(chainId));
    if (!chainId || !state) throw new Error(`unknown node ${url}`);
    requests.push({ chainId, url, method });
    hooks.onRequest?.(requests.length);
    if (state.silent) return { status: 503, body: '' };
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, ...(result as object) }) });
    if (method === 'eth_chainId') return reply({ result: `0x${BigInt(state.chainId ?? chainId).toString(16)}` });
    if (method === 'eth_blockNumber') return reply({ result: `0x${Math.floor((now() - (state.behind ?? 0)) / 2000).toString(16)}` });
    if (method === 'eth_getTransactionCount') return reply({ result: `0x${state.nonce.toString(16)}` });
    if (method === 'eth_getBlockByNumber') return reply({ result: { timestamp: `0x${Math.floor((now() - (state.behind ?? 0)) / 1000).toString(16)}`, number: '0x1' } });
    if (method === 'eth_getCode') {
      return reply({ result: ownContract(String((params as unknown[])[0]).toLowerCase(), chainId) ? '0x60' : '0x' });
    }
    if (method !== 'eth_call') return reply({ error: { code: -32601, message: `the method ${method} does not exist` } });
    const { ok, data } = answer(chainId, state, params[0].to, params[0].data);
    return ok ? reply({ result: data }) : reply({ error: { code: 3, message: 'execution reverted', data } });
  };

  return {
    post,
    requests,
    asked,
    hooks,
    /** What every node of a chain says that is not told otherwise. */
    on: (chainId: string) => states.get(chainId)!,
    /** One node gets a state of its own (the way it is now). */
    node: (url: string, change: Partial<ChainState>): ChainState => {
      const state = { ...states.get(chainOf.get(url)!)!, ...change };
      own.set(url, state);
      return state;
    },
    urls: (chainId: string) => [...chainOf].flatMap(([url, id]) => (id === chainId ? [url] : [])),
    /** How often the wallet's positions were listed there (one search asks every NFT once). */
    searches: (chainId: string) => requests.filter((request) => request.chainId === chainId && request.method === 'eth_getCode').length,
  };
}

/** Fixed clock of a test: `Date.now()` for the code that is under test. */
export async function withClock(start: number, run: (clock: { now: number }) => Promise<void>): Promise<void> {
  const clock = { now: start };
  const real = Date.now;
  Date.now = () => clock.now;
  try {
    await run(clock);
  } finally {
    Date.now = real;
  }
}
