// Pools of the directory whose price is far from what their two tokens cost elsewhere: abandoned ones, whose price stands
// where the last trade left it. Whoever deposits there sells at that price.
//   S=<scratchpad> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/kurs-gegen-markt.ts <run> [times apart] [chain ids]
import { readFileSync, writeFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { sqrtPriceX96ToNumber } from '../../src/math.ts';
import { dexContracts } from '../../src/dexes.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { pricedAs } from '../../src/pool-numbers.ts';
import { coinsOn, marketPrices } from '../../scripts/pool-scan/lesen.ts';
import { providerOf, usdOf } from '../../scripts/finder-list.ts';

const [run, apart = '1.5', only] = process.argv.slice(2);
const directory = JSON.parse(readFileSync(`${process.env.S}/verzeichnis/${run}/pools.json`, 'utf8')) as { chains: Record<string, { t: [string, string][]; p: [string, string, number, number, number, number, number, any][] }> };
const NATIVE = /^0x0{40}$/;
const ask = async (url: string) => {
  for (let tries = 0; ; tries++) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    if (answer?.ok) return answer.json();
    if (tries > 3) throw new Error(url);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
};
const out: { factor: number; usd: number; text: string }[] = [];
const all: { chainId: string; address: string; factor: number }[] = [];
let [read, mute, unpriced] = [0, 0, 0];
await Promise.all(
  Object.entries(directory.chains).filter(([chainId]) => chainId !== 'solana' && (!only || only.split(',').includes(chainId))).map(async ([chainId, { t, p }]) => {
    const provider = providerOf(chainId);
    const coins = await coinsOn(chainId, provider, usdOf, await marketPrices(chainId, everyToken(chainId), ask));
    const view = dexContracts('uniswap-v4', chainId)?.stateView;
    const v4 = view ? new Contract(view, ['function getSlot0(bytes32) view returns (uint160 root, int24, uint24, uint24)'], provider) : undefined;
    let next = 0;
    await Promise.all(
      Array.from({ length: 60 }, async () => {
        while (next < p.length) {
          const [dex, address, i, j, fee, tvl, vol] = p[next++]!;
          const tokens = [t[i]![0], t[j]![0]].map((token) => token.toLowerCase());
          const [a, b] = tokens.map((token) => coins.get(NATIVE.test(token) ? pricedAs(chainId, token) : token));
          if (!a?.usd || !b?.usd) {
            unpriced++;
            continue;
          }
          const root = await (async () => {
            if (address.length === 66) return sqrtPriceX96ToNumber((await v4!.getSlot0!(address)).root as bigint);
            for (const data of ['0x3850c7bd', '0xe76c01e4']) {
              const answer = await provider.call({ to: address, data }).catch(() => '0x');
              if (answer.length >= 66) return sqrtPriceX96ToNumber(BigInt(answer.slice(0, 66)));
            }
            return 0;
          })().catch(() => 0);
          if (!root) {
            mute++;
            continue;
          }
          read++;
          const factor = (root ** 2 * 10 ** (a.decimals - b.decimals)) / (a.usd / b.usd);
          all.push({ chainId, address, factor });
          if (factor > Number(apart) || factor < 1 / Number(apart)) out.push({ factor, usd: tvl, text: `${factor.toPrecision(3).padStart(9)}-fach ${String(Math.round(tvl)).padStart(10)} $ ${String(Math.round(vol)).padStart(9)} $/T  ${chainId} ${dex} ${t[i]![1]}/${t[j]![1]} ${fee} ${address}` });
        }
      }),
    );
  }),
);
writeFileSync(`${process.env.S}/kurs-gegen-markt.json`, JSON.stringify(all));
console.log(`${read} Pools gelesen, ${mute} ohne Antwort, ${unpriced} mit einem Token ohne Kurs; ${out.length} mehr als das ${apart}-Fache vom Markt entfernt, darin ${Math.round(out.reduce((sum, { usd }) => sum + usd, 0) / 1000)} Tsd. $`);
console.log(out.sort((x, y) => y.usd - x.usd).slice(0, 70).map(({ text }) => text).join('\n'));
process.exit(0);
