// Farms of Blackhole (Avalanche, whose node knows old states): what tells best what a unit of farmed liquidity gets in
// the next 24 hours, the farmed liquidity of the moment or that of the day before? Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/farm-vorhersage.ts <liste.json> [days back, 3]
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { pastNodes } from '../../src/app/wallet-home.ts';
import { MULTICALL3 } from '../../src/multicall.ts';
import { post, providerOf, settings } from './app-liste.ts';

const list = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
const days = Number(process.argv[3] ?? 3);
const all = ((Array.isArray(list) ? list : list.pools) as any[]).filter((pool) => pool.bot === 'blackhole-clmm' && (pool.pool ?? pool.address) && pool.apyReward > 0);
const VIRTUAL = new Interface(['function totalRewardGrowth() view returns (uint256, uint256)', 'function rewardRates() view returns (uint128, uint128)', 'function currentLiquidity() view returns (uint128)']);
const POOL = new Interface(['function plugin() view returns (address)', 'function incentive() view returns (address)']);
const MULTI = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])', 'function getCurrentBlockTimestamp() view returns (uint256)']);
const usual = providerOf('43114');
const old = pastNodes(settings, post)('43114')!;
const many = async (calls: { to: string; data: string }[], blockTag: number | 'latest' = 'latest') => {
  const answer = await (blockTag === 'latest' ? usual : old).call({ to: MULTICALL3, data: MULTI.encodeFunctionData('aggregate3', [calls.map((call) => [call.to, true, call.data])]), blockTag });
  return (MULTI.decodeFunctionResult('aggregate3', answer)[0] as [boolean, string][]).map(([ok, data]) => (ok && data !== '0x' ? data : undefined));
};
const plugins = await many(all.map((pool) => ({ to: pool.pool ?? pool.address, data: POOL.encodeFunctionData('plugin') })));
const farms = await many(plugins.map((data) => ({ to: `0x${data!.slice(26)}`, data: POOL.encodeFunctionData('incentive') })));
const list2 = all.map((pool, i) => ({ pool, farm: farms[i] ? `0x${farms[i]!.slice(26)}` : undefined })).filter((each) => each.farm && !/^0x0+$/.test(each.farm));
const head = await usual.getBlockNumber();
const clock = async (block: number) => Number(await old.call({ to: MULTICALL3, data: MULTI.encodeFunctionData('getCurrentBlockTimestamp'), blockTag: block }));
const pace = ((await clock(head - 5)) - (await clock(head - 60_005))) / 60_000;
const states = await Promise.all(
  Array.from({ length: days + 1 }, async (_, back) => {
    const block = head - 5 - Math.round((back * 86_400) / pace);
    const [at, answers] = await Promise.all([clock(block), many(list2.flatMap(({ farm }) => (['totalRewardGrowth', 'rewardRates', 'currentLiquidity'] as const).map((name) => ({ to: farm!, data: VIRTUAL.encodeFunctionData(name) }))), block)]);
    const of = (i: number, k: number, name: 'totalRewardGrowth' | 'rewardRates' | 'currentLiquidity') => (answers[3 * i + k] ? VIRTUAL.decodeFunctionResult(name, answers[3 * i + k]!).map(Number).reduce((a: number, b: number) => a + b, 0) : NaN);
    return { at, pools: list2.map((_, i) => ({ growth: of(i, 0, 'totalRewardGrowth') / 2 ** 128, rate: of(i, 1, 'rewardRates'), liquidity: of(i, 2, 'currentLiquidity') })) };
  }),
);
const off = { moment: [] as number[], yesterday: [] as number[] };
for (const [i, { pool }] of list2.entries()) {
  const texts: string[] = [];
  for (let back = days - 1; back >= 1; back--) {
    const [before, then, after] = [states[back + 1]!, states[back]!, states[back - 1]!];
    const [a, b, c] = [before.pools[i]!, then.pools[i]!, after.pools[i]!];
    const paid = (c.growth - b.growth) / (after.at - then.at);
    const mean = (b.growth - a.growth) / (then.at - before.at);
    // a changed rate says nothing about the liquidity
    if (!(paid > 0) || !(mean > 0) || Math.abs(b.rate / a.rate - 1) > 0.01 || Math.abs(c.rate / b.rate - 1) > 0.01) continue;
    const moment = b.rate / b.liquidity;
    off.moment.push(moment / paid);
    off.yesterday.push(mean / paid);
    texts.push(`Augenblick ${(moment / paid).toFixed(2)} Vortag ${(mean / paid).toFixed(2)}`);
  }
  if (texts.length) console.log(`${pool.pair.padEnd(14)} ${Math.round(pool.tvlUsd)} $: ${texts.join(' | ')}`);
}
const far = (values: number[]) => values.map((value) => Math.exp(Math.abs(Math.log(value)))).sort((a, b) => a - b);
for (const [name, values] of Object.entries(off)) console.log(`${name}: ${values.length} Fälle, Abstand Mitte ×${far(values)[Math.floor(values.length / 2)]?.toFixed(2)}, jeder zehnte über ×${far(values)[Math.floor(values.length * 0.9)]?.toFixed(2)}, nahe ${values.filter((v) => v > 0.75 && v < 1.33).length}`);
process.exit(0);
