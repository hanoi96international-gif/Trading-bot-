// The reward line of pools that pay every position without staking (Pharaoh, Ramses): what positions of others really
// earn between two looks, against the card's rate over the liquidity at the price. Reads only.
//   NODE_USE_ENV_PROXY=1 [RPC_999=https://…] npx tsx notes/apr-pruefung/rewards-probe.ts <buch.json> [seconds between, 45] [newest positions looked at, 400]
import { readFileSync } from 'node:fs';
import { Interface, JsonRpcProvider } from 'ethers';
import { dexAdapter } from '../../src/dex-adapter.ts';
import { type DexId, dexContracts } from '../../src/dexes.ts';
import { MULTICALL3 } from '../../src/multicall.ts';
import { providerOf } from './app-liste.ts';

const [file, seconds = '45', newest = '400'] = process.argv.slice(2);
const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: any[] };
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])', 'function getCurrentBlockTimestamp() view returns (uint256)']);
const NFT = new Interface(['function totalSupply() view returns (uint256)', 'function tokenByIndex(uint256) view returns (uint256)']);
const wanted = entries.filter((entry) => entry.gauge.rewardsFromChain && entry.gauge.rewardsUsdYear > 0);
const groups = new Map<string, any[]>();
for (const entry of wanted) groups.set(`${entry.pool.bot}:${entry.pool.chainId}`, [...(groups.get(`${entry.pool.bot}:${entry.pool.chainId}`) ?? []), entry]);

await Promise.all(
  [...groups].map(async ([key, pools]) => {
    const [dex, chainId] = key.split(':') as [DexId, string];
    const own = process.env[`RPC_${chainId}`];
    const provider = own ? new JsonRpcProvider(own, Number(chainId), { staticNetwork: true, batchMaxCount: 1 }) : providerOf(chainId);
    const adapter = dexAdapter(dex);
    const at = dexContracts(dex, chainId)!;
    const positions = new Interface(adapter.positionManagerAbi as string[]);
    const many = async (calls: { to: string; data: string }[]): Promise<(string | undefined)[]> => {
      const out: (string | undefined)[] = [];
      for (let i = 0; i < calls.length; i += 100) {
        const data = multicall.encodeFunctionData('aggregate3', [calls.slice(i, i + 100).map((call) => [call.to, true, call.data])]);
        const [answers] = multicall.decodeFunctionResult('aggregate3', await provider.call({ to: MULTICALL3, data }));
        out.push(...(answers as [boolean, string][]).map(([ok, answer]) => (ok && answer !== '0x' ? answer : undefined)));
      }
      return out;
    };
    try {
      const supply = Number(BigInt((await many([{ to: at.positionManager, data: NFT.encodeFunctionData('totalSupply') }]))[0]!));
      const count = Math.min(Number(newest), supply);
      const ids = (await many(Array.from({ length: count }, (_, i) => ({ to: at.positionManager, data: NFT.encodeFunctionData('tokenByIndex', [supply - 1 - i]) })))).flatMap((answer) => (answer ? [BigInt(answer)] : []));
      const read = await many(ids.map((id) => ({ to: at.positionManager, data: positions.encodeFunctionData('positions', [id]) })));
      const list = ids.flatMap((id, i) => {
        if (!read[i]) return [];
        const p = positions.decodeFunctionResult('positions', read[i]!);
        const entry = pools.find((each) => {
          const [a, b] = each.tokens ?? each.pool.tokens;
          const same = [a, b].map((x: string) => x.toLowerCase()).sort().join() === [p.token0, p.token1].map((x: string) => x.toLowerCase()).sort().join();
          return same && (!each.depth || Number(p.tickSpacing) === each.depth.tickSpacing);
        });
        return entry && p.liquidity > 0n ? [{ id, entry, liquidity: p.liquidity as bigint, lower: Number(p.tickLower), upper: Number(p.tickUpper) }] : [];
      });
      const gauges = new Map<any, string>();
      for (const entry of new Set(list.map((each) => each.entry))) gauges.set(entry, await adapter.positionRewards!.gaugeOf(entry.address, provider as never));
      const chosen = [...new Set(list.map((each) => each.entry))].flatMap((entry) => list.filter((each) => each.entry === entry).slice(0, 8));
      const look = async () => {
        const [clock, pool, earned] = await Promise.all([
          provider.call({ to: MULTICALL3, data: multicall.encodeFunctionData('getCurrentBlockTimestamp') }).then(Number),
          Promise.all([...gauges.keys()].map(async (entry) => [entry, await adapter.pool(entry.address, provider as never)] as const)).then((all) => new Map<any, any>(all)),
          Promise.all(chosen.map((each) => adapter.positionRewards!.earned(gauges.get(each.entry)!, at.rewardToken!, each.id, provider as never).catch(() => undefined))),
        ]);
        const state = new Map<any, { tick: number; liquidity: bigint }>();
        for (const [entry, contract] of pool) {
          const [slot, liquidity] = await Promise.all([contract.slot0(), contract.liquidity()]);
          state.set(entry, { tick: Number(slot[1]), liquidity });
        }
        return { clock, earned, state };
      };
      const first = await look();
      await new Promise((resolve) => setTimeout(resolve, Number(seconds) * 1_000));
      const second = await look();
      const past = second.clock - first.clock;
      console.log(`${dex} ${chainId}: ${chosen.length} Positionen in ${gauges.size} Pools, ${past} s`);
      for (const entry of gauges.keys()) {
        const [a, b] = [first.state.get(entry)!, second.state.get(entry)!];
        const rate = Number(await adapter.positionRewards!.rewardRate(gauges.get(entry)!, at.rewardToken!, provider as never));
        const shares = chosen.flatMap((each, i) => {
          if (each.entry !== entry || first.earned[i] === undefined || second.earned[i] === undefined) return [];
          const inside = [a, b].every((state) => state.tick >= each.lower && state.tick < each.upper);
          const should = inside ? (rate * past * Number(each.liquidity)) / Math.sqrt(Number(a.liquidity) * Number(b.liquidity)) : 0;
          const got = Number(second.earned[i]! - first.earned[i]!);
          return [inside ? (got > 0 ? (should / got).toFixed(2) : `0 (${should.toExponential(1)})`) : `außerhalb ${got > 0 ? 'bekommt' : 'nichts'}`];
        });
        console.log(`   ${entry.pool.pair.padEnd(14)} Rate ${(rate / 1e18).toExponential(2)}/s, Karte ${((rate * 86_400) / 1e18).toFixed(1)} Token/Tag; Karte/Position: ${shares.join(', ')}`);
      }
    } catch (error) {
      console.log(`${key}: ${(error as Error).message.slice(0, 200)}`);
    }
  }),
);
process.exit(0);
