// The reward line of the Algebra farms (Thena, Blackhole, Supernova, KittenSwap): what a farm really credited to a unit
// of farmed liquidity between two blocks (its own counter, totalRewardGrowth), against the card's rate over the farmed
// liquidity. A few minutes back on every chain, a day where the node knows it (Avalanche). Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/farm-probe.ts <buch.json>
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { pastNodes } from '../../src/app/wallet-home.ts';
import { MULTICALL3 } from '../../src/multicall.ts';
import { post, providerOf, settings } from './app-liste.ts';

const { entries } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { entries: any[] };
const VIRTUAL = new Interface([
  'function totalRewardGrowth() view returns (uint256, uint256)',
  'function rewardRates() view returns (uint128, uint128)',
  'function currentLiquidity() view returns (uint128)',
]);
const POOL = new Interface(['function plugin() view returns (address)', 'function incentive() view returns (address)']);
const CLOCK = '0x0f28c97d';
const past = pastNodes(settings, post);
const pools = entries.filter((entry) => ['thena-integral', 'blackhole-clmm', 'supernova-cl', 'kittenswap'].includes(entry.pool.bot) && entry.gauge.rewardsUsdYear > 0);
const lines = await Promise.all(
  pools.map(async (entry) => {
    const name = `${entry.pool.dex.padEnd(16)}${entry.pool.pair.padEnd(13)}`;
    try {
      const chainId = entry.pool.chainId as string;
      const usual = providerOf(chainId);
      const [plugin] = POOL.decodeFunctionResult('plugin', await usual.call({ to: entry.address, data: POOL.encodeFunctionData('plugin') }));
      const [farm] = POOL.decodeFunctionResult('incentive', await usual.call({ to: plugin, data: POOL.encodeFunctionData('incentive') }));
      const head = await usual.getBlockNumber();
      const read = async (provider: { call(tx: object): Promise<string> }, block: number) => {
        const [clock, growth, rates, liquidity] = await Promise.all([{ to: MULTICALL3, data: CLOCK }, ...(['totalRewardGrowth', 'rewardRates', 'currentLiquidity'] as const).map((method) => ({ to: farm, data: VIRTUAL.encodeFunctionData(method) }))].map((call) => provider.call({ ...call, blockTag: block })));
        return {
          at: Number(clock),
          growth: VIRTUAL.decodeFunctionResult('totalRewardGrowth', growth!).map((x: bigint) => Number(x) / 2 ** 128) as number[],
          rates: VIRTUAL.decodeFunctionResult('rewardRates', rates!).map(Number) as number[],
          liquidity: Number(VIRTUAL.decodeFunctionResult('currentLiquidity', liquidity!)[0]),
        };
      };
      const compare = (then: Awaited<ReturnType<typeof read>>, now: typeof then) => {
        const span = now.at - then.at;
        const paid = (now.growth[0]! - then.growth[0]! + now.growth[1]! - then.growth[1]!) / span;
        const card = (now.rates[0]! + now.rates[1]!) / now.liquidity;
        return `${(card / paid).toFixed(2)} über ${span < 7_200 ? `${span} s` : `${(span / 3_600).toFixed(1)} h`}`;
      };
      const [now, before] = await Promise.all([read(usual, head - 2), read(usual, head - 100)]);
      const texts = [compare(before, now)];
      const old = past(chainId);
      if (old) texts.push(compare(await read(old as never, head - Math.round((86_400 / (now.at - before.at)) * 98)), now));
      return `${name} Karte/ausgezahlt ${texts.join(', ')}`;
    } catch (error) {
      return `${name} ${(error as Error).message.slice(0, 110)}`;
    }
  }),
);
console.log(lines.join('\n'));
process.exit(0);
