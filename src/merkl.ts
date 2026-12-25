// Merkl rewards of a wallet (paid for liquidity in many pools and for deposits in vaults such as Morpho's): what
// Merkl's API says the wallet can claim, and the claim at Merkl's Distributor. The amounts in Merkl's tree add up
// over time: a claim names the whole amount earned so far, the Distributor pays what was not claimed yet.
import { getAddress, isAddress } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import type { MerklClaimable } from './bots.ts';
import { isNoAnswer } from './chain.ts';

/** Merkl's Distributor (the same address on the chains of the app; checked against Merkl's root before a claim). */
export const MERKL_DISTRIBUTOR = '0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae';

export const MERKL_DISTRIBUTOR_ABI = [
  'function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs)',
  'function getMerkleRoot() view returns (bytes32)',
  'function claimed(address user, address token) view returns (uint208 amount, uint48 timestamp, bytes32 merkleRoot)',
];

const distributor = lazyInterface(MERKL_DISTRIBUTOR_ABI);

/** Rewards of `user` on one chain, or on several (chain ids joined by commas) in one answer. */
export function merklRewardsUrl(user: string, chainId: string): string {
  return `https://api.merkl.xyz/v4/users/${getAddress(user)}/rewards?chainId=${encodeURIComponent(chainId)}`;
}

/** Earned, but not in Merkl's tree yet: claimable after one of its next updates. */
export interface MerklPending {
  token: string;
  symbol: string;
  decimals: number;
  amount: bigint;
  price?: number;
}

export interface MerklRewards {
  /** Root of Merkl's tree the proofs belong to (the Distributor must have the same). */
  root?: string;
  rewards: MerklClaimable[];
  pending: MerklPending[];
}

const HASH = /^0x[0-9a-fA-F]{64}$/;

/**
 * Rewards of `user` on `chainId` from the answer of Merkl's API (`/v4/users/{user}/rewards`). Entries for other
 * chains or recipients, without proofs or with unreadable amounts are left out.
 */
export function parseMerklRewards(data: unknown, chainId: string, user: string): MerklRewards {
  const out: MerklClaimable[] = [];
  const waiting: MerklPending[] = [];
  let root: string | undefined;
  const me = user.toLowerCase();
  for (const entry of Array.isArray(data) ? data : []) {
    const chain = (entry as { chain?: { id?: unknown } })?.chain;
    if (String(chain?.id) !== chainId) continue;
    const rewards = (entry as { rewards?: unknown }).rewards;
    for (const raw of Array.isArray(rewards) ? rewards : []) {
      const reward = raw as {
        recipient?: unknown;
        amount?: unknown;
        claimed?: unknown;
        pending?: unknown;
        proofs?: unknown;
        root?: unknown;
        distributionChainId?: unknown;
        token?: { address?: unknown; symbol?: unknown; decimals?: unknown; price?: unknown; chainId?: unknown };
      };
      if (typeof reward?.recipient !== 'string' || reward.recipient.toLowerCase() !== me) continue;
      if (reward.distributionChainId !== undefined && String(reward.distributionChainId) !== chainId) continue;
      const token = reward.token;
      if (!token || typeof token.address !== 'string' || !isAddress(token.address)) continue;
      if (token.chainId !== undefined && String(token.chainId) !== chainId) continue;
      const decimals = Number(token.decimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) continue;
      const symbol = typeof token.symbol === 'string' ? token.symbol : '?';
      const price = typeof token.price === 'number' && Number.isFinite(token.price) && token.price > 0 ? token.price : undefined;
      const pending = toBigInt(reward.pending) ?? 0n;
      if (pending > 0n) waiting.push({ token: getAddress(token.address), symbol, decimals, amount: pending, price });
      const amount = toBigInt(reward.amount);
      const claimed = toBigInt(reward.claimed) ?? 0n;
      if (amount === undefined || amount <= 0n) continue;
      const proofs = Array.isArray(reward.proofs) ? reward.proofs.filter((proof): proof is string => typeof proof === 'string' && HASH.test(proof)) : [];
      if (!proofs.length || proofs.length !== (reward.proofs as unknown[]).length) continue;
      if (typeof reward.root === 'string' && HASH.test(reward.root)) root ??= reward.root;
      out.push({
        token: getAddress(token.address),
        symbol,
        decimals,
        amount,
        claimable: amount > claimed ? amount - claimed : 0n,
        price,
        proofs,
      });
    }
  }
  return { root, rewards: out, pending: waiting };
}

function toBigInt(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) return undefined;
  return BigInt(value);
}

/** The claim of `rewards` for `user` at the Distributor (all tokens in one transaction). */
export function merklClaimData(user: string, rewards: readonly MerklClaimable[]): string {
  const account = getAddress(user);
  return distributor.encodeFunctionData('claim', [
    rewards.map(() => account),
    rewards.map((reward) => reward.token),
    rewards.map((reward) => reward.amount),
    rewards.map((reward) => reward.proofs),
  ]);
}

export function merklRootData(): string {
  return distributor.encodeFunctionData('getMerkleRoot');
}

export function decodeMerklRoot(data: string): string {
  return distributor.decodeFunctionResult('getMerkleRoot', data)[0] as string;
}

/** What `user` claimed of `token` so far, as the Distributor counts it (the API may lag behind a claim). */
export function merklClaimedData(user: string, token: string): string {
  return distributor.encodeFunctionData('claimed', [getAddress(user), getAddress(token)]);
}

export function decodeMerklClaimed(data: string): bigint {
  return distributor.decodeFunctionResult('claimed', data)[0] as bigint;
}

/** What the reading and the claim need of a node (an ethers provider). */
export interface MerklNode {
  call(tx: { from?: string; to: string; data: string }): Promise<string>;
}

/**
 * What `user` can claim now, by the Distributor's own count (Merkl's API may lag behind a claim), and the root of the
 * tree it accepts: only proofs of that tree go through.
 */
export async function openMerklRewards(
  node: MerklNode,
  distributorAddress: string,
  user: string,
  rewards: readonly MerklClaimable[],
): Promise<{ root: string; open: MerklClaimable[] }> {
  const [root, claimed] = await Promise.all([
    node.call({ to: distributorAddress, data: merklRootData() }).then(decodeMerklRoot),
    Promise.all(rewards.map((reward) => node.call({ to: distributorAddress, data: merklClaimedData(user, reward.token) }).then(decodeMerklClaimed))),
  ]);
  return { root, open: rewards.map((reward, index) => ({ ...reward, claimable: reward.amount > claimed[index]! ? reward.amount - claimed[index]! : 0n })) };
}

/**
 * The rewards a claim of the wallet goes through with, by simulation: all of them, or, if one token refuses its
 * transfer (paused, points that are no token), the others without it. Throws when none goes through.
 */
export async function simulateMerklClaim(
  node: MerklNode,
  distributorAddress: string,
  user: string,
  rewards: readonly MerklClaimable[],
): Promise<{ take: MerklClaimable[]; refused: MerklClaimable[] }> {
  const attempt = (list: readonly MerklClaimable[]) => node.call({ from: user, to: distributorAddress, data: merklClaimData(user, list) });
  try {
    await attempt(rewards);
    return { take: [...rewards], refused: [] };
  } catch (error) {
    if (isNoAnswer(error) || rewards.length < 2) throw error;
    const alone = await Promise.allSettled(rewards.map((reward) => attempt([reward])));
    const take = rewards.filter((_, index) => alone[index]!.status === 'fulfilled');
    if (!take.length) throw error;
    await attempt(take);
    return { take, refused: rewards.filter((reward) => !take.includes(reward)) };
  }
}

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** A log of a mined transaction, as ethers has it. */
export interface MerklLog {
  address: string;
  topics: readonly string[];
  data: string;
}

/**
 * What a claim really brought into the wallet, by the token transfers of its transaction. Not simply the rewards it
 * names: Merkl pays some of them through a wrapper that burns itself in the claim and sends the real token instead
 * (USDe on Base, seen on a fork on 22.12.2026). `meta` reads symbol and decimals of a token the claim did not name.
 */
export async function claimedTokens(
  logs: readonly MerklLog[],
  user: string,
  rewards: readonly Pick<MerklClaimable, 'token' | 'symbol' | 'decimals' | 'claimable' | 'price'>[],
  meta: (token: string) => Promise<{ symbol: string; decimals: number }>,
): Promise<{ token: string; symbol: string; decimals: number; amount: bigint; price?: number }[]> {
  const me = user.toLowerCase();
  const net = new Map<string, bigint>();
  for (const log of logs) {
    // an ERC-20 transfer has two indexed addresses and the amount as its data (an NFT has three)
    if (log.topics[0] !== TRANSFER || log.topics.length !== 3 || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) continue;
    const [from, to] = [`0x${log.topics[1]!.slice(26)}`.toLowerCase(), `0x${log.topics[2]!.slice(26)}`.toLowerCase()];
    if (from === to || (from !== me && to !== me)) continue;
    const token = getAddress(log.address);
    const amount = BigInt(log.data);
    net.set(token, (net.get(token) ?? 0n) + (to === me ? amount : -amount));
  }
  const out = [];
  for (const [token, amount] of net) {
    if (amount <= 0n) continue;
    const named = rewards.find((reward) => reward.token === token);
    if (named) {
      out.push({ token, symbol: named.symbol, decimals: named.decimals, amount, price: named.price });
      continue;
    }
    // the claim is mined: a token that cannot be read now stays in the wallet, it does not make the claim fail
    const info = await meta(token).catch(() => undefined);
    if (!info) continue;
    const { symbol, decimals } = info;
    // the wrapper it came out of: the same amount, its price is the token's
    const wrapper = rewards.find((reward) => reward.claimable === amount && reward.decimals === decimals);
    out.push({ token, symbol, decimals, amount, price: wrapper?.price });
  }
  return out;
}
