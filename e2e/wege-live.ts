// Which way the app's swap takes on the real chains: nothing is sent, no key is needed (a probe of the trader). For every
// chain the most traded tokens, bought for about 100 dollars of the gas coin: what each way brings (the direct pools, two
// of them, KyberSwap, Velora) and which one wins. WEGE_CHAINS=4663,57073 picks, WEGE_TOKENS=6 per chain,
// WEGE_SKIP=6 leaves the first ones out.
// npm run check:wege (needs aggregator-api.kyberswap.com, api.paraswap.io and the chains' public nodes)
import { Wallet, formatUnits } from 'ethers';
import { KyberClient } from '../src/app/aggregator.ts';
import type { ApiRequest, AppPlatform } from '../src/app/device.ts';
import type { Engine } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { Trader } from '../src/app/trader.ts';
import { VeloraClient } from '../src/app/velora.ts';
import { WalletHome, formatAmount } from '../src/app/wallet-home.ts';
import { SendLock } from '../src/chain.ts';
import { chainInfo, chainLabel } from '../src/chains.ts';
import { MarketPrices, marketPrices, mergedPools } from '../src/market-price.ts';
import { PoolListing } from '../src/app/pool-listing.ts';
import { listedTokens } from '../src/token-list.ts';

const DOLLARS = 100;
/** A hundred dollars of the gas coin, roughly. */
const AMOUNT: Record<string, string> = { HYPE: '1.6', USDC: '100', ETH: '0.063', BNB: '0.11', POL: '900', AVAX: '6', MNT: '100', OKB: '1' };
const chains = (process.env.WEGE_CHAINS ?? '4663,57073,999,5042').split(',');
const perChain = Number(process.env.WEGE_TOKENS ?? 6);
const skip = Number(process.env.WEGE_SKIP ?? 0);
const requester = async (request: ApiRequest) => {
  const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: await response.text() };
};
const market = marketPrices((url) => requester({ method: 'GET', url }));
const key = Wallet.createRandom();
const lock = new SendLock();
const engine = { address: key.address, sendLock: () => lock } as unknown as Engine;
const wallet = new WalletHome({
  engine: () => engine,
  settings: defaultSettings(),
  contracts: DEFAULT_CONTRACTS,
  market: (chainId) => market.on(chainId),
  post: async (url, body) => {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(30_000) });
    return { status: response.status, body: await response.text() };
  },
});
const pools = new MarketPrices((url) => requester({ method: 'GET', url }));
const listing = new PoolListing({ storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: requester } as unknown as AppPlatform);
const trader = new Trader(wallet, DEFAULT_CONTRACTS, [new KyberClient(requester), new VeloraClient(requester)], {
  marketPools: async (chainId, token) => mergedPools(...(await Promise.all([pools.poolsOf(chainId, token), listing.poolsOf(chainId, token)]))),
});
let failed = 0;
await Promise.all(chains.map(async (chainId) => {
  const amount = AMOUNT[chainInfo(chainId)?.gasSymbol ?? 'ETH'] ?? '0.05';
  const tokens = listedTokens(chainId).filter((token) => token.address.toLowerCase() !== '0x3600000000000000000000000000000000000000').slice(skip, skip + perChain);
  for (const token of tokens) {
    const label = `${chainLabel(chainId)}: ${amount} ${chainInfo(chainId)?.gasSymbol} → ${token.symbol}`;
    try {
      const plan = await trader.prepareSwap({ chainId, tokenIn: undefined, tokenOut: token.address, amount, probe: true });
      const brings = (value: bigint | undefined) => (value === undefined ? undefined : formatAmount(value, plan.tokenOut.decimals));
      console.log(`${label} (etwa ${DOLLARS} $): ${plan.quotes.map((way) => `${way.best ? '★ ' : ''}${way.label} ${brings(way.amountOut) ?? `– (${way.error})`}${way.gasUsd !== undefined ? ` (Gas ${way.gasUsd.toFixed(4)} $)` : ''}`).join(' | ')}`);
      const value = plan.usdOut === undefined ? undefined : Number(formatUnits(plan.quoteOut, plan.tokenOut.decimals)) * plan.usdOut;
      const paid = plan.usdIn === undefined ? undefined : Number(amount) * plan.usdIn;
      if (value === undefined || paid === undefined || value < paid * 0.97 || plan.warnings.length) {
        console.log(`   ⚠ Wert ${value === undefined ? 'ohne Kurs' : `${value.toFixed(2)} $`}; die App warnt: ${plan.warnings.join(' ') || 'nicht'}`);
      }
    } catch (error) {
      if (/gleich viel wert/.test((error as Error).message)) continue;
      failed++;
      console.log(`${label}: ${(error as Error).message}`);
    }
  }
}));
console.log(failed ? `${failed} ohne Weg` : 'Jeder Token hat einen Weg.');
process.exit(0);
