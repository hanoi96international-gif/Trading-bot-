// A chain for the trials of swaps (src/rehearsal.ts, src/app/swap-trial.ts): it keeps balances, `pool` says what a swap
// brings or refuses it with a text, and it answers both ways a node is asked: the wallet with the code of the rehearsal
// (eth_call) and the wallet's own transactions one after the other (eth_simulateV1).
import { AbiCoder, Interface, id } from 'ethers';
import { UNISWAP_ROUTER_ABI } from '../../src/abis.ts';
import { GAIN, type StepResult } from '../../src/rehearsal.ts';

const coder = AbiCoder.defaultAbiCoder();
const word = (value: bigint) => coder.encode(['uint256'], [value]);
const compare = new Interface(['function compare(tuple(address to, uint256 value, bytes data, bool soft, address gainOf, uint256[] gainAt)[][] ways) returns (bytes[] answers)']);
export const swapCall = new Interface(['function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut, bool settleFirst)']);
const router = new Interface(UNISWAP_ROUTER_ABI);
const selector = (signature: string) => id(signature).slice(0, 10);
const [BALANCE, COIN, APPROVE, PERMIT, DEPOSIT] = ['balanceOf(address)', 'getEthBalance(address)', 'approve(address,uint256)', 'approve(address,address,uint160,uint48)', 'deposit()'].map(selector);

/** What the chain says when it refuses with a text ('0x': without one). */
export const said = (text: string) => (text === '0x' ? '0x' : new Interface(['error Error(string)']).encodeErrorResult('Error', [text]));
export const atLeast = (out: bigint, minOut: bigint) => (out < minOut ? 'Too little received' : out);

export interface PlayedSwap {
  to: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  minOut: bigint;
  settleFirst: boolean;
  /** Uniswap V3's router: the fee of the pool. */
  fee?: number;
  /** The wallet has code (the rehearsal); an hour after the first block. */
  contract: boolean;
  later: boolean;
}

function readSwap(data: string): Pick<PlayedSwap, 'tokenIn' | 'tokenOut' | 'amountIn' | 'minOut' | 'settleFirst' | 'fee'> {
  if (data.startsWith(router.getFunction('multicall')!.selector)) {
    const [, [inner]] = router.decodeFunctionData('multicall', data) as unknown as [bigint, string[]];
    const [{ tokenIn, tokenOut, fee, amountIn, amountOutMinimum }] = router.decodeFunctionData('exactInputSingle', inner!) as unknown as [{ tokenIn: string; tokenOut: string; fee: bigint; amountIn: bigint; amountOutMinimum: bigint }];
    return { tokenIn, tokenOut, fee: Number(fee), amountIn, minOut: amountOutMinimum, settleFirst: false };
  }
  const [tokenIn, tokenOut, amountIn, minOut, settleFirst] = swapCall.decodeFunctionData('swap', data) as unknown as [string, string, bigint, bigint, boolean];
  return { tokenIn, tokenOut, amountIn, minOut, settleFirst };
}

/** `balances`: token (as the swaps name it) or 'coin' for the gas coin; `calls` counts what was asked. */
export function trialChain(balances: Record<string, bigint>, pool: (swap: PlayedSwap) => bigint | string, { simulates = true, refuseAllowance = false } = {}) {
  const calls = { compare: 0, simulate: 0 };
  const play = (steps: { to: string; data: string; value: bigint; soft: boolean; gainOf?: string }[], held: Map<string, bigint>, contract: boolean, later: boolean): StepResult[] => {
    const begin = new Map(held);
    const has = (token: string) => held.get(token) ?? 0n;
    const results: StepResult[] = [];
    let over = false;
    for (const step of steps) {
      if (over) {
        results.push({ ok: false, gas: 0n, data: '0x' });
        continue;
      }
      const gained = step.gainOf ? has(step.gainOf) - (begin.get(step.gainOf) ?? 0n) : 0n;
      const data = step.data.replaceAll(GAIN.toString(16).padStart(64, '0'), gained.toString(16).padStart(64, '0'));
      let result: StepResult = { ok: true, gas: 1000n, data: '0x' };
      const called = data.slice(0, 10);
      if (called === BALANCE) result.data = word(has(step.to));
      else if (called === COIN) result.data = word(has('coin'));
      else if (called === APPROVE && refuseAllowance && !data.endsWith('00'.repeat(32))) result = { ok: false, gas: 1n, data: said('blacklisted') };
      else if (called === APPROVE || called === PERMIT) result.data = word(1n);
      else if (called === DEPOSIT) {
        held.set('coin', has('coin') - step.value);
        held.set(step.to, has(step.to) + step.value);
      } else {
        const swap = readSwap(data);
        const out = swap.amountIn > has(swap.tokenIn) ? 'STF' : pool({ ...swap, to: step.to, contract, later });
        if (typeof out === 'string') result = { ok: false, gas: 5n, data: said(out) };
        else {
          held.set(swap.tokenIn, has(swap.tokenIn) - swap.amountIn);
          held.set(swap.tokenOut, has(swap.tokenOut) + out);
          result.gas = 100_000n;
        }
      }
      results.push(result);
      if (!result.ok && !step.soft && contract) over = true;
    }
    return results;
  };
  const node = {
    send: async (method: string, params: unknown[]): Promise<unknown> => {
      if (method === 'eth_call') {
        calls.compare++;
        const [ways] = compare.decodeFunctionData('compare', (params[0] as { data: string }).data) as unknown as [{ to: string; value: bigint; data: string; soft: boolean; gainOf: string }[][]];
        const answers = ways.map((steps) => play([...steps].map(({ to, value, data, soft, gainOf }) => ({ to, value, data, soft, gainOf })), new Map(Object.entries(balances)), true, false));
        return compare.encodeFunctionResult('compare', [answers.map((steps) => coder.encode(['tuple(bool,uint256,bytes)[]'], [steps.map(({ ok, gas, data }) => [ok, gas, data])]))]);
      }
      calls.simulate++;
      if (!simulates) throw new Error('the method eth_simulateV1 does not exist');
      const { blockStateCalls } = params[0] as { blockStateCalls: { calls: { to: string; data: string; value: string }[] }[] };
      const held = new Map(Object.entries(balances));
      return blockStateCalls.map(({ calls: steps }, index) => ({
        calls: play(steps.map(({ to, data, value }) => ({ to, data, value: BigInt(value), soft: true })), held, false, index > 0).map(({ ok, gas, data }) => ({ status: ok ? '0x1' : '0x0', gasUsed: `0x${gas.toString(16)}`, returnData: data })),
      }));
    },
  };
  return { node, calls };
}
