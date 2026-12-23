// What a swap in a Uniswap V4 pool with a hook costs right now, and what it cost at earlier blocks.
// NODE_USE_ENV_PROXY=1 npx tsx notes/hooks/gebuehr-jetzt.ts <chain id> <rpc> <pool id> [blocks back, …]
import { JsonRpcProvider } from 'ethers';
import { dexContracts } from '../../src/dexes.ts';
import { UniswapV4 } from '../../src/uniswap-v4.ts';

const [chainId, rpc, pool, back] = process.argv.slice(2) as [string, string, string, string | undefined];
const provider = new JsonRpcProvider(rpc, Number(chainId), { staticNetwork: true });
const contracts = dexContracts('uniswap-v4', chainId as never)!;
const head = await provider.getBlockNumber();
for (const n of (back ?? '0').split(',').map(Number)) {
  const at = n === 0 ? provider : new Proxy(provider, { get: (target, name) => (name === 'call' ? (tx: object) => target.call({ ...tx, blockTag: head - n }) : (target as any)[name]?.bind?.(target) ?? (target as any)[name]) });
  const v4 = new UniswapV4({ positionManager: contracts.positionManager, stateView: contracts.stateView!, quoter: contracts.quoter, swapRouter: contracts.swapRouter }, at as JsonRpcProvider);
  try {
    const key = await v4.poolKey(pool);
    const block = await provider.getBlock(head - n);
    console.log(new Date(block!.timestamp * 1000).toISOString(), key.hooks, JSON.stringify(await v4.hookFee(key), (_, value) => (typeof value === 'bigint' ? String(value) : value)));
  } catch (error) {
    console.log(`${n} Blöcke zurück: ${(error as Error).message.slice(0, 160)}`);
  }
}
