import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, type JsonRpcApiProvider, Wallet } from 'ethers';
import { BundledReader, MULTICALL3 } from '../src/app/scan.ts';

const GAUGE = new Interface(['function stakedValues(address _depositor) view returns (uint256[])']);
const MULTICALL = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const coder = AbiCoder.defaultAbiCoder();
const account = Wallet.createRandom().address;
const gauges = Array.from({ length: 5 }, () => Wallet.createRandom().address);
// gauge 2 does not answer, gauge 3 holds two positions of the wallet
const answer = (target: string): string | undefined => {
  if (target === gauges[2]) return undefined;
  return coder.encode(['uint256[]'], [target === gauges[3] ? [7n, 9n] : []]);
};

function fakeProvider(withMulticall: boolean) {
  const calls: string[] = [];
  const provider = {
    getCode: async (address: string) => (withMulticall && address === MULTICALL3 ? '0x6080' : '0x'),
    call: async ({ to, data }: { to: string; data: string }) => {
      calls.push(to);
      if (to === MULTICALL3) {
        const [list] = MULTICALL.decodeFunctionData('aggregate3', data);
        const results = (list as { target: string }[]).map((entry) => {
          const out = answer(entry.target);
          return { success: out !== undefined, returnData: out ?? '0x' };
        });
        return MULTICALL.encodeFunctionResult('aggregate3', [results]);
      }
      const out = answer(to);
      if (out === undefined) throw new Error('execution reverted');
      return out;
    },
  };
  return { provider: provider as unknown as JsonRpcApiProvider, calls };
}

for (const withMulticall of [true, false]) {
  test(`bundled reads ${withMulticall ? 'through Multicall3' : 'without Multicall3 (one by one)'}: failed ones are undefined`, async () => {
    const { provider, calls } = fakeProvider(withMulticall);
    const reader = new BundledReader(provider, 2);
    const stakes = await reader.each<bigint[]>(GAUGE, 'stakedValues', gauges.map((gauge) => ({ target: gauge, args: [account] })));
    assert.equal(stakes.length, 5);
    assert.equal(stakes[2], undefined);
    assert.deepEqual([...stakes[3]!], [7n, 9n]);
    assert.deepEqual([...stakes[0]!], []);
    // bundles of 2: three calls to Multicall3, otherwise one call per gauge
    assert.equal(calls.length, withMulticall ? 3 : 5);
    if (withMulticall) assert.ok(calls.every((to) => to === MULTICALL3));
  });
}
