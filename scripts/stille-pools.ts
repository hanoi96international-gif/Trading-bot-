// For scripts/rwa-katalog.mjs: the pools of the catalog's tokens DexScreener does not name, as nobody traded in them for
// a day or two (or on X Layer, which it does not know): the factories of the DEXes name them, the chain says what lies
// in them (src/pool-factories.ts).
import { Interface } from 'ethers';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';
import { PoolPurse, factoryPools, partnersOn } from '../src/pool-factories.ts';
import { PoolVerifier } from '../src/pool-verify.ts';
import { providerOf, usdOf } from './finder-list.ts';
import { RPCS, ethCall } from './rpc.mjs';

const nodes = new Map<string, ReturnType<typeof providerOf>>();
const node = (chainId: string) => nodes.get(chainId) ?? nodes.set(chainId, providerOf(chainId)).get(chainId)!;
const verifier = new PoolVerifier(node);
/** Without Uniswap V4: its pools share one contract, so nothing here can tell what lies in one of them. */
const direct = { v4On: () => undefined, poolsOfPair: (...pair: Parameters<PoolVerifier['poolsOfPair']>) => verifier.poolsOfPair(...pair) };

const ERC20 = new Interface(['function totalSupply() view returns (uint256)']);
/** Those of the tokens somebody holds: the issuers have thousands of contracts nobody ever bought from. */
export async function issuedTokens(chainId: string, tokens: readonly string[]): Promise<string[]> {
  if (!(chainId in RPCS)) return [...tokens];
  const issued: string[] = [];
  const call = ERC20.encodeFunctionData('totalSupply');
  for (let start = 0; start < tokens.length; start += 400) {
    const part = tokens.slice(start, start + 400);
    // (no answer at all: rather ask for its pools once too often; on 29.12.2026 one node out of reach ended a run of 48
    // minutes just before it wrote its list)
    const answers = await ethCall(chainId, MULTICALL3, aggregate3Data(part.map((to) => ({ to, data: call })))).then(
      (data: string) => decodeAggregate3(data, part.length),
      () => undefined,
    );
    part.forEach((token, i) => (answers?.[i]?.success === false || (answers?.[i] && BigInt(answers[i]!.returnData.slice(0, 66).padEnd(3, '0')) === 0n) ? undefined : issued.push(token)));
  }
  return issued;
}

export interface QuietPool {
  address: string;
  /** The catalog's token in it (small letters). */
  token: string;
  liquidityUsd: number;
}

/** Those with `leastUsd` or more in them, of these tokens (small letters), that are not `known` (addresses of pools). */
export async function quietPools(chainId: string, tokens: readonly string[], known: ReadonlySet<string>, leastUsd: number): Promise<QuietPool[]> {
  const { pools, silent } = await factoryPools(direct, chainId, await issuedTokens(chainId, tokens), partnersOn(chainId), 40, [5_000, 20_000]);
  if (silent) console.error(`Factorys auf ${chainId}: ${silent} Paare ohne Antwort`);
  const purse = new PoolPurse(node(chainId), chainId, (token) => usdOf(chainId, token));
  const list = [...pools].filter(([address]) => address.length === 42 && !known.has(address));
  const quiet: QuietPool[] = [];
  let next = 0;
  let mute = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (next < list.length) {
        const [address, pair] = list[next++]!;
        const numbers = await purse.look(address, pair).catch(() => {
          mute++;
          return undefined;
        });
        if (numbers && numbers.tvlUsd >= leastUsd) quiet.push({ address, token: pair[0], liquidityUsd: numbers.tvlUsd });
      }
    }),
  );
  if (mute) console.error(`${chainId}: ${mute} Pools ohne Antwort der Chain`);
  return quiet.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
