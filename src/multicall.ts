// Multicall3: many read-only calls in one eth_call. The contract has the same address on almost every EVM chain
// (github.com/mds1/multicall3); where it is missing the calls go out one by one.
import { lazyInterface } from './lazy-interface.ts';

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

const iface = lazyInterface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

export interface BatchCall {
  to: string;
  data: string;
}

export interface BatchResult {
  success: boolean;
  returnData: string;
}

/** Calldata of Multicall3.aggregate3 for the calls; a failing call does not stop the others. */
export function aggregate3Data(calls: readonly BatchCall[]): string {
  return iface.encodeFunctionData('aggregate3', [calls.map((call) => [call.to, true, call.data])]);
}

/**
 * Results of aggregate3, one per call; undefined if the answer is none (no Multicall3 at the address: an empty
 * answer) or does not fit.
 */
export function decodeAggregate3(result: string, count: number): BatchResult[] | undefined {
  if (typeof result !== 'string' || result === '0x') return undefined;
  try {
    const [rows] = iface.decodeFunctionResult('aggregate3', result) as unknown as [[boolean, string][]];
    if (rows.length !== count) return undefined;
    return rows.map(([success, returnData]) => ({ success: Boolean(success), returnData: String(returnData) }));
  } catch {
    return undefined;
  }
}
