// Uniswap V3's pools keep the mean liquidity themselves (observe: seconds per liquidity). How far back does it go in the
// finder's pools, and is the card nearer to the books of the day with it than with the liquidity of the moment? For the
// chains whose nodes keep no old states. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/observe-probe.ts <buch.json> <ergebnis.json of rueckblick.ts> …
import { readFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { isV3Style } from '../../src/dex-adapter.ts';
import { MULTICALL3 } from '../../src/multicall.ts';
import { providerOf } from './app-liste.ts';

const [file, ...results] = process.argv.slice(2);
const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: any[] };
const booked = new Map<string, any>(results.flatMap((name) => JSON.parse(readFileSync(name, 'utf8'))).map((row: any) => [row.address.toLowerCase(), row]));
const V3 = new Interface(['function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)', 'function liquidity() view returns (uint128)']);
const MULTI = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']);
const HOURS = [24, 12, 6, 3, 1];
const reach = new Map<string, number[]>();
const pairs: { moment: number; mean: number; name: string }[] = [];
const chains = [...new Set(entries.map((entry) => entry.pool.chainId as string | undefined))].filter((id): id is string => !!id && ['1', '56', '42161', '137', '999', '4663'].includes(id));
await Promise.all(
  chains.map(async (chainId) => {
    const pools = entries.filter((entry) => entry.pool.chainId === chainId && entry.pool.bot && entry.pool.bot !== 'uniswap-v4' && isV3Style(entry.pool.bot) && /^0x[0-9a-f]{40}$/i.test(entry.address));
    const calls = pools.flatMap((entry) => [...HOURS.map((hours) => ({ to: entry.address, data: V3.encodeFunctionData('observe', [[hours * 3_600, 0]]) })), { to: entry.address, data: V3.encodeFunctionData('liquidity') }]);
    const answers: (string | undefined)[] = [];
    for (let i = 0; i < calls.length; i += 120) {
      const data = MULTI.encodeFunctionData('aggregate3', [calls.slice(i, i + 120).map((call) => [call.to, true, call.data])]);
      for (let round = 0; ; round++) {
        try {
          const [rows] = MULTI.decodeFunctionResult('aggregate3', await providerOf(chainId).call({ to: MULTICALL3, data }));
          answers.push(...(rows as [boolean, string][]).map(([ok, answer]) => (ok && answer !== '0x' ? answer : undefined)));
          break;
        } catch (error) {
          if (round >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 2_000 * (round + 1)));
        }
      }
    }
    pools.forEach((entry, i) => {
      const group = `${entry.pool.dex} ${entry.pool.chain}`;
      const own = answers.slice(i * (HOURS.length + 1), (i + 1) * (HOURS.length + 1));
      const at = HOURS.findIndex((_, k) => own[k] !== undefined);
      reach.set(group, [...(reach.get(group) ?? []), at < 0 ? 0 : HOURS[at]!]);
      const row = booked.get(entry.address.toLowerCase());
      if (!own[0] || !own[HOURS.length]) return;
      const [, seconds] = V3.decodeFunctionResult('observe', own[0]) as unknown as [bigint[], bigint[]];
      const mean = (86_400 * 2 ** 128) / Number(BigInt.asUintN(160, seconds[1]! - seconds[0]!));
      if (!row || !(row.card > 0) || !(row.book > 0)) return;
      const noted = Number(entry.depth?.liquidity ?? entry.book?.liquidity);
      pairs.push({ name: `${group} ${row.name}`, moment: row.card / row.book, mean: ((row.card / row.book) * noted) / mean });
    });
  }),
).catch((error: Error) => console.log(error.message.slice(0, 200)));
for (const [group, hours] of [...reach].sort()) console.log(`${group.padEnd(34)} ${hours.length} Pools; ein Tag zurück: ${hours.filter((h) => h === 24).length}, 1 bis 12 h: ${hours.filter((h) => h > 0 && h < 24).length}, gar nicht: ${hours.filter((h) => h === 0).length}`);
const far = (values: number[]) => values.map((value) => Math.exp(Math.abs(Math.log(value)))).sort((a, b) => a - b);
for (const kind of ['moment', 'mean'] as const) {
  const values = pairs.map((pair) => pair[kind]);
  console.log(`${kind === 'moment' ? 'Augenblick' : 'Mittel des Tages'}: ${values.length} Pools, Abstand zum Buch Mitte ×${far(values)[Math.floor(values.length / 2)]?.toFixed(2)}, jeder zehnte über ×${far(values)[Math.floor(values.length * 0.9)]?.toFixed(2)}, nahe ${values.filter((v) => v > 0.75 && v < 1.33).length}`);
}
for (const pair of pairs.filter((each) => far([each.moment])[0]! > 1.33 || far([each.mean])[0]! > 1.33)) console.log(`   ${pair.name.padEnd(48)} Augenblick ${pair.moment.toFixed(2)}, Mittel ${pair.mean.toFixed(2)}`);
process.exit(0);
