// A chain behind Multicall3 for the tests of the tokenized stocks: it knows the decimals and balances of some tokens
// and which of Coinbase's tokens exist.
import assert from 'node:assert/strict';
import { AbiCoder, Interface } from 'ethers';
import { MULTICALL3 } from '../../src/multicall.ts';

const aggregate = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])']);
const views = new Interface([
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function isB20Initialized(address token) view returns (bool)',
]);

export interface TokenChain {
  /** By token (small letters). */
  decimals: Record<string, number>;
  /** By "token owner" (small letters). */
  balances: Record<string, bigint>;
  /** Tokens Base's factory has made (small letters). */
  made?: readonly string[];
}

/** One eth_call on that chain (it may change between two calls), and how often it was asked. */
export function tokenChain(chain: TokenChain): { call: (to: string, data: string) => Promise<string>; asked: () => number } {
  let asked = 0;
  return {
    asked: () => asked,
    call: async (to, data) => {
      assert.equal(to, MULTICALL3);
      asked++;
      const [calls] = aggregate.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
      const answers = calls.map(([target, , callData]) => {
        const token = target.toLowerCase();
        const { name, args } = views.parseTransaction({ data: callData })!;
        const about = args.length ? String(args[0]).toLowerCase() : '';
        const value = name === 'decimals' ? chain.decimals[token] : name === 'balanceOf' ? chain.balances[`${token} ${about}`] : chain.made?.includes(about) ? 1 : 0;
        return value === undefined ? [false, '0x'] : [true, AbiCoder.defaultAbiCoder().encode(['uint256'], [value])];
      });
      return aggregate.encodeFunctionResult('aggregate3', [answers]);
    },
  };
}
