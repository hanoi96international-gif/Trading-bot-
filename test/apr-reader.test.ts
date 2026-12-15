import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, id } from 'ethers';
import { AprReader } from '../src/apr.ts';
import { PostRpcProvider } from '../src/app/platform.ts';

const POOL = '0x00000000000000000000000000000000000000a1';
const FACTORY = '0x00000000000000000000000000000000000000f1';
const coder = AbiCoder.defaultAbiCoder();
const selector = (signature: string) => id(signature).slice(0, 10);

/** A node that knows a pool without gauge and a factory without tapes; `stakedLiquidity()` answers with `staked`. */
function reader(staked: Record<string, unknown>): { reader: AprReader; provider: PostRpcProvider } {
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, method, params } = JSON.parse(body) as { id: number; method: string; params: { data: string }[] };
      const answer = (part: Record<string, unknown>) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, ...part }) });
      if (method !== 'eth_call') return answer({ error: { code: -32601, message: `unexpected ${method}` } });
      const data = params[0]!.data.slice(0, 10);
      if (data === selector('liquidity()')) return answer({ result: coder.encode(['uint128'], [1000n]) });
      if (data === selector('stakedLiquidity()')) return answer(staked);
      if (data === selector('unstakedFee()')) return answer({ result: coder.encode(['uint24'], [100_000n]) });
      if (data === selector('clPoolTape()')) return answer({ result: coder.encode(['address'], [ZeroAddress]) });
      return answer({ error: { code: 3, message: 'execution reverted', data: '0x' } });
    },
    8453n,
  );
  return { reader: new AprReader(provider, FACTORY), provider };
}

test('APR rates: a pool without stakedLiquidity() counts as 0', async () => {
  const { reader: r, provider } = reader({ error: { code: 3, message: 'execution reverted', data: '0x' } });
  try {
    const rates = await r.rates(POOL, ZeroAddress);
    assert.equal(rates.liquidity, 1000);
    assert.equal(rates.stakedLiquidity, 0);
    assert.equal(rates.unstakedFee, 0.1);
    assert.equal(rates.emissionsPerSecond, undefined);
    assert.equal(rates.fees0PerSecond, undefined);
  } finally {
    provider.destroy();
  }
});

test('APR rates: a network error is passed on instead of 0 (the APR would look far too high)', async () => {
  const { reader: r, provider } = reader({ error: { code: -32005, message: 'rate limit exceeded' } });
  try {
    await assert.rejects(r.rates(POOL, ZeroAddress));
  } finally {
    provider.destroy();
  }
});

test('APR rates: the tapes are read again only after a while, liquidity every time; a failed tape read is not kept', async () => {
  const GAUGE = '0x00000000000000000000000000000000000000b1';
  const GAUGE_FACTORY = '0x00000000000000000000000000000000000000f2';
  const GAUGE_TAPE = '0x00000000000000000000000000000000000000c1';
  const POOL_TAPE = '0x00000000000000000000000000000000000000c2';
  const gaugeTapeAbi = new Interface([
    'function observe(address gauge, uint48[] secondsAgo) view returns (tuple(uint112 cumulativeEffective, uint112 cumulativeCredited, uint32 blockTimestamp)[])',
  ]);
  const poolTapeAbi = new Interface([
    'function observe(address pool, uint48[] secondsAgo) view returns (tuple(uint160 secondsPerStakedLiquidityCumulativeX128, uint40 blockTimestamp, uint32 swapCount, int24 closeTick, uint160 secondsPerLiquidityCumulativeX128, uint48 volatilityCorrob, uint120 cumulativeVolume0, uint120 cumulativeVolume1, uint120 cumulativeFee0, uint120 cumulativeFee1, uint120 cumulativeMevVolume0, uint120 cumulativeMevVolume1, uint120 cumulativeMevFee0, uint120 cumulativeMevFee1)[])',
  ]);
  const calls: Record<string, number> = {};
  let tapeFails = false;
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { to: string; data: string }[] };
      const answer = (part: Record<string, unknown>) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, ...part }) });
      const { to, data } = params[0]!;
      const name = `${to.toLowerCase()}:${data.slice(0, 10)}`;
      calls[name] = (calls[name] ?? 0) + 1;
      const word = (type: string, value: unknown) => answer({ result: coder.encode([type], [value]) });
      if (data.startsWith(selector('liquidity()'))) return word('uint128', 1000n);
      if (data.startsWith(selector('stakedLiquidity()'))) return word('uint128', 400n);
      if (data.startsWith(selector('unstakedFee()'))) return word('uint24', 100_000n);
      if (data.startsWith(selector('gaugeFactory()'))) return word('address', GAUGE_FACTORY);
      if (data.startsWith(selector('clGaugeTape()'))) return word('address', GAUGE_TAPE);
      if (data.startsWith(selector('clPoolTape()'))) return word('address', POOL_TAPE);
      if (tapeFails) return { status: 503, body: 'unavailable' };
      // a day of history: 86,400 seconds, 864 reward units and 8,640 / 17,280 fee units
      if (to.toLowerCase() === GAUGE_TAPE) {
        return answer({ result: gaugeTapeAbi.encodeFunctionResult('observe', [[[864n, 0n, 186_400n], [0n, 0n, 100_000n]]]) });
      }
      if (to.toLowerCase() === POOL_TAPE) {
        const row = (timestamp: bigint, fee0: bigint, fee1: bigint) => [0n, timestamp, 0n, 0n, 0n, 0n, 0n, 0n, fee0, fee1, 0n, 0n, 0n, 0n];
        return answer({ result: poolTapeAbi.encodeFunctionResult('observe', [[row(186_400n, 8640n, 17_280n), row(100_000n, 0n, 0n)]]) });
      }
      return answer({ error: { code: 3, message: 'execution reverted', data: '0x' } });
    },
    8453n,
    { batchCalls: false, retryPauseMs: 0 },
  );
  const count = (address: string, signature: string) => calls[`${address}:${selector(signature)}`] ?? 0;
  const observe = 'observe(address,uint48[])';
  try {
    const r = new AprReader(provider, FACTORY);
    const start = 1_000_000_000;
    const first = await r.rates(POOL, GAUGE, start);
    assert.equal(first.emissionsPerSecond, 0.01);
    assert.equal(first.fees0PerSecond, 0.1);
    assert.equal(first.fees1PerSecond, 0.2);
    assert.equal(first.emissionWindow, 86_400);
    assert.equal(first.stakedLiquidity, 400);
    assert.equal(count(GAUGE_TAPE, observe), 1);
    assert.equal(count(POOL_TAPE, observe), 1);

    // nine minutes later: liquidity again, the tapes from before
    const again = await r.rates(POOL, GAUGE, start + 9 * 60_000);
    assert.deepEqual(again, first);
    assert.equal(count(GAUGE_TAPE, observe), 1);
    assert.equal(count(POOL_TAPE, observe), 1);
    assert.equal(count(POOL, 'liquidity()'), 2);
    assert.equal(count(GAUGE, 'gaugeFactory()'), 1, 'the factory of a gauge is read once');

    // after ten minutes the tapes are read again; a network error is passed on and not kept
    tapeFails = true;
    await assert.rejects(r.rates(POOL, GAUGE, start + 10 * 60_000));
    tapeFails = false;
    const later = await r.rates(POOL, GAUGE, start + 10 * 60_000 + 1);
    assert.equal(later.emissionsPerSecond, 0.01);
    assert.ok(count(GAUGE_TAPE, observe) >= 3, 'read again after the failure');
    assert.equal(count(GAUGE, 'gaugeFactory()'), 1);
  } finally {
    provider.destroy();
  }
});
