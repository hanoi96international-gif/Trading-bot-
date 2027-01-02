// What the swap of a rebalance costs in the real stablecoin pools: half of <usd> swapped in the pool itself, both ways,
// against its price right before (as Rebalancer.recordSwapCost reckons), and how far that moves the price. Sends nothing.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/tausch/stable-kosten.ts <pools.json of the branch pool-daten> [usd] [chain ids]
import { readFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { providerOf } from '../../scripts/finder-list.ts';
import { currencyAt } from '../../src/currencies.ts';
import { isDollarAt } from '../../src/fund-tokens.ts';
import { sqrtPriceX96ToNumber } from '../../src/math.ts';
import { quoteWithCode } from '../../src/swap-quoter.ts';

const [file, usd = '744', only] = process.argv.slice(2);
type Pool = [dex: string, address: string, i: number, j: number, fee: number, tvl: number, vol: number, more: Record<string, number>];
const { chains } = JSON.parse(readFileSync(file!, 'utf8')) as { chains: Record<string, { t: [string, string][]; p: Pool[] }> };
const from = '0x000000000000000000000000000000000000dEaD';
const rows: { cost: number; text: string }[] = [];
let [asked, failed] = [0, 0];
const started = Date.now();
await Promise.all(
  Object.entries(chains).filter(([id]) => id !== 'solana' && (!only || only.split(',').includes(id))).map(async ([id, { t, p }]) => {
    const provider = providerOf(id);
    const stable = (n: number) => isDollarAt(id, t[n]![0], t[n]![1]) || currencyAt(id, t[n]![0]) !== undefined;
    const pools = p.filter(([, address, i, j]) => address.length === 42 && stable(i) && stable(j));
    const decimals = new Map<string, Promise<number>>();
    const digits = (token: string) => {
      if (!decimals.has(token)) decimals.set(token, new Contract(token, ['function decimals() view returns (uint8)'], provider).decimals!().then(Number));
      return decimals.get(token)!;
    };
    let next = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (next < pools.length && Date.now() - started < 60_000) {
          const [dex, address, i, j, fee, tvl, vol, more] = pools[next++]!;
          asked++;
          try {
            const [a, b] = [t[i]![0], t[j]![0]].sort((x, y) => (x.toLowerCase() < y.toLowerCase() ? -1 : 1));
            const [d0, d1] = await Promise.all([digits(a!), digits(b!)]);
            let root = 0;
            for (const data of ['0x3850c7bd', '0xe76c01e4']) {
              const answer = await provider.call({ to: address, data }).catch(() => '0x');
              if (answer.length >= 66) { root = sqrtPriceX96ToNumber(BigInt(answer.slice(0, 66))); break; }
            }
            if (!root) throw new Error('no price');
            const cost = async (zeroForOne: boolean) => {
              const amount = BigInt(Math.round((Number(usd) / 2) * 1e6)) * 10n ** BigInt(zeroForOne ? d0 : d1) / 1_000_000n;
              const quote = await quoteWithCode(provider as never, address, zeroForOne, amount, from);
              const rate = zeroForOne ? root ** 2 : 1 / root ** 2;
              return [1 - Number(quote.amountOut) / (Number(amount) * rate), Math.abs((sqrtPriceX96ToNumber(quote.sqrtPriceX96After) / root) ** 2 - 1)] as const;
            };
            const [there, back] = await Promise.all([cost(true), cost(false)]);
            const mean = (there[0] + back[0]) / 2;
            const pc = (n: number) => `${(n * 100).toFixed(3)} %`.padStart(10);
            rows.push({ cost: mean, text: `${pc(there[0])}${pc(back[0])}  price moves ${pc(there[1])}${pc(back[1])}  fee ${pc(fee / 1e6)}  27x ${(mean * 27 * Number(usd) / 2).toFixed(2).padStart(8)} $  ${id} ${dex} ${t[i]![1]}/${t[j]![1]} TVL ${Math.round(tvl)} vol ${Math.round(vol)} ${JSON.stringify(more)} ${address}` });
          } catch {
            failed++;
          }
        }
      }),
    );
    if (next < pools.length) console.log(`${id}: ${pools.length - next} of ${pools.length} not asked (time)`);
  }),
);
rows.sort((a, b) => b.cost - a.cost);
console.log(`${asked} pools asked, ${failed} without an answer, ${rows.length} measured: ${rows.filter((r) => r.cost > 0.001).length} cost over 0.1 %, ${rows.filter((r) => r.cost > 0.005).length} over 0.5 %, ${rows.filter((r) => r.cost > 0.01).length} over 1 %`);
console.log(rows.map((r) => r.text).join('\n'));
process.exit(0);
