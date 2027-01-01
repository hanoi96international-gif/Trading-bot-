// A chain with tokens on it, as the scripts that tell the issuers' tokens ask it (scripts/herausgeber.ts, xstocks.ts):
// calls by way of Multicall3, the look at the two slots of a proxy (code put to a token's address for one call), and how
// many contracts a factory has made.
import { readFileSync } from 'node:fs';
import { AbiCoder, Interface } from 'ethers';
import { MULTICALL3 } from '../../src/multicall.ts';
import type { Node } from '../../scripts/herausgeber.ts';
import { XstockMakers } from '../../scripts/xstocks.ts';

// the code both of Backed's factories hold, as they had it on Ethereum on 31.12.2026
const { at, older, code } = JSON.parse(readFileSync(new URL('../fixtures/xstocks-factories.json', import.meta.url), 'utf8')) as { at: number; older: string; code: string };
/** The arithmetic of the xStocks, without a chain to read the factories from. */
export const makers = () => new XstockMakers(code, code.slice(0, at) + older + code.slice(at + 64), ['0x767c5ce691107e14a17c522fde50f31b3923edeb', '0xd865ce1b07540b5ede20e8298f48da69770fe22e', '0x65c40d624af3b18c109fbf87b7deff34cdc5f19b']);

const aggregate = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])']);
const coder = AbiCoder.defaultAbiCoder();
const word = (address?: string): string => (address ?? '').replace(/^0x/, '').padStart(64, '0');

export interface ChainContract {
  name?: string;
  symbol?: string;
  /** What a wrapped token holds. */
  asset?: string;
  beacon?: string;
  logic?: string;
  /** Of an issuer's register: the tokens it says yes to, by function. */
  yes?: Record<string, readonly string[]>;
  /** Of a factory: how many it made. */
  made?: number;
}

export interface IssuerChain extends Node {
  /** What was asked, by function (first four bytes); "slots" for looks at a blueprint. */
  asked: Map<string, number>;
}

/**
 * `busy`: so many of the first questions are turned away, as nodes do that are asked too fast; `most`: how many calls in
 * one the node still works out.
 */
export function issuerChain(contracts: Record<string, ChainContract>, busy = 0, most = Infinity): IssuerChain {
  const asked = new Map<string, number>();
  let left = busy;
  const count = (what: string) => void asked.set(what, (asked.get(what) ?? 0) + 1);
  const turnedAway = () => {
    if (left-- > 0) throw new Error('over rate limit');
  };
  const answer = (to: string, data: string): string | undefined => {
    const contract = contracts[to.toLowerCase()];
    count(data.slice(0, 10));
    if (!contract) return '0x';
    if (data === '0x06fdde03' && contract.name !== undefined) return coder.encode(['string'], [contract.name]);
    if (data === '0x95d89b41' && contract.symbol !== undefined) return coder.encode(['string'], [contract.symbol]);
    if (data === '0x38d52e0f' && contract.asset) return `0x${word(contract.asset)}`;
    const list = contract.yes?.[data.slice(0, 10)];
    return list && `0x${word(list.includes(`0x${data.slice(-40)}`) ? '1' : '0')}`;
  };
  const batch = (data: string, reply: (to: string, data: string) => string | undefined): string => {
    const [calls] = aggregate.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
    if (calls.length > most) throw new Error('missing revert data');
    return aggregate.encodeFunctionResult('aggregate3', [calls.map(([to, , inner]) => {
      const back = reply(to, inner);
      return [back !== undefined, back ?? '0x'];
    })]);
  };
  return {
    asked,
    async call({ to, data }) {
      turnedAway();
      if (String(to) !== MULTICALL3) throw new Error(`unerwarteter Aufruf an ${String(to)}`);
      return batch(String(data), answer);
    },
    async getTransactionCount(address) {
      return contracts[String(address).toLowerCase()]?.made ?? 0;
    },
    async send(method, params) {
      turnedAway();
      const [{ data }, , codes] = params as [{ data: string }, string, Record<string, { code: string }>];
      if (method !== 'eth_call') throw new Error(`unerwartete Frage ${method}`);
      return batch(data, (to) => {
        count('slots');
        // (only what got the reading code answers with its slots)
        if (!codes[to.toLowerCase()]) return '0x';
        const { beacon, logic } = contracts[to.toLowerCase()] ?? {};
        return `0x${word(beacon)}${word(logic)}`;
      });
    },
  };
}
