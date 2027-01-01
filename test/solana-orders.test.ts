// Savings plans and price orders on Solana: the bot runner with the real SolanaBotWallet over a wallet and a trader
// played by the test (balances, Jupiter's prices, swaps, what a node knows of a signature).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { type BotSettings, type DcaBot, type GasBot, NATIVE, type OrderBot, type YieldBot, checkBot } from '../src/bots.ts';
import { SOLANA_RELAY_ID } from '../src/chains.ts';
import { NATIVE_SOL, USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import { SolanaSendError } from '../src/solana/rpc.ts';
import { BotRunner, type BotRunnerHooks, botStateKey } from '../src/app/bot-runner.ts';
import { silence } from '../src/app/chain-error.ts';
import { LogBuffer } from '../src/app/engine.ts';
import { memoryStorage } from '../src/app/platform.ts';
import type { AppSettings } from '../src/app/settings.ts';
import { SolanaBotWallet } from '../src/app/solana-bot.ts';
import { OWN_SIGNATURE, SolanaRefusedError, SolanaSwapError, type SolanaSwapPlan, type SolanaTrader } from '../src/app/solana-swap.ts';
import type { SolanaWallet } from '../src/app/solana-wallet.ts';
import { NoConnectionError } from '../src/no-connection.ts';

const SPYX = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
const JLUSDC = '9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D';
const FACTOR = 1.01;
const START = new Date(2026, 11, 22, 9, 0, 0).getTime();
let now = START;
const realNow = Date.now;
beforeEach(() => {
  now = START;
  Date.now = () => now;
});
afterEach(() => {
  Date.now = realNow;
});

const TAKING = 'So1TaKingFeeMint1111111111111111111111111111';
const COINS: Record<string, { symbol: string; decimals: number; uiMultiplier?: number; transferFeeBps?: number }> = {
  [NATIVE_SOL]: { symbol: 'SOL', decimals: 9 },
  [USDC_MINT]: { symbol: 'USDC', decimals: 6 },
  [SPYX]: { symbol: 'SPYx', decimals: 8, uiMultiplier: FACTOR },
  [JLUSDC]: { symbol: 'jlUSDC', decimals: 6 },
};

function makeWorld(bots: BotSettings[], storage = memoryStorage()) {
  const world = {
    storage,
    balances: new Map<string, bigint>([
      [NATIVE_SOL, 1_000_000_000n],
      [USDC_MINT, 500_000_000n],
    ]),
    prices: new Map<string, number>([
      [WSOL_MINT, 100],
      [USDC_MINT, 1],
      [SPYX, 700],
      [JLUSDC, 1.05],
    ]),
    /** Percent a year Jupiter Lend pays for USDC (undefined: it does not take it). */
    lend: 4 as number | undefined,
    reserved: new Map<string, bigint>(),
    working: false,
    offline: false,
    plans: [] as SolanaSwapPlan[],
    swaps: 0,
    height: 1_000,
    /** What the node says about signatures (status), and about old transactions. */
    status: new Map<string, { confirmed: boolean; err: unknown }>(),
    landed: new Map<string, { err: unknown }>(),
    /** Only traders sell what is asked for: open, closed (hours of the exchange), or not at all. */
    traders: undefined as 'open' | 'closed' | undefined,
    /** Jupiter refuses ("too many requests") while this says so. */
    busyFor: undefined as ((mint: string) => boolean) | undefined,
    /** Tokens nobody names a price of. */
    unpriced: new Set<string>(),
    /** What the offer says it moves the price by (percent), and the sources that gave no offer. */
    impact: undefined as number | undefined,
    failed: [] as { source: string; error: string; silent?: true }[],
    /** What the services that trade answer: nothing, or that there is no way; for the offer or for the transaction of it. */
    services: undefined as { silent: boolean; at: 'offer' | 'check' } | undefined,
    /** Tokens only traders sell that are closed now. */
    closed: new Set<string>(),
    /** What the chain knows of trades with a trader, by the wallet's own signature. */
    traded: new Map<string, { signature: string; err: unknown }>(),
    /** The next swap: "crash" ends the app after the transaction was signed, "expired" never gets into a block. */
    next: undefined as 'crash' | 'expired' | undefined,
    messages: [] as string[],
    history: [] as { chainId: string; title: string; hash?: string }[],
  };
  const answer = async <T>(value: T): Promise<T> => {
    if (world.offline) throw new Error('solana-rpc.publicnode.com antwortet mit HTTP 0');
    return value;
  };
  const wallet = {
    address: 'Wa11et',
    rpc: {
      mintInfo: (mint: string) => answer(COINS[mint] ? { program: 'p', decimals: COINS[mint]!.decimals, uiMultiplier: COINS[mint]!.uiMultiplier, transferFeeBps: COINS[mint]!.transferFeeBps } : undefined),
      blockHeight: () => answer(world.height),
      status: (signature: string) => answer(world.status.get(signature)),
      landed: (signature: string) => answer(world.landed.get(signature)),
    },
    tokens: {
      lend: () => answer(world.lend === undefined ? [] : [{ mint: JLUSDC, symbol: 'jlUSDC', asset: USDC_MINT, assetSymbol: 'USDC', apy: world.lend, rewardApy: 0, total: 3e8, withdrawable: 5e7, sharePrice: 1.05 }]),
      info: (mints: string[]) => answer(new Map(mints.filter((mint) => world.prices.has(mint) && !world.unpriced.has(mint)).map((mint) => [mint, { mint, symbol: COINS[mint]?.symbol ?? 'SOL', usdPrice: world.prices.get(mint) }]))),
    },
    balances: () => answer({ holdings: [...world.balances].map(([mint, amount]) => ({ mint, amount, ...COINS[mint]! })) }),
  } as unknown as SolanaWallet;
  const priceOf = (mint: string) => world.prices.get(mint === NATIVE_SOL ? WSOL_MINT : mint)! * (COINS[mint]!.uiMultiplier ?? 1);
  const trader = {
    prepare: async (holding: { mint: string }, outMint: string, amount: bigint, slippageBps: number): Promise<SolanaSwapPlan> => {
      const [a, b] = [COINS[holding.mint]!, COINS[outMint]!];
      if (world.busyFor?.(outMint)) throw new SolanaSwapError('Kein Angebot: Jupiter HTTP 429; Raydium HTTP 429');
      if (world.services?.at === 'offer') throw new SolanaSwapError('Kein Angebot: Jupiter …', world.services.silent ? silence(new NoConnectionError('Jupiter antwortet gerade nicht')) : {});
      if (world.traders === 'closed' || world.closed.has(outMint)) throw Object.assign(new SolanaSwapError('Nur Händler, und die handeln gerade nicht.'), { closed: true });
      const out = BigInt(Math.floor(((Number(amount) / 10 ** a.decimals) * priceOf(holding.mint) * 10 ** b.decimals * 0.999) / priceOf(outMint)));
      const plan = { input: { mint: holding.mint, ...a, amount }, output: { mint: outMint, ...b, program: 'p' }, slippageBps, quotes: [{ source: 'jupiter', outAmount: out, minOut: (out * 995n) / 1000n, route: 'Orca', data: 0, ...(world.impact === undefined ? {} : { priceImpactPct: world.impact }) }], failed: world.failed, at: now } as unknown as SolanaSwapPlan;
      // (the price of a token without a pool is an old one: the offer brings the market's value)
      if (world.traders === 'open') Object.assign(plan.quotes[0]!, { source: 'traders', outAmount: (out * 9n) / 10n, usd: { in: 70, out: 69.8 } });
      world.plans.push(plan);
      return plan;
    },
    swap: async (plan: SolanaSwapPlan, _status: unknown, onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void) => {
      if (world.services?.at === 'check') throw new SolanaRefusedError('Der Weg …, getauscht ist nichts.', ['jupiter'], world.services.silent ? silence(new NoConnectionError('Jupiter antwortet gerade nicht')) : {});
      const signature = `${plan.quotes[0]!.source === 'traders' ? OWN_SIGNATURE : ''}sig${++world.swaps}`;
      const received = plan.quotes[0]!.outAmount;
      onSigned?.({ signature, lastValidBlockHeight: world.height + 150, received });
      const what = world.next;
      world.next = undefined;
      if (what === 'expired') throw new SolanaSendError('Die Transaktion kam nicht rechtzeitig in einen Block (abgelaufen). Es wurde nichts ausgeführt.', true);
      world.balances.set(plan.input.mint, world.balances.get(plan.input.mint)! - plan.input.amount);
      world.balances.set(plan.output.mint, (world.balances.get(plan.output.mint) ?? 0n) + received);
      if (what === 'crash') await new Promise(() => undefined); // the app ends here
      return { signature, source: plan.quotes[0]!.source, received, costLamports: 5000n };
    },
    find: (sent: string) => answer(world.traded.get(sent)),
  } as unknown as SolanaTrader;
  const solanaWallet = new SolanaBotWallet(() => ({ wallet, trader }), {
    reserved: (mint: string) => world.reserved.get(mint) ?? 0n,
    working: () => world.working,
  });
  const engine = { address: '0x00000000000000000000000000000000000000aa', chainBusy: () => false, chainWaitsForGas: () => false, status: () => ({ slots: [], ended: [] }) };
  const hooks = {
    settings: { bots, chains: {}, slots: [], running: true } as unknown as AppSettings,
    contracts: {},
    storage,
    log: new LogBuffer(),
    wallet: { requireEngine: () => engine, provider: () => ({ send: async () => '0x10' }), oracle: async () => undefined },
    history: { add: (entry: { chainId: string; title: string; hash?: string }) => world.history.push(entry) },
    solanaWallet,
    finder: () => ({ pools: [], vaults: [] }),
    refreshFinder: () => undefined,
    notify: (title: string, text: string) => world.messages.push(`${title}: ${text}`),
    saveSettings: () => undefined,
    changed: () => undefined,
    busyPauseMs: 2,
  } as unknown as BotRunnerHooks;
  return Object.assign(world, { runner: new BotRunner(hooks), hooks });
}

const common = { enabled: true, mode: 'auto' as const, chainId: SOLANA_RELAY_ID, maxTradeUsd: 100, maxDayUsd: 200, slippagePercent: 0.5, createdAt: START };
const dca = (patch: Partial<DcaBot> = {}): DcaBot => ({ id: 'dca', kind: 'dca', ...common, tokenIn: USDC_MINT, tokenOut: NATIVE, amount: '50', everyHours: 24, maxPriceUsd: 0, dipBoost: false, ...patch });
const order = (patch: Partial<OrderBot> = {}): OrderBot => ({ id: 'order', kind: 'order', ...common, type: 'stop-loss', token: NATIVE, quote: USDC_MINT, priceUsd: 90, trailPercent: 5, sellPercent: 100, buyAmount: '', ...patch });

test('bots on Solana take mints, bots on an EVM chain take contracts', () => {
  checkBot(dca());
  checkBot(order({ token: SPYX }));
  assert.throws(() => checkBot(dca({ chainId: '8453' })), /beide Token/);
  assert.throws(() => checkBot(dca({ tokenIn: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' })), /beide Token/);
});

test('savings plan on Solana: buys SOL for USDC, books it, waits for the next turn', async () => {
  const world = makeWorld([dca()]);
  await world.runner.run();
  const state = world.runner.state('dca');
  assert.equal(world.swaps, 1, state.lastError);
  assert.equal(world.balances.get(USDC_MINT), 450_000_000n);
  assert.equal(state.spent, 50);
  assert.ok(Math.abs(state.bought! - 0.4995) < 1e-9);
  assert.equal(state.dayUsd, 50);
  assert.equal(state.inFlight, undefined);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.match(state.history[0]!.text, /^50 USDC → 0,4995 SOL \(Jupiter\)$/);
  assert.equal(state.history[0]!.hash, 'sig1');
  assert.deepEqual(world.history.map((entry) => [entry.chainId, entry.hash]), [[SOLANA_RELAY_ID, 'sig1']]);
  // what is left for the next buys is shown on the card
  assert.equal(state.funds?.covers, 9);
  await world.runner.run();
  assert.equal(world.swaps, 1);
});

test('savings plan on Solana: buys a fund the wallet does not hold yet, in its shown amount', async () => {
  const world = makeWorld([dca({ tokenOut: SPYX, amount: '70' })]);
  await world.runner.run();
  assert.equal(world.swaps, 1, world.runner.state('dca').lastError);
  // 70 $ at 700 $ less 0.1 %
  assert.match(world.runner.state('dca').history[0]!.text, /^70 USDC → 0,0999 SPYx \(Jupiter\)$/);
});

test('savings plan on Solana: without a price it proposes and buys only what somebody could measure; silence is no failure', async () => {
  for (const [impact, failed, bought, says] of [
    [0.4, [], true, /^$/],
    [-7, [], false, /brächte 7\s% weniger, als es für einen kleinen Betrag gäbe/],
    [undefined, [{ source: 'jupiter', error: 'keine Antwort', silent: true }], false, /ließ sich gerade nicht nachrechnen \(keine Antwort\)/],
    [undefined, [], false, /lässt sich nicht nachrechnen\. Der Bot tauscht so nicht/],
  ] as const) {
    const world = makeWorld([dca({ tokenOut: SPYX, amount: '70' })]);
    world.unpriced.add(SPYX);
    world.impact = impact;
    world.failed = [...failed];
    // on its own the plan waits for the price
    await world.runner.run();
    assert.deepEqual([world.swaps, world.runner.find('dca')!.enabled], [0, true]);
    const probe = await world.runner.probeBuy(SOLANA_RELAY_ID, USDC_MINT, SPYX, '70', 0.5);
    assert.deepEqual([probe.impact, probe.unmeasured], [impact === undefined ? undefined : Math.abs(impact) / 100, impact !== undefined ? undefined : failed.length ? 'silent' : 'small']);
    // asked first, it proposes such a buy only if it is measured
    world.runner.find('dca')!.mode = 'ask';
    await world.runner.checkNow('dca').catch(() => undefined);
    const state = world.runner.state('dca');
    assert.equal(state.pending !== undefined, bought, `${impact}: ${state.lastError}`);
    if (bought) await world.runner.confirm('dca', () => undefined);
    assert.equal(world.swaps, bought ? 1 : 0, `${impact}: ${state.lastError}`);
    assert.match(state.lastError ?? '', says);
    assert.equal(state.failures, bought || failed.length ? 0 : 1);
  }
});

test('a token on Solana that keeps a part of every transfer: said before, refused above 3 %, its fee read each time', async () => {
  COINS[TAKING] = { symbol: 'QUANTUM', decimals: 6, transferFeeBps: 50 };
  try {
    const world = makeWorld([dca({ tokenOut: TAKING })]);
    world.prices.set(TAKING, 2);
    world.balances.set(USDC_MINT, 0n);
    // the wallet holds no USDC: the form still says what a buy costs
    const probe = await world.runner.probeBuy(SOLANA_RELAY_ID, USDC_MINT, TAKING, '50', 0.5);
    assert.deepEqual([probe.transferFeeBps, probe.symbolOut, probe.way], [50, 'QUANTUM', 'Jupiter (Orca)']);
    assert.ok(Math.abs(probe.gotUsd! - 49.95) < 0.01 && probe.paidUsd === 50, JSON.stringify(probe));
    assert.equal(world.swaps, 0);
    // the issuer raised it to 5 %
    COINS[TAKING].transferFeeBps = 500;
    world.balances.set(USDC_MINT, 500_000_000n);
    await world.runner.run();
    assert.equal(world.swaps, 0);
    assert.match(world.runner.state('dca').lastError ?? world.runner.state('dca').note!, /QUANTUM behält 5 % von jeder Bewegung/);
    COINS[TAKING].transferFeeBps = 300;
    now += 25 * 3_600_000;
    await world.runner.run();
    assert.equal(world.swaps, 1, world.runner.state('dca').lastError);
  } finally {
    delete COINS[TAKING];
  }
});

test('savings plan on Solana: what the positions keep and the reserve of SOL stay', async () => {
  const world = makeWorld([dca({ tokenIn: NATIVE, tokenOut: USDC_MINT, amount: '0.9' })]);
  world.reserved.set(WSOL_MINT, 100_000_000n);
  await world.runner.run();
  // 1 SOL less 0.1 of a position less 0.03 kept: 0.87 free
  assert.equal(world.swaps, 0);
  assert.match(world.runner.state('dca').note!, /^Zu wenig SOL für den Kauf \(0,87 von 0,9\)/);
});

test('savings plan over the traders: their price counts, closed it waits for the exchange, a restart finds the trade', async () => {
  const plan = dca({ tokenOut: SPYX, amount: '70' });
  const world = makeWorld([plan]);
  // 10 % more than the app's (old) price of the token, but fair by the market's value: bought
  world.traders = 'open';
  await world.runner.run();
  assert.equal(world.swaps, 1, world.runner.state('dca').lastError);
  assert.match(world.runner.state('dca').history[0]!.text, /SPYx \(Händler\)$/);
  const probe = await world.runner.probeBuy(SOLANA_RELAY_ID, USDC_MINT, SPYX, '70', 0.5);
  assert.deepEqual([probe.paidUsd, probe.gotUsd, probe.doubtful], [70, 69.8, false]);

  // Saturday noon in New York: said once, no failure, looked at again on Monday when they open
  const closed = makeWorld([plan]);
  closed.traders = 'closed';
  now = Date.UTC(2027, 0, 9, 17);
  await closed.runner.run();
  const state = closed.runner.state('dca');
  assert.deepEqual([state.failures ?? 0, state.retryAt], [0, Date.UTC(2027, 0, 11, 14, 30)]);
  assert.match(state.note!, /Der Bot holt es nach/);
  now += 3_600_000;
  await closed.runner.run();
  assert.equal(closed.messages.length, 1, closed.messages.join('\n'));
  // a holiday: closed at the usual hours too
  now = Date.UTC(2027, 0, 11, 15);
  await closed.runner.run();
  assert.equal(closed.runner.state('dca').retryAt, now + 30 * 60_000);
  closed.traders = 'open';
  now += 31 * 60_000;
  await closed.runner.run();
  assert.equal(closed.swaps, 1);

  // the app ends right after signing: the id is the trader's, found by the wallet's own signature
  const crashed = makeWorld([plan]);
  crashed.traders = 'open';
  crashed.next = 'crash';
  void crashed.runner.run();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const again = makeWorld([plan], crashed.storage);
  again.traders = 'open';
  now += 60_000;
  await again.runner.run();
  assert.match(again.runner.state('dca').note!, /Wartet auf die Bestätigung/);
  again.traded.set(`${OWN_SIGNATURE}sig1`, { signature: 'händler-sig', err: null });
  now += 61_000;
  await again.runner.run();
  assert.equal(again.swaps, 0, 'kein zweiter Kauf');
  assert.equal(again.runner.state('dca').history[0]!.hash, 'händler-sig');
});

test('a buy the app ended in the middle of is booked once, not bought twice', async () => {
  const world = makeWorld([dca()]);
  world.next = 'crash';
  void world.runner.run();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(world.swaps, 1);
  // the app starts again: the node does not know the signature yet, then it does
  const again = makeWorld([dca()], world.storage);
  assert.ok(world.storage.get(botStateKey('dca'))!.includes('sig1'));
  now += 60_000;
  await again.runner.run();
  assert.equal(again.swaps, 0);
  assert.match(again.runner.state('dca').note!, /Wartet auf die Bestätigung/);
  again.status.set('sig1', { confirmed: true, err: null });
  now += 61_000;
  await again.runner.run();
  const state = again.runner.state('dca');
  assert.equal(again.swaps, 0, 'kein zweiter Kauf');
  assert.equal(state.inFlight, undefined);
  assert.equal(state.spent, 50);
  assert.ok(Math.abs(state.bought! - 0.4995) < 1e-9);
  assert.equal(state.dayActions, 1);
  assert.equal(state.dayUsd, 50);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.equal(state.history[0]!.hash, 'sig1');
});

const basket = (patch: Partial<DcaBot> = {}) => dca({ amount: '80', tokenOut: NATIVE, basket: [{ token: NATIVE, weight: 25 }, { token: SPYX, weight: 75 }], labels: { native: 'SOL', [SPYX.toLowerCase()]: 'SPYx' }, ...patch });

test('basket on Solana: a coin and a fund, each its own swap; the fund whose traders are closed follows when they open', async () => {
  const world = makeWorld([basket()]);
  world.closed.add(SPYX);
  // Saturday noon in New York
  now = Date.UTC(2027, 0, 9, 17);
  await world.runner.run();
  let state = world.runner.state('dca');
  assert.equal(world.swaps, 1);
  assert.deepEqual(world.plans.map((plan) => [plan.output.symbol, Number(plan.input.amount) / 1e6]), [['SOL', 20]]);
  assert.match(state.note!, /Noch offen: SPYx/);
  assert.equal(state.failures, 0);
  assert.equal(state.nextAt, now + 24 * 3_600_000);
  // the next turn comes before Monday: what is open is left out, the new turn starts with its own amounts
  now += 24 * 3_600_000 + 1000;
  await world.runner.run();
  assert.ok(world.messages.some((text) => /Ausgelassen: SPYx/.test(text)), world.messages.join('\n'));
  assert.equal(world.swaps, 2);
  // Monday, open: only the fund of the running turn is bought
  world.closed.clear();
  now = Date.UTC(2027, 0, 11, 15, 0);
  await world.runner.run();
  state = world.runner.state('dca');
  assert.deepEqual(world.plans.map((plan) => plan.output.symbol), ['SOL', 'SOL', 'SPYx']);
  assert.equal(state.run, undefined);
  assert.ok(Math.abs(state.parts![SPYX.toLowerCase()]!.spentUsd - 60) < 1e-6);
  assert.equal(state.spent, 100);
});

test('basket on Solana: the app ends in the middle of a part, it is booked once and the rest is bought', async () => {
  const world = makeWorld([basket()]);
  world.next = 'crash';
  void world.runner.run();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(world.swaps, 1);
  const again = makeWorld([basket()], world.storage);
  again.status.set('sig1', { confirmed: true, err: null });
  for (let k = 0; k < 3; k++) {
    now += 61_000;
    await again.runner.run();
  }
  const state = again.runner.state('dca');
  assert.deepEqual(again.plans.map((plan) => plan.output.symbol), ['SPYx'], 'SOL nicht noch einmal');
  assert.equal(state.run, undefined);
  assert.equal(state.spent, 80);
  assert.ok(state.parts!.native!.bought > 0.19 && state.parts![SPYX.toLowerCase()]!.bought > 0);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.match(again.messages.at(-1)!, /Korb gekauft: [\d,]+ SOL, [\d,]+ SPYx\./);
});

test('basket on Solana: a service that wants a pause gets one, no token is left out for it', async () => {
  const world = makeWorld([basket()]);
  let refused = 0;
  world.busyFor = () => refused++ < 2;
  await world.runner.run();
  assert.deepEqual(world.plans.map((plan) => plan.output.symbol), ['SOL', 'SPYx']);
  assert.equal(refused, 4, 'zweimal abgewiesen, danach beide gekauft');
  // busy for longer: the part waits a minute, and that is no failed try
  const busy = makeWorld([basket()]);
  busy.busyFor = (mint) => mint === SPYX;
  await busy.runner.run();
  const part = busy.runner.state('dca').run!.parts.find((entry) => entry.token === SPYX)!;
  assert.deepEqual([part.state, part.tries, part.retryAt], ['open', undefined, now + 60_000]);
  busy.busyFor = undefined;
  now += 61_000;
  await busy.runner.run();
  assert.equal(busy.runner.state('dca').run, undefined);
  assert.equal(busy.swaps, 2);
});

test('an old signature: found in the transaction, or expired and then bought anew', async () => {
  for (const landed of [true, false]) {
    now = START;
    const world = makeWorld([dca()]);
    world.next = 'crash';
    void world.runner.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const again = makeWorld([dca()], world.storage);
    again.height = 5_000;
    if (landed) again.landed.set('sig1', { err: null });
    now += 3_600_000;
    await again.runner.run();
    assert.equal(again.swaps, landed ? 0 : 1);
    assert.equal(again.runner.state('dca').spent, 50);
  }
});

test('an expired swap is a failure without a booking; the plan tries again', async () => {
  const world = makeWorld([dca()]);
  world.next = 'expired';
  await world.runner.run();
  const state = world.runner.state('dca');
  assert.equal(state.inFlight, undefined);
  assert.equal(state.spent, undefined);
  assert.equal(state.failures, 1);
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(state.spent ?? world.runner.state('dca').spent, 50);
});

test('stop-loss on Solana: sells in steps within the limit, never the reserve', async () => {
  const world = makeWorld([order({ maxTradeUsd: 60, maxDayUsd: 60 })]);
  world.prices.set(WSOL_MINT, 85);
  await world.runner.run();
  assert.equal(world.swaps, 0, 'erst beim zweiten Blick');
  for (let i = 0; i < 4; i++) {
    now += 60_000;
    await world.runner.run();
  }
  const state = world.runner.state('order');
  assert.equal(state.done, true, state.note);
  // 0.97 SOL at 85 $ = 82.45 $: 60 $, then the rest, past the limit of the day (it protects)
  assert.equal(world.swaps, 2);
  assert.equal(world.balances.get(NATIVE_SOL), 30_000_000n);
});

test('a scaled token (xStock): amounts and values as wallets show them', async () => {
  const world = makeWorld([dca({ tokenOut: SPYX, amount: '70' })]);
  await world.runner.run();
  const state = world.runner.state('dca');
  // 70 $ at 700 $ per shown token, 0.1 % less by the quote
  assert.ok(Math.abs(state.bought! - 0.0999) < 1e-6, String(state.bought));
  assert.match(state.history[0]!.text, /→ 0,0999 SPYx/);
  // paying with it: 0.05 shown are 0.05 / 1.01 raw
  const sell = makeWorld([dca({ tokenIn: SPYX, tokenOut: USDC_MINT, amount: '0,05' })]);
  sell.balances.set(SPYX, 100_000_000n);
  await sell.runner.run();
  assert.equal(sell.plans[0]!.input.amount, 4_950_495n);
  assert.equal(sell.runner.state('dca').dayUsd.toFixed(2), '35.00');
});

test('without an answer of Solana a bot stays on; while a position is at work it waits', async () => {
  const world = makeWorld([order({ type: 'take-profit', priceUsd: 95 })]);
  world.offline = true;
  for (let i = 0; i < 8; i++) {
    await world.runner.run();
    now += 11 * 60_000;
  }
  const state = world.runner.state('order');
  assert.equal(state.failures, 0);
  assert.ok(state.offlineSince);
  assert.equal(world.runner.list()[0]!.enabled, true);
  world.offline = false;
  world.working = true;
  for (let i = 0; i < 3; i++) {
    await world.runner.run();
    now += 11 * 60_000;
  }
  assert.equal(world.swaps, 0);
  assert.match(world.runner.state('order').note!, /Solana-Position/);
  world.working = false;
  await world.runner.run();
  assert.equal(world.swaps, 1);
});

test('without an answer of Jupiter, Raydium and Relay a bot stays on, a real no counts', async () => {
  for (const at of ['offer', 'check'] as const) {
    now = START;
    const world = makeWorld([dca()]);
    world.services = { silent: true, at };
    for (let i = 0; i < 8; i++) {
      await world.runner.run();
      now += 11 * 60_000;
    }
    const state = world.runner.state('dca');
    assert.equal(state.failures, 0, `${at}: ${state.lastError}`);
    assert.ok(state.offlineSince, at);
    assert.equal(world.runner.list()[0]!.enabled, true);
    assert.deepEqual([state.spent, state.inFlight, state.history.length], [undefined, undefined, 0], 'nichts gebucht');
    world.services = undefined;
    await world.runner.run();
    assert.equal(world.swaps, 1, 'danach gekauft');
    assert.equal(world.runner.state('dca').spent, 50);
    // there is no way: that is an answer
    now = START;
    const refused = makeWorld([dca()]);
    refused.services = { silent: false, at };
    await refused.runner.run();
    assert.equal(refused.runner.state('dca').failures, 1, at);
  }
});

test('gas guard on Solana: buys SOL with the largest dollar token, tells what is missing', async () => {
  const gas = (patch: Partial<GasBot> = {}): GasBot => ({ id: 'gas', kind: 'gas', ...common, chains: [SOLANA_RELAY_ID], minUsd: 3, targetUsd: 10, ...patch });
  const world = makeWorld([gas()]);
  await world.runner.run();
  assert.equal(world.swaps, 0);
  assert.match(world.runner.state('gas').note!, /^Solana: 100 \$ SOL$/);
  // 0.02 SOL = 2 $: 8 $ of USDC become SOL
  world.balances.set(NATIVE_SOL, 20_000_000n);
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.swaps, 1, world.runner.state('gas').lastError);
  assert.equal(world.balances.get(USDC_MINT), 492_000_000n);
  assert.equal(world.balances.get(NATIVE_SOL), 20_000_000n + 79_920_000n);
  assert.match(world.runner.state('gas').history[0]!.text, /^8 USDC → 0,0799\d* SOL \(Jupiter\)$/);
  // not even the fee of the swap is there: said once, no failure
  const poor = makeWorld([gas()]);
  poor.balances.set(NATIVE_SOL, 1_000_000n);
  await poor.runner.run();
  assert.equal(poor.swaps, 0);
  assert.equal(poor.runner.state('gas').failures, 0);
  assert.match(poor.runner.state('gas').note!, /bitte SOL ins Wallet schicken/);
});

const parks = (patch: Partial<YieldBot> = {}): YieldBot => ({ id: 'yield', kind: 'yield', ...common, maxTradeUsd: 1000, maxDayUsd: 2000, token: USDC_MINT, keep: '100', minAdvantage: 1, minTvlUsd: 0, withRewards: false, ...patch });

test('yield optimizer on Solana: idle dollars go to Jupiter Lend, its own shares and the interest are counted', async () => {
  checkBot(parks());
  assert.throws(() => checkBot(parks({ token: NATIVE })), /Token wählen/);
  const world = makeWorld([parks()]);
  world.reserved.set(USDC_MINT, 50_000_000n);
  // the user holds shares of their own: not the bot's
  world.balances.set(JLUSDC, 10_000_000n);
  await world.runner.run();
  const state = world.runner.state('yield');
  // 500 less 50 of a position less 100 that stay
  assert.equal(world.balances.get(USDC_MINT), 150_000_000n, state.lastError);
  const shares = world.plans[0]!.quotes[0]!.outAmount;
  assert.deepEqual([state.vault!.shares, state.vault!.inUsd, state.vault!.apy, state.vault!.protocol], [shares.toString(), 350, 4, 'Jupiter Lend']);
  assert.match(state.history[0]!.text, /^350 USDC bei Jupiter Lend geparkt \(4 %\)$/);
  assert.equal(state.dayUsd, 350);
  assert.equal(world.messages.length <= 1, true);
  // nothing new: it only looks, and counts the interest
  world.prices.set(JLUSDC, 1.06);
  now += 6 * 3_600_000 + 1_000;
  await world.runner.run();
  assert.equal(world.swaps, 1);
  assert.match(state.note!, /^Geparkt bei Jupiter Lend \(4 %\)\.$/);
  assert.equal(state.vault!.valueUsd, 349.65);
  // the user took half of all out: the bot counts what is left of its own
  world.balances.set(JLUSDC, shares / 2n);
  now += 6 * 3_600_000 + 1_000;
  await world.runner.run();
  assert.equal(state.vault!.shares, (shares / 2n).toString());
  assert.equal(state.vault!.inUsd, 175);
  world.balances.set(JLUSDC, 0n);
  now += 6 * 3_600_000 + 1_000;
  await world.runner.run();
  assert.equal(state.vault, undefined);
  assert.match(state.note!, /^Nichts zu parken/);
});

test('yield optimizer on Solana: hardly any interest, no place for the token, the limit of the day', async () => {
  const world = makeWorld([parks({ maxTradeUsd: 200, maxDayUsd: 300 })]);
  world.lend = 0.2;
  await world.runner.run();
  const state = world.runner.state('yield');
  assert.equal(world.swaps, 0);
  assert.match(state.note!, /zahlt gerade nur 0,2 %/);
  world.lend = undefined;
  now += 6 * 3_600_000 + 1_000;
  await world.runner.run();
  assert.equal(world.swaps, 0);
  assert.match(state.note!, /nimmt USDC gerade nicht/);
  assert.equal(state.failures ?? 0, 0);
  world.lend = 5;
  for (let i = 0; i < 3; i++) {
    now += 60_000;
    await world.runner.checkNow('yield');
  }
  assert.equal(state.dayUsd <= 300 && state.dayUsd > 299, true, `${state.dayUsd}`);
  assert.equal(world.swaps, 2);
  assert.match(state.note!, /Limit des Tages/);
});

test('yield optimizer on Solana: a deposit the app ended in the middle of is booked once', async () => {
  const world = makeWorld([parks()]);
  world.next = 'crash';
  void world.runner.run();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const again = makeWorld([parks()], world.storage);
  again.balances.set(USDC_MINT, 100_000_000n);
  again.balances.set(JLUSDC, world.plans[0]!.quotes[0]!.outAmount);
  again.status.set('sig1', { confirmed: true, err: null });
  now += 60_000;
  await again.runner.run();
  const state = again.runner.state('yield');
  assert.equal(again.swaps, 0);
  assert.equal(state.inFlight, undefined);
  assert.equal(state.vault!.shares, world.plans[0]!.quotes[0]!.outAmount.toString());
  assert.equal(state.vault!.inUsd, 400);
});

test('Geld arbeitet bis zum Kauf auf Solana: über Jupiter Lend, auch wenn die App beim Tausch endet', async () => {
  const world = makeWorld([dca({ everyHours: 168, park: true })]);
  await world.runner.run();
  const state = world.runner.state('dca');
  await world.runner.run();
  assert.equal(world.balances.get(USDC_MINT), 0n);
  const shares = world.balances.get(JLUSDC)!;
  assert.ok(Math.abs(Number(shares) / 1e6 - (450 / 1.05) * 0.999) < 0.001);
  assert.equal(state.vault?.shares, shares.toString());
  assert.equal(state.vault?.inUsd, 450);
  assert.equal(state.dayUsd, 50);
  assert.match(state.history[0]!.text, /450 USDC bis zu den nächsten Käufen bei Jupiter Lend geparkt \(4 %\)/);
  // a week later the buy fetches what it needs first (a little more, for the rounding of the swap)
  now = START + 7 * 24 * 3_600_000;
  await world.runner.run();
  assert.equal(state.nextAt, START + 14 * 24 * 3_600_000);
  assert.equal(world.plans.at(-1)!.input.amount, 50_000_000n);
  assert.ok(world.balances.get(USDC_MINT)! < 300_000n, String(world.balances.get(USDC_MINT)));
  assert.equal(state.vault?.shares, world.balances.get(JLUSDC)!.toString());
  // the app ends after the way out was signed: booked by its signature, the buy follows
  now = START + 14 * 24 * 3_600_000;
  world.next = 'crash';
  void world.runner.run();
  await new Promise((resolve) => setTimeout(resolve, 60));
  const again = makeWorld([dca({ everyHours: 168, park: true })], world.storage);
  again.balances = world.balances;
  again.status = world.status;
  again.landed = world.landed;
  const signature = `sig${world.swaps}`;
  world.status.set(signature, { confirmed: true, err: null });
  again.status.set(signature, { confirmed: true, err: null });
  const before = again.runner.state('dca');
  assert.equal(before.inFlight?.park, 'out');
  for (let round = 0; round < 4 && again.swaps < 1; round++) {
    now += 2 * 60_000;
    await again.runner.run();
  }
  assert.equal(again.plans.at(-1)!.input.amount, 50_000_000n);
  assert.equal(before.nextAt, START + 21 * 24 * 3_600_000);
  assert.equal(before.vault?.shares, again.balances.get(JLUSDC)!.toString());
});
