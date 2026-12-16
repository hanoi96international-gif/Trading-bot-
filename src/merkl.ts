// Merkl rewards of a wallet (paid for liquidity in many pools and for deposits in vaults such as Morpho's): what
// Merkl's API says the wallet can claim, and the claim at Merkl's Distributor. The amounts in Merkl's tree add up
// over time: a claim names the whole amount earned so far, the Distributor pays what was not claimed yet.
import { Interface, getAddress, isAddress } from 'ethers';
import type { MerklClaimable } from './bots.ts';

/** Merkl's Distributor (the same address on the chains of the app; checked against Merkl's root before a claim). */
export const MERKL_DISTRIBUTOR = '0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae';

export const MERKL_DISTRIBUTOR_ABI = [
  'function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs)',
  'function getMerkleRoot() view returns (bytes32)',
  'function claimed(address user, address token) view returns (uint208 amount, uint48 timestamp, bytes32 merkleRoot)',
];

const distributor = new Interface(MERKL_DISTRIBUTOR_ABI);

export function merklRewardsUrl(user: string, chainId: string): string {
  return `https://api.merkl.xyz/v4/users/${getAddress(user)}/rewards?chainId=${encodeURIComponent(chainId)}`;
}

export interface MerklRewards {
  /** Root of Merkl's tree the proofs belong to (the Distributor must have the same). */
  root?: string;
  rewards: MerklClaimable[];
}

const HASH = /^0x[0-9a-fA-F]{64}$/;

/**
 * Rewards of `user` on `chainId` from the answer of Merkl's API (`/v4/users/{user}/rewards`). Entries for other
 * chains or recipients, without proofs or with unreadable amounts are left out.
 */
export function parseMerklRewards(data: unknown, chainId: string, user: string): MerklRewards {
  const out: MerklClaimable[] = [];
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
        proofs?: unknown;
        root?: unknown;
        distributionChainId?: unknown;
        token?: { address?: unknown; symbol?: unknown; decimals?: unknown; price?: unknown; chainId?: unknown };
      };
      if (typeof reward.recipient !== 'string' || reward.recipient.toLowerCase() !== me) continue;
      if (reward.distributionChainId !== undefined && String(reward.distributionChainId) !== chainId) continue;
      const token = reward.token;
      if (!token || typeof token.address !== 'string' || !isAddress(token.address)) continue;
      if (token.chainId !== undefined && String(token.chainId) !== chainId) continue;
      const decimals = Number(token.decimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) continue;
      const amount = toBigInt(reward.amount);
      const claimed = toBigInt(reward.claimed) ?? 0n;
      if (amount === undefined || amount <= 0n) continue;
      const proofs = Array.isArray(reward.proofs) ? reward.proofs.filter((proof): proof is string => typeof proof === 'string' && HASH.test(proof)) : [];
      if (!proofs.length || proofs.length !== (reward.proofs as unknown[]).length) continue;
      if (typeof reward.root === 'string' && HASH.test(reward.root)) root ??= reward.root;
      const price = typeof token.price === 'number' && Number.isFinite(token.price) && token.price > 0 ? token.price : undefined;
      out.push({
        token: getAddress(token.address),
        symbol: typeof token.symbol === 'string' ? token.symbol : '?',
        decimals,
        amount,
        claimable: amount > claimed ? amount - claimed : 0n,
        price,
        proofs,
      });
    }
  }
  return { root, rewards: out };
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
