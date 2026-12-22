// The search of a wallet's Uniswap V4 positions through the manager's storage (src/owner-scan.ts), against a node that
// answers the scan code's eth_call from a list of owners.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, getAddress, zeroPadValue, toBeHex } from 'ethers';
import { OWNER_SCAN_CODE, type OwnerScan, decodeOwnerScan, ownerScanCall, parseOwnerScan, scanOwnedIds } from '../src/owner-scan.ts';

const NPM = getAddress('0x7c5f5a4bbd8fd63184577525326123b519429bdc');
const ME = getAddress('0x90750ea5a64bb5e654669b8590567546f74b9532');

/** A node: `mine` are the wallet's ids, `limit` the ids one call may read before it runs out of gas. */
function node(mine: number[], limit = 22_000) {
  const calls: [number, number][] = [];
  return {
    calls,
    fail: undefined as undefined | ((from: number, to: number) => Error | undefined),
    async send(method: string, params: unknown[]): Promise<string> {
      assert.equal(method, 'eth_call');
      const [tx, block, override] = params as [{ to: string; data: string }, string, Record<string, { code: string }>];
      assert.equal(block, 'latest');
      assert.equal(tx.to, NPM);
      assert.equal(override[NPM]!.code, OWNER_SCAN_CODE);
      const [owner, from, to] = AbiCoder.defaultAbiCoder().decode(['address', 'uint256', 'uint256'], tx.data).map(String) as [string, string, string];
      assert.equal(owner, ME);
      const low = Number(from);
      const high = Number(to);
      calls.push([low, high]);
      const error = this.fail?.(low, high);
      if (error) throw error;
      if (high - low > limit) throw Object.assign(new Error('could not coalesce error'), { error: { code: -32003, message: 'out of gas: gas required exceeds: 50000000' } });
      return `0x${mine.filter((id) => id >= low && id < high).map((id) => zeroPadValue(toBeHex(id), 32).slice(2)).join('')}`;
    },
  };
}
const all = async (ids: bigint[]) => ids;

test('goes back from the newest id only until all of the wallet’s are found, and keeps what it read', async () => {
  const rpc = node([95_000, 61_000]);
  let kept: OwnerScan | undefined;
  const result = await scanOwnedIds(rpc, NPM, ME, { count: 2, next: 100_001, stillOwned: all, keep: (scan) => (kept = scan) });
  assert.deepEqual(result, { ids: [95_000n, 61_000n], complete: true });
  assert.ok(rpc.calls.every(([from]) => from >= 20_001), 'stops in the pair of ranges with the last one');
  assert.equal(kept?.to, 100_001);
  assert.deepEqual(parseOwnerScan(JSON.parse(JSON.stringify(kept))), kept);

  // the next search: only the new ids, as long as nothing is missing
  const later = node([95_000, 61_000, 100_500]);
  const next = await scanOwnedIds(later, NPM, ME, { count: 3, next: 101_000, kept, stillOwned: all, keep: (scan) => (kept = scan) });
  assert.deepEqual(next, { ids: [100_500n, 95_000n, 61_000n], complete: true });
  assert.deepEqual(later.calls, [[100_001, 101_000]]);

  // nothing new: no call at all
  const quiet = node([]);
  assert.equal((await scanOwnedIds(quiet, NPM, ME, { count: 3, next: 101_000, kept, stillOwned: all })).complete, true);
  assert.equal(quiet.calls.length, 0);
});

test('a search out of time goes on at the next one where it stopped', async () => {
  const rpc = node([5]);
  let kept: OwnerScan | undefined;
  let clock = 0;
  const first = await scanOwnedIds(rpc, NPM, ME, { count: 1, next: 200_001, stillOwned: all, keep: (scan) => (kept = scan), budgetMs: 25, now: () => (clock += 10) });
  assert.equal(first.complete, false);
  assert.ok(kept!.from > 1 && kept!.from < 200_001);
  const stopped = kept!.from;
  const before = rpc.calls.length;
  const second = await scanOwnedIds(rpc, NPM, ME, { count: 1, next: 200_001, kept, stillOwned: all, keep: (scan) => (kept = scan) });
  assert.deepEqual(second, { ids: [5n], complete: true });
  assert.equal(rpc.calls[before]![1], stopped);
});

test('halves a range the node has not enough gas for', async () => {
  const rpc = node([9_000, 1], 6_000);
  const result = await scanOwnedIds(rpc, NPM, ME, { count: 2, next: 12_000, stillOwned: all });
  assert.deepEqual(result, { ids: [9_000n, 1n], complete: true });
});

test('a limit of the RPC in between ends the search without losing what it read; none at all throws', async () => {
  const rpc = node([50, 70_000]);
  rpc.fail = (from) => (from < 40_000 ? new Error('429 Too Many Requests') : undefined);
  let kept: OwnerScan | undefined;
  const result = await scanOwnedIds(rpc, NPM, ME, { count: 2, next: 80_001, stillOwned: all, keep: (scan) => (kept = scan) });
  assert.deepEqual(result, { ids: [70_000n], complete: false });
  assert.equal(kept!.from, 40_001);
  const dead = node([1]);
  dead.fail = () => new Error('state overrides are not supported');
  await assert.rejects(scanOwnedIds(dead, NPM, ME, { count: 1, next: 10, stillOwned: all }), /not supported/);
});

test('an old id that came to the wallet after it was read: the next search starts anew', async () => {
  let kept: OwnerScan | undefined = { from: 1, to: 30_001, ids: ['20000', '7'] };
  const rpc = node([20_000, 400]);
  // 7 was sold, 400 came in since
  const stillOwned = async (ids: bigint[]) => ids.filter((id) => id !== 7n);
  const first = await scanOwnedIds(rpc, NPM, ME, { count: 2, next: 30_001, kept, stillOwned, keep: (scan) => (kept = scan) });
  assert.deepEqual(first, { ids: [20_000n], complete: false });
  assert.equal(kept!.from, 30_001);
  const second = await scanOwnedIds(rpc, NPM, ME, { count: 2, next: 30_001, kept, stillOwned, keep: (scan) => (kept = scan) });
  assert.deepEqual(second, { ids: [20_000n, 400n], complete: true });
});

test('reads only a state it wrote itself', () => {
  assert.equal(parseOwnerScan(null), undefined);
  assert.equal(parseOwnerScan({ from: 0, to: 5, ids: [] }), undefined);
  assert.equal(parseOwnerScan({ from: 6, to: 5, ids: [] }), undefined);
  assert.equal(parseOwnerScan({ from: 1, to: 5, ids: ['x'] }), undefined);
  assert.deepEqual(decodeOwnerScan('0x'), []);
  assert.equal((ownerScanCall(NPM, ME, 1, 2)[0] as { to: string }).to, NPM);
});
