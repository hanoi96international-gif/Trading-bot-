// The app's own swap (Trader.prepareSwap, as somebody choosing by hand sees it) at a real chain, for the pools with the
// most trading: those of Uniswap V4 with a hook, those without one, and others. Each is bought with the gas coin and sold
// again by an address that really holds the token. Nothing is sent, no key is needed: the node plays the ways
// (src/rehearsal.ts), and it is told that the wallet has gas. Told of each offer: which ways there are, what the trial said,
// how long it took and how many requests, counted as on the phone (four at once, 40 ms each). Where the node can play
// transactions (eth_simulateV1), a V4 way the app offers is worked out a second time without the app's trial.
//   VERZEICHNIS=<run of the directory program with DETAILS=1> NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/wege-probe.ts <chainId> [hooks] [plain] [others]
// Results and what they mean: notes/tausch/README.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { Interface, Wallet, ZeroAddress, formatUnits, getAddress, id } from 'ethers';
import { KyberClient } from '../../src/app/aggregator.ts';
import type { ApiRequest, AppPlatform } from '../../src/app/device.ts';
import type { Engine } from '../../src/app/engine.ts';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../../src/app/settings.ts';
import { type SwapPlan, Trader } from '../../src/app/trader.ts';
import { V4Keys } from '../../src/app/v4-keys.ts';
import { VeloraClient } from '../../src/app/velora.ts';
import { WalletHome } from '../../src/app/wallet-home.ts';
import { SendLock } from '../../src/chain.ts';
import { chainInfo, chainLabel } from '../../src/chains.ts';
import { PERMIT2, dexContracts } from '../../src/dexes.ts';
import { MarketPrices, marketPrices, mergedPools } from '../../src/market-price.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../../src/multicall.ts';
import { UniswapV4, permit2ApproveData, swapData } from '../../src/uniswap-v4.ts';

const [chainId = '8453', maxHooks = '8', maxPlain = '5', maxOther = '4'] = process.argv.slice(2);
const folder = process.env.VERZEICHNIS!;
const chain = chainInfo(chainId)!;
/** About 25 $ of the gas coin (prices of 31.12.2026). */
const AMOUNT: Record<string, string> = { HYPE: '0.4', USDC: '25', ETH: '0.016', BNB: '0.04', POL: '225', AVAX: '4.5', MNT: '140', OKB: '0.28' };
const amount = AMOUNT[chain.gasSymbol ?? 'ETH'] ?? '0.016';
const RICH = '0x3635c9adc5dea00000';
/** An offer that takes longer is slow: the probe tells what it waited for. */
const SLOW_MS = 4_000;

// ---- the phone's road to the net: four requests at once
let [busy, asked] = [0, 0];
const waiting: (() => void)[] = [];
/** The requests of an offer: whom, when it was asked for and went out, how long it took. */
let took: { what: string; from: number; waited: number; ms: number; status?: number }[] = [];
const turn = async <T extends { status: number }>(what: string, work: () => Promise<T>): Promise<T> => {
  const from = Date.now();
  if (busy >= 4) await new Promise<void>((go) => waiting.push(go));
  busy++;
  asked++;
  const entry: (typeof took)[number] = { what, from, waited: Date.now() - from, ms: 0 };
  took.push(entry);
  try {
    await new Promise((go) => setTimeout(go, 40));
    const answer = await work();
    entry.status = answer.status;
    return answer;
  } finally {
    entry.ms = Date.now() - from - entry.waited;
    busy--;
    waiting.shift()?.();
  }
};
const requester = (request: ApiRequest) =>
  turn(new URL(request.url).host + new URL(request.url).pathname.slice(0, 40), async () => {
    const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(30_000) });
    return { status: response.status, body: await response.text() };
  });
/** The wallet's coins for gas, in everything the node is asked. */
let me = Wallet.createRandom().address;
type Rpc = { id: number; method: string; params: any[] };
const withGas = (call: Rpc): Rpc => {
  if (call.method === 'eth_call') {
    const [tx, block, over = {}] = call.params;
    return { ...call, params: [tx, block ?? 'latest', { ...over, [me]: { ...over[me], balance: RICH } }] };
  }
  if (call.method === 'eth_simulateV1') {
    const [{ blockStateCalls: [first, ...rest], ...more }, block] = call.params;
    return { ...call, params: [{ ...more, blockStateCalls: [{ ...first, stateOverrides: { ...first.stateOverrides, [me]: { balance: RICH } } }, ...rest] }, block] };
  }
  return call;
};
const rpc = async (url: string, body: string) => {
  const calls = JSON.parse(body) as Rpc | Rpc[];
  const list = [calls].flat();
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Array.isArray(calls) ? list.map(withGas) : withGas(calls)), signal: AbortSignal.timeout(30_000) });
  const text = await response.text();
  const mine = new Set(list.filter(({ method, params }) => method === 'eth_getBalance' && String(params[0]).toLowerCase() === me.toLowerCase()).map(({ id }) => id));
  if (!mine.size || response.status !== 200) return { status: response.status, body: text };
  const answers = JSON.parse(text);
  for (const answer of [answers].flat()) if (mine.has(answer.id)) answer.result = RICH;
  return { status: response.status, body: JSON.stringify(answers) };
};
const engine = { get address() { return me; }, sendLock: () => lock } as unknown as Engine;
const lock = new SendLock();
const market = marketPrices((url) => requester({ method: 'GET', url }));
const wallet = new WalletHome({ engine: () => engine, settings: defaultSettings(), contracts: DEFAULT_CONTRACTS, market: (id) => market.on(id), post: (url, body) => turn(`${new URL(url).host} ${body.match(/"method":"(\w+)"/)?.[1]} ${body.length}`, () => rpc(url, body)) });
const pools = new MarketPrices((url) => requester({ method: 'GET', url }));
// (the directory of the run, not the published one: what the app will find with it)
const directory = readFileSync(`${folder}/pools.json`, 'utf8');
const listing = new PoolListing({ storage: { get: () => undefined, set: () => undefined, remove: () => undefined }, request: async () => ({ status: 200, body: directory }) } as unknown as AppPlatform);
const provider = wallet.provider(chainId) as any;
const contracts = dexContracts('uniswap-v4', chainId);
const v4 = contracts && new UniswapV4({ positionManager: contracts.positionManager, stateView: contracts.stateView, quoter: contracts.quoter, swapRouter: contracts.swapRouter } as any, provider);
await v4?.init();
const v4Keys = new V4Keys(requester, (at) => (at === chainId ? v4 : undefined));
const trader = new Trader(wallet, DEFAULT_CONTRACTS, [new KyberClient(requester), new VeloraClient(requester)], {
  v4KeyLookup: (at, poolId, tokens, createdAt) => v4Keys.of(at, poolId, tokens, createdAt),
  marketPools: async (at, token) => mergedPools(...(await Promise.all([pools.poolsOf(at, token), listing.poolsOf(at, token)]))),
  marketSilent: (at, token) => pools.silentAbout(at, token),
});

// ---- the pools
type Row = { key: string; tokens: [string, string]; vol: number; why?: string };
const rows = (JSON.parse(readFileSync(`${folder}/herkunft.json`, 'utf8')) as Row[]).filter(({ key, vol, tokens }) => key.startsWith(`${chainId}:`) && vol > 200 && tokens?.length === 2).sort((a, b) => b.vol - a.vol);
const weth = (await (trader as any).wrappedGas(chainId))?.address?.toLowerCase() as string | undefined;
const isGas = (token: string) => token === ZeroAddress || token.toLowerCase() === weth;
const uses = new Map<string, number>();
for (const { tokens } of rows) for (const token of tokens) uses.set(token.toLowerCase(), (uses.get(token.toLowerCase()) ?? 0) + 1);
const seen = new Set<string>();
const kinds = { hook: Number(maxHooks), plain: Number(maxPlain), other: Number(maxOther) };
const picked: { pool: string; kind: keyof typeof kinds; token: string; money: string; vol: number; why?: string }[] = [];
for (const { key, tokens, vol, why } of rows) {
  const pool = key.split(':')[1]!;
  const kind = pool.length === 66 ? (/Hook/.test(why ?? '') ? 'hook' : 'plain') : 'other';
  // the token somebody buys: not the gas coin, else the one of the two that fewer pools have
  const [a, b] = tokens.map((token) => token.toLowerCase()) as [string, string];
  const token = isGas(a) ? b : isGas(b) ? a : uses.get(a)! < uses.get(b)! ? a : b;
  if (kinds[kind] <= 0 || seen.has(token) || isGas(token)) continue;
  seen.add(token);
  kinds[kind]--;
  picked.push({ pool, kind, token, money: token === a ? b : a, vol, why });
}

// ---- who holds a token: the last ones who got it, with enough of it and no code at their address
const erc20 = new Interface(['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function deposit() payable']);
// (this script's own questions, beside the app's: a node that has enough of them is asked again, then the others are)
const nodes = process.env.RPC ? [process.env.RPC] : [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])];
const askAt = async (url: string, method: string, params: unknown[]): Promise<any> => {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  if (!text.startsWith('{')) throw new Error(`HTTP ${response.status}: ${text.slice(0, 80)}`);
  const { result, error } = JSON.parse(text);
  if (error || result === undefined) throw new Error(error?.message ?? `HTTP ${response.status}`);
  return result;
};
const ask = async (method: string, params: unknown[]): Promise<any> => {
  let last: unknown;
  for (const url of nodes) {
    for (const pause of [0, 1_500, 4_000]) {
      await new Promise((go) => setTimeout(go, pause));
      try {
        return await askAt(url, method, params);
      } catch (error) {
        last = error;
        if (!/too many|rate|limit|429|50[0-9]|timeout|abort|fetch failed/i.test(String(error))) break;
      }
    }
  }
  throw last;
};
const silent: string[] = [];
async function holderOf(token: string, least: bigint): Promise<{ address: string; holds: bigint } | undefined> {
  const latest = Number(await ask('eth_blockNumber', []));
  const checked = new Set<string>([ZeroAddress]);
  for (const back of [90, 900, 9_000]) {
    const logs: any[] = await ask('eth_getLogs', [{ address: token, topics: [id('Transfer(address,address,uint256)')], fromBlock: `0x${Math.max(0, latest - back).toString(16)}`, toBlock: 'latest' }]).catch((error) => (silent.push(`${token} ${back} Blöcke: ${String(error).slice(0, 90)}`), []));
    const people = [...new Set(logs.reverse().flatMap(({ topics }) => [topics[2], topics[1]].filter(Boolean).map((topic) => getAddress(`0x${topic.slice(26)}`))))].filter((each) => !checked.has(each)).slice(0, 400);
    if (!people.length) continue;
    for (const each of people) checked.add(each);
    const calls = people.map((each) => ({ to: token, data: erc20.encodeFunctionData('balanceOf', [each]) }));
    const answers = decodeAggregate3(await ask('eth_call', [{ to: MULTICALL3, data: aggregate3Data(calls) }, 'latest']), calls.length) ?? [];
    const rich = answers.flatMap(({ success, returnData }, i) => (success && returnData.length >= 66 && BigInt(returnData.slice(0, 66)) >= least ? [{ address: people[i]!, holds: BigInt(returnData.slice(0, 66)) }] : []));
    // (a wallet that lets a contract speak for it, EIP-7702, is somebody's wallet all the same)
    for (const each of rich.sort((a, b) => (a.holds > b.holds ? -1 : 1)).slice(0, 30)) if (/^0x(ef0100.{40})?$/.test(await ask('eth_getCode', [each.address, 'latest']))) return each;
  }
  return undefined;
}

// ---- the second witness: the same V4 way as plain transactions, worked out without the app's trial
async function again(plan: SwapPlan, holder?: string): Promise<bigint | undefined> {
  if (!v4 || !contracts || !plan.v4Key || plan.next) return undefined;
  const from = holder ?? '0x1111222233334444555566667777888899990000';
  const [tokenIn, tokenOut] = [plan.tokenIn.address, plan.tokenOut.address].map((token) => (token === ZeroAddress ? v4.weth : getAddress(token))) as [string, string];
  const call = (to: string, data: string, value = 0n) => ({ from, to, data, value: `0x${value.toString(16)}` });
  const held = call(tokenOut, erc20.encodeFunctionData('balanceOf', [from]));
  const calls = [
    ...(holder ? [] : [call(tokenIn, erc20.encodeFunctionData('deposit'), plan.amountIn)]),
    call(tokenIn, erc20.encodeFunctionData('approve', [PERMIT2, plan.amountIn])),
    call(PERMIT2, permit2ApproveData(tokenIn, contracts.swapRouter, plan.amountIn, Math.floor(Date.now() / 1000) + 86_400)),
    held,
    call(contracts.swapRouter, swapData({ key: plan.v4Key, zeroForOne: v4.bookToken(plan.v4Key.currency0) === tokenIn, amountIn: plan.amountIn, amountOutMinimum: 0n, weth: v4.weth, deadline: 2n ** 40n, hopPrice: v4.hopPrice, ...(plan.settleFirst ? { settleFirst: true } : {}) } as any)),
    held,
  ];
  try {
    const [{ calls: done }] = await ask('eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: { [from]: { balance: RICH } }, calls }], validation: false, traceTransfers: false }, 'latest']);
    if (done.at(-2).status !== '0x1') return -1n;
    return BigInt(done.at(-1).returnData) - BigInt(done.at(-3).returnData);
  } catch {
    return undefined;
  }
}

const out: any[] = [];
const one = async (label: string, request: { tokenIn?: string; tokenOut?: string; amount: string }, pool: string, holder?: string): Promise<SwapPlan | undefined> => {
  me = holder ?? Wallet.createRandom().address;
  const [began, before] = [Date.now(), asked];
  took = [];
  const record: any = { chainId, label, pool, ...(holder ? { holder } : {}) };
  out.push(record);
  try {
    const plan = await trader.prepareSwap({ chainId, ...request, byHand: true });
    Object.assign(record, { ms: Date.now() - began, asked: asked - before, best: plan.quotes.find(({ best }) => best)?.label, usd: plan.usdOut === undefined ? undefined : Number(formatUnits(plan.quoteOut, plan.tokenOut.decimals)) * plan.usdOut });
    record.ways = plan.quotes.map(({ id: way, label: name, amountOut, error, tried, doubt, caution, sale }) => ({ way, name, ok: amountOut !== undefined, error, tried, doubt, caution: caution && true, sale }));
    const own = plan.quotes.find(({ id: way }) => way.toLowerCase().includes(pool.toLowerCase()));
    record.own = own ? (own.amountOut === undefined ? own.error : own.tried ? 'geprobt' : own.doubt ? 'unsicher' : 'nicht geprobt') : 'nicht dabei';
    if (own?.amountOut !== undefined && pool.length === 66) {
      const second = await again(await trader.chooseWay(plan, own.id), holder);
      if (second !== undefined) record.second = second < 0n ? 'scheitert' : `${(Number(((second - own.amountOut) * 1_000_000n) / own.amountOut) / 10_000).toFixed(3)} %`;
    }
    return plan;
  } catch (error) {
    Object.assign(record, { ms: Date.now() - began, asked: asked - before, none: (error as Error).message });
    return undefined;
  } finally {
    // where the time of a slow one went: what took a second or more, and when nothing was on its way (the app waited)
    if (record.ms > SLOW_MS) {
      const its = took.filter(({ from }) => from - began < record.ms);
      const long = its.filter(({ ms, waited }) => ms + waited >= 1_000).map(({ what, from, waited, ms, status }) => ({ from: from - began, text: `${what}${waited > 200 ? `, ${waited} ms angestanden` : ''}, ${ms} ms${status === 200 ? '' : `, ${status ?? 'keine Antwort'}`}` }));
      let [end, last] = [0, ''];
      for (const { what, from, waited, ms } of [...its].sort((a, b) => a.from - b.from)) {
        if (from - began - end >= 300) long.push({ from: end, text: `${from - began - end} ms lang nichts unterwegs, davor ${last || 'nichts'}, danach ${what}` });
        if (from - began + waited + ms > end) [end, last] = [from - began + waited + ms, what];
      }
      if (record.ms - end >= 300) long.push({ from: end, text: `${record.ms - end} ms lang nichts unterwegs bis zum Angebot, davor ${last}` });
      record.slow = long.sort((a, b) => a.from - b.from).map(({ from, text }) => `${from} ms: ${text}`);
    }
  }
};
for (const { pool, kind, token, money, vol, why } of picked) {
  const name = `${chainLabel(chainId)} ${kind === 'hook' ? 'V4 mit Hook' : kind === 'plain' ? 'V4' : 'andere'} ${token} (${Math.round(vol)} $ am Tag${why ? `, im Verzeichnis: ${why}` : ''})`;
  // (Arc has no gas coin that can be wrapped: paid with the pool's other token by somebody who holds it)
  const payer = weth ? undefined : await holderOf(money, 25_000_000n);
  if (!weth && !payer) continue;
  const bought = await one(`Kauf ${name}`, { ...(payer ? { tokenIn: money } : {}), tokenOut: token, amount }, pool, payer?.address);
  const least = bought ? bought.quoteOut / 2n : 1n;
  const holder = await holderOf(token, least > 0n ? least : 1n).catch(() => undefined);
  if (!holder) {
    out.push({ chainId, label: `Verkauf ${name}`, pool, skipped: 'kein Halter gefunden' });
    continue;
  }
  const much = bought && holder.holds > bought.quoteOut ? bought.quoteOut : bought ? holder.holds : holder.holds / 50n || holder.holds;
  const decimals = bought?.tokenOut.decimals ?? Number(BigInt(await ask('eth_call', [{ to: token, data: '0x313ce567' }, 'latest'])));
  await one(`Verkauf ${name}`, { tokenIn: token, ...(weth ? {} : { tokenOut: money }), amount: formatUnits(much, decimals) }, pool, holder.address);
}
writeFileSync(`${folder}/wege-${chainId}.json`, JSON.stringify(out, null, 1));
for (const record of out) {
  const ways = (record.ways ?? []) as { name: string; ok: boolean; error?: string; doubt?: boolean; sale?: { kind: string } }[];
  console.log(`${record.label}\n   ${record.skipped ?? record.none ?? `${ways.filter(({ ok }) => ok).length} Wege, bester ${record.best ?? 'keiner'}${record.usd === undefined ? '' : ` (${record.usd.toFixed(2)} $)`}; dieser Pool: ${record.own}${record.second ? `, ohne die App gerechnet ${record.second}` : ''}`} | ${record.ms ?? 0} ms, ${record.asked ?? 0} Anfragen`);
  for (const { name, error } of ways.filter(({ ok }) => !ok)) console.log(`      ✘ ${name}: ${error}`);
  for (const { name } of ways.filter(({ doubt }) => doubt)) console.log(`      ? ${name}: in der Probe gescheitert, nicht sicher`);
  for (const line of record.slow ?? []) console.log(`      … ${line}`);
}
const offers = out.filter(({ ways }) => ways);
const times = offers.map(({ ms }) => ms).sort((a, b) => a - b);
const requests = offers.map(({ asked: count }) => count).sort((a, b) => a - b);
for (const line of silent) console.log(`   Logs: ${line}`);
console.log(`\n${chainLabel(chainId)}: ${out.length} Tausche, ${offers.length} mit Angebot, ${out.filter(({ none }) => none).length} ohne, ${out.filter(({ skipped }) => skipped).length} nicht geprüft; Mitte ${times[times.length >> 1]} ms (${times[0]} bis ${times.at(-1)}), ${requests[requests.length >> 1]} Anfragen (bis ${requests.at(-1)})`);
process.exit(0);
