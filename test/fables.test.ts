import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, getAddress } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import {
  FABLES_HOOK_ABI,
  FABLES_HOOK_FIRST_BLOCK,
  FABLES_HOOKS,
  FABLES_LAUNCH_POOL,
  FABLES_STREAM,
  FABLES_STREAM_ABI,
  FablesLedger,
  FablesStream,
  claimFeesCall,
  fablesMirrorUrl,
  depositCall,
  fablesEpoch,
  parseIndexerRanges,
  parseLogScan,
  parseStakedApr,
  parseStreamFile,
  positionLabel,
  rangeIdOf,
  scanFablesRanges,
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

/** The stream alone, with the roots it posted (one an hour) and what the wallet claimed. */
function streamChain(roots: { root: string; asOf: number }[], claimed = 0n) {
  return new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      type Request = { id: number; method: string; params: [{ to: string; data: string }, ...unknown[]] };
      const parsed = JSON.parse(body) as Request | Request[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const answers = list.map(({ id, params }) => {
        const data = params[0].data;
        const name = getAddress(params[0].to) === FABLES_STREAM ? FABLES_STREAM_ABI.getFunction(data.slice(0, 10))?.name : undefined;
        let result: string | undefined;
        if (name === 'claimedOf') result = coder.encode(['uint256'], [claimed]);
        if (name === 'rootCount') result = coder.encode(['uint256'], [roots.length]);
        if (name === 'rootAt') {
          const entry = roots[Number(FABLES_STREAM_ABI.decodeFunctionData('rootAt', data)[0])];
          if (entry) result = FABLES_STREAM_ABI.encodeFunctionResult('rootAt', [entry.root, 0n, entry.asOf]);
        }
        return result === undefined
          ? { jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: '0x' } }
          : { jsonrpc: '2.0', id, result };
      });
      return { status: 200, body: JSON.stringify(Array.isArray(parsed) ? answers : answers[0]) };
    },
    4663n,
    { batchCalls: false },
  );
}

test('stream: the web app reads its part of the copy on GitHub; Android falls back to it; an older settlement and the kept leaf give the least the wallet earned', async () => {
  const json = JSON.parse(readFileSync(new URL('./fixtures/fables-stream.json', import.meta.url), 'utf8'));
  const file = parseStreamFile(json);
  const [address, leaf] = [...file.leaves][0]!;
  const wallet = getAddress(address);
  const other = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
  // the file's root is the latest
  const latest = streamChain([{ root: other(1), asOf: file.asOf - 7200 }, { root: other(2), asOf: file.asOf - 3600 }, { root: file.root, asOf: file.asOf }], 5n);

  // the web app: the part of the copy that holds the wallet, nothing from S3
  const asked: string[] = [];
  const mirrorOnly = new FablesStream(latest, async (url) => (asked.push(url), json), undefined, undefined, ['mirror']);
  const fromMirror = await mirrorOnly.owed(wallet);
  assert.equal(fromMirror.amount, leaf.cumulative - 5n);
  assert.ok(fromMirror.leaf, 'claimable: the root is one of the latest');
  assert.deepEqual(asked, [fablesMirrorUrl(wallet)]);
  assert.match(asked[0]!, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/Trading-bot-\/fables-daten\/stream\/[0-9a-f]{2}\.json$/);
  assert.equal(fromMirror.keep?.root, file.root);

  // Android: S3 does not answer, the copy does
  const fallback = await new FablesStream(latest, async (url) => {
    if (url.includes('s3.amazonaws.com')) throw new Error('keine Antwort');
    return json;
  }).owed(wallet);
  assert.equal(fallback.amount, leaf.cumulative - 5n);
  assert.equal(fallback.atLeast, undefined);

  // six newer roots since the file: not claimable, but the stream posted it, so the amount is the least earned
  const later = streamChain(
    [{ root: file.root, asOf: file.asOf }, ...[1, 2, 3, 4, 5, 6].map((hours) => ({ root: other(hours + 10), asOf: file.asOf + hours * 3600 }))],
    5n,
  );
  const older = await new FablesStream(later, async () => json).owed(wallet);
  assert.equal(older.amount, leaf.cumulative - 5n);
  assert.equal(older.atLeast, true);
  assert.equal(older.leaf, undefined, 'no claim with an old root');

  // no file at all: the kept leaf
  const offline = new FablesStream(later, async () => {
    throw new Error('keine Antwort');
  });
  const kept = (await offline.owed(wallet, undefined, 'latest', older.keep)) ;
  assert.deepEqual([kept.amount, kept.atLeast, kept.asOf], [leaf.cumulative - 5n, true, file.asOf]);
  // a kept leaf of another wallet or with a root the stream never posted is not taken
  await assert.rejects(offline.owed(ME, undefined, 'latest', older.keep), /keine Antwort/);
  await assert.rejects(offline.owed(wallet, undefined, 'latest', { ...older.keep!, root: other(99) }), /keine Antwort/);
  await assert.rejects(offline.owed(wallet, undefined, 'latest', { ...older.keep!, cumulative: (leaf.cumulative + 1n).toString() }), /keine Antwort/);
});

test('mirror script: splits the proofs file by the first byte of the wallet, each part a file the app reads and checks', () => {
  const fixture = new URL('./fixtures/fables-stream.json', import.meta.url).pathname;
  const out = mkdtempSync(join(tmpdir(), 'fables-spiegel-'));
  try {
    const script = new URL('../scripts/fables-spiegel.mjs', import.meta.url).pathname;
    const first = execFileSync(process.execPath, [script, out], { env: { ...process.env, FABLES_QUELLE: fixture, GITHUB_OUTPUT: '' }, encoding: 'utf8' });
    assert.match(first, /changed=true/);
    const file = parseStreamFile(JSON.parse(readFileSync(fixture, 'utf8')));
    const [address, leaf] = [...file.leaves][0]!;
    const part = parseStreamFile(JSON.parse(readFileSync(join(out, 'stream', `${address.slice(2, 4)}.json`), 'utf8')));
    assert.equal(part.root, file.root);
    assert.equal(part.asOf, file.asOf);
    assert.deepEqual(part.leaves.get(address), leaf);
    assert.ok(verifyStreamProof(part.leaves.get(address)!, part.root));
    assert.equal(readFileSync(join(out, 'stream', '00.json'), 'utf8').length > 0, true, 'every part exists (an empty one too)');
    // the same root again: nothing to publish
    const again = execFileSync(process.execPath, [script, out, join(out, 'stream', 'index.json')], { env: { ...process.env, FABLES_QUELLE: fixture, GITHUB_OUTPUT: '' }, encoding: 'utf8' });
    assert.match(again, /changed=false/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('position labels: NFT ids as they are, a range id shortened', () => {
  assert.equal(positionLabel('12345'), '12345');
  assert.equal(positionLabel(LAUNCH_RANGE_ID), shortRangeId(LAUNCH_RANGE_ID));
  assert.match(positionLabel(LAUNCH_RANGE_ID), /^[0-9a-f]{6}…[0-9a-f]{4}$/);
});

test('pool finder: Fables pools are for the bot, those with native ETH as well (booked as WETH); the APR is the same for every width', () => {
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
  assert.equal(eth?.bot, 'fables', 'ETH pools: the bot books the ETH as WETH (since 1.41.0)');
  assert.equal(eth?.tokens?.[0]?.toLowerCase(), '0x0bd7d308f8e1639fab988df18a8011f41eacad73', 'WETH stands for the ETH');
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

test('ranges of a wallet from the share transfers: windows of 10 million blocks per hook, a smaller limit the RPC names, a limited request again, the next search from where the last ended', async () => {
  const owner = getAddress('0x1111111111111111111111111111111111111111');
  const other = getAddress('0x2222222222222222222222222222222222222222');
  const topic = FABLES_HOOK_ABI.getEvent('Transfer')!.topicHash;
  const hook = FABLES_HOOKS[0];
  const legacy = FABLES_HOOKS[FABLES_HOOKS.length - 1];
  assert.equal(Object.keys(FABLES_HOOK_FIRST_BLOCK).length, FABLES_HOOKS.length);
  assert.ok(FABLES_HOOKS.every((address) => FABLES_HOOK_FIRST_BLOCK[address] > 0));
  // minted shares: (hook, block, owner, range id)
  const mints: [string, number, string, bigint][] = [
    [hook, FABLES_HOOK_FIRST_BLOCK[hook] + 5, owner, 7n],
    [hook, 70_000_000, other, 8n],
    [legacy, 100_000_000, owner, 2n ** 255n + 9n],
    [hook, 120_000_000, owner, 7n],
  ];
  const asks: { address: string; from: number; to: number }[] = [];
  let refuseWide = true;
  let limitOnce = true;
  const getLogs = async (filter: { address: string; topics: (string | null)[]; fromBlock: number; toBlock: number }) => {
    asks.push({ address: filter.address, from: filter.fromBlock, to: filter.toBlock });
    assert.equal(filter.topics[0], topic);
    assert.equal(filter.topics[1], null);
    const span = filter.toBlock - filter.fromBlock + 1;
    if (refuseWide && span > 5_000_000) {
      // as Robinhood's RPC words it
      throw Object.assign(new Error('could not coalesce error'), {
        error: { code: -32602, message: `query spans ${span} blocks (${filter.fromBlock} to ${filter.toBlock}), but only 5000000 are allowed for this request; narrow the block range` },
      });
    }
    if (limitOnce && filter.address === legacy) {
      limitOnce = false;
      throw Object.assign(new Error('could not coalesce error'), { error: { code: 429, message: 'Too Many Requests' } });
    }
    return mints
      .filter(([address, block, to]) => address === filter.address && block >= filter.fromBlock && block <= filter.toBlock && zeroPad(to) === filter.topics[2])
      .map(([, , to, id]) => ({ topics: [topic, zeroPad(ZeroAddress), zeroPad(to), '0x' + id.toString(16).padStart(64, '0')] }));
  };
  const zeroPad = (address: string) => '0x' + address.slice(2).toLowerCase().padStart(64, '0');
  const first = await scanFablesRanges(getLogs, owner, 130_000_000, undefined, { gapMs: 0, retryMs: 0 });
  assert.deepEqual(
    first.ranges.map((range) => range.id).sort(),
    ['7', (2n ** 255n + 9n).toString()].sort(),
  );
  assert.equal(first.ranges.find((range) => range.id === '7')!.hook, hook);
  assert.equal(first.block, 130_000_000);
  // after the refusal every window is 5 million blocks wide and ends at the latest block
  const answered = asks.filter((ask, index) => index > 0);
  assert.ok(answered.every((ask) => ask.to - ask.from + 1 <= 5_000_000));
  for (const address of FABLES_HOOKS) {
    const mine = asks.filter((ask) => ask.address === address && ask.to - ask.from + 1 <= 5_000_000);
    assert.equal(mine[0].from, FABLES_HOOK_FIRST_BLOCK[address]);
    assert.equal(mine.at(-1)!.to, 130_000_000);
  }
  // the kept search survives the storage; the next one asks once per hook for the new blocks only
  const kept = parseLogScan(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(kept, first);
  assert.equal(parseLogScan({ block: 1, ranges: [{ id: 'x', hook }] }), undefined);
  assert.equal(parseLogScan({ block: 1, ranges: [{ id: '1', hook: other }] }), undefined);
  refuseWide = false;
  asks.length = 0;
  mints.push([FABLES_HOOKS[2], 130_500_000, owner, 11n]);
  const next = await scanFablesRanges(getLogs, owner, 131_000_000, kept, { gapMs: 0, retryMs: 0 });
  assert.equal(asks.length, FABLES_HOOKS.length);
  assert.ok(asks.every((ask) => ask.from === 130_000_001 && ask.to === 131_000_000));
  assert.deepEqual(next.ranges.map((range) => range.id).sort(), ['11', '7', (2n ** 255n + 9n).toString()].sort());
  // the RPC stops answering (the app pauses it after HTTP 429): what was read is kept, the next search goes on there
  let stopAt = FABLES_HOOKS[5];
  const failing = async (filter: Parameters<typeof getLogs>[0]) => {
    if (filter.address === stopAt) throw Object.assign(new Error('RPC antwortet mit HTTP 429'), { info: { status: 429 } });
    return getLogs(filter);
  };
  mints.push([FABLES_HOOKS[1], 131_500_000, owner, 12n], [FABLES_HOOKS[7], 131_600_000, owner, 13n]);
  let saved: ReturnType<typeof parseLogScan>;
  asks.length = 0;
  await assert.rejects(
    scanFablesRanges(failing, owner, 132_000_000, next, { gapMs: 0, retryMs: 0, keep: (scan) => (saved = parseLogScan(JSON.parse(JSON.stringify(scan)))) }),
    /HTTP 429/,
  );
  assert.equal(saved!.block, 131_000_000);
  assert.deepEqual(saved!.ranges.map((range) => range.id).sort(), ['11', '12', '7', (2n ** 255n + 9n).toString()].sort());
  assert.equal(saved!.next![FABLES_HOOKS[1]], 132_000_001);
  assert.equal(saved!.next![FABLES_HOOKS[5]], 131_000_001);
  assert.equal(saved!.next![FABLES_HOOKS[7]], undefined);
  stopAt = '';
  asks.length = 0;
  const resumed = await scanFablesRanges(failing, owner, 132_100_000, saved, { gapMs: 0, retryMs: 0 });
  // hooks 0 to 4 only the new blocks, hooks 5 to 12 from where the search stopped
  for (const [index, address] of FABLES_HOOKS.entries()) {
    const ask = asks.find((entry) => entry.address === address)!;
    assert.equal(ask.from, index < 5 ? 132_000_001 : 131_000_001, address);
  }
  assert.equal(resumed.block, 132_100_000);
  assert.equal(resumed.next, undefined);
  assert.ok(resumed.ranges.some((range) => range.id === '13'));
});
