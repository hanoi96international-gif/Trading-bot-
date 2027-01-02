// Whom does the limit of src/swap-guard.ts stop? Half of <usd> in living pools (money and trades of the day), both ways: in
// the pool itself, and where that is too dear, over KyberSwap. Sends nothing.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/tausch/grenze-pruefen.ts <pools.json of pool-daten> [usd] [chain ids] [pools a chain]
import { readFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { providerOf, usdOf } from '../../scripts/finder-list.ts';
import { coinsOn, marketPrices } from '../../scripts/pool-scan/lesen.ts';
import { KyberClient } from '../../src/app/aggregator.ts';
import { sqrtPriceX96ToNumber } from '../../src/math.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { isSteadyPair, swapCost, swapDoubt, swapLimit } from '../../src/swap-guard.ts';
import { quoteWithCode } from '../../src/swap-quoter.ts';

const [file, usd = '750', only = '8453,42161,56', most = '120'] = process.argv.slice(2);
type Pool = [dex: string, address: string, i: number, j: number, fee: number, tvl: number, vol: number, more: Record<string, number>];
const { chains } = JSON.parse(readFileSync(file!, 'utf8')) as { chains: Record<string, { t: [string, string][]; p: Pool[] }> };
const from = '0x000000000000000000000000000000000000dEaD';
const ask = async (url: string) => {
  const answer = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!answer.ok) throw new Error(url);
  return answer.json();
};
const kyber = new KyberClient((async (request: { method: string; url: string }) => {
  for (let i = 0; ; i++) {
    const answer = await fetch(request.url, { method: request.method, signal: AbortSignal.timeout(12_000) });
    const body = await answer.text();
    if (answer.status !== 429 || i > 2) return { status: answer.status, body };
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}) as never);
const sum = { steady: { pools: 0, ways: 0, own: 0, kyber: 0, stopped: 0 }, other: { pools: 0, ways: 0, own: 0, kyber: 0, stopped: 0 } };
const stopped: string[] = [];
let failed = 0;
const started = Date.now();
await Promise.all(
  only.split(',').map(async (id) => {
    const { t, p } = chains[id]!;
    const provider = providerOf(id);
    const coins = await coinsOn(id, provider, usdOf, await marketPrices(id, everyToken(id), ask));
    const token = (n: number) => ({ address: t[n]![0], symbol: t[n]![1] });
    const living = p.filter(([, address, i, j, , tvl, vol]) => address.length === 42 && tvl > 20_000 && vol > 500 && coins.get(t[i]![0].toLowerCase())?.usd && coins.get(t[j]![0].toLowerCase())?.usd);
    const isSteady = ([, , i, j]: Pool) => isSteadyPair(id, token(i), token(j));
    const pools = [...living.filter(isSteady), ...living.filter((pool) => !isSteady(pool)).sort((a, b) => b[6] / b[5] - a[6] / a[5])].slice(0, Number(most));
    let next = 0;
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (next < pools.length && Date.now() - started < 70_000) {
          const pool = pools[next++]!;
          const [dex, address, i, j, fee, tvl] = pool;
          const steady = isSteady(pool);
          const count = sum[steady ? 'steady' : 'other'];
          try {
            const sides = [t[i]!, t[j]!].sort((x, y) => (x[0].toLowerCase() < y[0].toLowerCase() ? -1 : 1));
            const known = sides.map(([at]) => coins.get(at.toLowerCase())!);
            let root = 0;
            let pips = fee;
            for (const data of ['0x3850c7bd', '0xe76c01e4']) {
              const answer = await provider.call({ to: address, data }).catch(() => '0x');
              if (answer.length >= 66) { root = sqrtPriceX96ToNumber(BigInt(answer.slice(0, 66))); break; }
            }
            if (!root) throw new Error('no price');
            pips = Number(await new Contract(address, ['function fee() view returns (uint24)'], provider).fee!().catch(() => fee));
            const limit = swapLimit(steady, pips);
            count.pools++;
            for (const zeroForOne of [true, false]) {
              const [give, take] = zeroForOne ? [0, 1] : [1, 0];
              const amount = BigInt(Math.round((Number(usd) / 2 / known[give]!.usd!) * 1e6)) * 10n ** BigInt(known[give]!.decimals) / 1_000_000n;
              const worth = Number(amount) * (zeroForOne ? root ** 2 : 1 / root ** 2);
              count.ways++;
              const own = swapCost(worth, Number((await quoteWithCode(provider as never, address, zeroForOne, amount, from).catch(() => ({ amountOut: 0n }))).amountOut));
              if (!swapDoubt(own, limit)) { count.own++; continue; }
              const route = await kyber.route(id, sides[give]![0], sides[take]![0], amount).catch(() => undefined);
              const other = route ? swapCost(worth, Number(route.amountOut)) : Infinity;
              const doubt = swapDoubt(Math.min(own, other), limit);
              if (!doubt) { count.kyber++; continue; }
              count.stopped++;
              stopped.push(`${steady ? 'steady' : 'other '} ${id} ${dex} ${sides[give]![1]} -> ${sides[take]![1]} fee ${pips / 1e4} % TVL ${Math.round(tvl)}: pool ${(own * 100).toFixed(2)} %, Kyber ${Number.isFinite(other) ? `${(other * 100).toFixed(2)} %` : 'none'}, limit ${(limit.most * 100).toFixed(2)} % ${address}`);
            }
          } catch {
            failed++;
          }
        }
      }),
    );
    if (next < pools.length) console.log(`${id}: ${pools.length - next} of ${pools.length} pools not asked (time)`);
  }),
);
console.log(`${failed} pools without an answer`, JSON.stringify(sum, undefined, 1));
console.log(stopped.sort().join('\n'));
process.exit(0);
