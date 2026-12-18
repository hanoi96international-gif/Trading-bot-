import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, getAddress } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import {
  FABLES_HOOK_ABI,
  FABLES_LAUNCH_POOL,
  FABLES_STREAM,
  FABLES_STREAM_ABI,
  FablesLedger,
  FablesStream,
  claimFeesCall,
  depositCall,
  fablesEpoch,
  parseIndexerRanges,
  parseStakedApr,
  parseStreamFile,
  positionLabel,
  rangeIdOf,
  shortRangeId,
  stakeCall,
  streamClaimCall,
  streamKey,
  verifyStreamProof,
  withdrawCall,
} from '../src/fables.ts';
import { poolIdOf, type PoolKey } from '../src/uniswap-v4.ts';
import { botDex, finderPools, rangeApr } from '../src/pools.ts';
import { dexPoolUrl } from '../src/pool-sources.ts';

const coder = AbiCoder.defaultAbiCoder();
const USDG = getAddress('0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168');
const GLD = getAddress('0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e');
const LEGACY_HOOK = getAddress('0xB608a78761f179f7C56f15E7D13921B92F00a080');
const CURRENT_HOOK = getAddress('0x08E52564Bad99E05a694b4809F397edcA417A080');
const ME = getAddress('0x00000000000000000000000000000000000000c3');
const LAUNCH_RANGE_ID = '102466892267013058492247409348127740298042729774084443729541196422255162917389';
const LAUNCH_POOL_ID = FABLES_LAUNCH_POOL.toLowerCase();
const KEY: PoolKey = { currency0: USDG, currency1: GLD, fee: 8388608, tickSpacing: 10, hooks: LEGACY_HOOK };

test('range id: keccak256(abi.encode(poolId, tickLower, tickUpper)), as the hook computes it (read on-chain 18.12.2026)', () => {
  // rangeId(launch pool, -887200, 887200) of hook 0x08E5…A080 on Robinhood Chain
  assert.equal(
    rangeIdOf(FABLES_LAUNCH_POOL, -887200, 887200),
    102466892267013058492247409348127740298042729774084443729541196422255162917389n,
  );
  assert.equal(shortRangeId(255n), '000000…00ff');
});

test('epochs flip on Tuesday 00:00 UTC', () => {
  // Tuesday 15.12.2026 00:00 UTC starts an epoch; the second before belongs to the one before
  const tuesday = Date.UTC(2026, 11, 15);
  assert.equal(fablesEpoch(tuesday) - fablesEpoch(tuesday - 1000), 1);
  assert.equal(fablesEpoch(tuesday + 6 * 86_400_000), fablesEpoch(tuesday));
  assert.equal(fablesEpoch(Date.UTC(2026, 11, 18, 21)), 2971);
});

test('hook calldata: deposit, withdraw with and without the fee claim, claimFees, both kinds of stake', () => {
  const range = { hook: LEGACY_HOOK, key: KEY, tickLower: -100, tickUpper: 200 };
  const deposit = FABLES_HOOK_ABI.parseTransaction({ data: depositCall(range, 5n, 6n, 7n, 8n) })!;
  assert.equal(deposit.name, 'deposit');
  assert.deepEqual([...deposit.args[0]], [USDG, GLD, 8388608n, 10n, LEGACY_HOOK]);
  assert.deepEqual([...deposit.args].slice(1), [-100n, 200n, 5n, 6n, 7n, 8n]);
  const withdraw = FABLES_HOOK_ABI.parseTransaction({ data: withdrawCall(range, 5n, ME, 1n, 2n, 9n) })!;
  assert.equal(withdraw.name, 'withdraw');
  assert.deepEqual([...withdraw.args].slice(1), [-100n, 200n, 5n, ME, 1n, 2n, 9n]);
  const both = FABLES_HOOK_ABI.parseTransaction({ data: withdrawCall(range, 5n, ME, 1n, 2n, 9n, { maxFeeBps: 1000 }) })!;
  assert.equal(both.name, 'withdrawAndClaim');
  assert.equal(both.args[8], 1000n);
  const claim = FABLES_HOOK_ABI.parseTransaction({ data: claimFeesCall(range, ME, 0) })!;
  assert.deepEqual([...claim.args].slice(1), [-100n, 200n, ME, 0n]);
  assert.equal(FABLES_HOOK_ABI.parseTransaction({ data: stakeCall(range, 5n, true) })!.args.length, 4);
  const stake5 = FABLES_HOOK_ABI.parseTransaction({ data: stakeCall(range, 5n, false) })!;
  assert.equal(stake5.args.length, 5);
  assert.equal(stake5.args[4], 0n);
});

test('stream: the real leaf of a wallet proves the root of the file; a changed amount does not', () => {
  const json = JSON.parse(readFileSync(new URL('./fixtures/fables-stream.json', import.meta.url), 'utf8'));
  const file = parseStreamFile(json);
  // the lock (kind 1) is left out: only wallets claim here
  assert.equal(file.leaves.size, 1);
  const [address, leaf] = [...file.leaves][0]!;
  assert.equal(getAddress(address), getAddress(`0x${leaf.id.toString(16).padStart(40, '0')}`));
  assert.ok(verifyStreamProof(leaf, file.root));
  assert.ok(!verifyStreamProof({ ...leaf, cumulative: leaf.cumulative + 1n }, file.root));
  const claim = FABLES_STREAM_ABI.parseTransaction({ data: streamClaimCall(leaf) })!;
  assert.deepEqual([claim.args[0], claim.args[1], claim.args[2]], [0n, leaf.id, leaf.cumulative]);
  assert.throws(() => parseStreamFile({ root: 'x', leaves: [] }));
});

test('fables.fi answers: staked APR by pool, range ids of the indexer (bad entries left out)', () => {
  const apr = parseStakedApr({ week: 2970, markets: { [FABLES_LAUNCH_POOL]: 12.5, '0x12': 3, [`0x${'a'.repeat(64)}`]: 'x' } });
  assert.deepEqual([...apr], [[FABLES_LAUNCH_POOL, 12.5]]);
  const ranges = parseIndexerRanges({ data: { Position: [{ range_id: `0x${'0'.repeat(62)}2a`, pool_id: FABLES_LAUNCH_POOL }, { range_id: 'nope' }] } });
  assert.deepEqual(ranges, [{ rangeId: 42n, poolId: FABLES_LAUNCH_POOL }]);
  assert.deepEqual(parseIndexerRanges({}), []);
});

/** A chain with one Fables hook, the registry, the gate and the stream, answered from a few values. */
function fablesChain(options: { shares?: bigint; staked?: bigint; root?: string; claimed?: bigint; earning?: boolean }) {
  const range = { hook: CURRENT_HOOK, key: { ...KEY, hooks: CURRENT_HOOK }, tickLower: -100, tickUpper: 200 };
  const poolId = poolIdOf(range.key);
  const id = rangeIdOf(poolId, range.tickLower, range.tickUpper);
  const gate = new Interface(['function isGaugeEarning(bytes32) view returns (bool)']);
  const answer = (to: string, data: string): string | undefined => {
    const selector = data.slice(0, 10);
    if (to === FABLES_STREAM) {
      const name = FABLES_STREAM_ABI.getFunction(selector)?.name;
      if (name === 'claimedOf') return coder.encode(['uint256'], [options.claimed ?? 0n]);
      if (name === 'rootCount') return coder.encode(['uint256'], [5n]);
      if (name === 'rootAt') {
        const index = Number(FABLES_STREAM_ABI.decodeFunctionData('rootAt', data)[0]);
        return FABLES_STREAM_ABI.encodeFunctionResult('rootAt', [index === 3 ? (options.root ?? `0x${'1'.repeat(64)}`) : `0x${index.toString().repeat(64)}`, 0n, 0n]);
      }
      return undefined;
    }
    if (gate.getFunction(selector)?.name === 'isGaugeEarning') return coder.encode(['bool'], [options.earning ?? true]);
    const name = FABLES_HOOK_ABI.getFunction(selector)?.name;
    if (name === 'rangeKey') {
      const asked = FABLES_HOOK_ABI.decodeFunctionData('rangeKey', data)[0] as bigint;
      const set = to === CURRENT_HOOK && asked === id;
      return FABLES_HOOK_ABI.encodeFunctionResult('rangeKey', [
        set ? [range.key.currency0, range.key.currency1, range.key.fee, range.key.tickSpacing, range.key.hooks] : [ZeroAddress, ZeroAddress, 0, 0, ZeroAddress],
        set ? range.tickLower : 0,
        set ? range.tickUpper : 0,
        set,
      ]);
    }
    if (name === 'balanceOf') return coder.encode(['uint256'], [options.shares ?? 0n]);
    if (name === 'userPosition') return FABLES_HOOK_ABI.encodeFunctionResult('userPosition', [options.staked ?? 0n, 3n, 4n, 0n, 0n, 0n, 0n, 0n, 0n]);
    return undefined;
  };
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      type Request = { id: number; method: string; params: [{ to: string; data: string }, ...unknown[]] };
      const parsed = JSON.parse(body) as Request | Request[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const answers = list.map(({ id: requestId, method, params }) => {
        if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
        const result = answer(getAddress(params[0].to), params[0].data);
        return result === undefined
          ? { jsonrpc: '2.0', id: requestId, error: { code: 3, message: 'execution reverted', data: '0x' } }
          : { jsonrpc: '2.0', id: requestId, result };
      });
      return { status: 200, body: JSON.stringify(Array.isArray(parsed) ? answers : answers[0]) };
    },
    4663n,
    { batchCalls: false },
  );
  return { provider, id, poolId };
}

test('ledger: finds the hook of a range, reads shares, the staked part and booked fees, the gate and the build of a hook', async () => {
  const chain = fablesChain({ shares: 1000n, staked: 600n });
  const ledger = new FablesLedger(chain.provider);
  const range = (await ledger.range(chain.id))!;
  assert.equal(range.hook, CURRENT_HOOK);
  assert.equal(range.poolId, chain.poolId);
  assert.deepEqual([range.tickLower, range.tickUpper], [-100, 200]);
  assert.deepEqual(await ledger.holding(range, ME), { shares: 1000n, staked: 600n, owed0: 3n, owed1: 4n, checkpoint0X128: 0n, checkpoint1X128: 0n });
  assert.equal(await ledger.range(chain.id + 1n), undefined);
  assert.equal(await ledger.earning(chain.poolId), true);
  assert.equal(await ledger.legacy(LEGACY_HOOK), true);
  assert.equal(await ledger.legacy(CURRENT_HOOK), false);
});

test('stream: owed = cumulative less claimed, only for a root the stream holds; a strange root is refused', async () => {
  const json = JSON.parse(readFileSync(new URL('./fixtures/fables-stream.json', import.meta.url), 'utf8'));
  const file = parseStreamFile(json);
  const [address, leaf] = [...file.leaves][0]!;
  let fetched = 0;
  const fetchJson = async () => {
    fetched++;
    return json;
  };
  const chain = fablesChain({ root: file.root, claimed: leaf.cumulative - 5n });
  const stream = new FablesStream(chain.provider, fetchJson);
  const owed = await stream.owed(getAddress(address));
  assert.equal(owed.amount, 5n);
  assert.equal(owed.leaf?.cumulative, leaf.cumulative);
  // the file is kept: a second look fetches nothing
  assert.equal((await stream.owed(ME)).amount, 0n);
  assert.equal(fetched, 1);
  assert.equal(streamKey(0, leaf.id).length, 66);
  const all = await new FablesStream(fablesChain({ root: file.root, claimed: leaf.cumulative }).provider, fetchJson).owed(getAddress(address));
  assert.deepEqual([all.amount, all.leaf], [0n, undefined]);
  await assert.rejects(new FablesStream(fablesChain({}).provider, fetchJson).owed(getAddress(address)), /keinem aktuellen Root/);
});

test('position labels: NFT ids as they are, a range id shortened', () => {
  assert.equal(positionLabel('12345'), '12345');
  assert.equal(positionLabel(LAUNCH_RANGE_ID), shortRangeId(LAUNCH_RANGE_ID));
  assert.match(positionLabel(LAUNCH_RANGE_ID), /^[0-9a-f]{6}…[0-9a-f]{4}$/);
});

test('pool finder: Fables pools of two tokens are for the bot, those with native ETH not; the APR is the same for every width', () => {
  const row = (symbol: string) => ({
    chain: 'Robinhood Chain',
    project: 'fables',
    symbol,
    tvlUsd: 400_000,
    apy: 101.2,
    apyReward: 101.2,
    apyBase: null,
    pool: `id-${symbol}`,
    exposure: 'multi',
    poolMeta: 'Staked CL (in-range average)',
    underlyingTokens:
      symbol === 'ETH-USDG'
        ? ['0x0bd7d308f8e1639fab988df18a8011f41eacad73', '0x5fc5360d0400a0fd4f2af552add042d716f1d168']
        : ['0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0xcec185eb182c47d1ba1efc84e6959e18cd620be4'],
  });
  const [cbbtc, eth] = finderPools([row('USDG-CBBTC'), row('ETH-USDG')] as never);
  assert.equal(cbbtc?.bot, 'fables');
  assert.equal(eth?.bot, undefined, 'ETH pools take ETH as value');
  const gauge = cbbtc!.gauge!;
  assert.equal(gauge.farm, 'fables');
  assert.deepEqual(
    gauge.ranges.map((range) => rangeApr(gauge, range.percent, 1000, true)),
    [101.2, 101.2, 101.2, 101.2],
  );
  assert.equal(rangeApr(gauge, 1.5, 1000, false), undefined, 'unstaked fees are not measured');
  assert.equal(botDex({ project: 'fables', chain: 'Base' }), undefined, 'only Robinhood Chain');
  assert.equal(dexPoolUrl({ bot: 'fables', chainId: '4663', address: LAUNCH_POOL_ID }), `https://www.fables.fi/deposit/${LAUNCH_POOL_ID}`);
});
