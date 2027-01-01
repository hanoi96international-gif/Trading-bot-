// The nodes of the chains the app test does not play itself: they answer, nothing of the wallet lies there, and the DEXes
// have no pools. Without them the test asked the real ones, and what it saw (no balance, or no answer) hung on the
// network of the machine.
import { AbiCoder, Interface, id, isAddress } from 'ethers';
import { CHAINS } from '../src/chains.ts';
import { DEX_IDS, dexContracts } from '../src/dexes.ts';
import { MULTICALL3 } from '../src/multicall.ts';

const CHAIN_OF = new Map(CHAINS.flatMap(({ id, rpcUrl, fallbackRpcUrls = [] }) => [rpcUrl, ...fallbackRpcUrls].map((url): [string, string] => [url, id])));
const coder = AbiCoder.defaultAbiCoder();
const multicall = new Interface([
  'function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[])',
  'function getEthBalance(address) view returns (uint256)',
]);
const token = new Interface(['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)']);
const pair = new Interface(['function factory() view returns (address)', 'function getReserves() view returns (uint112,uint112,uint32)']);
const NOTHING = `0x${'00'.repeat(32)}`;
const START_BLOCK = 30_000_000;
/** The contracts of the DEXes, by "chain:address"; what they name as their factory begins with FACTORY. */
const DEX_CONTRACTS = new Set(CHAINS.flatMap((chain) => DEX_IDS.flatMap((dex) => Object.values(dexContracts(dex, chain.id) ?? {}).flatMap((value) => (isAddress(value) ? [`${chain.id}:${value.toLowerCase()}`] : [])))));
const FACTORY = '0xfac70000';
const TO_FACTORY = new Set(['factory()', 'deployer()', 'RamsesV3Factory()'].map((signature) => id(signature).slice(0, 10)));

/** Pools of the older kind (V2) that lie on these chains: what they answer, by "chain:address". */
export const V2_PAIRS = new Map<string, { reserve0: bigint; reserve1: bigint }>();

function call(chainId: string, to: string, data: string): string {
  const selector = data.slice(0, 10);
  if (to === MULTICALL3.toLowerCase()) {
    if (selector === multicall.getFunction('aggregate3')!.selector) {
      const calls = multicall.decodeFunctionData('aggregate3', data)[0] as { target: string; callData: string }[];
      return multicall.encodeFunctionResult('aggregate3', [calls.map(({ target, callData }) => [true, call(chainId, target.toLowerCase(), callData)])]);
    }
    return NOTHING;
  }
  const v2 = V2_PAIRS.get(`${chainId}:${to}`);
  if (v2 && selector === pair.getFunction('factory')!.selector) return coder.encode(['address'], [`0x${'f2'.repeat(20)}`]);
  if (v2 && selector === pair.getFunction('getReserves')!.selector) return coder.encode(['uint112', 'uint112', 'uint32'], [v2.reserve0, v2.reserve1, 1_785_000_000]);
  if (to.startsWith(FACTORY) || DEX_CONTRACTS.has(`${chainId}:${to}`)) return TO_FACTORY.has(selector) ? coder.encode(['address'], [`${FACTORY}${id(to + selector).slice(2, 34)}`]) : NOTHING;
  // a token answers that the wallet has none; anything else is no contract
  return selector === token.getFunction('balanceOf')!.selector || selector === token.getFunction('allowance')!.selector ? NOTHING : '0x';
}

function answer(chainId: string, { id: number, method, params = [] }: { id?: unknown; method?: string; params?: unknown[] }): object {
  const now = Math.floor(Date.now() / 1000);
  const block = START_BLOCK + Math.floor((now % 1e6) / 2);
  const hex = (value: number | bigint | string) => `0x${BigInt(value).toString(16)}`;
  const zeros = (bytes: number) => `0x${'00'.repeat(bytes)}`;
  const result = ((): unknown => {
    switch (method) {
      case 'eth_chainId':
        return hex(chainId);
      case 'net_version':
        return chainId;
      case 'eth_blockNumber':
        return hex(block);
      case 'eth_getBalance':
      case 'eth_getTransactionCount':
        return '0x0';
      case 'eth_gasPrice':
        return hex(10_000_000);
      case 'eth_maxPriorityFeePerGas':
        return hex(1_000_000);
      case 'eth_getCode':
        return String(params[0]).toLowerCase() === MULTICALL3.toLowerCase() || [V2_PAIRS, DEX_CONTRACTS].some((known) => known.has(`${chainId}:${String(params[0]).toLowerCase()}`)) ? '0x60' : '0x';
      case 'eth_getLogs':
        return [];
      case 'eth_getTransactionReceipt':
      case 'eth_getTransactionByHash':
        return null;
      case 'eth_getBlockByNumber': {
        const asked = /^0x/.test(String(params[0])) ? Number(params[0]) : block;
        return {
          number: hex(asked),
          hash: `0x${asked.toString(16).padStart(64, '0')}`,
          parentHash: `0x${(asked - 1).toString(16).padStart(64, '0')}`,
          timestamp: hex(now - (block - asked) * 2),
          nonce: zeros(8),
          difficulty: '0x0',
          gasLimit: hex(60_000_000),
          gasUsed: '0x0',
          miner: zeros(20),
          extraData: '0x',
          baseFeePerGas: hex(5_000_000),
          transactions: [],
        };
      }
      case 'eth_call': {
        const { to, data } = params[0] as { to?: string; data?: string };
        return to && data ? call(chainId, to.toLowerCase(), data) : '0x';
      }
      default:
        return undefined;
    }
  })();
  return { jsonrpc: '2.0', id: number, ...(result === undefined ? { error: { code: -32601, message: `the method ${method} does not exist/is not available` } } : { result }) };
}

/** The answer of the node at `url`; undefined: none of these. */
export function emptyChainPost(url: string, body: string): { status: number; body: string } | undefined {
  const chainId = CHAIN_OF.get(url);
  if (chainId === undefined) return undefined;
  const request = JSON.parse(body) as { id?: unknown; method?: string; params?: unknown[] };
  return { status: 200, body: JSON.stringify(Array.isArray(request) ? request.map((each) => answer(chainId, each)) : answer(chainId, request)) };
}
