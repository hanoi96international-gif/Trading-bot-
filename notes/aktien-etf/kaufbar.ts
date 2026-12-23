// Which tokens of the ETF tab (funds, baskets, metals, commodities, stocks) the app's swap can buy, chain by chain, with
// its own code: the best way for an amount of a stablecoin and what of its value arrives at the app's price of the token.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/aktien-etf/kaufbar.ts <chain id> [dollars] [least liquidity]
import { formatUnits } from 'ethers';
import { KyberClient } from '../../src/app/aggregator.ts';
import { Trader } from '../../src/app/trader.ts';
import { VeloraClient } from '../../src/app/velora.ts';
import { MarketPrices } from '../../src/market-price.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { stockTokens } from '../../src/stock-tokens.ts';
import { contracts, platform, wallet } from '../apr-pruefung/app-liste.ts';

const chainId = process.argv[2]!;
const dollars = Number(process.argv[3] ?? 100);
const least = Number(process.argv[4] ?? 3_000);
const request = platform.request!.bind(platform);
// (an address without a key: only quotes)
wallet.requireEngine = (() => ({ address: '0x000000000000000000000000000000000000dEaD' })) as never;
const market = new MarketPrices((url) => request({ method: 'GET', url } as never, 15_000));
(wallet as any).hooks.market = (id: string) => market.on(id);
const trader = new Trader(wallet, contracts, [new KyberClient(request), new VeloraClient(request)], { marketPools: (id, token) => market.poolsOf(id, token) }) as any;
const oracle = (await wallet.oracle(chainId))!;
const stables = oracle.stableAddresses();
// (only these symbols: NUR=gAIX,NBIS)
const only = process.env.NUR?.split(',');
const wanted = [...RWA_TOKENS, ...stockTokens()].flatMap((token) =>
  token.chains.filter((chain) => chain.chainId === chainId && chain.liquidityUsd >= least && (!only || only.includes(token.symbol))).map((chain) => ({ token, chain })),
);
wanted.sort((a, b) => b.chain.liquidityUsd - a.chain.liquidityUsd);
let good = 0;
const bad: string[] = [];
const one = async ({ token, chain }: (typeof wanted)[number]) => {
  const name = `${token.symbol.slice(0, 12).padEnd(13)}${token.kind.padEnd(10)}${String(Math.round(chain.liquidityUsd / 1000)).padStart(7)}k`;
  let best: { loss?: number; way: string; from: string } | undefined;
  let reason = '';
  for (const stable of stables.slice(0, Number(process.env.STABLES ?? 2))) {
    try {
      const plan = await trader.prepareSwap({ chainId, tokenIn: stable, tokenOut: chain.address, amount: String(dollars), slippagePercent: 1, probe: true });
      const price = await oracle.usd(chain.address);
      const value = price === undefined ? undefined : Number(formatUnits(plan.quoteOut, plan.tokenOut.decimals)) * price;
      const loss = value === undefined ? undefined : (1 - value / dollars) * 100;
      if (!best || (loss ?? 100) < (best.loss ?? 100)) best = { loss, way: `${plan.wayLabel}${plan.hook ? ` (Tausch kostet ${plan.hook.totalPips / 10_000} %)` : ''}`, from: plan.symbolIn };
    } catch (error) {
      reason ||= (error as Error).message.slice(0, 90);
    }
  }
  const ok = best?.loss !== undefined && best.loss <= 3 && best.loss > -3;
  if (ok) good++;
  const text = `${ok ? 'gut   ' : best ? 'PRÜFEN' : 'KEINER'} ${name} ${best ? `${best.loss === undefined ? 'kein Kurs' : `${best.loss.toFixed(2)} %`} von ${best.from} über ${best.way}` : reason}`;
  if (!ok) bad.push(text);
  else if (process.env.ALLE) console.log(text);
};
const queue = [...wanted];
await Promise.all(Array.from({ length: Number(process.env.ZUGLEICH ?? 2) }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await one(next); }));
for (const line of bad) console.log(line);
console.log(`Chain ${chainId}: ${good} von ${wanted.length} Token für ${dollars} $ mit höchstens 3 % Verlust kaufbar`);
process.exit(0);
