// Hybra (HyperEVM): pools of the first Aerodrome Slipstream with the gauges of Blackhole's ve(3,3)
// (code-423n4/2025-10-hybra-finance, ve33/contracts/CLGauge/GaugeCL.sol and RewardHYBR.sol; checked on-chain
// 19.12.2026). What differs from Aero's and up.'s gauges:
// - withdraw(tokenId, redeemType) pays the rewards on the way out, getReward only through the GaugeManager
//   (claimRewards(gauge, ids, redeemType), the gauge's DISTRIBUTION());
// - the rewards come as rHYBR, redeemed in the same call: type 0 for HYBR at the conversion rate of rHYBR
//   (fixedConversionRate, 80 % in December 2026; the rest goes to gHYBR), 1 for a veHYBR locked for the longest time,
//   2 for gHYBR (transfer lock, withdrawal only as a locked veNFT). The bot takes HYBR (type 0) and swaps it;
// - the gauge keeps its depositors to itself (no stakedValues, no stakedContains): earned(tokenId) answers only the
//   depositor (msg.sender), anyone else gets "Not Staked". To read that for a wallet without a transaction, the code of
//   Multicall3 is placed at the wallet's own address for one eth_call (a state override): its calls then come from the
//   wallet. The NFTs a gauge holds come from the position manager (balanceOf, tokenOfOwnerByIndex);
// - no minimum stake time; unstaked positions earn no fees (unstakedFee 100 %), staked ones' fees go to the voters.
import { Contract, ZeroAddress, getAddress, isError, type Provider } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { type MulticallFn, readMany } from './gauge-pools.ts';
import { MULTICALL3_CODE } from './multicall3-code.ts';
import type { RawCaller } from './swap-quoter.ts';

/** rHYBR redeemed for HYBR (with the conversion rate's penalty). */
export const REDEEM_TO_HYBR = 0;

export const HYBRA_GAUGE_ABI = [
  'function deposit(uint256 tokenId)',
  'function withdraw(uint256 tokenId, uint8 redeemType)',
  'function earned(uint256 tokenId) view returns (uint256)',
  'function rewardRate() view returns (uint256)',
  'function rewardToken() view returns (address)',
  'function rHYBR() view returns (address)',
  'function DISTRIBUTION() view returns (address)',
] as const;

const GAUGE = lazyInterface(HYBRA_GAUGE_ABI);
const MANAGER = lazyInterface(['function claimRewards(address _gauge, uint256[] _nftIds, uint8 _redeemType)']);
const RHYBR = lazyInterface(['function fixedConversionRate() view returns (uint256)']);
const NPM = lazyInterface([
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
]);
const FACTORY = lazyInterface(['function allPoolsLength() view returns (uint256)', 'function allPools(uint256) view returns (address)']);
const POOL = lazyInterface(['function gauge() view returns (address)']);
const AGGREGATE3 = lazyInterface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

/** The rHYBR conversion rate is kept this long (it changes rarely, by the owner). */
const RATE_FRESH_MS = 10 * 60_000;
/**
 * Calls per eth_call with the state override: 300 earned() take about 2 million gas (measured 19.12.2026 on both
 * HyperEVM RPCs, all 1053 NFTs of Hybra's gauges in one call went through as well); a refused batch is halved.
 */
const OWNER_BATCH = 300;
const OWNER_MIN_BATCH = 25;

/** Calldata: unstake, the rewards go to the wallet as HYBR. */
export function withdrawData(tokenId: bigint): string {
  return GAUGE.encodeFunctionData('withdraw', [tokenId, REDEEM_TO_HYBR]);
}

/** Calldata: stake (the gauge takes the NFT; approve it for the gauge first). */
export function depositData(tokenId: bigint): string {
  return GAUGE.encodeFunctionData('deposit', [tokenId]);
}

/** Calldata for the GaugeManager: pay the rewards of staked positions as HYBR, they stay staked. */
export function claimData(gauge: string, tokenIds: readonly bigint[]): string {
  return MANAGER.encodeFunctionData('claimRewards', [gauge, tokenIds, REDEEM_TO_HYBR]);
}

/** A revert of the gauge itself ("Not Staked", "NA"): the position is not staked by that wallet. */
function refused(error: unknown): boolean {
  return isError(error, 'CALL_EXCEPTION');
}

export class HybraGauges {
  private readonly managers = new Map<string, Promise<string>>();
  private readonly rates = new Map<string, { at: number; rate: Promise<number> }>();

  constructor(
    private readonly provider: Provider,
    private readonly now: () => number = Date.now,
  ) {}

  /** rHYBR of the gauge before redeeming, as the wallet sees it; undefined: not staked by the wallet. */
  async earnedRaw(gauge: string, tokenId: bigint, account: string): Promise<bigint | undefined> {
    try {
      const data = await this.provider.call({ from: account, to: gauge, data: GAUGE.encodeFunctionData('earned', [tokenId]) });
      return GAUGE.decodeFunctionResult('earned', data)[0] as bigint;
    } catch (error) {
      if (refused(error)) return undefined;
      throw error;
    }
  }

  /** The position lies in the gauge for this wallet. */
  async stakedFor(gauge: string, tokenId: bigint, account: string): Promise<boolean> {
    return (await this.earnedRaw(gauge, tokenId, account)) !== undefined;
  }

  /** What redeeming gives for one rHYBR (fixedConversionRate / 10000, 0.8 in December 2026). */
  async redeemShare(gauge: string): Promise<number> {
    const key = gauge.toLowerCase();
    const known = this.rates.get(key);
    if (known && this.now() - known.at < RATE_FRESH_MS) return known.rate;
    const rate = (async () => {
      const contract = new Contract(gauge, HYBRA_GAUGE_ABI, this.provider);
      const rhybr = getAddress(await contract.rHYBR());
      const value = RHYBR.decodeFunctionResult('fixedConversionRate', await this.provider.call({ to: rhybr, data: RHYBR.encodeFunctionData('fixedConversionRate') }))[0] as bigint;
      return Number(value) / 10_000;
    })();
    this.rates.set(key, { at: this.now(), rate });
    rate.catch(() => this.rates.delete(key));
    return rate;
  }

  /** HYBR the wallet would get for the position now (rHYBR × conversion rate); undefined: not staked by it. */
  async earned(gauge: string, tokenId: bigint, account: string): Promise<bigint | undefined> {
    const [raw, share] = await Promise.all([this.earnedRaw(gauge, tokenId, account), this.redeemShare(gauge)]);
    return raw === undefined ? undefined : redeemed(raw, share);
  }

  /** The GaugeManager that pays the rewards without unstaking (the gauge's DISTRIBUTION). */
  manager(gauge: string): Promise<string> {
    const key = gauge.toLowerCase();
    let known = this.managers.get(key);
    if (!known) {
      known = (new Contract(gauge, HYBRA_GAUGE_ABI, this.provider).DISTRIBUTION() as Promise<string>).then(getAddress);
      this.managers.set(key, known);
      known.catch(() => this.managers.delete(key));
    }
    return known;
  }
}

/** HYBR for an amount of rHYBR at the conversion rate (rounded down like RewardHYBR). */
export function redeemed(raw: bigint, share: number): bigint {
  const basis = BigInt(Math.round(share * 10_000));
  return (raw * basis) / 10_000n;
}

/** Calldata and state override: `calls` made by `owner` itself (Multicall3's code at its address for one eth_call). */
export function asOwnerCall(owner: string, calls: readonly { to: string; data: string }[]): unknown[] {
  const data = AGGREGATE3.encodeFunctionData('aggregate3', [calls.map((call) => ({ target: call.to, allowFailure: true, callData: call.data }))]);
  return [{ from: owner, to: owner, data }, 'latest', { [owner]: { code: MULTICALL3_CODE } }];
}

/** Answers of calls made as `owner` (undefined where a call reverted). */
export async function callsAsOwner(raw: RawCaller, owner: string, calls: readonly { to: string; data: string }[]): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = [];
  for (let start = 0; start < calls.length; start += OWNER_BATCH) out.push(...(await ownerBatch(raw, owner, calls.slice(start, start + OWNER_BATCH))));
  return out;
}

async function ownerBatch(raw: RawCaller, owner: string, calls: readonly { to: string; data: string }[]): Promise<(string | undefined)[]> {
  if (!calls.length) return [];
  let answer: string;
  try {
    answer = (await raw.send('eth_call', asOwnerCall(owner, calls))) as string;
  } catch (error) {
    // a node that refused the batch (too large, too much gas, a passing hiccup seen once on HyperEVM): halves
    if (calls.length <= OWNER_MIN_BATCH) throw error;
    const half = Math.ceil(calls.length / 2);
    return [...(await ownerBatch(raw, owner, calls.slice(0, half))), ...(await ownerBatch(raw, owner, calls.slice(half)))];
  }
  const results = AGGREGATE3.decodeFunctionResult('aggregate3', answer)[0] as { success: boolean; returnData: string }[];
  if (results.length !== calls.length) throw new Error('Antwort mit falscher Länge');
  return results.map((result) => (result.success ? result.returnData : undefined));
}

/** The positions `owner` has staked in one gauge (the NFTs it holds, asked as the owner). */
export async function stakedInGauge(call: MulticallFn, raw: RawCaller, gauge: string, positionManager: string, owner: string): Promise<bigint[]> {
  const [count] = await readMany(call, [{ to: positionManager, data: NPM.encodeFunctionData('balanceOf', [gauge]) }]);
  if (count === undefined) throw new Error('Positionen des Gauges nicht lesbar');
  const n = Number(NPM.decodeFunctionResult('balanceOf', count)[0]);
  const ids = await readMany(call, Array.from({ length: n }, (_, index) => ({ to: positionManager, data: NPM.encodeFunctionData('tokenOfOwnerByIndex', [gauge, index]) })));
  const held = ids.flatMap((answer) => (answer ? [NPM.decodeFunctionResult('tokenOfOwnerByIndex', answer)[0] as bigint] : []));
  const mine = await callsAsOwner(raw, getAddress(owner), held.map((tokenId) => ({ to: gauge, data: GAUGE.encodeFunctionData('earned', [tokenId]) })));
  return held.filter((_, i) => mine[i] !== undefined);
}

export interface HybraStaked {
  tokenId: bigint;
  pool: string;
  gauge: string;
}

/** Pools of a factory read before, by lower-case factory address. */
export type HybraPoolMemory = Map<string, string[]>;

/**
 * All positions `owner` has staked in Hybra's gauges: the NFTs every gauge holds (position manager), then earned()
 * of each as the owner (one eth_call with the state override per 300). A few requests per chain.
 */
export async function hybraStakedPositions(
  call: MulticallFn,
  raw: RawCaller,
  factory: string,
  positionManager: string,
  owner: string,
  memory: HybraPoolMemory = new Map(),
): Promise<HybraStaked[]> {
  const key = factory.toLowerCase();
  const [lengthAnswer] = await readMany(call, [{ to: factory, data: FACTORY.encodeFunctionData('allPoolsLength') }]);
  if (lengthAnswer === undefined) throw new Error('Pools der Factory nicht lesbar');
  const length = Number(FACTORY.decodeFunctionResult('allPoolsLength', lengthAnswer)[0]);
  const known = memory.get(key) ?? [];
  if (known.length < length) {
    const answers = await readMany(
      call,
      Array.from({ length: length - known.length }, (_, i) => ({ to: factory, data: FACTORY.encodeFunctionData('allPools', [known.length + i]) })),
    );
    if (answers.some((answer) => answer === undefined)) throw new Error('Pools der Factory nicht lesbar');
    memory.set(key, [...known, ...answers.map((answer) => getAddress(FACTORY.decodeFunctionResult('allPools', answer!)[0] as string))]);
  }
  const pools = memory.get(key) ?? [];
  const gauges = (await readMany(call, pools.map((pool) => ({ to: pool, data: POOL.encodeFunctionData('gauge') })))).map((answer) => {
    if (!answer || answer.length < 66) return undefined;
    const gauge = getAddress(POOL.decodeFunctionResult('gauge', answer)[0] as string);
    return gauge === ZeroAddress ? undefined : gauge;
  });
  const withGauge = pools.flatMap((pool, i) => (gauges[i] ? [{ pool, gauge: gauges[i]! }] : []));
  const counts = await readMany(call, withGauge.map(({ gauge }) => ({ to: positionManager, data: NPM.encodeFunctionData('balanceOf', [gauge]) })));
  const slots = withGauge.flatMap((entry, i) => {
    const count = counts[i] ? Number(NPM.decodeFunctionResult('balanceOf', counts[i]!)[0]) : 0;
    return Array.from({ length: count }, (_, index) => ({ ...entry, index }));
  });
  const ids = await readMany(call, slots.map(({ gauge, index }) => ({ to: positionManager, data: NPM.encodeFunctionData('tokenOfOwnerByIndex', [gauge, index]) })));
  const held = slots.flatMap((slot, i) => (ids[i] ? [{ pool: slot.pool, gauge: slot.gauge, tokenId: NPM.decodeFunctionResult('tokenOfOwnerByIndex', ids[i]!)[0] as bigint }] : []));
  const mine = await callsAsOwner(raw, getAddress(owner), held.map(({ gauge, tokenId }) => ({ to: gauge, data: GAUGE.encodeFunctionData('earned', [tokenId]) })));
  return held.filter((_, i) => mine[i] !== undefined);
}
