// The runner of the app's bots with fakes for the wallet, the prices and the swaps: what each mode does, the limits,
// the emergency stop, failures, waiting for a rebalance and the price orders.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { AbiCoder, formatUnits, parseUnits } from 'ethers';
import { type BotSettings, type DcaBot, type GuardBot, type OrderBot, NATIVE } from '../src/bots.ts';
import { BotRunner, type BotRunnerHooks, botStateKey } from '../src/app/bot-runner.ts';
import type { Engine } from '../src/app/engine.ts';
import { LogBuffer } from '../src/app/engine.ts';
import { memoryStorage } from '../src/app/platform.ts';
import type { AppSettings } from '../src/app/settings.ts';
import { type SwapPlan, TradeError, type Trader } from '../src/app/trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import type { WalletHistory, WalletTx } from '../src/app/wallet-history.ts';

const WALLET = '0x00000000000000000000000000000000000000aa';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const TOKENS: Record<string, { symbol: string; decimals: number }> = {
  [USDC.toLowerCase()]: { symbol: 'USDC', decimals: 6 },
  [WETH.toLowerCase()]: { symbol: 'WETH', decimals: 18 },
};
const START = new Date(2026, 11, 16, 9, 0, 0).getTime();

let now = START;
const realNow = Date.now;
beforeEach(() => {
  now = START;
  Date.now = () => now;
});
afterEach(() => {
  Date.now = realNow;
});

interface World {
  runner: BotRunner;
  settings: AppSettings;
  storage: ReturnType<typeof memoryStorage>;
  log: LogBuffer;
  prices: Map<string, number>;
  balances: Map<string, bigint>;
  busy: Set<string>;
  reserved: Map<string, bigint>;
  /** Swaps asked for (prepareSwap) and sent (swap). */
  asked: { tokenIn?: string; tokenOut?: string; amount: string }[];
  sent: SwapPlan[];
  messages: string[];
  history: WalletTx[];
  /** Makes the next swaps lose this share of their value (1 = none). */
  quoteFactor: number;
  /** Error of the next prepareSwap calls. */
  failWith?: Error;
  /** Positions of the engine (status().slots), exits asked for and rebalance holds by slot. */
  slots: unknown[];
  exits: { id: string; to?: string; reason?: string }[];
  holds: Map<string, number | undefined>;
}

function makeWorld(bots: BotSettings[], options: { maxGasGwei?: number } = {}): World {
  const storage = memoryStorage();
  const log = new LogBuffer();
  const settings = { bots, chains: options.maxGasGwei ? { '8453': { maxGasGwei: options.maxGasGwei } } : {}, slots: [], running: true } as unknown as AppSettings;
  const world = {
    settings,
    storage,
    log,
    prices: new Map([
      [USDC.toLowerCase(), 1],
      [WETH.toLowerCase(), 3000],
    ]),
    balances: new Map<string, bigint>([
      ['native', parseUnits('1', 18)],
      [USDC.toLowerCase(), parseUnits('1000', 6)],
      [WETH.toLowerCase(), parseUnits('2', 18)],
    ]),
    busy: new Set<string>(),
    reserved: new Map<string, bigint>(),
    asked: [],
    sent: [],
    messages: [],
    history: [],
    quoteFactor: 1,
    slots: [],
    exits: [],
    holds: new Map(),
  } as unknown as World;
  const engine = {
    address: WALLET,
    sendLock: () => ({ readTag: 'latest', run: <T>(work: () => Promise<T>) => work() }),
    chainBusy: (chainId: string) => world.busy.has(chainId),
    positionTokensOn: () => world.reserved,
    status: () => ({ slots: world.slots }),
    exitPending: (id: string) => world.exits.some((exit) => exit.id === id),
    holdRebalance: (id: string, until: number | undefined) => world.holds.set(id, until),
    requestExit: (id: string, to?: string, reason?: string) => {
      world.exits.push({ id, to, reason });
      return 'Auflösen angefordert.';
    },
  } as unknown as Engine;
  const coder = AbiCoder.defaultAbiCoder();
  const provider = {
    // balanceOf of the tokens
    call: async (tx: { to: string }) => coder.encode(['uint256'], [world.balances.get(tx.to.toLowerCase()) ?? 0n]),
    getBalance: async () => world.balances.get('native') ?? 0n,
    getBlock: async () => ({ baseFeePerGas: parseUnits('0.01', 'gwei') }),
  };
  const oracle = {
    gasWethAddress: WETH,
    usd: async (address: string) => world.prices.get(address.toLowerCase()),
    isStable: (address: string) => address.toLowerCase() === USDC.toLowerCase(),
    learn: () => undefined,
  };
  const wallet = {
    requireEngine: () => engine,
    provider: () => provider,
    token: async (_chainId: string, address: string) => TOKENS[address.toLowerCase()] ?? null,
    oracle: async () => oracle,
    fees: async () => ({ tip: parseUnits('0.001', 'gwei'), maxFee: parseUnits('0.02', 'gwei') }),
  } as unknown as WalletHome;
  const refOf = (token: string | undefined) => {
    const address = token ?? WETH;
    return { address, ...TOKENS[address.toLowerCase()]! };
  };
  const trader = {
    prepareSwap: async (request: { tokenIn?: string; tokenOut?: string; amount: string; slippagePercent: number }): Promise<SwapPlan> => {
      world.asked.push(request);
      if (world.failWith) throw world.failWith;
      const tokenIn = refOf(request.tokenIn);
      const tokenOut = refOf(request.tokenOut);
      const amountIn = parseUnits(request.amount, tokenIn.decimals);
      const valueIn = Number(request.amount) * world.prices.get(tokenIn.address.toLowerCase())!;
      const out = (valueIn / world.prices.get(tokenOut.address.toLowerCase())!) * world.quoteFactor;
      const quoteOut = parseUnits(out.toFixed(tokenOut.decimals), tokenOut.decimals);
      return {
        chainId: '8453',
        via: 'pool',
        tokenIn,
        tokenOut,
        nativeIn: !request.tokenIn,
        nativeOut: !request.tokenOut,
        wrapIn: false,
        unwrapOut: false,
        amountIn,
        quoteOut,
        minOut: (quoteOut * 995n) / 1000n,
        slippagePercent: request.slippagePercent,
        symbolIn: request.tokenIn ? tokenIn.symbol : 'ETH',
        symbolOut: request.tokenOut ? tokenOut.symbol : 'ETH',
        wayLabel: 'Aero CL100',
        quotes: [],
        lines: ['Weg: Aero CL100'],
        warnings: [],
      };
    },
    swap: async (plan: SwapPlan) => {
      world.sent.push(plan);
      // the wallet changes like after the swap
      const inKey = plan.nativeIn ? 'native' : plan.tokenIn.address.toLowerCase();
      const outKey = plan.nativeOut ? 'native' : plan.tokenOut.address.toLowerCase();
      world.balances.set(inKey, (world.balances.get(inKey) ?? 0n) - plan.amountIn);
      world.balances.set(outKey, (world.balances.get(outKey) ?? 0n) + plan.quoteOut);
      return { hashes: [`0x${'1'.repeat(64)}`], swapHash: `0x${'2'.repeat(64)}`, received: plan.quoteOut };
    },
  } as unknown as Trader;
  const history = { add: (entry: WalletTx) => world.history.push(entry) } as unknown as WalletHistory;
  const hooks: BotRunnerHooks = {
    settings,
    contracts: {} as BotRunnerHooks['contracts'],
    storage,
    log,
    wallet,
    trader,
    vaults: {} as BotRunnerHooks['vaults'],
    vaultBook: {} as BotRunnerHooks['vaultBook'],
    poolDetails: {} as BotRunnerHooks['poolDetails'],
    history,
    finder: () => ({ pools: [], vaults: [] }) as unknown as ReturnType<BotRunnerHooks['finder']>,
    refreshFinder: () => undefined,
    notify: (title, text) => world.messages.push(`${title}: ${text}`),
    saveSettings: () => undefined,
    changed: () => undefined,
  };
  world.runner = new BotRunner(hooks);
  return world;
}

function dca(patch: Partial<DcaBot> = {}): DcaBot {
  return {
    id: 'bot-dca-1',
    kind: 'dca',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 100,
    maxDayUsd: 200,
    slippagePercent: 0.5,
    createdAt: START,
    tokenIn: USDC,
    tokenOut: WETH,
    amount: '50',
    everyHours: 24,
    maxPriceUsd: 0,
    dipBoost: false,
    ...patch,
  };
}

function order(patch: Partial<OrderBot> = {}): OrderBot {
  return {
    id: 'bot-order-1',
    kind: 'order',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 5000,
    maxDayUsd: 10_000,
    slippagePercent: 0.5,
    createdAt: START,
    type: 'take-profit',
    token: WETH,
    quote: USDC,
    priceUsd: 3500,
    trailPercent: 5,
    sellPercent: 50,
    buyAmount: '',
    ...patch,
  };
}

const usdc = (units: bigint) => Number(formatUnits(units, 6));

test('bot runner: the test mode works everything out and sends nothing', async () => {
  const world = makeWorld([dca({ mode: 'test' })]);
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.equal(world.asked.length, 1); // the swap was worked out with real quotes
  assert.equal(state.history[0]!.test, true);
  assert.match(state.history[0]!.text, /^Test: 50 USDC → WETH/);
  assert.equal(state.dayUsd, 0);
  // the schedule moves on as if it had bought
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  // the state is saved
  assert.ok(world.storage.get(botStateKey('bot-dca-1')));
  // the next pass waits for the next turn
  await world.runner.run();
  assert.equal(world.asked.length, 1);
});

test('bot runner: "Vorher fragen" proposes, waits, and sends only when confirmed', async () => {
  const world = makeWorld([dca({ mode: 'ask' })]);
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.pending!.title, /50 USDC → WETH/);
  assert.equal(world.runner.proposals().length, 1);
  assert.match(world.messages.at(-1)!, /Vorschlag: 50 USDC → WETH/);
  // the next pass does not ask again
  now += 60_000;
  await world.runner.run();
  assert.equal(world.asked.length, 1);
  // confirmed: worked out again with the prices of now and sent
  const steps: string[] = [];
  const text = await world.runner.confirm('bot-dca-1', (step) => steps.push(step));
  state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 1);
  assert.match(text, /50 USDC → 0,01666/);
  assert.equal(state.pending, undefined);
  assert.equal(state.dayActions, 1);
  assert.equal(state.dayUsd, 50);
  assert.equal(state.bought?.toFixed(6), '0.016667');
  assert.equal(world.history[0]!.kind, 'swap');
  await assert.rejects(world.runner.confirm('bot-dca-1', () => undefined), /nicht mehr offen/);
});

test('bot runner: an unanswered proposal lapses after an hour, a dropped one waits for the next turn', async () => {
  const world = makeWorld([dca({ mode: 'ask' })]);
  await world.runner.run();
  now += 61 * 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.pending, undefined);
  assert.match(state.history[0]!.text, /ohne Antwort verfallen/);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.equal(world.sent.length, 0);
});

test('bot runner: "Jetzt prüfen" before the planned turn is an extra run and keeps the turn', async () => {
  const world = makeWorld([dca()]);
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  const planned = START + 24 * 3_600_000;
  assert.equal(world.runner.state('bot-dca-1').nextAt, planned);
  // an hour later the user buys once more by hand: the next turn stays tomorrow at 9:00
  now += 3_600_000;
  await world.runner.checkNow('bot-dca-1');
  assert.equal(world.sent.length, 2);
  assert.equal(world.runner.state('bot-dca-1').nextAt, planned);
  // in the mode "ask" such a proposal may lapse: the turn stays as well
  const bot = world.runner.find('bot-dca-1')!;
  world.runner.update({ ...bot, mode: 'ask' });
  await world.runner.run(); // a changed bot plans anew from now: it proposes
  const state = world.runner.state('bot-dca-1');
  assert.ok(state.pending);
  const turn = state.nextAt!;
  world.runner.dismiss('bot-dca-1');
  assert.equal(state.nextAt, turn + 24 * 3_600_000, 'a proposal of the turn: the next turn');
  now += 2 * 3_600_000;
  await world.runner.checkNow('bot-dca-1');
  assert.ok(world.runner.state('bot-dca-1').pending);
  world.runner.dismiss('bot-dca-1');
  assert.equal(world.runner.state('bot-dca-1').nextAt, turn + 24 * 3_600_000, 'an early proposal leaves the turn');
});

test('bot runner: "Automatisch" sends within the limits of an action and of the day', async () => {
  const world = makeWorld([dca({ amount: '150', maxTradeUsd: 100, maxDayUsd: 150, everyHours: 1 })]);
  await world.runner.run();
  // cut to the limit of an action (a little below, for rounding)
  assert.equal(world.sent.length, 1);
  assert.ok(usdc(world.sent[0]!.amountIn) > 99.8 && usdc(world.sent[0]!.amountIn) <= 100, String(usdc(world.sent[0]!.amountIn)));
  // an hour later: only what is left of the day (≈ 50 $)
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.ok(usdc(world.sent[1]!.amountIn) > 49.8 && usdc(world.sent[1]!.amountIn) <= 50.1, String(usdc(world.sent[1]!.amountIn)));
  // then the day is used up: the bot says so once and waits
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  const state = world.runner.state('bot-dca-1');
  assert.match(state.note!, /Limit des Sparplans erreicht/);
  const told = world.messages.filter((message) => /Limit/.test(message)).length;
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.messages.filter((message) => /Limit/.test(message)).length, told);
});

test('bot runner: emergency stop, a rebalance on the chain and the gas limit hold the bots back', async () => {
  const world = makeWorld([dca()]);
  world.runner.setHalted(true);
  assert.equal(await world.runner.run(), undefined);
  assert.equal(world.asked.length, 0);
  await assert.rejects(world.runner.checkNow('bot-dca-1'), /Not-Aus/);
  world.runner.setHalted(false);
  // a rebalance is open on Base: its tokens lie in the wallet, the bot waits a minute
  world.busy.add('8453');
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /Rebalance/);
  assert.equal(state.retryAt, now + 60_000);
  world.busy.clear();
  now += 61_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  // gas above the chain's limit (0,005 gwei, the block has 0,01): a savings plan waits
  const dear = makeWorld([dca()], { maxGasGwei: 0.005 });
  await dear.runner.run();
  state = dear.runner.state('bot-dca-1');
  assert.equal(dear.sent.length, 0);
  assert.match(state.note!, /Gas gerade zu teuer/);
});

test('bot runner: never the rest a position keeps in the wallet, and never a swap that loses value', async () => {
  const world = makeWorld([dca({ amount: '50' })]);
  // 980 of the 1000 USDC belong to a position bot's rest
  world.reserved.set(USDC.toLowerCase(), parseUnits('980', 6));
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /Zu wenig USDC für den Kauf \(20 von 50\)/);
  assert.equal(state.failures, 0); // not a failure
  assert.equal(world.messages.filter((message) => /Zu wenig/.test(message)).length, 1);
  // a swap that would lose 5 %: refused (2 % allowed with a slippage of 0,5 %)
  const lossy = makeWorld([dca()]);
  lossy.quoteFactor = 0.95;
  await lossy.runner.run();
  state = lossy.runner.state('bot-dca-1');
  assert.equal(lossy.sent.length, 0);
  assert.equal(state.failures, 1);
  assert.match(state.lastError!, /weniger Wert.*Der Bot tauscht nicht/);
});

test('bot runner: five failures in a row switch a bot off and say so', async () => {
  const world = makeWorld([dca()]);
  world.failWith = new Error('RPC antwortet nicht');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await world.runner.checkNow('bot-dca-1');
    assert.equal(world.runner.state('bot-dca-1').failures, attempt);
  }
  const bot = world.runner.find('bot-dca-1')!;
  assert.equal(bot.enabled, false);
  assert.match(world.messages.at(-1)!, /Nach 5 Fehlern in Folge ausgeschaltet: RPC antwortet nicht/);
  // waiting after a failure: 5 min, then longer
  const other = makeWorld([dca()]);
  other.failWith = new TradeError('Kein Pool für USDC → WETH.');
  await other.runner.run();
  assert.equal(other.runner.state('bot-dca-1').retryAt, now + 5 * 60_000);
  other.failWith = undefined;
  now += 60_000;
  await other.runner.run();
  assert.equal(other.sent.length, 0); // still waiting
  // switched on again by the user: the count starts anew
  world.runner.setEnabled('bot-dca-1', true);
  assert.equal(world.runner.state('bot-dca-1').failures, 0);
});

test('bot runner: a take-profit order arms, fires at the second check and sells its share of the wallet', async () => {
  const world = makeWorld([order()]);
  await world.runner.run();
  assert.match(world.runner.state('bot-order-1').note!, /^WETH 3\.000,00 \$ · verkauft ab 3\.500,00 \$$/);
  // the price is wanted again soon only once it held
  world.prices.set(WETH.toLowerCase(), 3600);
  now += 60_000;
  const wanted = await world.runner.run();
  assert.equal(wanted, 20);
  assert.equal(world.sent.length, 0);
  now += 20_000;
  await world.runner.run();
  // 50 % of 2 WETH, into USDC
  assert.equal(world.sent.length, 1);
  assert.equal(formatUnits(world.sent[0]!.amountIn, 18), '1.0');
  assert.equal(world.sent[0]!.tokenOut.symbol, 'USDC');
  const state = world.runner.state('bot-order-1');
  assert.equal(state.done, true);
  assert.match(state.note!, /Ausgeführt bei 3\.600,00 \$/);
  // done: nothing more
  now += 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
});

test('bot runner: a stop-loss sells even when gas is above the limit; an alarm only reports', async () => {
  const world = makeWorld([order({ type: 'stop-loss', priceUsd: 2900, sellPercent: 100 }), order({ id: 'bot-order-2', type: 'alarm-below', priceUsd: 2950 })], {
    maxGasGwei: 0.005,
  });
  world.prices.set(WETH.toLowerCase(), 2800);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  // 2 WETH ≈ 5.600 $: the first sale stops at the limit of an action (5.000 $), the rest follows at the next pass
  assert.equal(world.sent.length, 1);
  assert.ok(Math.abs(Number(formatUnits(world.sent[0]!.amountIn, 18)) - 4995 / 2800) < 0.001);
  assert.equal(world.runner.state('bot-order-1').done, undefined);
  now += 20_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(world.sent[0]!.amountIn + world.sent[1]!.amountIn, parseUnits('2', 18));
  assert.equal(world.runner.state('bot-order-1').done, true);
  const alarm = world.runner.state('bot-order-2');
  assert.equal(alarm.done, true);
  assert.ok(world.messages.some((message) => /Preisalarm unter: WETH kostet 2\.800,00 \$/.test(message)));
});

test('bot runner: a gas guard buys the gas coin with the stablecoin when it runs low', async () => {
  const world = makeWorld([
    { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 5, targetUsd: 20, maxTradeUsd: 25, maxDayUsd: 60 } as BotSettings,
  ]);
  // 0,001 ETH = 3 $ (below 5 $): buy 17 $ of ETH
  world.balances.set('native', parseUnits('0.001', 18));
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.symbolIn, 'USDC');
  assert.equal(world.sent[0]!.nativeOut, true);
  assert.equal(usdc(world.sent[0]!.amountIn), 17);
  assert.equal(world.asked[0]!.tokenOut, undefined);
  assert.notEqual(world.asked[0]!.tokenIn, NATIVE);
});

test('bot runner: a dropped order proposal starts over; a confirmation that no longer holds is no failure', async () => {
  const world = makeWorld([order({ mode: 'ask' })]);
  world.prices.set(WETH.toLowerCase(), 3600);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  let state = world.runner.state('bot-order-1');
  assert.match(state.pending!.title, /1 WETH → USDC verkaufen/);
  world.runner.dismiss('bot-order-1');
  state = world.runner.state('bot-order-1');
  assert.deepEqual([state.pending, state.orderLeft, state.armedAt], [undefined, undefined, undefined]);
  assert.equal(state.retryAt, now + 3_600_000);
  assert.match(state.history[0]!.text, /Vorschlag verworfen/);
  // an hour later the condition must hold at two checks again
  now += 3_600_000 + 1000;
  await world.runner.run();
  assert.equal(world.runner.state('bot-order-1').pending, undefined);
  now += 20_000;
  await world.runner.run();
  assert.ok(world.runner.state('bot-order-1').pending);
  // the price fell back before the user confirmed: nothing sent, no failure counted
  world.prices.set(WETH.toLowerCase(), 3400);
  now += 5000;
  await assert.rejects(world.runner.confirm('bot-order-1', () => undefined), /Die Bedingung gilt nicht mehr/);
  state = world.runner.state('bot-order-1');
  assert.equal(world.sent.length, 0);
  assert.equal(state.failures, 0);
});

function guardBot(patch: Partial<GuardBot> = {}): GuardBot {
  return {
    id: 'bot-guard-1',
    kind: 'guard',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 1e9,
    maxDayUsd: 1e9,
    slippagePercent: 0.5,
    createdAt: START,
    slotId: 'pos-8453-7',
    pair: 'WETH/USDC',
    trigger: 'price',
    token: WETH,
    other: USDC,
    priceUsd: 2900,
    trailPercent: 10,
    sell: true,
    ...patch,
  };
}

/** A WETH/USDC position of the engine, as status() shows it: 0.5 WETH and 1,500 USDC. */
function positionSlot(patch: Record<string, unknown> = {}) {
  return {
    id: 'pos-8453-7',
    chainId: '8453',
    label: '#7',
    busy: false,
    bot: {
      position: {
        tokenAddresses: [WETH, USDC],
        token0: 'WETH',
        token1: 'USDC',
        amount0: 0.5,
        amount1: 1500,
        fees0: 0,
        fees1: 0,
        usd0: 3000,
        usd1: 1,
        empty: false,
        inWallet: true,
        updatedAt: START,
        ...patch,
      },
    },
  };
}

test('bot runner: the protection holds a rebalance back once its limit is reached and closes the position at the next check', async () => {
  const world = makeWorld([guardBot()], { maxGasGwei: 0.005 });
  world.slots = [positionSlot()];
  await world.runner.run();
  assert.equal(world.runner.state('bot-guard-1').note, 'WETH 3.000,00 $ · löst bei 2.900,00 $ oder darunter aus');
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  // below the limit: armed, the position's automatic rebalance waits, nothing closed yet
  world.prices.set(WETH.toLowerCase(), 2800);
  now += 60_000;
  const wanted = await world.runner.run();
  assert.equal(wanted, 20);
  assert.equal(world.holds.get('pos-8453-7'), now + 3 * 60_000);
  assert.equal(world.exits.length, 0);
  // confirmed at the next check, also with gas above the chain's limit: closed into USDC, no limits counted
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.exits, [{ id: 'pos-8453-7', to: USDC, reason: 'Positions-Schutz: Kurs-Grenze, WETH 2.800,00 $' }]);
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  const state = world.runner.state('bot-guard-1');
  assert.equal(state.done, true);
  assert.match(state.history[0]!.text, /^WETH\/USDC wird aufgelöst \(Kurs-Grenze, WETH 2\.800,00 \$\), WETH wird in USDC getauscht\.$/);
  assert.equal(state.history[0]!.usd, 2900);
  assert.ok(world.messages.some((message) => message.startsWith('Positions-Schutz · Base: WETH/USDC wird aufgelöst')));
  assert.equal(world.sent.length, 0, 'der Bot tauscht nicht selbst: das Auflösen macht der Rebalancer');
  // done: nothing more
  now += 60_000;
  await world.runner.run();
  assert.equal(world.exits.length, 1);
});

test('bot runner: the protection in the test mode only says when it would close; trailing; gone positions end it', async () => {
  const world = makeWorld([guardBot({ mode: 'test', trigger: 'trailing', priceUsd: 0 }), guardBot({ id: 'bot-guard-2', slotId: 'pos-8453-9' })]);
  world.slots = [positionSlot()];
  await world.runner.run();
  world.prices.set(WETH.toLowerCase(), 3500);
  now += 60_000;
  await world.runner.run();
  // 10 % below the highest price (3.500 $): 3.150 $
  world.prices.set(WETH.toLowerCase(), 3100);
  now += 60_000;
  await world.runner.run();
  assert.equal(world.holds.get('pos-8453-7'), undefined, 'im Testmodus wartet kein Rebalance');
  now += 20_000;
  await world.runner.run();
  const state = world.runner.state('bot-guard-1');
  assert.equal(world.exits.length, 0);
  assert.equal(state.done, true);
  assert.match(state.history[0]!.text, /^Test: WETH\/USDC auflösen \(Nachlaufender Schutz, WETH 3\.100,00 \$\)$/);
  assert.match(state.note!, /Im Testmodus ausgelöst bei 3\.100,00 \$: die Position bleibt/);
  // „Bearbeiten“ starts it again (here: automatic)
  world.runner.update(guardBot({ mode: 'auto', trigger: 'trailing', priceUsd: 0 }));
  const again = world.runner.state('bot-guard-1');
  assert.equal(again.done, undefined);
  assert.equal(again.peakUsd, undefined);
  // the second protection watches a position that is not in the app (any more)
  const gone = world.runner.state('bot-guard-2');
  assert.equal(gone.done, true);
  assert.match(gone.note!, /nicht mehr in der App/);
});

test('bot runner: a proposal of the protection keeps the rebalance waiting; a dropped one lets it go on', async () => {
  const world = makeWorld([guardBot({ mode: 'ask' })]);
  world.slots = [positionSlot()];
  world.prices.set(WETH.toLowerCase(), 2800);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  const state = world.runner.state('bot-guard-1');
  assert.match(state.pending!.title, /^WETH\/USDC auflösen \(Kurs-Grenze, WETH 2\.800,00 \$\)$/);
  assert.ok(state.pending!.lines.some((line) => line.includes('tauscht WETH in USDC')));
  assert.equal(world.holds.get('pos-8453-7'), state.pending!.expiresAt);
  world.runner.dismiss('bot-guard-1');
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  assert.equal(world.runner.state('bot-guard-1').retryAt, now + 3_600_000);
  assert.equal(world.exits.length, 0);
});
