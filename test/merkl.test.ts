import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AbiCoder, Interface, getAddress } from 'ethers';
import { claimSelection } from '../src/bots.ts';
import {
  MERKL_DISTRIBUTOR_ABI,
  decodeMerklClaimed,
  decodeMerklRoot,
  merklClaimData,
  merklClaimedData,
  merklRewardsUrl,
  parseMerklRewards,
} from '../src/merkl.ts';

// Merkl's answer for a wallet with rewards on Base (recipient replaced by a test address, proofs shortened)
const fixture = JSON.parse(readFileSync(new URL('./fixtures/merkl-user-rewards.json', import.meta.url), 'utf8')) as unknown;
const USER = '0x00000000000000000000000000000000000000aa';
const ROOT = '0x4ada239c14ef22968a0c12cb18240fcef2a5508f11fcda59ac68aad5ab0d53ea';
const MORPHO = '0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842';

test('merkl: rewards of the wallet with root, claimable amount and price', () => {
  const { root, rewards } = parseMerklRewards(fixture, '8453', USER);
  assert.equal(root, ROOT);
  assert.deepEqual(
    rewards.map((reward) => [reward.symbol, reward.token, reward.decimals, reward.amount, reward.claimable, reward.price, reward.proofs.length]),
    [
      ['MORPHO', MORPHO, 18, 8335440402511159976231n, 8335440402511159976231n - 7627697673342621223204n, 1.3217, 3],
      ['USDC', '0xa0d7a0D7F0A3CE1336B90Def568FA83b2DB157A8', 6, 27639585796n, 27639585796n - 27080033374n, 1, 3],
    ],
  );
  // ≈ 935 $ of MORPHO and ≈ 560 $ of USDC: both are worth claiming
  const { take, usd } = claimSelection(rewards, 5);
  assert.equal(take.length, 2);
  assert.ok(usd > 1400 && usd < 1600, String(usd));
});

test('merkl: other chains, other recipients and broken entries are left out', () => {
  assert.deepEqual(parseMerklRewards(fixture, '1', USER).rewards, []);
  assert.deepEqual(parseMerklRewards(fixture, '8453', '0x00000000000000000000000000000000000000bb').rewards, []);
  const broken = JSON.parse(JSON.stringify(fixture)) as { rewards: Record<string, unknown>[] }[];
  const [first, second] = broken[0]!.rewards;
  first!.proofs = ['0x1234']; // not a hash
  second!.amount = '-5';
  assert.deepEqual(parseMerklRewards(broken, '8453', USER).rewards, []);
  assert.deepEqual(parseMerklRewards({ error: 'x' }, '8453', USER), { root: undefined, rewards: [], pending: [] });
  assert.equal(merklRewardsUrl(USER, '8453'), `https://api.merkl.xyz/v4/users/${getAddress(USER)}/rewards?chainId=8453`);
});

test('merkl: the claim names the whole amount of the tree with its proofs', () => {
  const { rewards } = parseMerklRewards(fixture, '8453', USER);
  const decoded = new Interface(MERKL_DISTRIBUTOR_ABI).decodeFunctionData('claim', merklClaimData(USER, rewards));
  assert.deepEqual(
    [...decoded[0]].map((user: string) => user.toLowerCase()),
    [USER, USER],
  );
  assert.deepEqual([...decoded[1]], rewards.map((reward) => reward.token));
  // cumulative amounts: the Distributor pays what was not claimed yet
  assert.deepEqual([...decoded[2]], [8335440402511159976231n, 27639585796n]);
  assert.deepEqual(
    [...decoded[3]].map((proofs: string[]) => [...proofs]),
    rewards.map((reward) => reward.proofs),
  );
});

test('merkl: claimed amount and root as the Distributor answers them', () => {
  const coder = AbiCoder.defaultAbiCoder();
  // claimed(user, token) returns three words: amount (uint208), time (uint48), root
  const answer = coder.encode(['uint208', 'uint48', 'bytes32'], [7627697673342621223204n, 1796400892n, ROOT]);
  assert.equal(decodeMerklClaimed(answer), 7627697673342621223204n);
  assert.equal(decodeMerklClaimed(coder.encode(['uint208', 'uint48', 'bytes32'], [0n, 0n, `0x${'0'.repeat(64)}`])), 0n);
  assert.equal(decodeMerklRoot(coder.encode(['bytes32'], [ROOT])), ROOT);
  const data = new Interface(MERKL_DISTRIBUTOR_ABI).decodeFunctionData('claimed', merklClaimedData(USER, MORPHO));
  assert.deepEqual([data[0].toLowerCase(), data[1]], [USER, MORPHO]);
});
