// Staked positions of a wallet (src/staked-positions.ts): a fake chain behind Multicall3 with a factory, pools with
// and without gauge and gauges that list their depositors' ids.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, getAddress } from 'ethers';
import type { MulticallFn } from '../src/gauge-pools.ts';
import { stakedPositions } from '../src/staked-positions.ts';

const multicall = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const abi = new Interface([
  'function allPoolsLength() view returns (uint256)',
  'function allPools(uint256) view returns (address)',
  'function gauge() view returns (address)',
  'function stakedValues(address) view returns (uint256[])',
]);
const at = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const FACTORY = at(2);
const OWNER = at(99);
const OTHER = at(98);

function fakeChain(pools: { address: string; gauge?: string; staked?: Record<string, bigint[]> }[]) {
  const asked: number[] = [];
  const call: MulticallFn = async (data) => {
    const [calls] = multicall.decodeFunctionData('aggregate3', data) as unknown as [{ target: string; callData: string }[]];
    asked.push(calls.length);
    const results = calls.map(({ target, callData }) => {
      const parsed = abi.parseTransaction({ data: callData });
      const ok = (value: unknown[]) => ({ success: true, returnData: abi.encodeFunctionResult(parsed!.name, value) });
      if (getAddress(target) === FACTORY && parsed?.name === 'allPoolsLength') return ok([BigInt(pools.length)]);
      if (getAddress(target) === FACTORY && parsed?.name === 'allPools') return ok([pools[Number(parsed.args[0])]!.address]);
      const pool = pools.find((each) => each.address === getAddress(target));
      if (pool && parsed?.name === 'gauge') return ok([pool.gauge ?? at(0)]);
      const byGauge = pools.find((each) => each.gauge === getAddress(target));
      if (byGauge && parsed?.name === 'stakedValues') return ok([byGauge.staked?.[getAddress(String(parsed.args[0]))] ?? []]);
      return { success: false, returnData: '0x' };
    });
    return multicall.encodeFunctionResult('aggregate3', [results]);
  };
  return { call, asked };
}

test('stakedPositions finds the ids in every gauge, only for the owner, and remembers the pools', async () => {
  const pools = [
    { address: at(10), gauge: at(20), staked: { [OWNER]: [7n, 9n], [OTHER]: [8n] } },
    { address: at(11) }, // no gauge
    { address: at(12), gauge: at(22), staked: { [OTHER]: [5n] } },
    { address: at(13), gauge: at(23), staked: { [OWNER]: [42n] } },
  ];
  const chain = fakeChain(pools);
  const memory = new Map<string, string[]>();
  const found = await stakedPositions(chain.call, FACTORY, OWNER, memory);
  assert.deepEqual(
    found.map(({ tokenId, pool, gauge }) => [tokenId, pool, gauge]),
    [
      [7n, at(10), at(20)],
      [9n, at(10), at(20)],
      [42n, at(13), at(23)],
    ],
  );
  assert.deepEqual(memory.get(FACTORY.toLowerCase()), pools.map((pool) => pool.address));
  // the second search reads only the length, the gauges and the ids, not the pools again
  chain.asked.length = 0;
  pools.push({ address: at(14), gauge: at(24), staked: { [OWNER]: [77n] } });
  const again = await stakedPositions(chain.call, FACTORY, OWNER, memory);
  assert.deepEqual(again.map(({ tokenId }) => tokenId), [7n, 9n, 42n, 77n]);
  assert.deepEqual(chain.asked, [1, 1, 5, 4]);
});

test('stakedPositions throws if the factory cannot be read', async () => {
  const call: MulticallFn = async (data) => {
    const [calls] = multicall.decodeFunctionData('aggregate3', data) as unknown as [unknown[]];
    return multicall.encodeFunctionResult('aggregate3', [calls.map(() => ({ success: false, returnData: '0x' }))]);
  };
  await assert.rejects(stakedPositions(call, FACTORY, OWNER), /Pools der Factory nicht lesbar/);
});
