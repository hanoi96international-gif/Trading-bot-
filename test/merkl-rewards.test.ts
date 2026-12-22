import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, getAddress, id as keccakText, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { MERKL_DISTRIBUTOR_ABI, type MerklLog, claimedTokens } from '../src/merkl.ts';
import { MERKL_KEY, type MerklHost, MerklRewardsBook } from '../src/app/merkl-rewards.ts';
import type { ApiRequest } from '../src/app/device.ts';

const USER = getAddress('0x00000000000000000000000000000000000000aa');
const DISTRIBUTOR = getAddress('0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae');
const USDG = getAddress('0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168');
const OP = getAddress('0x4200000000000000000000000000000000000042');
const POINTS = getAddress('0x00000000000000000000000000000000000000b1');
const ROOT = keccakText('root');
const distributor = new Interface(MERKL_DISTRIBUTOR_ABI);
const coder = AbiCoder.defaultAbiCoder();
const transfer = (token: string, from: string, to: string, amount: bigint): MerklLog => ({
  address: token,
  topics: [keccakText('Transfer(address,address,uint256)'), zeroPadValue(from, 32), zeroPadValue(to, 32)],
  data: toBeHex(amount, 32),
});

interface Entry {
  token: string;
  symbol: string;
  decimals: number;
  amount: bigint;
  /** What Merkl's API says was claimed (may lag behind the Distributor). */
  claimed?: bigint;
  pending?: bigint;
  price?: number;
}

function world() {
  const store = new Map<string, string>();
  const w = {
    store,
    address: USER as string | undefined,
    now: 1_800_000_000_000,
    status: 200,
    entries: new Map<string, Entry[]>(),
    /** The Distributor's count by chain and token. */
    claimed: new Map<string, bigint>(),
    /** Tokens whose transfer reverts. */
    paused: new Set<string>(),
    roots: new Map<string, string>(),
    busy: new Set<string>(),
    asked: [] as string[],
    sent: [] as { chainId: string; to: string; data: string }[],
    changes: 0,
    book: undefined as unknown as MerklRewardsBook,
  };
  const answer = () =>
    JSON.stringify(
      [...w.entries].map(([chainId, entries]) => ({
        chain: { id: Number(chainId) },
        rewards: entries.map((entry) => ({
          root: ROOT,
          recipient: USER,
          distributionChainId: Number(chainId),
          amount: entry.amount.toString(),
          claimed: (entry.claimed ?? 0n).toString(),
          pending: (entry.pending ?? 0n).toString(),
          proofs: entry.amount > 0n ? [keccakText('proof')] : [],
          token: { chainId: Number(chainId), address: entry.token, symbol: entry.symbol, decimals: entry.decimals, price: entry.price },
        })),
      })),
    );
  const host: MerklHost = {
    storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
    address: () => w.address,
    chains: () => ['8453', '10', '4663'],
    requester: async (request: ApiRequest) => {
      w.asked.push(request.url);
      return { status: w.status, body: w.status === 200 ? answer() : '' };
    },
    node: (chainId) => ({
      call: async ({ from, data }) => {
        const parsed = distributor.parseTransaction({ data })!;
        if (parsed.name === 'getMerkleRoot') return w.roots.get(chainId) ?? ROOT;
        if (parsed.name === 'claimed') return coder.encode(['uint208', 'uint48', 'bytes32'], [w.claimed.get(`${chainId}:${parsed.args[1] as string}`) ?? 0n, 0, ROOT]);
        assert.equal(from, USER, 'simulated as the wallet');
        if ((parsed.args[1] as string[]).some((token) => w.paused.has(token))) throw Object.assign(new Error('execution reverted'), { code: 'CALL_EXCEPTION', data: '0x' });
        return '0x';
      },
      estimateGas: async () => 200_000n,
    }),
    distributor: DISTRIBUTOR,
    priceOf: async (_, token) => (token === OP ? 2 : undefined),
    gasUsd: async (_, units) => Number(units) / 1e6,
    chainBusy: (chainId) => w.busy.has(chainId),
    tokenMeta: async () => {
      throw new Error('not asked for a token the claim names');
    },
    send: async (chainId, tx) => {
      w.sent.push({ chainId, ...tx });
      const [, tokens, amounts] = distributor.decodeFunctionData('claim', tx.data) as unknown as [string[], string[], bigint[]];
      const logs = [...tokens].map((token, index) => {
        const key = `${chainId}:${token}`;
        const got = amounts[index]! - (w.claimed.get(key) ?? 0n);
        w.claimed.set(key, amounts[index]!);
        return transfer(token, DISTRIBUTOR, USER, got);
      });
      return { hash: '0xabc', logs };
    },
    changed: () => void w.changes++,
  };
  w.book = new MerklRewardsBook(host, () => w.now);
  return { w, host };
}

test('Merkl book: all chains in one question, amounts by the Distributor, pending rewards apart', async () => {
  const { w } = world();
  w.entries.set('4663', [{ token: USDG, symbol: 'USDG', decimals: 6, amount: parseUnits('12.5', 6), pending: parseUnits('3', 6), price: 1 }]);
  // no price at Merkl: the wallet's own; the API lags behind a claim of 4 OP
  w.entries.set('10', [{ token: OP, symbol: 'OP', decimals: 18, amount: parseUnits('10', 18), claimed: 0n }]);
  w.claimed.set(`10:${OP}`, parseUnits('4', 18));
  await w.book.refresh();
  assert.deepEqual(w.asked, [`https://api.merkl.xyz/v4/users/${USER}/rewards?chainId=8453%2C10%2C4663`]);
  const { chains, at } = w.book.state();
  assert.equal(at, w.now);
  assert.deepEqual(
    chains.map((chain) => [chain.chainId, chain.usd, chain.pendingUsd, chain.tokens.map((token) => [token.symbol, token.amount, token.usd])]),
    [
      ['4663', 12.5, 3, [['USDG', 12.5, 12.5]]],
      ['10', 12, 0, [['OP', 6, 12]]],
    ],
  );
  assert.equal(w.book.usd(), 24.5);
});

test('Merkl book: kept between starts for this wallet only, read again when old, a failure waits and keeps the numbers', async () => {
  const { w, host } = world();
  w.entries.set('4663', [{ token: USDG, symbol: 'USDG', decimals: 6, amount: 5_000_000n, price: 1 }]);
  await w.book.refresh();
  const again = new MerklRewardsBook(host, () => w.now);
  assert.equal(again.usd(), 5);
  again.refreshIfOlder(60_000);
  assert.equal(w.asked.length, 1, 'fresh: not asked again');
  w.now += 61_000;
  w.status = 503;
  again.refreshIfOlder(60_000);
  await again.refresh();
  assert.equal(w.asked.length, 2);
  assert.match(again.state().error!, /Merkl antwortet nicht \(HTTP 503\)/);
  assert.equal(again.usd(), 5, 'the numbers read before stay');
  again.refreshIfOlder(60_000);
  assert.equal(w.asked.length, 2, 'not hammered after a failure');
  // another wallet in the app sees nothing of it
  w.address = '0x00000000000000000000000000000000000000cc';
  assert.equal(again.usd(), 0);
  w.address = USER;
  again.clear();
  assert.equal(w.store.has(MERKL_KEY), false);
  assert.equal(again.usd(), 0);
});

test('Merkl book: a claim names the whole amounts, reports what came in and leaves the list at once', async () => {
  const { w } = world();
  w.entries.set('10', [{ token: OP, symbol: 'OP', decimals: 18, amount: parseUnits('10', 18) }]);
  w.claimed.set(`10:${OP}`, parseUnits('4', 18));
  await w.book.refresh();
  const plan = await w.book.prepare('10');
  assert.equal(plan.usd, 12);
  assert.equal(plan.gasUsd, 0.2);
  assert.deepEqual(plan.refused, []);
  const { hash, got } = await w.book.claim(plan);
  assert.equal(hash, '0xabc');
  // what was paid out now, not the whole amount of the tree
  assert.deepEqual(got, [{ address: OP, symbol: 'OP', decimals: 18, amount: parseUnits('6', 18) }]);
  assert.equal(w.sent[0]!.to, DISTRIBUTOR);
  assert.deepEqual([...(distributor.decodeFunctionData('claim', w.sent[0]!.data)[2] as bigint[])], [parseUnits('10', 18)]);
  assert.deepEqual(w.book.state().chains, []);
  await w.book.refresh();
  assert.deepEqual(w.book.state().chains, [], "Merkl's API still names it, the Distributor does not");
  await assert.rejects(w.book.prepare('10'), /nichts zum Abholen/);
});

test('Merkl book: a token that refuses its transfer does not hold back the others', async () => {
  const { w } = world();
  w.entries.set('8453', [
    { token: POINTS, symbol: 'PTS', decimals: 18, amount: parseUnits('7', 18) },
    { token: OP, symbol: 'OP', decimals: 18, amount: parseUnits('1', 18) },
  ]);
  w.paused.add(POINTS);
  const plan = await w.book.prepare('8453');
  assert.deepEqual(plan.refused, ['PTS']);
  assert.deepEqual(plan.tokens.map((token) => token.symbol), ['OP']);
  assert.deepEqual([...(distributor.decodeFunctionData('claim', plan.data)[1] as string[])], [OP]);
  w.paused.add(OP);
  await assert.rejects(w.book.prepare('8453'), /execution reverted/);
});

test("Merkl book: no claim during a rebalance on the chain or while Merkl's new tree is not on the chain yet", async () => {
  const { w } = world();
  w.entries.set('10', [{ token: OP, symbol: 'OP', decimals: 18, amount: parseUnits('1', 18) }]);
  w.busy.add('10');
  await assert.rejects(w.book.prepare('10'), /läuft gerade ein Rebalance/);
  w.busy.clear();
  const plan = await w.book.prepare('10');
  w.busy.add('10');
  await assert.rejects(w.book.claim(plan), /läuft gerade ein Rebalance/);
  assert.equal(w.sent.length, 0);
  w.busy.clear();
  w.roots.set('10', keccakText('older root'));
  await assert.rejects(w.book.prepare('10'), /neuen Stand/);
});

test('Merkl: a reward paid through a wrapper counts as the token that came in', async () => {
  // the transfers of a claim on Base (USDe, fork of 22.12.2026): the vault pays the token, the wrapper burns itself
  const wrapper = getAddress('0x6Ff492Ec3BB2af03EAB5a5765383c3451BF744E2');
  const usde = getAddress('0x5d3a1Ff2b6BAb83b63cd9AD0787074081a52ef34');
  const vault = getAddress('0x7d0a9493edecf7112486319e0fdba72fc7a62468');
  const zero = '0x0000000000000000000000000000000000000000';
  const amount = 2113457914220556637568n;
  const logs = [
    transfer(usde, vault, USER, amount),
    transfer(wrapper, DISTRIBUTOR, USER, amount),
    transfer(wrapper, USER, zero, amount),
    transfer(OP, DISTRIBUTOR, USER, 5n),
    // somebody else's transfer in the same transaction
    transfer(OP, DISTRIBUTOR, vault, 9n),
  ];
  const rewards = [
    { token: wrapper, symbol: 'USDe', decimals: 18, claimable: amount, price: 0.999 },
    { token: OP, symbol: 'OP', decimals: 18, claimable: 5n, price: 2 },
  ];
  const got = await claimedTokens(logs, USER, rewards, async (token) => {
    assert.equal(token, usde);
    return { symbol: 'USDe', decimals: 18 };
  });
  assert.deepEqual(got, [
    { token: usde, symbol: 'USDe', decimals: 18, amount, price: 0.999 },
    { token: OP, symbol: 'OP', decimals: 18, amount: 5n, price: 2 },
  ]);
  // a token that cannot be read stays in the wallet, the claim itself went through
  assert.deepEqual((await claimedTokens(logs, USER, rewards, () => Promise.reject(new Error('no answer')))).map((token) => token.symbol), ['OP']);
});
