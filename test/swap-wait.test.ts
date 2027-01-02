// The EVM bot and a swap that costs too much (src/rebalancer.ts with src/swap-guard.ts): nothing goes out, every half minute
// range and swap are planned anew, and it goes on by itself once the swap is cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CONTRACTS } from '../src/app/settings.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, emptyState } from '../src/state.ts';

const START = 1_800_000_000_000;
const Q96 = 2n ** 96n;
// USDC and EURC on Base; at the price 1 for short numbers
const [USDC, EURC] = [
  { symbol: 'USDC', decimals: 6, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
  { symbol: 'EURC', decimals: 6, address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42' },
];
const META = { address: `0x${'aB'.repeat(20)}`, token0: EURC, token1: USDC, tickSpacing: 1, key: 1 };
/** Above its range: all of it is USDC (about 750). */
const POSITION = { tokenId: 7n, tickLower: -30, tickUpper: -10, liquidity: 750_000_000_000n, tokensOwed0: 0n, tokensOwed1: 0n };

/** `own`: what the pool itself gives of each dollar put in; `others`: an aggregator, which may be silent. */
function bench(slippagePercent = 0.5) {
  const world: { own: number; others?: number; broken?: boolean } = { own: 1 };
  const [logs, told, asked, sent] = [[] as string[], [] as string[], [] as bigint[], [] as { to: string; label: string }[]];
  const state: BotState = { ...emptyState(), tokenId: '7' };
  const out = { log: (text: string) => logs.push(text), warn: (text: string) => logs.push(text), notify: async (text: string) => void told.push(text) };
  const give = (amount: bigint, share: number) => BigInt(Math.round(Number(amount) * share));
  const built: { minOut: bigint; slippage: number }[] = [];
  const aggregator = {
    id: 'kyber',
    name: 'KyberSwap',
    supports: () => true,
    route: async (_chain: string, _in: string, _out: string, amountIn: bigint) => (world.others === undefined ? undefined : { amountIn, amountOut: give(amountIn, world.others), gas: 200_000n }),
    build: async (route: { amountOut: bigint }, expect: { minOut: bigint }, slippage: number) => {
      built.push({ minOut: expect.minOut, slippage });
      if (world.broken) throw new Error('kein Bau');
      return { to: 'aggregator', data: '0x', value: 0n, amountOut: route.amountOut, minOut: expect.minOut };
    },
  };
  const bot = new Rebalancer(
    { dex: 'uniswap-v3', compoundHours: 24, ...DEFAULT_CONTRACTS, slippagePercent, range: { below: 0.1, above: 0.1 } } as never,
    { chainId: 8453n, chainName: 'Base', provider: {} } as never,
    { save: () => undefined } as never,
    out as never,
    `0x${'11'.repeat(20)}`,
    { aggregators: [aggregator] } as never,
  );
  const pool = { sqrtPriceX96: Q96, tick: 0, fee: 100 };
  Object.assign(bot, {
    state,
    aggregators: [aggregator],
    poolMeta: async () => META,
    readPool: async () => pool,
    leftoverWorth: async () => ({ value: 100, gas: 0.01 }),
    waitsForPrice: async () => false,
    ensureSpender: async () => undefined,
    ensureAllowance: async () => undefined,
    deadline: async () => 0n,
    quote: async (_meta: object, _side: boolean, amountIn: bigint) => (asked.push(amountIn), { amountOut: give(amountIn, world.own), sqrtPriceX96After: Q96 }),
    sendSwap: async (_rb: object, _kind: string, label: string, request: { to: string }) => (sent.push({ to: request.to, label }), {}),
    complete: async (rb: { step: string }) => void (rb.step = 'mint'),
  });
  return { bot: bot as never as Inner, state, world, logs, told, asked, sent, built, pool };
}
type Inner = Pick<Rebalancer, 'status' | 'resume'> & {
  manualRequested: boolean;
  waitsForSwap(position: object, meta: object, pool: object, now: number, manual: boolean): Promise<boolean>;
  stepSwap(rb: object): Promise<void>;
};

test('the swap of a rebalance would cost 1 %: the position stays as it is, the card says why, and it goes on once it is cheap', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, state, world, logs, told, asked, pool } = bench();
  const look = (seconds: number, manual = false) => bot.waitsForSwap(POSITION, META, pool, START + seconds * 1000, manual);
  world.own = 0.99;
  assert.equal(await look(0), true);
  assert.ok(Number(asked[0]) > 360e6 && Number(asked[0]) < 385e6, `die Hälfte wird getauscht: ${asked[0]}`);
  assert.equal(bot.status().swapDoubt, 'Der Tausch würde gerade 1,0 % kosten (Price Impact und Gebühr), höchstens 0,11 % sind erlaubt');
  assert.match(logs[0]!, /ich sehe alle 30 Sekunden nach und stelle sie neu auf, sobald es günstig geht\.$/);
  for (let seconds = 30; seconds <= 1_200; seconds += 30) assert.equal(await look(seconds), true);
  assert.equal(told.length, 1, 'eine Meldung, wenn es länger dauert');
  // somebody else does it without a loss
  world.others = 0.9998;
  assert.equal(await look(1_230), false);
  assert.deepEqual([state.swapDoubt, bot.status().swapDoubt], [undefined, undefined]);
  world.others = undefined;
  assert.equal(await look(1_260), true);
  world.own = 0.9995;
  assert.equal(await look(1_290), false);
});

test('by hand nothing goes out at such a price either, and a message says so', async () => {
  const { bot, world, told, pool } = bench();
  world.own = 0.97;
  bot.manualRequested = true;
  assert.equal(await bot.waitsForSwap(POSITION, META, pool, START, true), true);
  assert.equal(bot.manualRequested, false);
  assert.match(told[0]!, /^⏸ Position #7 \(EURC\/USDC\) nicht neu aufgestellt\. Der Tausch würde gerade 3,0 % kosten/);
});

test('others give clearly more than the pool: its price was pushed, no stablecoin position goes there', async () => {
  const { bot, world, pool } = bench();
  world.others = 1.01;
  assert.equal(await bot.waitsForSwap(POSITION, META, pool, START, false), true);
  assert.equal(bot.status().swapDoubt, 'Der Preis im Pool liegt 1,0 % neben dem, was andere zahlen');
});

const midway = () => ({ oldTokenId: '7', pool: META.address, step: 'swap', budget0: '0', budget1: '750000000' }) as unknown as NonNullable<BotState['rebalance']>;

test('in the middle of a rebalance: no bad swap in the own pool when the aggregator is silent or fails; range and swap anew every 30 seconds', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, state, world, sent, told, built, pool } = bench();
  const rb = midway();
  state.rebalance = rb;
  world.own = 0.99;
  await bot.stepSwap(rb);
  assert.deepEqual([sent, rb.step, rb.retryAt], [[], 'swap', START + 30_000]);
  assert.match(rb.retryReason!, /^Der Tausch würde gerade 1,0 % kosten/);
  // "go on now" looks sooner, it allows nothing
  bot.resume();
  await bot.stepSwap(rb);
  assert.deepEqual(sent, []);
  // the aggregator has a good way, but its transaction does not get built: the own pool is no way out, and it is asked again
  Object.assign(world, { others: 0.9999, broken: true });
  context.mock.timers.tick(301_000);
  await bot.stepSwap(rb);
  assert.deepEqual([sent, rb.step, rb.routeTried], [[], 'swap', undefined]);
  assert.match(told[0]!, /^⏸ Rebalance von Position #7 \(EURC\/USDC\) wartet: .* ich plane alle 30 Sekunden Range und Tausch neu/);
  // the price moved meanwhile: the range is planned around the one of now
  const before = [rb.tickLower, rb.tickUpper];
  Object.assign(pool, { tick: 40, sqrtPriceX96: BigInt(Math.round(1.0001 ** 20 * 2 ** 48)) * 2n ** 48n });
  Object.assign(world, { others: 0.9999 * 1.0001 ** -40, own: 0.99 * 1.0001 ** -40, broken: false });
  await bot.stepSwap(rb);
  assert.deepEqual([sent.map(({ to }) => to), rb.step, rb.swapDoubt === undefined || rb.step === 'mint'], [['aggregator'], 'mint', true]);
  assert.notDeepEqual([rb.tickLower, rb.tickUpper], before);
  // what may be lost between offer and block: what is left of the limit and a hair, not half a percent
  assert.ok(built.at(-1)!.slippage < 0.17, `${built.at(-1)!.slippage}`);
});

test('the best offer of an aggregator beats the own pool and is too dear all the same: nothing goes out', async () => {
  const { bot, state, world, sent, built } = bench();
  const rb = midway();
  state.rebalance = rb;
  Object.assign(world, { own: 0.97, others: 0.995 });
  await bot.stepSwap(rb);
  assert.deepEqual([sent, built, rb.step], [[], [], 'swap']);
  assert.match(rb.retryReason!, /^Der Tausch würde gerade 0,50 % kosten/);
});

test('a cheap swap in the own pool goes out as before, with a tight minimum', async () => {
  const { bot, state, world, sent } = bench();
  const rb = midway();
  state.rebalance = rb;
  world.own = 0.9999;
  await bot.stepSwap(rb);
  assert.deepEqual([sent.length, rb.step], [1, 'mint']);
  const [, paid, least] = /Tausche ([\d.,]+) USDC gegen mindestens ([\d.,]+) EURC/.exec(sent[0]!.label)!.map((text) => Number(text.replace('.', '').replace(',', '.')));
  assert.ok(least! / paid! > 0.998, sent[0]!.label);
});

test('a compound or a top-up does not swap at such a price: what fits goes in, the rest waits in the wallet', async () => {
  const { bot, state, world, sent, logs } = bench();
  const rb = Object.assign(midway(), { kind: 'compound', tickLower: -10, tickUpper: 10, newTokenId: '7' });
  Object.assign(bot, { heldValue: async () => 0 });
  state.rebalance = rb;
  world.own = 0.98;
  await bot.stepSwap(rb);
  assert.deepEqual([sent, rb.step, rb.retryAt], [[], 'increase', undefined]);
  assert.match(logs.at(-1)!, /Ich tausche nicht und zahle ein, was ohne den Tausch passt/);
});

test('closing by hand into one token: at most 1 % for stablecoins, else it stays in the wallet; a protection gets out at up to 5 %', async () => {
  for (const [share, reason, swapped] of [[0.995, undefined, true], [0.985, undefined, false], [0.97, 'Kurs unter 0,98 $', true], [0.94, 'Kurs unter 0,98 $', false]] as const) {
    const { bot, state, world, sent, logs } = bench();
    const rb = Object.assign(midway(), { kind: 'exit', exitTo: EURC.address, exitReason: reason });
    Object.assign(bot, { balances: async () => [0n, 750_000_000n], elsewhere: async () => ({ silent: false }), afterPayoutSwap: async () => void (rb.step = 'stake') });
    state.rebalance = rb;
    world.own = share;
    await (bot as unknown as { stepExitSwap(rb: object): Promise<void> }).stepExitSwap(rb);
    assert.equal(sent.length, swapped ? 1 : 0, `${share} ${reason}`);
    if (!swapped) assert.match(logs.at(-1)!, /ist zu dünn, um 750 USDC zu tauschen .* USDC bleibt im Wallet/);
  }
});

test('a reward is not swapped far below what it is worth', async () => {
  const { bot } = bench();
  const AERO = { symbol: 'AERO', decimals: 18, address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631' };
  const usd = { [AERO.address]: 1 as number | undefined, [USDC.address]: 1 };
  Object.assign(bot, { oracle: { usd: async (address: string) => usd[address] } });
  const loss = (out: bigint) => (bot as unknown as { rewardLoss(...args: unknown[]): Promise<number | undefined> }).rewardLoss(AERO, 10n ** 20n, USDC, out);
  assert.equal(await loss(98_000_000n), undefined);
  assert.ok(Math.abs((await loss(90_000_000n))! - 10) < 1e-9);
  usd[AERO.address] = undefined;
  assert.equal(await loss(1n), undefined, 'ohne Kurs wie bisher');
});
