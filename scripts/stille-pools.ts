// For scripts/rwa-katalog.mjs: the pools of the catalog's tokens DexScreener does not name, as nobody traded in them for
// a day or two (or on X Layer, which it does not know): the factories of the DEXes name them, the chain says what lies
// in them (src/pool-factories.ts).
import { PoolPurse, factoryPools, partnersOn } from '../src/pool-factories.ts';
import { PoolVerifier } from '../src/pool-verify.ts';
import { providerOf, usdOf } from './finder-list.ts';

const nodes = new Map<string, ReturnType<typeof providerOf>>();
const node = (chainId: string) => nodes.get(chainId) ?? nodes.set(chainId, providerOf(chainId)).get(chainId)!;
const verifier = new PoolVerifier(node);

export interface QuietPool {
  address: string;
  /** The catalog's token in it (small letters). */
  token: string;
  liquidityUsd: number;
}

/** Those with `leastUsd` or more in them, of these tokens (small letters), that are not `known` (addresses of pools). */
export async function quietPools(chainId: string, tokens: readonly string[], known: ReadonlySet<string>, leastUsd: number): Promise<QuietPool[]> {
  const { pools, silent } = await factoryPools(verifier, chainId, tokens, partnersOn(chainId), 40, [5_000, 20_000]);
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
