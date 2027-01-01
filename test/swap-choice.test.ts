// The ways of a swap somebody can choose from (Trader.prepareSwap with byHand, chooseWay), each played at a chain that
// answers here, and what is still held back in the moment of sending.
import assert from 'node:assert/strict';
import test from 'node:test';
import { getAddress, makeError } from 'ethers';
import { AggregatorError, type AggregatorRoute, type SwapAggregator } from '../src/app/aggregator.ts';
import { DEFAULT_CONTRACTS } from '../src/app/settings.ts';
import { NotSentError, type SwapPlan, type SwapQuote, TradeError, Trader, type TraderOptions, WayRefusedError, behindText, isTrap, saleAnywhere, saleWarning } from '../src/app/trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { SendLock } from '../src/chain.ts';
import { NoConnectionError, isSilentService } from '../src/no-connection.ts';
import { useDelay } from '../src/timers.ts';
import { type PlayedSwap, atLeast, swapCall, trialChain } from './helpers/trial-chain.ts';

useDelay((ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  if (ms > 100) timer.unref();
}));

const ME = '0x1111111111111111111111111111111111111111';
const WETH = getAddress('0x4200000000000000000000000000000000000006');
const USDC = getAddress('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
const COIN = getAddress(`0x${'33'.repeat(20)}`);
const ETH = 10n ** 18n;
const pool = (fee: number) => getAddress(`0x${fee.toString(16).padStart(40, '0')}`);

interface Quote {
  dex: 'uniswap-v3';
  pool: string;
  key: number;
  amountOut: bigint;
  costPips?: number;
  tooDear?: boolean;
}
interface Sent {
  leg: { pool: string };
  minOut: bigint;
  settleFirst?: boolean;
}
interface Inner {
  poolQuotes(...input: unknown[]): Promise<{ quotes: Quote[]; silent: unknown[]; dear: string[] }>;
  twoSteps(...input: unknown[]): Promise<unknown[]>;
  heldBalance(): Promise<bigint>;
  hookOf(chainId: string, legs: readonly { key: number }[]): Promise<unknown>;
  swapInPool(...input: unknown[]): Promise<{ hash: string; received: bigint }>;
}

/** Base with WETH to sell: `quoted` pools (by fee) and what a swap there really does at the chain. `silent`: what the node did not answer. */
function base(quoted: Partial<Quote>[], played: (swap: PlayedSwap) => bigint | string, { kyber, simulates = true, silent = [], stables = [], options }: { kyber?: Partial<SwapAggregator>; simulates?: boolean; silent?: unknown[]; stables?: string[]; options?: TraderOptions } = {}) {
  const chain = trialChain({ [WETH]: 5n * ETH, coin: 5n * ETH }, played, { simulates });
  const wallet = {
    requireEngine: () => ({ address: ME, sendLock: () => new SendLock() }),
    provider: () => ({ ...chain.node, getBalance: async () => 5n * ETH, getCode: async () => '0x', getBlock: async () => ({ timestamp: 1 }) }),
    oracle: async () => ({ gasWethAddress: WETH, stableAddresses: () => stables, usd: async (address: string) => (address === WETH ? 2000 : address === USDC ? 1 : undefined) }),
    token: async (_chainId: string, address: string) => (address === WETH ? { symbol: 'WETH', decimals: 18 } : address === USDC ? { symbol: 'USDC', decimals: 6 } : { symbol: 'COIN', decimals: 18 }),
    fees: async () => ({ tip: 0n, maxFee: 10n ** 7n }),
  } as unknown as WalletHome;
  const trader = new Trader(wallet, DEFAULT_CONTRACTS, kyber ? [{ id: 'kyberswap', name: 'KyberSwap', supports: () => true, ...kyber } as SwapAggregator] : [], options);
  const inner = trader as unknown as Inner;
  const asked: boolean[] = [];
  const sent: Sent[] = [];
  inner.poolQuotes = async (...input) => {
    asked.push(input[5] as boolean);
    (input[4] as unknown[]).push(...silent);
    const quotes = quoted.map((each) => ({ dex: 'uniswap-v3' as const, pool: pool(each.key!), key: each.key!, amountOut: 0n, ...each })).sort((a, b) => Number(b.amountOut - a.amountOut));
    return { quotes, silent: [], dear: [] };
  };
  inner.twoSteps = async () => [];
  inner.heldBalance = async () => 5n * ETH;
  inner.hookOf = async () => undefined;
  inner.swapInPool = async (_chainId, leg, _in, _out, _amount, minOut, _progress, _hashes, _watch, settleFirst) => {
    sent.push({ leg: leg as Sent['leg'], minOut: minOut as bigint, ...(settleFirst ? { settleFirst: true } : {}) });
    return { hash: '0xabc', received: 1n };
  };
  return { trader, chain, asked, sent };
}

/** USDC (6 decimals) for WETH at a price. */
const dollars = (swap: PlayedSwap, price: number) => (swap.amountIn * BigInt(Math.round(price * 100))) / 100n / 10n ** 12n;
const PRICES: Record<number, number> = { 500: 2000, 3000: 1990, 10000: 1960 };
const honest = (swap: PlayedSwap) => atLeast(dollars(swap, PRICES[swap.fee!]!), swap.minOut);
const QUOTED = [
  { key: 500, amountOut: 2_000_000_000n },
  { key: 3000, amountOut: 1_990_000_000n },
  { key: 10000, amountOut: 1_960_000_000n },
];
const request = { chainId: '8453', tokenIn: WETH, tokenOut: USDC, amount: '1', byHand: true };
const plain = (text: string) => text.replace(/\s/g, ' ');
const ways = (plan: SwapPlan) => plan.quotes.map(({ id, amountOut, error, best, chosen }) => [id.replace(/^pool:uniswap-v3:0x0*/, 'v3:'), amountOut ?? error, ...(best ? ['best'] : []), ...(chosen ? ['chosen'] : [])]);

test('by hand every way can be chosen: the plan follows, the best one stays named', async () => {
  const world = base(QUOTED, honest);
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual(world.asked, [true]);
  assert.deepEqual(ways(plan), [
    ['v3:1f4', 2_000_000_000n, 'best', 'chosen'],
    ['v3:bb8', 1_990_000_000n],
    ['v3:2710', 1_960_000_000n],
  ]);
  assert.ok(plan.quotes.every((quote) => quote.tried), 'jeder Weg ist an der Chain geprobt');
  assert.match(plain(plan.lines[2]!), /^Bester Weg: direkt im Pool Uniswap V3 0,05 % auf Base \(10,00 \$ mehr als Uniswap V3 0,3 %, nach Gas\)$/);
  const other = await world.trader.chooseWay(plan, plan.quotes[2]!.id);
  assert.deepEqual(ways(other), [
    ['v3:1f4', 2_000_000_000n, 'best'],
    ['v3:bb8', 1_990_000_000n],
    ['v3:2710', 1_960_000_000n, 'chosen'],
  ]);
  assert.deepEqual([other.pool, other.key, other.quoteOut, other.minOut], [pool(10000), 10000, 1_960_000_000n, 1_950_200_000n]);
  assert.match(plain(other.lines[2]!), /^Gewählter Weg: direkt im Pool Uniswap V3 1 % auf Base \(40,00 \$ weniger als Uniswap V3 0,05 %, nach Gas\)$/);
  assert.deepEqual(world.asked, [true], 'die Wahl fragt nichts noch einmal');
  // and back; a way that is none, and a plan of another trader
  assert.equal((await world.trader.chooseWay(other, plan.quotes[0]!.id)).pool, pool(500));
  await assert.rejects(world.trader.chooseWay(plan, 'velora'), /Diesen Weg gibt es nicht mehr/);
  await assert.rejects(base(QUOTED, honest).trader.chooseWay(plan, plan.quotes[0]!.id), TradeError);
  // the way chosen goes out, no other
  await world.trader.swap(other, () => undefined);
  assert.deepEqual(world.sent, [{ leg: { dex: 'uniswap-v3', pool: pool(10000), key: 10000, v4Key: undefined }, minOut: 1_950_200_000n }]);
});

test('a bot gets the same swap without the choice: fewer ways, none that is too dear', async () => {
  const world = base([...QUOTED, { key: 100, amountOut: 1_990_500_000n }], (swap) => atLeast(dollars(swap, swap.fee === 100 ? 1990.5 : PRICES[swap.fee!]!), swap.minOut));
  const plan = await world.trader.prepareSwap({ ...request, byHand: undefined });
  assert.deepEqual(world.asked, [false]);
  assert.deepEqual(ways(plan).map(([id]) => id), ['v3:1f4', 'v3:64', 'v3:bb8']);
});

test('the same way again for another amount, while it is there; else the best, and the app says so', async () => {
  const world = base(QUOTED, honest);
  const kept = await world.trader.prepareSwap({ ...request, way: `pool:uniswap-v3:${pool(3000).toLowerCase()}` });
  assert.equal(kept.key, 3000);
  assert.ok(!kept.warnings.some((line) => /gewählt hattest/.test(line)));
  const gone = await world.trader.prepareSwap({ ...request, way: 'velora' });
  assert.equal(gone.key, 500);
  assert.match(gone.warnings[0]!, /^Den Weg, den du gewählt hattest, gibt es für diesen Betrag gerade nicht\. Jetzt steht hier der beste\.$/);
});

test('a way the chain would refuse says why and cannot be chosen; if all are refused, the reason is the answer', async () => {
  const world = base(QUOTED, (swap) => (swap.fee === 500 ? 'Trading not open' : honest(swap)));
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual(ways(plan), [
    ['v3:bb8', 1_990_000_000n, 'best', 'chosen'],
    ['v3:2710', 1_960_000_000n],
    ['v3:1f4', 'würde scheitern: abgelehnt (Trading not open)'],
  ]);
  await assert.rejects(world.trader.chooseWay(plan, plan.quotes[2]!.id), /gibt es nicht mehr/);
  assert.match(plan.lines.find((line) => line.startsWith('Verglichen'))!, /Uniswap V3 0,05.% würde scheitern: abgelehnt \(Trading not open\)|Uniswap V3 0,05.%: würde scheitern/);
  await assert.rejects(base(QUOTED, () => 'Trading not open').trader.prepareSwap(request), /WETH → USDC geht auf Base gerade nicht: Uniswap V3 0,05.% würde scheitern: abgelehnt \(Trading not open\)\./);
});

test('a hook that is too dear is never taken by itself, by hand it can be, with its price before the eyes', async () => {
  const dear = [{ key: 3000, amountOut: 1_800_000_000n, costPips: 100_000, tooDear: true }];
  const world = base(dear, (swap) => atLeast(dollars(swap, 1800), swap.minOut));
  const plan = await world.trader.prepareSwap(request);
  assert.equal(plan.mustChoose, true);
  assert.deepEqual(ways(plan), [['v3:bb8', 1_800_000_000n]], 'keiner ist der beste, keiner gewählt');
  await assert.rejects(world.trader.swap(plan, () => undefined), (error: Error) => error instanceof NotSentError && /Wähl erst einen aus/.test(error.message));
  assert.equal(world.sent.length, 0);
  const chosen = await world.trader.chooseWay(plan, plan.quotes[0]!.id);
  assert.equal(chosen.mustChoose, undefined);
  assert.ok(chosen.quotes[0]!.chosen);
  assert.ok(chosen.warnings.some((line) => /^Ein Tausch in diesem Pool kostet 10.%, das bestimmt sein Hook\. Über 3.% nimmt die App einen Weg nie von selbst\.$/.test(line)), chosen.warnings.join('\n'));
  await world.trader.swap(chosen, () => undefined);
  assert.equal(world.sent.length, 1);
  // beside a fair way it stands behind it, even if it brings more
  const both = await base([...dear, { key: 10000, amountOut: 1_700_000_000n }], (swap) => atLeast(dollars(swap, swap.fee === 3000 ? 1800 : 1700), swap.minOut)).trader.prepareSwap(request);
  assert.deepEqual(ways(both), [
    ['v3:2710', 1_700_000_000n, 'best', 'chosen'],
    ['v3:bb8', 1_800_000_000n],
  ]);
});

test('a token that keeps part of a transfer: what arrives counts, the router keeps the number it knows', async () => {
  // the pool pays 2,000 out, 1,900 arrive: the router sees 2,000 (as Uniswap V4's does) …
  const world = base([{ key: 500, amountOut: 2_000_000_000n }], (swap) => (swap.minOut > 2_000_000_000n ? 'Too little received' : dollars(swap, 1900)));
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual([plan.quoteOut, plan.minOut, plan.routerMin], [1_900_000_000n, 1_890_500_000n, 1_990_000_000n]);
  await world.trader.swap(plan, () => undefined);
  assert.equal(world.sent[0]!.minOut, 1_990_000_000n);
  // … or counts what arrives: then it is asked for less
  const strict = await base([{ key: 500, amountOut: 2_000_000_000n }], (swap) => atLeast(dollars(swap, 1900), swap.minOut)).trader.prepareSwap(request);
  assert.deepEqual([strict.quoteOut, strict.minOut, strict.routerMin], [1_900_000_000n, 1_890_500_000n, undefined]);
});

test('before anything goes out the way is played once more: what would fail now is not sent and not paid', async () => {
  let price = 2000;
  let refuse = '';
  const world = base([{ key: 500, amountOut: 2_000_000_000n }], (swap) => refuse || atLeast(dollars(swap, price), swap.minOut));
  const plan = await world.trader.prepareSwap(request);
  const told: string[] = [];
  price = 1980;
  await assert.rejects(
    world.trader.swap(plan, (text) => void told.push(text)),
    (error: Error) => error instanceof NotSentError && /^Der Tausch würde gerade scheitern: es käme weniger an, als die Slippage erlaubt\. Die App hat nichts gesendet, getauscht ist nichts und bezahlt auch nichts\.$/.test(error.message),
  );
  assert.deepEqual(told, ['Probiere den Tausch an der Chain aus (kostet nichts) …']);
  refuse = 'paused';
  await assert.rejects(world.trader.swap(plan, () => undefined), /abgelehnt \(paused\)/);
  assert.equal(world.sent.length, 0);
  refuse = '';
  price = 1995;
  await world.trader.swap(plan, () => undefined);
  assert.equal(world.sent.length, 1, 'innerhalb der Slippage geht er hinaus');
  // the token keeps more than when it was offered: the router would not notice
  let kept = 1900;
  const taxed = base([{ key: 500, amountOut: 2_000_000_000n }], (swap) => (swap.minOut > 2_000_000_000n ? 'Too little received' : dollars(swap, kept)));
  const offered = await taxed.trader.prepareSwap(request);
  kept = 1000;
  await assert.rejects(taxed.trader.swap(offered, () => undefined), /^NotSentError: Es kämen jetzt nur 1\.000 USDC in der Wallet an, weniger als das Minimum\. Die App hat nichts gesendet|^Error: Es kämen jetzt nur 1\.000 USDC in der Wallet an, weniger als das Minimum\./);
  assert.equal(taxed.sent.length, 0);
});

test('a node that says nothing holds nothing up: the swap goes out as before', async () => {
  const world = base([{ key: 500, amountOut: 2_000_000_000n }], honest);
  world.chain.node.send = async () => Promise.reject(new Error('HTTP 503'));
  const plan = await world.trader.prepareSwap(request);
  assert.equal(plan.quotes[0]!.tried, undefined);
  assert.equal(plan.tried, undefined);
  await world.trader.swap(plan, () => undefined);
  assert.equal(world.sent.length, 1);
});

test('a doubt is said, taken only where there is no other, and holds nothing back when it is sent', async () => {
  const noContracts = (swap: PlayedSwap) => (swap.contract && swap.fee === 500 ? 'no contracts' : honest(swap));
  const both = await base(QUOTED.slice(0, 2), noContracts, { simulates: false }).trader.prepareSwap(request);
  assert.deepEqual(ways(both), [
    ['v3:bb8', 1_990_000_000n, 'best', 'chosen'],
    ['v3:1f4', 2_000_000_000n],
  ]);
  assert.match(both.quotes[1]!.caution!, /^In der Probe an der Chain ist dieser Weg gescheitert \(abgelehnt \(no contracts\)\)\./);
  const world = base(QUOTED.slice(0, 1), noContracts, { simulates: false });
  const only = await world.trader.prepareSwap(request);
  assert.equal(only.tried, 'doubt');
  assert.ok(only.warnings.some((line) => /Scheitert er wirklich, kostet das nur Gas/.test(line)));
  await world.trader.swap(only, () => undefined);
  assert.equal(world.sent.length, 1);
});

test('a token on no list: can it be sold again? A trap is named as one, for a listed token nothing is asked', async () => {
  const paid = (swap: PlayedSwap) => (swap.tokenIn === WETH ? swap.amountIn * 1000n : undefined);
  const quoted = [{ key: 3000, amountOut: 1000n * ETH }];
  const trap = await base(quoted, (swap) => paid(swap) ?? 'not today').trader.prepareSwap({ ...request, tokenOut: COIN });
  assert.match(trap.warnings.join('\n'), /COIN ließ sich in der Probe an der Chain nach dem Kauf nicht wieder verkaufen, auch eine Stunde später nicht \(abgelehnt \(not today\)\)\. Das ist sehr wahrscheinlich eine Falle/);
  assert.deepEqual(trap.quotes[0]!.sale, { kind: 'fails', reason: 'abgelehnt (not today)', sure: true });
  // the app does not walk into it by itself: somebody has to tap the way first
  assert.deepEqual([trap.mustChoose, ways(trap)], [true, [['v3:bb8', 1000n * ETH]]]);
  const fair = await base(quoted, (swap) => paid(swap) ?? (swap.amountIn * 99n) / 100_000n).trader.prepareSwap({ ...request, tokenOut: COIN });
  assert.deepEqual(fair.quotes[0]!.sale, { kind: 'sells', back: 0.99 });
  assert.ok(!fair.warnings.some((line) => /verkauf/.test(line)));
  const listed = base(QUOTED, honest);
  assert.equal((await listed.trader.prepareSwap(request)).quotes[0]!.sale, undefined);
  assert.equal(listed.chain.calls.compare, 1);
});

test('a pool that takes the coin back for next to nothing is a trap like one that bars the sale', async () => {
  // (Ink, 31.12.2026: bought at the price of the pool, sold for 0.1 % of it)
  const quoted = [{ key: 3000, amountOut: 1000n * ETH }];
  const world = base(quoted, (swap) => (swap.tokenIn === WETH ? swap.amountIn * 1000n : swap.amountIn / 1_000_000n));
  const plan = await world.trader.prepareSwap({ ...request, tokenOut: COIN });
  assert.deepEqual(plan.quotes[0]!.sale, { kind: 'sells', back: 0.001 });
  assert.deepEqual([plan.mustChoose, ways(plan)], [true, [['v3:bb8', 1000n * ETH]]]);
  const taken = await world.trader.chooseWay(plan, plan.quotes[0]!.id);
  assert.match(taken.warnings.join('\n'), /Verkaufst du COIN gleich wieder, sind 99 % deines Geldes weg\. .* sehr wahrscheinlich eine Falle/);
  assert.equal((await world.trader.besides(taken, undefined)).mustChoose, true, 'nach einem Fehlschlag nimmt die App ihn auch nicht');
  // half of it is dear, but some tokens keep that much in their first minutes
  const dear = await base(quoted, (swap) => (swap.tokenIn === WETH ? swap.amountIn * 1000n : (swap.amountIn * 6n) / 10_000n)).trader.prepareSwap({ ...request, tokenOut: COIN });
  assert.deepEqual([dear.mustChoose, dear.quotes[0]!.best], [undefined, true]);
  assert.match(dear.warnings.join('\n'), /kostet bei COIN zusammen etwa 40 %/);
});

test('what is bought is worth far more than what is paid: a price is wrong or it is a bait, and the app says so', async () => {
  const at = async (price: number) => (await base([{ key: 500, amountOut: BigInt(price) * 1_000_000n }], (swap) => dollars(swap, price)).trader.prepareSwap(request)).warnings.join('\n');
  assert.match(await at(9_400), /Nach den Kursen wäre das weit mehr wert, als du gibst\. .*Ein Kurs stimmt nicht, oder USDC ist ein Köder/);
  assert.doesNotMatch(await at(2_300), /Köder/);
});

test('what was bought over two steps in a pool with a dear hook can be sold the same way: the dear pool is the first step then', async () => {
  // SIPHON on Ink, 1 January 2027: ETH → HKT → SIPHON was offered, SIPHON → HKT → ETH was "no way"
  const sell = { ...request, tokenIn: WETH, tokenOut: COIN };
  const world = (cheaper?: bigint) => {
    const { trader } = base([], (swap) => (swap.tokenIn === WETH ? dollars(swap, 2000) : swap.tokenIn === USDC ? swap.amountIn * 5n * 10n ** 11n : 0n), { stables: [USDC] });
    const inner = trader as unknown as Inner;
    inner.twoSteps = (Trader.prototype as unknown as Inner).twoSteps;
    inner.poolQuotes = async (...[, from, to, , , byHand]) => {
      const leg = { dex: 'uniswap-v3' as const, pool: pool(3000), key: 3000 };
      const first = [{ ...leg, amountOut: 2_000_000_000n, costPips: 100_000, tooDear: true }, ...(cheaper ? [{ ...leg, pool: pool(500), key: 500, amountOut: cheaper }] : [])];
      // (as the app's own: what is too dear is among the quotes only for who swaps by hand)
      if (from === WETH && to === USDC) return { quotes: first.filter(({ tooDear }: Partial<Quote>) => byHand || !tooDear), silent: [], dear: [] };
      return { quotes: from === USDC && to === COIN ? [{ ...leg, pool: pool(100), key: 100, amountOut: 1000n * ETH }] : [], silent: [], dear: [] };
    };
    return trader;
  };
  const plan = await world().prepareSwap(sell);
  const [id] = ways(plan).find(([way]) => way !== 'pool')!;
  assert.equal(id, `mid:${USDC.toLowerCase()}`);
  // never taken by itself, and with its price before the eyes
  assert.equal(plan.mustChoose, true);
  assert.match(plan.quotes!.find((way) => way.id === id)!.caution ?? '', /kostet 10 %, das bestimmt sein Hook/);
  // a pool a bot would take goes before one that is too dear, for a bot there is no other
  const both = await world(1_900_000_000n).prepareSwap(sell);
  assert.match(both.quotes!.find((way) => way.id === id)!.label, /^Über USDC: Uniswap V3 0,05 %/);
  await assert.rejects(world().prepareSwap({ ...sell, byHand: false }), /Kein Weg für WETH → COIN/);
});

test('through a token between, where the hook of the second pool refuses the quoter: the trial tells what comes out, or why it does not go', async () => {
  const buy = { ...request, tokenOut: COIN };
  const world = (played: (swap: PlayedSwap) => bigint | string) => {
    const { trader } = base([], played, { stables: [USDC] });
    const inner = trader as unknown as Inner;
    const asked: unknown[][] = [];
    inner.twoSteps = (Trader.prototype as unknown as Inner).twoSteps;
    inner.poolQuotes = async (...[, from, to, , , byHand]) => {
      asked.push([from, to, byHand]);
      const leg = { dex: 'uniswap-v3' as const, pool: pool(3000), key: 3000 };
      if (from === WETH && to === USDC) return { quotes: [{ ...leg, pool: pool(500), key: 500, amountOut: 2_000_000_000n }], silent: [], dear: [] };
      return { quotes: [], silent: from === USDC && to === COIN && byHand ? [leg] : [], dear: [] };
    };
    return { trader, asked };
  };
  const step = (swap: PlayedSwap) => (swap.tokenIn === WETH ? dollars(swap, 2000) : undefined);
  const goes = world((swap) => step(swap) ?? (swap.tokenIn === USDC ? swap.amountIn * 5n * 10n ** 11n : (swap.amountIn * 2n) / 10n ** 12n));
  const plan = await goes.trader.prepareSwap(buy);
  assert.deepEqual(ways(plan).filter(([id]) => id !== 'pool'), [[`mid:${USDC.toLowerCase()}`, 1000n * ETH, 'best', 'chosen']]);
  assert.match(plan.lines.join('\n'), /in zwei Schritten über USDC auf Base/);
  const refuses = world((swap) => step(swap) ?? 'not from here');
  await assert.rejects(refuses.trader.prepareSwap(buy), /^Error: WETH → COIN geht auf Base gerade nicht: Über USDC: Uniswap V3 0,05 % → Uniswap V3 0,3 % würde scheitern: abgelehnt \(not from here\)\./);
  // the other way round nobody knows what would go into the second step: the reason is said at least (AEON on Arbitrum)
  const sells = base([], () => 'nie', { stables: [USDC] }).trader;
  const inner = sells as unknown as Inner;
  inner.twoSteps = (Trader.prototype as unknown as Inner).twoSteps;
  inner.poolQuotes = async (...[, , to, , , byHand]) => ({ quotes: [], silent: to === USDC && byHand ? [{ dex: 'uniswap-v4', pool: pool(3000), key: 3000 }] : [], dear: [] });
  await assert.rejects(sells.prepareSwap(buy), /^Error: Kein Weg für WETH → COIN auf Base gefunden\. Der Hook des Pools \(Uniswap V4 0,3 %\) lehnt die Preisabfrage ab\.$/);
  // a bot does not try what the quoter could not tell
  const bot = world(() => 'nie');
  await assert.rejects(bot.trader.prepareSwap({ ...buy, byHand: false }), /Kein Weg für WETH → COIN/);
});

test('nobody could say which pools a token has: that is no "there is no way"', async () => {
  const asked: string[][] = [];
  const options = { marketSilent: (chainId: string, token: string) => (asked.push([chainId, token]), token === COIN) };
  const none = base([], honest, { options });
  await assert.rejects(none.trader.prepareSwap({ ...request, tokenOut: COIN }), (error: Error) => {
    assert.match(error.message, /^Welche Pools es für COIN auf Base gibt, ließ sich gerade nicht nachsehen\. Ob es einen Weg für WETH → COIN gibt, weiß die App deshalb nicht\./);
    return isSilentService(error);
  });
  assert.deepEqual(asked, [['8453', COIN]]);
  await assert.rejects(none.trader.prepareSwap(request), /^Error: Kein Weg für WETH → USDC auf Base gefunden/);
  // a pool it does know refuses: both is said
  const refuses = base([{ key: 3000, amountOut: 1000n * ETH }], () => 'closed', { options });
  await assert.rejects(refuses.trader.prepareSwap({ ...request, tokenOut: COIN }), /Uniswap V3 0,3 % würde scheitern: abgelehnt \(closed\)\. Welche Pools es für COIN sonst gibt, ließ sich gerade nicht nachsehen\.$/);
});

test('a pool that bars the sale of what it sells: the token can go back through another one, else no way is taken by itself', async () => {
  const quoted = [
    { key: 500, amountOut: 1010n * ETH },
    { key: 3000, amountOut: 1000n * ETH },
  ];
  const buys = (swap: PlayedSwap) => (swap.tokenIn === WETH ? swap.amountIn * (swap.fee === 500 ? 1010n : 1000n) : undefined);
  const buy = { ...request, tokenOut: COIN };
  const one = await base(quoted, (swap) => buys(swap) ?? (swap.fee === 500 ? 'sales are closed' : (swap.amountIn * 96n) / 100_000n)).trader.prepareSwap(buy);
  assert.deepEqual(ways(one), [
    ['v3:1f4', 1010n * ETH, 'best', 'chosen'],
    ['v3:bb8', 1000n * ETH],
  ]);
  // (1 % more bought there, sold at the price of the other pool)
  assert.deepEqual(one.quotes.map(({ sale }) => sale?.kind === 'sells' && Number(sale.back.toFixed(4))), [0.9696, 0.96]);
  assert.ok(!one.warnings.some((line) => /verkaufen/.test(line)), one.warnings.join('\n'));
  // both bar it: nothing is chosen, and after a way that failed the app does not walk into the other one either
  const both = base(quoted, (swap) => buys(swap) ?? 'sales are closed');
  const none = await both.trader.prepareSwap(buy);
  assert.deepEqual([none.mustChoose, none.quotes.some(({ best, chosen }) => best || chosen)], [true, false]);
  const taken = await both.trader.chooseWay(none, none.quotes[0]!.id);
  assert.match(taken.warnings.join('\n'), /sehr wahrscheinlich eine Falle/);
  assert.equal((await both.trader.besides(taken, none.quotes[0]!.id)).mustChoose, true);
});

test('what is known of a sale: another pool that takes the token counts, one that gave no answer leaves it open', () => {
  const fails = { kind: 'fails', reason: 'x', sure: true } as const;
  const sells = { kind: 'sells', back: 0.9 } as const;
  assert.equal(saleAnywhere(undefined, 1n, [{ bought: 1n, sale: sells }]), undefined);
  assert.deepEqual(saleAnywhere(sells, 1n, [{ bought: 1n, sale: fails }]), sells);
  assert.deepEqual(saleAnywhere({ kind: 'unknown' }, 1n, [{ bought: 1n, sale: sells }]), { kind: 'unknown' });
  assert.deepEqual(saleAnywhere(fails, 100n, [{ bought: 100n, sale: fails }]), fails);
  assert.deepEqual(saleAnywhere(fails, 100n, [{ bought: 100n, sale: fails }, { bought: 90n, sale: undefined }]), { ...fails, sure: false });
  assert.deepEqual(saleAnywhere(fails, 100n, [{ bought: 90n, sale: { kind: 'unknown' } }]), { ...fails, sure: false });
  // of several the one that gives back the most, never more than was paid; an hour of waiting stays said
  assert.deepEqual(saleAnywhere(fails, 100n, [{ bought: 200n, sale: { kind: 'sells', back: 0.8, later: true } }, { bought: 100n, sale: { kind: 'sells', back: 0.3 } }]), { kind: 'sells', back: 0.4, later: true });
  assert.deepEqual(saleAnywhere(fails, 200n, [{ bought: 100n, sale: sells }]), { kind: 'sells', back: 1 });
  // one that gives back next to nothing: elsewhere there may be more, and where there is not it stays what it is
  const crumbs = { kind: 'sells', back: 0.001 } as const;
  assert.deepEqual(saleAnywhere(crumbs, 100n, [{ bought: 100n, sale: crumbs }, { bought: 100n, sale: sells }]), sells);
  assert.deepEqual(saleAnywhere(crumbs, 100n, [{ bought: 100n, sale: crumbs }, { bought: 100n, sale: fails }, { bought: 100n, sale: undefined }]), crumbs);
  assert.deepEqual([undefined, { kind: 'unknown' } as const, sells, { kind: 'sells', back: 0.5 } as const, { kind: 'sells', back: 0.499 } as const, crumbs, fails].map(isTrap), [false, false, false, false, true, true, true]);
});

test('an aggregator\'s transaction is played before it goes out; nothing is approved for one that would fail', async () => {
  const built: { minOut: bigint; slippage: number }[] = [];
  const kyber: Partial<SwapAggregator> = {
    route: async (chainId, _in, _out, amountIn) => ({ aggregator: 'kyberswap', chainId, amountIn, amountOut: 2_010_000_000n, gas: 200_000n, sources: ['uniswapv3'], summary: {} }) as AggregatorRoute,
    build: async (_route, { minOut }, slippage) => {
      built.push({ minOut, slippage });
      return { to: pool(1), data: swapCall.encodeFunctionData('swap', [WETH, USDC, ETH, minOut, false]), value: 0n } as never;
    },
  };
  const world = base(QUOTED, (swap) => (swap.to === pool(1) ? 'Return amount is not enough' : honest(swap)), { kyber });
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual(ways(plan)[0], ['kyberswap', 2_010_000_000n, 'best', 'chosen']);
  assert.equal(built.length, 0, 'für Token der Listen wird beim Angebot nichts gebaut');
  await assert.rejects(world.trader.swap(plan, () => undefined), (error: Error) => error instanceof NotSentError && /es käme weniger an, als die Slippage erlaubt/.test(error.message));
  assert.deepEqual(built, [{ minOut: 1_999_950_000n, slippage: 0.5 }]);
  // the next way with one tap: the same plan, without asking again
  const next = await world.trader.chooseWay(plan, plan.quotes[1]!.id);
  assert.equal(next.key, 500);
  await world.trader.swap(next, () => undefined);
  assert.equal(world.sent.length, 1);
});

test('the same swap with the numbers of now: by the way somebody chose, else by the best one of now', async () => {
  const prices: Record<number, number> = { ...PRICES };
  const quoted = QUOTED.map((each) => ({ ...each }));
  const world = base(quoted, (swap) => atLeast(dollars(swap, prices[swap.fee!]!), swap.minOut));
  const plan = await world.trader.prepareSwap(request);
  assert.ok(Date.now() - plan.at! < 10_000, 'das Angebot trägt seine Uhrzeit');
  const third = await world.trader.chooseWay(plan, plan.quotes[2]!.id);
  assert.equal(third.at, plan.at, 'die Wahl macht ein Angebot nicht jünger');
  // the market moved: the pool that was second is the best one now
  prices[3000] = 2010;
  quoted[1]!.amountOut = 2_010_000_000n;
  const fresh = await world.trader.renew(plan);
  assert.deepEqual(ways(fresh), [
    ['v3:bb8', 2_010_000_000n, 'best', 'chosen'],
    ['v3:1f4', 2_000_000_000n],
    ['v3:2710', 1_960_000_000n],
  ]);
  const kept = await world.trader.renew(third);
  assert.deepEqual([kept.key, kept.quoteOut, kept.quotes[0]!.best, kept.quotes[0]!.chosen], [10000, 1_960_000_000n, true, false], 'der selbst gewählte Weg bleibt');
  assert.deepEqual(world.asked, [true, true, true], 'auch das neue Angebot sieht alle Wege an');
  await assert.rejects(base(QUOTED, honest).trader.renew(plan), /kennt die App nicht mehr/);
});

test('after a way that did not go: the best of the others, and that way again only where the app has no other', async () => {
  const world = base(QUOTED, honest);
  const plan = await world.trader.prepareSwap(request);
  const next = await world.trader.besides(plan, plan.quotes[0]!.id);
  assert.deepEqual([next.key, next.quotes[0]!.best, next.quotes[1]!.chosen], [3000, true, true]);
  // the second one failed too, chosen by hand: the best one again
  assert.equal((await world.trader.besides(next, next.quotes[1]!.id)).key, 500);
  // nothing but the one that failed, and one the app never takes by itself
  const dear = { key: 100, amountOut: 1_999_000_000n, costPips: 100_000, tooDear: true };
  const lonely = base([QUOTED[0]!, dear], (swap) => atLeast(dollars(swap, swap.fee === 100 ? 1999 : 2000), swap.minOut));
  const only = await lonely.trader.prepareSwap(request);
  const again = await lonely.trader.besides(only, only.quotes[0]!.id);
  assert.deepEqual([again.key, again.mustChoose], [500, undefined]);
  assert.equal(again.quotes.length, 2, 'der teure steht trotzdem zur Wahl');
});

test('a service or a node that says nothing: no fault of the bot that asked, it looks again later', async () => {
  const down = () => new AggregatorError('KyberSwap antwortet mit HTTP 503.', { cause: new NoConnectionError('HTTP 503') });
  const no = () => new AggregatorError('KyberSwap kennt keinen Weg.');
  const kyber = (route: () => Error, build?: () => Error): Partial<SwapAggregator> => ({
    route: async (chainId, _in, _out, amountIn) => {
      if (!build) throw route();
      return { aggregator: 'kyberswap', chainId, amountIn, amountOut: 2_010_000_000n, gas: 200_000n, sources: [], summary: {} } as unknown as AggregatorRoute;
    },
    build: async () => {
      throw build!();
    },
  });
  const failure = async (run: Promise<unknown>): Promise<Error> => run.then(() => assert.fail('ging durch'), (error: Error) => error);
  const askedOf = (quoted: Partial<Quote>[], played: Parameters<typeof base>[1], options: Parameters<typeof base>[2]) => failure(base(quoted, played, options).trader.prepareSwap(request));
  // no pool, and KyberSwap silent or without a way
  const silent = await askedOf([], honest, { kyber: kyber(down) });
  assert.match(silent.message, /^Kein Weg für WETH → USDC auf Base gefunden \(weder ein direkter Pool noch über KyberSwap\)\. KyberSwap antwortet mit HTTP 503\.$/);
  assert.ok(isSilentService(silent));
  const none = await askedOf([], honest, { kyber: kyber(no) });
  assert.match(none.message, /KyberSwap kennt keinen Weg/);
  assert.ok(!isSilentService(none), 'ein Nein bleibt eins');
  // the only pool refuses: whether KyberSwap had a way is open, and that is said
  const refused = await askedOf([QUOTED[0]!], () => 'paused', { kyber: kyber(down) });
  assert.match(plain(refused.message), /geht auf Base gerade nicht: Uniswap V3 0,05 % würde scheitern: abgelehnt \(paused\)\. KyberSwap antwortet mit HTTP 503\.$/);
  assert.ok(isSilentService(refused));
  const both = await askedOf([QUOTED[0]!], () => 'paused', { kyber: kyber(no) });
  assert.match(both.message, /abgelehnt \(paused\)\.$/);
  assert.ok(!isSilentService(both));
  // the chain itself
  const node = await askedOf([], honest, { silent: [makeError('RPC nicht erreichbar', 'NETWORK_ERROR', { event: 'request' })] });
  assert.match(node.message, /^Base antwortet gerade nicht auf alle Fragen\./);
  assert.ok(isSilentService(node));
  // it named a way and is silent when its transaction is asked for: nothing went out, another way may go
  for (const [answer, quiet] of [[down, true], [no, false]] as const) {
    const { trader, sent } = base([], honest, { kyber: kyber(down, answer) });
    const error = await failure(trader.swap(await trader.prepareSwap(request), () => undefined));
    assert.ok(error instanceof NotSentError && error instanceof WayRefusedError);
    assert.equal(isSilentService(error), quiet, error.message);
    assert.equal(sent.length, 0);
  }
});

test('Uniswap V4 without an answer of the chain is a silence too', async () => {
  const world = base([], honest);
  const { needV4 } = world.trader as unknown as { needV4(chainId: string): Promise<unknown> };
  await assert.rejects(needV4.call({ v4: async () => undefined }, '8453'), (error: Error) => error instanceof TradeError && isSilentService(error) && /^Uniswap V4 antwortet auf Base gerade nicht\.$/.test(error.message));
  assert.equal(await needV4.call({ v4: async () => 'da' }, '8453'), 'da');
});

test('what is said of a chosen way and of selling again', () => {
  const way = (label: string, amountOut: bigint, net = amountOut) => ({ label, amountOut, net }) as SwapQuote;
  const best = way('KyberSwap', 1_100_000n);
  assert.equal(plain(behindText(way('Velora', 1_000_000n), best, true, 6, 100)), ' (10,00 $ weniger als KyberSwap, nach Gas)');
  assert.equal(plain(behindText(way('Velora', 1_000_000n), best, false, 6, undefined)), ' (9,09 % weniger als KyberSwap)');
  assert.equal(behindText(way('Velora', 1_100_000n), best, false, 6, undefined), ' (gleich viel wie KyberSwap)');
  // (one that is too dear for the app may bring more all the same)
  assert.equal(plain(behindText(way('Pool', 1_200_000n), best, false, 6, 100)), ' (10,00 $ mehr als KyberSwap)');
  assert.equal(saleWarning({ kind: 'unknown' }, 'COIN'), undefined);
  assert.equal(saleWarning({ kind: 'sells', back: 0.95 }, 'COIN'), undefined);
  assert.match(saleWarning({ kind: 'sells', back: 0.7 }, 'COIN')!, /kostet bei COIN zusammen etwa 30 %/);
  assert.match(saleWarning({ kind: 'sells', back: 0.95, later: true }, 'COIN')!, /direkt nach dem Kauf nicht verkaufen, eine Stunde später ging es/);
  assert.match(saleWarning({ kind: 'fails', reason: 'x', sure: false }, 'COIN')!, /bei einer Falle geht es nie/);
  // 99.9 % are not "100 %", and nothing at all is
  assert.match(saleWarning({ kind: 'sells', back: 0.000999 }, 'COIN')!, /sind 99 % deines Geldes weg/);
  assert.match(saleWarning({ kind: 'sells', back: 0, later: true }, 'COIN')!, /sind 100 % deines Geldes weg/);
});
