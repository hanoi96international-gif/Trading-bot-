// The first offer of a swap after the start of the app, at the real chains: as somebody types an amount at once, and as
// the form does it since 2.4.0 (it reads ahead once both tokens are chosen, two seconds before the amount stands there).
// Counted like the phone: four requests at once for each host, 40 ms each on top. Nothing is sent, no key is needed.
// TRACE=1 tells every request: when it was asked for, how long it waited and took, and what it was.
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/erstes-angebot.ts <pools.json> [chainId …]
import { readFileSync } from 'node:fs';
import { Wallet } from 'ethers';
import { KyberClient } from '../../src/app/aggregator.ts';
import type { ApiRequest, AppPlatform } from '../../src/app/device.ts';
import type { Engine } from '../../src/app/engine.ts';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../../src/app/settings.ts';
import { Trader } from '../../src/app/trader.ts';
import { V4Keys } from '../../src/app/v4-keys.ts';
import { VeloraClient } from '../../src/app/velora.ts';
import { WalletHome } from '../../src/app/wallet-home.ts';
import { SendLock } from '../../src/chain.ts';
import { chainInfo, chainLabel } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';
import { MarketPrices, marketPrices, mergedPools } from '../../src/market-price.ts';
import { knownStables } from '../../src/prices.ts';
import { UniswapV4 } from '../../src/uniswap-v4.ts';

const [file, ...chains] = process.argv.slice(2);
const AMOUNT: Record<string, string> = { HYPE: '0.4', ETH: '0.016', BNB: '0.04', POL: '225', AVAX: '4.5', MNT: '140', OKB: '0.28' };
const TYPING_MS = Number(process.env.TYPING ?? 2_000);
const RICH = '0x3635c9adc5dea00000';
const directory = readFileSync(file!, 'utf8');

/** An app that was only just opened. */
async function app(chainId: string) {
  const me = Wallet.createRandom().address;
  let asked = 0;
  const lanes = new Map<string, { busy: number; waiting: (() => void)[] }>();
  const turn = async <T>(url: string, work: () => Promise<T>, what = ''): Promise<T> => {
    const from = Date.now();
    const { host } = new URL(url);
    const lane = lanes.get(host) ?? { busy: 0, waiting: [] };
    lanes.set(host, lane);
    asked++;
    if (lane.busy >= 4) await new Promise<void>((go) => lane.waiting.push(go));
    else lane.busy++;
    const waited = Date.now() - from;
    try {
      await new Promise((go) => setTimeout(go, 40));
      return await work();
    } finally {
      if (process.env.TRACE) console.log(`    ${String(from % 100_000).padStart(5)} +${waited} ${Date.now() - from - waited} ms ${host} ${what}`);
      const next = lane.waiting.shift();
      if (next) next();
      else lane.busy--;
    }
  };
  const requester = (request: ApiRequest) =>
    turn(request.url, async () => {
      const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(20_000) });
      return { status: response.status, body: await response.text() };
    });
  const post = (url: string, body: string) =>
    turn(url, async () => {
      const list = [JSON.parse(body)].flat() as { id: number; method: string; params: any[] }[];
      for (const call of list) if (call.method === 'eth_call') call.params = [call.params[0], call.params[1] ?? 'latest', { ...call.params[2], [me]: { ...call.params[2]?.[me], balance: RICH } }];
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body.startsWith('[') ? list : list[0]), signal: AbortSignal.timeout(20_000) });
      const text = await response.text();
      const mine = new Set(list.filter(({ method, params }) => method === 'eth_getBalance' && String(params[0]).toLowerCase() === me.toLowerCase()).map(({ id }) => id));
      if (!mine.size || response.status !== 200) return { status: response.status, body: text };
      const answers = JSON.parse(text);
      for (const answer of [answers].flat()) if (mine.has(answer.id)) answer.result = RICH;
      return { status: response.status, body: JSON.stringify(answers) };
    }, [JSON.parse(body)].flat().map((call: any) => (call.method === 'eth_call' ? `${String(call.params[0].to).slice(0, 8)}:${String(call.params[0].data).slice(0, 10)}(${String(call.params[0].data).length})` : call.method)).join(' '));
  const lock = new SendLock();
  const engine = { address: me, sendLock: () => lock } as unknown as Engine;
  const market = marketPrices((url) => requester({ method: 'GET', url }));
  const wallet = new WalletHome({ engine: () => engine, settings: defaultSettings(), contracts: DEFAULT_CONTRACTS, market: (id) => market.on(id), post });
  const pools = new MarketPrices((url) => requester({ method: 'GET', url }));
  const listing = new PoolListing({ storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: async () => ({ status: 200, body: directory }) } as unknown as AppPlatform);
  await listing.refresh();
  const contracts = dexContracts('uniswap-v4', chainId);
  const v4 = contracts && new UniswapV4(contracts as never, wallet.provider(chainId) as never);
  const v4Keys = new V4Keys(requester, (at) => (at === chainId ? v4 : undefined));
  const trader = new Trader(wallet, DEFAULT_CONTRACTS, [new KyberClient(requester), new VeloraClient(requester)], {
    v4KeyLookup: (at, poolId, tokens, createdAt) => v4Keys.of(at, poolId, tokens, createdAt),
    marketPools: async (at, token) => mergedPools(...(await Promise.all([pools.poolsOf(at, token), listing.poolsOf(at, token)]))),
    marketSilent: (at, token) => pools.silentAbout(at, token),
  });
  return { trader, asked: () => asked };
}

for (const chainId of chains.length ? chains : ['8453', '1', '42161', '4663', '999']) {
  const amount = AMOUNT[chainInfo(chainId)?.gasSymbol ?? 'ETH'] ?? '0.016';
  const target = knownStables(chainId)[0]!;
  const offer = async (trader: Trader) => {
    const from = Date.now();
    const plan = await trader.prepareSwap({ chainId, tokenIn: undefined, tokenOut: target, amount, byHand: true });
    return { ms: Date.now() - from, out: plan.quoteOut, ways: plan.quotes.length };
  };
  const line: string[] = [];
  for (const ahead of [false, true, false, true]) {
    try {
      const { trader, asked } = await app(chainId);
      let read = '';
      if (ahead) {
        const from = Date.now();
        void trader.readAhead(chainId, undefined, target).then(() => (read = `, voraus ${Date.now() - from} ms`));
        await new Promise((go) => setTimeout(go, TYPING_MS));
      }
      const before = asked();
      if (process.env.TRACE) console.log('  -- Angebot', ahead);
      const first = await offer(trader);
      if (process.env.TRACE) console.log('  -- danach');
      const then = await offer(trader);
      line.push(`${ahead ? 'vorausgelesen' : 'ohne'}: ${first.ms} ms (danach ${then.ms}), ${asked() - before} Anfragen, ${first.ways} Wege, ${first.out}${read}`);
    } catch (error) {
      line.push(`${ahead ? 'vorausgelesen' : 'ohne'}: ${(error as Error).message.slice(0, Number(process.env.LANG_ERR ?? 90))}`);
    }
  }
  console.log(`${chainLabel(chainId)}\n  ${line.join('\n  ')}`);
}
process.exit(0);
