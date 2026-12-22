// Fables (fables.fi): a ve(3,3) DEX on Uniswap V4 on Robinhood Chain. Its pools are V4 pools whose hook holds an LP
// ledger: a position is a range (pool and ticks) in which the wallet holds ERC-6909 receipts ("shares", one per unit of
// liquidity), not an NFT. The hook takes the tokens itself (ERC-20 approval to the hook), pays them out on withdraw,
// and books the fees of each holder (claimFees; unstaked shares pay a claim fee). Staked shares stay in the wallet: their
// swap fees go to the voters, the wallet earns FABLES instead. Emissions are settled hourly off-chain for the whole
// wallet and claimed with a Merkle proof from the stream (fables-proofs on S3); they never expire.
//
// Checked on-chain 18.12.2026 (Robinhood Chain, chain id 4663): the hooks below hold the selectors used here (the
// legacy ones have stake with four arguments and no withdrawAndClaim), rangeId = keccak256(abi.encode(poolId,
// tickLower, tickUpper)), rangeKey/balanceOf/userPosition/rangeState of a staked position, the registry's active pools,
// the ballot gate's isGaugeEarning, the stream's roots (one an hour, the latest = the root of stream/latest.json),
// claimedOf(keyOf(0, wallet)) and a claim of a wallet (FABLES minted to it, liquid). Source of the hooks:
// github.com/FablesFi/fables (BUSL-1.1, audited by Sherlock); the hook flags are beforeInitialize and beforeSwap (0x2080),
// no return-delta, so swaps through the UniversalRouter work as in any V4 pool.

import { AbiCoder, Contract, getAddress, id as topicOf, keccak256, zeroPadValue, type Provider } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { sleep } from './timers.ts';
import { isNativeCurrency, keyFromResult, namedLogLimit, poolIdOf, type PoolKey } from './uniswap-v4.ts';

export const FABLES_CHAIN_ID = '4663';
/** The FABLES token (18 decimals): emissions, minted to the wallet on a claim. */
export const FABLES_TOKEN = getAddress('0xb63d07cef74be747231d601bb2faa6b252c68106');
/** Registry of the pools (activePools). */
export const FABLES_REGISTRY = getAddress('0x159a113e012593d9b3cc63ad45e30f0467e13ef3');
/** Ballot gate (the voter): a pool whose gauge earns nothing refuses stakes. */
export const FABLES_BALLOT_GATE = getAddress('0x71570b34d9200ffe5c3066f5a204f91229e7338e');
/** Emission stream: hourly Merkle roots, claims of wallets (kind 0) and locks (kind 1). */
export const FABLES_STREAM = getAddress('0x4aa54fa62bc8f6052fb4d3494a3fa79741bda14c');
/** The launch pool USDG/FABLES (a route to swap FABLES into USDG). */
export const FABLES_LAUNCH_POOL = '0xcce8dcf7c4dcfee6b6588db724240d9d6a22ee456f9387bb831c8fcea970869e';
export const FABLES_SITE = 'https://www.fables.fi';
/** Proofs of the latest root of the stream (about 2.6 MB in December 2026, the same file for every wallet). */
export const FABLES_PROOFS_URL = 'https://fables-proofs.s3.amazonaws.com/stream/latest.json';
/**
 * Copy of the proofs file on GitHub (raw.githubusercontent.com allows every site; S3 allows only www.fables.fi): one
 * file per first byte of the wallet address, written every 15 minutes by .github/workflows/fables-spiegel.yml. The web
 * app reads only its own part; every proof is still checked against the roots the stream holds on-chain.
 */
export const FABLES_MIRROR_URL = 'https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/fables-daten/stream';
export function fablesMirrorUrl(account: string): string {
  return `${FABLES_MIRROR_URL}/${account.slice(2, 4).toLowerCase()}.json`;
}
/** Indexer of fables.fi (ranges of a wallet); a POST with the wallet's address. */
export const FABLES_INDEXER_URL = `${FABLES_SITE}/api/indexer`;
/** What staked liquidity in range earned in a settled week, per pool (percent a year). */
export function fablesAprUrl(epoch: number): string {
  return `${FABLES_SITE}/api/staked-apr?week=${epoch}&v=3`;
}
/** The same from the copy next to the proofs (the web app: fables.fi allows no other site); names its week. */
export const FABLES_MIRROR_APR_URL = `${FABLES_MIRROR_URL}/apr.json`;
/** Page of a pool on fables.fi. */
export function fablesPoolUrl(poolId: string): string {
  return `${FABLES_SITE}/deposit/${poolId}`;
}

/** Hooks of the first build: stake(key, tickLower, tickUpper, shares) without a minimum gauge weight, no withdrawAndClaim. */
export const FABLES_LEGACY_HOOKS: readonly string[] = [
  '0x66622f77B797D506e5376F7798b67ab288966080',
  '0xA0E8fBFf13E24Af2b5e61A72800E08a161bDe080',
  '0x79576FBAD6e83915630BBB5D5658483F05532080',
  '0x70a9A88402989226847Ec122043CE5e7FF462080',
  '0x67D86050d22D574Df046F3D90F722045F714e080',
  '0x06a889870C8f83640D6816319f72e2aA579b6080',
  '0xB608a78761f179f7C56f15E7D13921B92F00a080',
  '0xA4570C37590E45f0b06898123D4de16307A32080',
  '0x8AF95932eC4484fb10C641a4cBcf19a798cB2080',
].map((hook) => getAddress(hook));
/** Hooks of the current build (FablesLedgerV2 as published). */
export const FABLES_CURRENT_HOOKS: readonly string[] = [
  '0x5Eb87F69bE00Df39981622Fd60A8De4b7837e080',
  '0x08E52564Bad99E05a694b4809F397edcA417A080',
  '0xcA89f079AF00f752bfD3C345358Dc38d4d73e080',
  '0x594e8e6281eDf2d363a0293a50004Cf868E7a080',
].map((hook) => getAddress(hook));
export const FABLES_HOOKS: readonly string[] = [...FABLES_CURRENT_HOOKS, ...FABLES_LEGACY_HOOKS];

const KEY = 'tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)';
export const FABLES_HOOK_ABI = lazyInterface([
  `function deposit(${KEY} key,int24 tickLower,int24 tickUpper,uint128 liquidity,uint128 amount0Max,uint128 amount1Max,uint256 deadline) payable`,
  `function withdraw(${KEY} key,int24 tickLower,int24 tickUpper,uint128 liquidity,address to,uint128 amount0Min,uint128 amount1Min,uint256 deadline)`,
  `function withdrawAndClaim(${KEY} key,int24 tickLower,int24 tickUpper,uint128 liquidity,address to,uint128 amount0Min,uint128 amount1Min,uint256 deadline,uint16 maxFeeBps)`,
  `function claimFees(${KEY} key,int24 tickLower,int24 tickUpper,address to,uint16 maxFeeBps)`,
  `function stake(${KEY} key,int24 tickLower,int24 tickUpper,uint128 shares,uint256 minGaugeWeight)`,
  `function stake(${KEY} key,int24 tickLower,int24 tickUpper,uint128 shares)`,
  `function unstake(${KEY} key,int24 tickLower,int24 tickUpper,uint128 shares)`,
  'function rangeId(bytes32 poolId,int24 tickLower,int24 tickUpper) pure returns (uint256)',
  `function rangeKey(uint256 id) view returns (${KEY} key,int24 tickLower,int24 tickUpper,bool set)`,
  'function balanceOf(address owner,uint256 id) view returns (uint256)',
  'function userPosition(uint256 id,address owner) view returns (uint128 staked,uint128 owed0,uint128 owed1,uint256 checkpoint0X128,uint256 checkpoint1X128,uint256 stakedCheckpoint0X128,uint256 stakedCheckpoint1X128,uint256 forgone0,uint256 forgone1)',
  'function rangeState(uint256 id) view returns (uint128 totalShares,uint128 totalStaked,uint256 accFee0X128,uint256 accFee1X128,uint256 accStaked0X128,uint256 accStaked1X128,uint128 stakedResidual0,uint128 stakedResidual1,uint64 collectionSeq,uint64 resetSeq)',
  'function effectiveClaimFee(uint256 id) view returns (uint16)',
  'event Transfer(address caller, address indexed from, address indexed to, uint256 indexed id, uint256 amount)',
  'event Deposited(address indexed owner, uint256 indexed rangeId, uint128 liquidity)',
  'event Withdrawn(address indexed owner, uint256 indexed rangeId, uint128 liquidity)',
  'event FeesClaimed(address indexed owner, uint256 indexed rangeId, uint256 amount0, uint256 amount1)',
  'event Staked(address indexed owner, uint256 indexed rangeId, uint128 shares)',
]);
const REGISTRY_ABI = [`function activePools() view returns (tuple(${KEY} key, bytes32 id, bool active)[])`];
const GATE_ABI = ['function isGaugeEarning(bytes32 poolId) view returns (bool)'];
export const FABLES_STREAM_ABI = lazyInterface([
  'function claim(uint8 kind,uint256 id,uint256 cumulative,bytes32[] proof) returns (uint256)',
  'function claimedOf(bytes32 key) view returns (uint256)',
  'function rootCount() view returns (uint256)',
  'function rootAt(uint256 index) view returns (bytes32 root,uint256 total,uint64 asOf)',
]);
/** Roots the stream accepts a proof for: the latest few (CLAIM_ROOT_DEPTH() was 3). */
const ROOT_DEPTH = 3;
/** Selector of stake with the minimum gauge weight: only the current build has it. */
const STAKE5 = topicOf('stake((address,address,uint24,int24,address),int24,int24,uint128,uint256)').slice(0, 10);

const coder = AbiCoder.defaultAbiCoder();
const keyTuple = (key: PoolKey) => [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks] as const;

/** Epochs flip on Tuesday 00:00 UTC (the week number fables.fi counts). */
export function fablesEpoch(nowMs = Date.now()): number {
  return Math.floor((Math.floor(nowMs / 1000) - 432_000) / 604_800);
}

/** Id of a range (the ERC-6909 id of its shares), the same in every hook. */
export function rangeIdOf(poolId: string, tickLower: number, tickUpper: number): bigint {
  return BigInt(keccak256(coder.encode(['bytes32', 'int24', 'int24'], [poolId, tickLower, tickUpper])));
}

/** Short form of a range id for texts (the full one has 78 digits). */
export function shortRangeId(id: bigint | string): string {
  const hex = BigInt(id).toString(16).padStart(64, '0');
  return `${hex.slice(0, 6)}…${hex.slice(-4)}`;
}

/** A position's number for texts: NFT ids as they are, the 78-digit id of a Fables range shortened. */
export function positionLabel(id: bigint | string | number): string {
  const text = String(id);
  return /^\d{25,}$/.test(text) ? shortRangeId(text) : text;
}

/** A range of a Fables pool. */
export interface FablesRange {
  id: bigint;
  hook: string;
  key: PoolKey;
  poolId: string;
  tickLower: number;
  tickUpper: number;
}

/** What one wallet holds in a range: shares (liquidity), the staked part, and fees booked for it (not paid out yet). */
export interface FablesHolding {
  shares: bigint;
  staked: bigint;
  owed0: bigint;
  owed1: bigint;
  /** Fee levels of the range at the holder's last settlement (unstaked shares earn what the levels rose since). */
  checkpoint0X128?: bigint;
  checkpoint1X128?: bigint;
}

/** Shares of a range and its fee levels (fees per unstaked share, net of the claim fee, times 2^128). */
export interface FablesRangeState {
  totalShares: bigint;
  totalStaked: bigint;
  accFee0X128: bigint;
  accFee1X128: bigint;
}

const Q128 = 1n << 128n;
const MOD256 = 1n << 256n;

/**
 * Fees claimFees would pay the holder now: what is booked for it, what its unstaked shares earned since its last
 * settlement, and their part of what the hook's pool position earned since the range's last sync (`hookPending`: the
 * pool position's fees owed; the staked shares' part goes to the voters, the claim fee comes off the rest). As the hook
 * computes it (FablesLedgerV2 settleUser, LedgerLibV2 creditFees), rounded down.
 */
export function fablesPendingFees(
  holding: FablesHolding,
  state: FablesRangeState,
  hookPending: { amount0: bigint; amount1: bigint },
  claimFeeBps: number,
): { amount0: bigint; amount1: bigint } {
  const unstaked = holding.shares > holding.staked ? holding.shares - holding.staked : 0n;
  const since = (level: bigint, checkpoint: bigint | undefined) => (checkpoint === undefined ? 0n : (((level - checkpoint) % MOD256) + MOD256) % MOD256);
  const share = (pending: bigint) =>
    state.totalShares === 0n ? 0n : (((pending * unstaked) / state.totalShares) * BigInt(10_000 - Math.min(Math.max(claimFeeBps, 0), 10_000))) / 10_000n;
  return {
    amount0: holding.owed0 + (unstaked * since(state.accFee0X128, holding.checkpoint0X128)) / Q128 + share(hookPending.amount0),
    amount1: holding.owed1 + (unstaked * since(state.accFee1X128, holding.checkpoint1X128)) / Q128 + share(hookPending.amount1),
  };
}

export function depositCall(range: Omit<FablesRange, 'id' | 'poolId'>, liquidity: bigint, amount0Max: bigint, amount1Max: bigint, deadline: bigint): string {
  return FABLES_HOOK_ABI.encodeFunctionData('deposit', [keyTuple(range.key), range.tickLower, range.tickUpper, liquidity, amount0Max, amount1Max, deadline]);
}

/**
 * Withdraw `liquidity` shares to `to` (staked ones are unstaked first). The current build pays the booked fees in the
 * same call (withdrawAndClaim, `maxFeeBps` the highest claim fee accepted); the legacy one only books them.
 */
export function withdrawCall(
  range: Omit<FablesRange, 'id' | 'poolId'>,
  liquidity: bigint,
  to: string,
  amount0Min: bigint,
  amount1Min: bigint,
  deadline: bigint,
  claim?: { maxFeeBps: number },
): string {
  const args = [keyTuple(range.key), range.tickLower, range.tickUpper, liquidity, to, amount0Min, amount1Min, deadline] as const;
  return claim
    ? FABLES_HOOK_ABI.encodeFunctionData('withdrawAndClaim', [...args, claim.maxFeeBps])
    : FABLES_HOOK_ABI.encodeFunctionData('withdraw', args);
}

export function claimFeesCall(range: Omit<FablesRange, 'id' | 'poolId'>, to: string, maxFeeBps: number): string {
  return FABLES_HOOK_ABI.encodeFunctionData('claimFees', [keyTuple(range.key), range.tickLower, range.tickUpper, to, maxFeeBps]);
}

export function stakeCall(range: Omit<FablesRange, 'id' | 'poolId'>, shares: bigint, legacy: boolean): string {
  const args = [keyTuple(range.key), range.tickLower, range.tickUpper, shares] as const;
  return legacy
    ? FABLES_HOOK_ABI.encodeFunctionData('stake((address,address,uint24,int24,address),int24,int24,uint128)', args)
    : FABLES_HOOK_ABI.encodeFunctionData('stake((address,address,uint24,int24,address),int24,int24,uint128,uint256)', [...args, 0n]);
}

export function unstakeCall(range: Omit<FablesRange, 'id' | 'poolId'>, shares: bigint): string {
  return FABLES_HOOK_ABI.encodeFunctionData('unstake', [keyTuple(range.key), range.tickLower, range.tickUpper, shares]);
}

/** A pool of the registry. */
export interface FablesPool {
  key: PoolKey;
  poolId: string;
}

type BlockTag = number | 'latest';

/** Reads the ledgers of the Fables hooks. */
export class FablesLedger {
  private readonly ranges = new Map<string, FablesRange>();
  private readonly legacyHooks = new Map<string, Promise<boolean>>();
  private poolList?: { at: number; pools: Promise<FablesPool[]> };
  private readonly gate: Contract;
  private readonly registry: Contract;

  constructor(
    readonly provider: Provider,
    private readonly now: () => number = Date.now,
  ) {
    this.gate = new Contract(FABLES_BALLOT_GATE, GATE_ABI, provider);
    this.registry = new Contract(FABLES_REGISTRY, REGISTRY_ABI, provider);
  }

  private hook(address: string): Contract {
    return new Contract(address, FABLES_HOOK_ABI, this.provider);
  }

  /** Remembers a range the app knows already (a new position): no search through the hooks. */
  remember(range: FablesRange): void {
    this.ranges.set(range.id.toString(), range);
  }

  /** The range of an id: the hook that registered it (its first deposit). Undefined if no Fables hook knows it. */
  async range(id: bigint, hooks: readonly string[] = FABLES_HOOKS): Promise<FablesRange | undefined> {
    const known = this.ranges.get(id.toString());
    if (known) return known;
    const answers = await Promise.all(
      hooks.map(async (hook) => {
        const result = await this.hook(hook).rangeKey(id);
        return result.set ? { hook, result } : undefined;
      }),
    );
    const found = answers.find((answer) => answer !== undefined);
    if (!found) return undefined;
    const key = keyFromResult(found.result.key);
    if (getAddress(key.hooks) !== getAddress(found.hook)) return undefined;
    const range: FablesRange = {
      id,
      hook: getAddress(found.hook),
      key,
      poolId: poolIdOf(key),
      tickLower: Number(found.result.tickLower),
      tickUpper: Number(found.result.tickUpper),
    };
    this.ranges.set(id.toString(), range);
    return range;
  }

  /** The range of a pool and ticks (it need not exist yet). */
  rangeOf(key: PoolKey, tickLower: number, tickUpper: number): FablesRange {
    const poolId = poolIdOf(key);
    const range: FablesRange = { id: rangeIdOf(poolId, tickLower, tickUpper), hook: getAddress(key.hooks), key, poolId, tickLower, tickUpper };
    this.ranges.set(range.id.toString(), range);
    return range;
  }

  async holding(range: FablesRange, owner: string, blockTag: BlockTag = 'latest'): Promise<FablesHolding> {
    const hook = this.hook(range.hook);
    const [shares, position] = await Promise.all([
      hook.balanceOf(owner, range.id, { blockTag }) as Promise<bigint>,
      hook.userPosition(range.id, owner, { blockTag }) as Promise<{
        staked: bigint;
        owed0: bigint;
        owed1: bigint;
        checkpoint0X128: bigint;
        checkpoint1X128: bigint;
      }>,
    ]);
    return {
      shares,
      staked: position.staked,
      owed0: position.owed0,
      owed1: position.owed1,
      checkpoint0X128: position.checkpoint0X128,
      checkpoint1X128: position.checkpoint1X128,
    };
  }

  async rangeState(range: FablesRange, blockTag: BlockTag = 'latest'): Promise<FablesRangeState> {
    const state = await this.hook(range.hook).rangeState(range.id, { blockTag });
    return { totalShares: state.totalShares, totalStaked: state.totalStaked, accFee0X128: state.accFee0X128, accFee1X128: state.accFee1X128 };
  }

  /** Shares of the wallet in a range (one read). */
  async shares(range: FablesRange, owner: string, blockTag: BlockTag = 'latest'): Promise<bigint> {
    return (await this.hook(range.hook).balanceOf(owner, range.id, { blockTag })) as bigint;
  }

  /** Claim fee (basis points) unstaked fees of the range pay now. */
  async claimFeeBps(range: FablesRange): Promise<number> {
    return Number(await this.hook(range.hook).effectiveClaimFee(range.id));
  }

  /** True for a hook of the first build (stake without the minimum gauge weight, no withdrawAndClaim). */
  legacy(hook: string): Promise<boolean> {
    const address = getAddress(hook);
    if (FABLES_LEGACY_HOOKS.includes(address)) return Promise.resolve(true);
    if (FABLES_CURRENT_HOOKS.includes(address)) return Promise.resolve(false);
    let known = this.legacyHooks.get(address);
    if (!known) {
      // a hook the app does not list: its code tells (PUSH4 of the selector of the stake with five arguments)
      known = this.provider.getCode(address).then((code) => !code.toLowerCase().includes(`63${STAKE5.slice(2)}`));
      known.catch(() => this.legacyHooks.delete(address));
      this.legacyHooks.set(address, known);
    }
    return known;
  }

  /** True while the pool's gauge earns (the hook refuses stakes otherwise). */
  async earning(poolId: string): Promise<boolean> {
    return (await this.gate.isGaugeEarning(poolId)) as boolean;
  }

  /** Active pools of the registry (kept 10 minutes). */
  pools(): Promise<FablesPool[]> {
    const now = this.now();
    if (this.poolList && now - this.poolList.at < 600_000) return this.poolList.pools;
    const pools = (async () => {
      const list = (await this.registry.activePools()) as { key: Parameters<typeof keyFromResult>[0]; id: string; active: boolean }[];
      return list
        .filter((entry) => entry.active)
        .map((entry) => ({ key: keyFromResult(entry.key), poolId: entry.id.toLowerCase() }))
        .filter((pool) => poolIdOf(pool.key) === pool.poolId);
    })();
    pools.catch(() => {
      if (this.poolList?.pools === pools) this.poolList = undefined;
    });
    this.poolList = { at: now, pools };
    return pools;
  }

  /** Pools of a pair (the native coin stands for `weth` here, as the wallet holds it). */
  async poolsFor(tokenA: string, tokenB: string, weth?: string): Promise<FablesPool[]> {
    const book = (currency: string) => (isNativeCurrency(currency) && weth ? getAddress(weth) : getAddress(currency));
    const wanted = new Set([getAddress(tokenA), getAddress(tokenB)]);
    return (await this.pools()).filter((pool) => wanted.has(book(pool.key.currency0)) && wanted.has(book(pool.key.currency1)) && book(pool.key.currency0) !== book(pool.key.currency1));
  }
}

// ---------------------------------------------------------------- emissions (the stream)

export interface StreamLeaf {
  kind: number;
  /** uint256: the wallet's address for kind 0. */
  id: bigint;
  /** All FABLES ever earned by it (18 decimals); what is owed is this less what was claimed. */
  cumulative: bigint;
  proof: string[];
}

export interface StreamFile {
  root: string;
  asOf: number;
  leaves: Map<string, StreamLeaf>;
}

const HASH = /^0x[0-9a-fA-F]{64}$/;
const UINT = /^\d{1,78}$/;

/** The proofs file of the stream, checked for its form; wallet leaves (kind 0) by lower-case address. */
export function parseStreamFile(json: unknown): StreamFile {
  const file = json as { root?: unknown; asOf?: unknown; leaves?: unknown };
  if (typeof file?.root !== 'string' || !HASH.test(file.root) || !Array.isArray(file.leaves)) throw new Error('Die Beweis-Datei von Fables hat ein unbekanntes Format.');
  const leaves = new Map<string, StreamLeaf>();
  for (const raw of file.leaves as { kind?: unknown; id?: unknown; cumulative?: unknown; proof?: unknown }[]) {
    if (raw?.kind !== 0 || typeof raw.id !== 'string' || !UINT.test(raw.id) || typeof raw.cumulative !== 'string' || !UINT.test(raw.cumulative)) continue;
    if (!Array.isArray(raw.proof) || !raw.proof.every((step) => typeof step === 'string' && HASH.test(step))) continue;
    const id = BigInt(raw.id);
    if (id >= 1n << 160n) continue;
    const address = `0x${id.toString(16).padStart(40, '0')}`;
    leaves.set(address, { kind: 0, id, cumulative: BigInt(raw.cumulative), proof: raw.proof as string[] });
  }
  return { root: file.root.toLowerCase(), asOf: Number(file.asOf) || 0, leaves };
}

/** Hash of a leaf as the stream builds it: keccak256(keccak256(abi.encode(kind, id, cumulative))). */
export function streamLeafHash(leaf: Pick<StreamLeaf, 'kind' | 'id' | 'cumulative'>): string {
  return keccak256(keccak256(coder.encode(['uint8', 'uint256', 'uint256'], [leaf.kind, leaf.id, leaf.cumulative])));
}

/** True if the proof leads from the leaf to `root` (pairs hashed in sorted order). */
export function verifyStreamProof(leaf: StreamLeaf, root: string): boolean {
  let hash = streamLeafHash(leaf);
  for (const step of leaf.proof) {
    const [a, b] = BigInt(hash) <= BigInt(step) ? [hash, step] : [step, hash];
    hash = keccak256(`0x${a.slice(2)}${b.slice(2)}`);
  }
  return hash.toLowerCase() === root.toLowerCase();
}

/** Key the stream books a claimant's claimed amount under. */
export function streamKey(kind: number, id: bigint): string {
  return keccak256(coder.encode(['uint8', 'uint256'], [kind, id]));
}

export function streamClaimCall(leaf: StreamLeaf): string {
  return FABLES_STREAM_ABI.encodeFunctionData('claim', [leaf.kind, leaf.id, leaf.cumulative, leaf.proof]);
}

/** FABLES a wallet can claim now, with the leaf to claim them (undefined: none, or not in the file). */
export interface StreamOwed {
  amount: bigint;
  /** The leaf to claim with; only for a root the stream accepts claims for (its latest few). */
  leaf?: StreamLeaf;
  /** Settlement the amount is for (seconds). */
  asOf: number;
  /**
   * No proofs file of the latest roots came (or it was older): the amount is that of an earlier settlement the stream
   * posted (the copy the bot kept, or an old file), a lower bound: what a wallet earned only grows. Not claimable.
   */
  atLeast?: boolean;
  /** The wallet's leaf with its root, checked: for the bot to keep (shown when no file comes later). */
  keep?: KeptStreamLeaf;
}

/** A wallet's leaf and the root it belongs to, as the bot keeps it (strings: it goes into the stored state). */
export interface KeptStreamLeaf {
  root: string;
  asOf: number;
  id: string;
  cumulative: string;
  proof: string[];
}

export type FetchJson = (url: string) => Promise<unknown>;

/** Where the proofs come from: fables-proofs on S3 (the whole file) and the copy on GitHub (the wallet's part). */
export type StreamSource = 'fables' | 'mirror';

/** Proofs files by the function that fetched them and their address: the bots of all Fables positions share them. */
const FILES = new WeakMap<FetchJson, Map<string, { at: number; file: Promise<StreamFile> }>>();

/** How far back the stream's roots are searched for an older file or a kept leaf (hourly roots: a week). */
const ROOT_HISTORY_HOURS = 24 * 7;

/**
 * Reads what a wallet earned. The proofs file is the same for every wallet (fetching it tells fables.fi nothing about
 * the wallet); the copy on GitHub is split by the first byte of the address (GitHub sees that byte only).
 */
export class FablesStream {
  private readonly stream: Contract;

  constructor(
    readonly provider: Provider,
    private readonly fetchJson: FetchJson,
    private readonly now: () => number = Date.now,
    /** How long a file is used for the display; a claim takes one at most `freshMs` old. */
    private readonly keepMs = 30 * 60_000,
    /** In this order; the next one when a file does not come or is older than the roots the stream accepts. */
    private readonly sources: readonly StreamSource[] = ['fables', 'mirror'],
  ) {
    this.stream = new Contract(FABLES_STREAM, FABLES_STREAM_ABI, provider);
  }

  /** The proofs file (from fables-proofs, or the part of the copy that holds `account`), at most `maxAgeMs` old. */
  async proofs(maxAgeMs = this.keepMs, source: StreamSource = 'fables', account?: string): Promise<StreamFile> {
    const url = source === 'mirror' ? fablesMirrorUrl(account ?? '0x00') : FABLES_PROOFS_URL;
    const now = this.now();
    let files = FILES.get(this.fetchJson);
    if (!files) FILES.set(this.fetchJson, (files = new Map()));
    const kept = files.get(url);
    if (kept && now - kept.at <= maxAgeMs) return kept.file;
    const file = this.fetchJson(url).then(parseStreamFile);
    file.catch(() => {
      if (files.get(url)?.file === file) files.delete(url);
    });
    files.set(url, { at: now, file });
    return file;
  }

  /**
   * What `account` can claim: its leaf, checked against a root the stream holds now (one of the latest few) and the
   * proof, less what it claimed already. `freshMs`: the file may be at most that old (before a claim). Without such a
   * file (none came, or all were older), the most of an older file and `kept` whose root the stream posted in the
   * last week, as a lower bound (`atLeast`, not claimable).
   */
  async owed(account: string, freshMs?: number, blockTag: BlockTag = 'latest', kept?: KeptStreamLeaf): Promise<StreamOwed> {
    const wallet = account.toLowerCase();
    const roots = this.recentRoots(blockTag);
    const claimed = this.claimed(account, blockTag);
    roots.catch(() => undefined);
    claimed.catch(() => undefined);
    const older: { root: string; asOf: number; leaf?: StreamLeaf }[] = [];
    let failure: unknown;
    for (const source of this.sources) {
      let file: StreamFile;
      try {
        file = await this.proofs(freshMs, source, account);
      } catch (error) {
        failure ??= error;
        continue;
      }
      const leaf = file.leaves.get(wallet);
      if (leaf && !verifyStreamProof(leaf, file.root)) {
        this.forget(source, account);
        failure ??= new Error('Der Beweis für die FABLES-Rewards passt nicht zur Datei von Fables.');
        continue;
      }
      if (!(await roots).includes(file.root)) {
        // a file older than the roots the stream accepts (or not posted yet): fetched again next time
        this.forget(source, account);
        older.push({ root: file.root, asOf: file.asOf, leaf });
        continue;
      }
      if (!leaf) return { amount: 0n, asOf: file.asOf };
      const done = await claimed;
      return {
        amount: leaf.cumulative > done ? leaf.cumulative - done : 0n,
        leaf: leaf.cumulative > done ? leaf : undefined,
        asOf: file.asOf,
        keep: keptLeaf(leaf, file.root, file.asOf),
      };
    }
    // nothing of the latest roots: an earlier settlement the stream posted still tells the least the wallet earned
    const candidates = older.flatMap((file) => (file.leaf ? [{ root: file.root, asOf: file.asOf, leaf: file.leaf }] : []));
    const fromKept = kept ? leafOfKept(kept, wallet) : undefined;
    if (fromKept && verifyStreamProof(fromKept, kept!.root)) candidates.push({ root: kept!.root.toLowerCase(), asOf: kept!.asOf, leaf: fromKept });
    candidates.sort((a, b) => (b.leaf.cumulative > a.leaf.cumulative ? 1 : b.leaf.cumulative < a.leaf.cumulative ? -1 : 0));
    for (const candidate of candidates) {
      if (!(await this.posted(candidate.root, candidate.asOf, blockTag))) continue;
      const done = await claimed;
      return {
        amount: candidate.leaf.cumulative > done ? candidate.leaf.cumulative - done : 0n,
        asOf: candidate.asOf,
        atLeast: true,
        keep: keptLeaf(candidate.leaf, candidate.root, candidate.asOf),
      };
    }
    if (older.length && !failure) throw new Error('Die Beweis-Datei von Fables passt zu keinem aktuellen Root des Streams.');
    throw failure ?? new Error('Die Beweis-Datei von Fables passt zu keinem aktuellen Root des Streams.');
  }

  /** The next call fetches the file(s) again. */
  forget(source?: StreamSource, account?: string): void {
    if (!source) {
      FILES.delete(this.fetchJson);
      return;
    }
    FILES.get(this.fetchJson)?.delete(source === 'mirror' ? fablesMirrorUrl(account ?? '0x00') : FABLES_PROOFS_URL);
  }

  private claimed(account: string, blockTag: BlockTag): Promise<bigint> {
    return this.stream.claimedOf(streamKey(0, BigInt(account)), { blockTag }) as Promise<bigint>;
  }

  private async recentRoots(blockTag: BlockTag): Promise<string[]> {
    const count = Number(await this.stream.rootCount({ blockTag }));
    const indexes = Array.from({ length: Math.min(ROOT_DEPTH, count) }, (_, i) => count - 1 - i);
    const roots = await Promise.all(indexes.map((index) => this.stream.rootAt(index, { blockTag }) as Promise<{ root: string }>));
    return roots.map((entry) => entry.root.toLowerCase());
  }

  /**
   * True if the stream posted `root` (settlement `asOf`) in the last week: one root an hour, so its index is about the
   * hours since; the roots around that index are read (five calls, not a week of them).
   */
  private async posted(root: string, asOf: number, blockTag: BlockTag): Promise<boolean> {
    const count = Number(await this.stream.rootCount({ blockTag }));
    if (count === 0) return false;
    const latest = (await this.stream.rootAt(count - 1, { blockTag })) as { root: string; asOf: bigint };
    const back = Math.round((Number(latest.asOf) - asOf) / 3600);
    if (!(back >= 0 && back <= ROOT_HISTORY_HOURS)) return latest.root.toLowerCase() === root;
    const indexes = [back - 2, back - 1, back, back + 1, back + 2].map((k) => count - 1 - k).filter((index) => index >= 0 && index < count);
    const roots = await Promise.all(indexes.map((index) => this.stream.rootAt(index, { blockTag }) as Promise<{ root: string }>));
    return roots.some((entry) => entry.root.toLowerCase() === root);
  }
}

function keptLeaf(leaf: StreamLeaf, root: string, asOf: number): KeptStreamLeaf {
  return { root, asOf, id: leaf.id.toString(), cumulative: leaf.cumulative.toString(), proof: [...leaf.proof] };
}

/** The leaf of a kept copy, if it is well-formed and the wallet's. */
function leafOfKept(kept: KeptStreamLeaf, wallet: string): StreamLeaf | undefined {
  if (!HASH.test(kept.root) || !UINT.test(kept.id) || !UINT.test(kept.cumulative) || !Array.isArray(kept.proof)) return undefined;
  if (!kept.proof.every((step) => typeof step === 'string' && HASH.test(step))) return undefined;
  const id = BigInt(kept.id);
  if (`0x${id.toString(16).padStart(40, '0')}` !== wallet) return undefined;
  return { kind: 0, id, cumulative: BigInt(kept.cumulative), proof: kept.proof };
}

// ---------------------------------------------------------------- APR and positions from fables.fi

/** What staked liquidity in range earned in the last settled week, per pool id (percent a year); fables.fi's API. */
export function parseStakedApr(json: unknown): Map<string, number> {
  const markets = (json as { markets?: unknown })?.markets;
  const result = new Map<string, number>();
  if (!markets || typeof markets !== 'object') return result;
  for (const [id, value] of Object.entries(markets as Record<string, unknown>)) {
    if (!HASH.test(id)) continue;
    const apr = Number(value);
    if (Number.isFinite(apr) && apr >= 0) result.set(id.toLowerCase(), apr);
  }
  return result;
}

// ------------------------------------------------------------------ finding a wallet's ranges in the logs

/**
 * The block in which each hook minted its first shares (read on-chain on 19.12.2026): no wallet holds shares of a
 * hook from before. The search for a wallet's ranges starts there.
 */
export const FABLES_HOOK_FIRST_BLOCK: Readonly<Record<string, number>> = Object.fromEntries(
  (
    [
      ['0x5Eb87F69bE00Df39981622Fd60A8De4b7837e080', 54592934],
      ['0x08E52564Bad99E05a694b4809F397edcA417A080', 54592992],
      ['0xcA89f079AF00f752bfD3C345358Dc38d4d73e080', 54593032],
      ['0x594e8e6281eDf2d363a0293a50004Cf868E7a080', 54593074],
      ['0x66622f77B797D506e5376F7798b67ab288966080', 37277340],
      ['0xA0E8fBFf13E24Af2b5e61A72800E08a161bDe080', 37277395],
      ['0x79576FBAD6e83915630BBB5D5658483F05532080', 41265062],
      ['0x70a9A88402989226847Ec122043CE5e7FF462080', 41265104],
      ['0x67D86050d22D574Df046F3D90F722045F714e080', 41265151],
      ['0x06a889870C8f83640D6816319f72e2aA579b6080', 41265183],
      ['0xB608a78761f179f7C56f15E7D13921B92F00a080', 44872063],
      ['0xA4570C37590E45f0b06898123D4de16307A32080', 44872109],
      ['0x8AF95932eC4484fb10C641a4cBcf19a798cB2080', 44872153],
    ] as const
  ).map(([hook, block]) => [getAddress(hook), block]),
);
/** Robinhood's RPC answers the logs of one address with single topic values for up to 10 million blocks. */
export const FABLES_LOG_SPAN = 10_000_000;
/**
 * Pause between two log requests: with 250 ms the RPC never limited a search of its own, with 150 ms it did; 500 ms
 * leaves room for the bots on the chain (the first search of a wallet takes a little over a minute).
 */
export const FABLES_LOG_GAP_MS = 500;
/** How often a request the RPC limited in its answer (code 429) is sent again, after `FABLES_LOG_RETRY_MS`. */
const FABLES_LOG_RETRIES = 4;
const FABLES_LOG_RETRY_MS = 4000;
const SHARE_TRANSFER = topicOf('Transfer(address,address,address,uint256,uint256)');

/**
 * Ranges of a wallet found in the hooks' share transfers. `block`: every hook is searched up to there. `next`: a search
 * that stopped (the RPC limited it) searched some hooks further; per hook the first block it still has to read.
 */
export interface FablesLogScan {
  block: number;
  next?: Record<string, number>;
  ranges: { id: string; hook: string }[];
}

export interface FablesLogFilter {
  address: string;
  topics: (string | null)[];
  fromBlock: number;
  toBlock: number;
}
export type FablesGetLogs = (filter: FablesLogFilter) => Promise<readonly { topics: readonly string[] }[]>;

/** A search kept in the storage, or undefined if it is not one (then the search starts again). */
export function parseLogScan(json: unknown): FablesLogScan | undefined {
  const value = json as { block?: unknown; next?: unknown; ranges?: unknown } | undefined;
  if (!value || !Number.isSafeInteger(value.block) || !Array.isArray(value.ranges)) return undefined;
  const ranges: FablesLogScan['ranges'] = [];
  for (const entry of value.ranges as { id?: unknown; hook?: unknown }[]) {
    if (typeof entry?.id !== 'string' || !/^\d{1,80}$/.test(entry.id) || typeof entry.hook !== 'string') return undefined;
    if (!(getAddress(entry.hook) in FABLES_HOOK_FIRST_BLOCK)) return undefined;
    ranges.push({ id: entry.id, hook: getAddress(entry.hook) });
  }
  const scan: FablesLogScan = { block: value.block as number, ranges };
  if (value.next !== undefined) {
    if (!value.next || typeof value.next !== 'object') return undefined;
    const next: Record<string, number> = {};
    for (const [hook, block] of Object.entries(value.next as Record<string, unknown>)) {
      if (!(getAddress(hook) in FABLES_HOOK_FIRST_BLOCK) || !Number.isSafeInteger(block)) return undefined;
      next[getAddress(hook)] = block as number;
    }
    scan.next = next;
  }
  return scan;
}

/** The RPC limited the request in its answer (JSON-RPC code 429): worth asking again after a few seconds. */
function limitedInAnswer(error: unknown): boolean {
  const inner = error as { error?: { code?: unknown; message?: unknown }; info?: { error?: { code?: unknown; message?: unknown } } };
  const code = inner?.error?.code ?? inner?.info?.error?.code;
  const message = String(inner?.error?.message ?? inner?.info?.error?.message ?? '');
  return code === 429 || /too many requests|rate limit/i.test(message);
}

/**
 * The ranges a wallet ever received shares of: a deposit mints them (ERC-6909 `Transfer` from 0 to the owner, topic2 =
 * owner, topic3 = range id), and so does a transfer from another wallet. One request per hook and 10 million blocks
 * (a smaller limit the RPC names in its refusal is taken), one after the other with a pause: the first search of a
 * wallet takes about 135 requests (a little over a minute), a later one starts where the kept search ended (one request per
 * hook). If the RPC stops answering, `keep` gets what was searched so far before the error is thrown: the next search
 * goes on from there. The ranges are candidates: the app reads every one on-chain.
 */
export async function scanFablesRanges(
  getLogs: FablesGetLogs,
  owner: string,
  latest: number,
  kept?: FablesLogScan,
  options: { span?: number; gapMs?: number; retryMs?: number; keep?: (scan: FablesLogScan) => void } = {},
): Promise<FablesLogScan> {
  const topics = [SHARE_TRANSFER, null, zeroPadValue(getAddress(owner), 32)];
  const ranges = new Map((kept?.ranges ?? []).map((range) => [range.id, range]));
  const block = kept?.block ?? 0;
  const next: Record<string, number> = {};
  const gap = options.gapMs ?? FABLES_LOG_GAP_MS;
  let span = options.span ?? FABLES_LOG_SPAN;
  let first = true;
  for (const [hook, start] of Object.entries(FABLES_HOOK_FIRST_BLOCK)) {
    let from = Math.max(start, kept?.next?.[hook] ?? block + 1);
    let limited = 0;
    while (from <= latest) {
      const to = Math.min(latest, from + span - 1);
      if (!first) await sleep(gap);
      first = false;
      let logs: readonly { topics: readonly string[] }[];
      try {
        logs = await getLogs({ address: hook, topics, fromBlock: from, toBlock: to });
      } catch (error) {
        const limit = namedLogLimit(error, to - from + 1);
        if (limit !== undefined) {
          span = limit;
          continue;
        }
        if (limitedInAnswer(error) && limited < FABLES_LOG_RETRIES) {
          limited++;
          await sleep(options.retryMs ?? FABLES_LOG_RETRY_MS);
          continue;
        }
        next[hook] = from;
        // hooks not reached keep where the kept search had them
        for (const [other, at] of Object.entries(kept?.next ?? {})) if (!(other in next) && at > block + 1) next[other] = at;
        options.keep?.({ block, next, ranges: [...ranges.values()] });
        throw error;
      }
      for (const log of logs) {
        const id = log.topics[3];
        if (typeof id === 'string') ranges.set(BigInt(id).toString(), { id: BigInt(id).toString(), hook });
      }
      from = to + 1;
    }
    next[hook] = Math.max(from, latest + 1);
  }
  // every hook is searched up to the lowest of them; a node that lags behind the kept search leaves some further on
  const reached = Object.values(next);
  const done = Math.min(...reached) - 1;
  return reached.every((at) => at === done + 1) ? { block: done, ranges: [...ranges.values()] } : { block: done, next, ranges: [...ranges.values()] };
}

/** Range ids of a wallet as fables.fi's indexer lists them (candidates only: the app reads every one on-chain). */
export function parseIndexerRanges(json: unknown): { rangeId: bigint; poolId: string }[] {
  const positions = (json as { data?: { Position?: unknown } })?.data?.Position;
  if (!Array.isArray(positions)) return [];
  const result: { rangeId: bigint; poolId: string }[] = [];
  for (const entry of positions as { range_id?: unknown; pool_id?: unknown }[]) {
    if (typeof entry?.range_id !== 'string' || !HASH.test(entry.range_id) || typeof entry.pool_id !== 'string' || !HASH.test(entry.pool_id)) continue;
    result.push({ rangeId: BigInt(entry.range_id), poolId: entry.pool_id.toLowerCase() });
  }
  return result;
}
