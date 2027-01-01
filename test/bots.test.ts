import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOT_GUIDES,
  BOT_KIND_NAMES,
  type BotSettings,
  stillHolds,
  BotSettingsError,
  type GuardBot,
  type BotState,
  type DcaBot,
  MAX_ACTIONS_PER_DAY,
  type MerklClaimable,
  type OrderBot,
  type TraderBot,
  type VaultChoice,
  YIELD_BETTER_FOR_MS,
  amountInput,
  amountLabel,
  backoffMs,
  botExplanation,
  botSummary,
  checkBot,
  checkGuard,
  checkOrder,
  claimSelection,
  dayKey,
  dcaCovers,
  dcaFundsText,
  dcaNextLook,
  dcaNotice,
  dcaTurns,
  defaultRemindHours,
  dipFactor,
  remindHoursOf,
  emptyState,
  everyText,
  gasTopUpUsd,
  checkGuardLoss,
  guardLoss,
  guardLossNote,
  guardReached,
  guardNote,
  limitProblem,
  loadBots,
  meanPrice,
  modeExplanation,
  nextSchedule,
  amountSoFar,
  normalizeAmount,
  storedAmount,
  orderNote,
  parseState,
  recordAction,
  roomUsd,
  samplePrice,
  tokenLabel,
  traderCapital,
  traderTradeUsd,
  usedToday,
  yieldStep,
} from '../src/bots.ts';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const NOON = new Date(2026, 11, 16, 12, 0, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function dca(patch: Partial<DcaBot> = {}): DcaBot {
  return {
    id: 'bot-dca-1',
    kind: 'dca',
    enabled: true,
    mode: 'test',
    chainId: '8453',
    maxTradeUsd: 100,
    maxDayUsd: 200,
    slippagePercent: 0.5,
    createdAt: NOON,
    tokenIn: USDC,
    tokenOut: WETH,
    amount: '50',
    everyHours: 24,
    maxPriceUsd: 0,
    dipBoost: false,
    labels: { [USDC.toLowerCase()]: 'USDC', [WETH.toLowerCase()]: 'WETH' },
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
    maxTradeUsd: 1000,
    maxDayUsd: 2500,
    slippagePercent: 0.5,
    createdAt: NOON,
    type: 'take-profit',
    token: WETH,
    quote: USDC,
    priceUsd: 4000,
    trailPercent: 5,
    sellPercent: 50,
    buyAmount: '',
    labels: { [USDC.toLowerCase()]: 'USDC', [WETH.toLowerCase()]: 'WETH' },
    ...patch,
  };
}

const O = '0x7e7E7e7E7E7E7e7e7E7e7E7e7e7e7E7E7e7E7e7e';

function guard(patch: Partial<GuardBot> = {}): GuardBot {
  return {
    id: 'bot-guard-1',
    kind: 'guard',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 1e9,
    maxDayUsd: 1e9,
    slippagePercent: 0.5,
    createdAt: NOON,
    slotId: 'pos-8453-1',
    pair: 'O/USDC',
    trigger: 'price',
    token: O,
    other: USDC,
    priceUsd: 0.8,
    trailPercent: 15,
    sell: true,
    labels: { [USDC.toLowerCase()]: 'USDC', [O.toLowerCase()]: 'O' },
    ...patch,
  };
}

function trader(patch: Partial<TraderBot> = {}): TraderBot {
  return {
    id: 'bot-trader-1',
    kind: 'trader',
    enabled: true,
    mode: 'test',
    chainId: '8453',
    maxTradeUsd: 1000,
    maxDayUsd: 3000,
    slippagePercent: 0.5,
    createdAt: NOON,
    token: WETH,
    quote: USDC,
    budgetUsd: 500,
    timeframe: '4h',
    maxDrawdownPercent: 25,
    labels: { [USDC.toLowerCase()]: 'USDC', [WETH.toLowerCase()]: 'WETH' },
    ...patch,
  };
}

const CTX = { chainName: (chainId: string) => ({ '8453': 'Base', '10': 'OP Mainnet', '42161': 'Arbitrum' })[chainId] ?? chainId, gasSymbol: () => 'ETH' };

function throwsSetting(bot: BotSettings, text: RegExp): void {
  assert.throws(() => checkBot(bot), (error: unknown) => error instanceof BotSettingsError && text.test((error as Error).message));
}

test('bots: settings are checked before they are saved', () => {
  checkBot(dca());
  checkBot(order());
  checkBot(order({ type: 'trailing', priceUsd: 0, trailPercent: 8 }));
  checkBot(order({ type: 'limit-buy', buyAmount: '250,5', sellPercent: 0 }));
  checkBot(order({ type: 'alarm-below', priceUsd: 0.0012 }));
  throwsSetting(dca({ tokenOut: USDC.toLowerCase() }), /derselbe Token/);
  throwsSetting(dca({ amount: '0' }), /Betrag je Kauf/);
  throwsSetting(dca({ amount: 'abc' }), /Betrag je Kauf/);
  throwsSetting(dca({ maxDayUsd: 50 }), /am Tag darf nicht unter/);
  throwsSetting(dca({ slippagePercent: 10 }), /Slippage/);
  throwsSetting(dca({ everyHours: 0 }), /Abstand/);
  throwsSetting(dca({ tokenIn: '0x1234' }), /beide Token/);
  throwsSetting(order({ priceUsd: 0 }), /Auslösepreis/);
  throwsSetting(order({ type: 'trailing', trailPercent: 0.1 }), /Trailing-Stops/);
  throwsSetting(order({ sellPercent: 0 }), /verkauft wird/);
  throwsSetting(order({ type: 'limit-buy', buyAmount: '' }), /Kauf-Limit/);
  const gas = { ...dca(), kind: 'gas' as const, chains: ['8453', '10'], minUsd: 3, targetUsd: 10 };
  checkBot(gas);
  throwsSetting({ ...gas, targetUsd: 2 }, /Ziel/);
  throwsSetting({ ...gas, chains: [] }, /Chain/);
  const yieldBot = { ...dca(), kind: 'yield' as const, token: USDC, keep: '', minAdvantage: 1, minTvlUsd: 1e6, withRewards: false };
  checkBot(yieldBot);
  checkBot({ ...yieldBot, keep: '100,5' });
  checkBot({ ...yieldBot, keep: '45.403' });
  checkBot(dca({ amount: '1.234,5' }));
  throwsSetting(dca({ amount: '1,000,000' }), /Betrag je Kauf/);
  throwsSetting({ ...yieldBot, token: 'native' }, /geparkt/);
  throwsSetting({ ...yieldBot, keep: 'viel' }, /im Wallet bleibt/);
});

test('bots: only actions that were sent count for the limits of the day', () => {
  const bot = dca();
  const state = emptyState();
  recordAction(state, { at: NOON, test: true, ok: true, text: 'Test: 50 USDC → WETH', usd: 50 });
  recordAction(state, { at: NOON, test: false, ok: false, text: 'Fehler: …' });
  assert.deepEqual([state.dayActions, state.dayUsd], [0, 0]);
  recordAction(state, { at: NOON, test: false, ok: true, text: '50 USDC → 0,0166 WETH', usd: 50 });
  assert.deepEqual([state.dayActions, state.dayUsd], [1, 50]);
  assert.equal(state.history[0]!.text, '50 USDC → 0,0166 WETH');
  // per action 100 $, per day 200 $
  assert.equal(limitProblem(bot, state, 100, NOON), undefined);
  assert.match(limitProblem(bot, state, 120, NOON)!, /Höchstbetrag je Aktion/);
  assert.equal(roomUsd(bot, state, NOON), 100);
  recordAction(state, { at: NOON, test: false, ok: true, text: '…', usd: 100 });
  assert.equal(roomUsd(bot, state, NOON), 50);
  assert.match(limitProblem(bot, state, 60, NOON)!, /Höchstbetrag am Tag/);
  // a new day starts the counters anew
  assert.equal(roomUsd(bot, state, NOON + DAY), 100);
  assert.equal(state.dayUsd, 0);
  // without a price only the number of actions counts
  for (let i = 0; i < MAX_ACTIONS_PER_DAY; i++) recordAction(state, { at: NOON + DAY, test: false, ok: true, text: '…' });
  assert.match(limitProblem(bot, state, undefined, NOON + DAY)!, /Aktionen/);
  // the history keeps the newest 40
  for (let i = 0; i < 20; i++) recordAction(state, { at: NOON + DAY, test: true, ok: true, text: `Test ${i}` });
  assert.equal(state.history.length, 40);
  assert.equal(state.history[0]!.text, 'Test 19');
});

test('bots: schedules skip missed turns, failures wait longer each time', () => {
  assert.equal(nextSchedule(undefined, 24, NOON), NOON + DAY);
  assert.equal(nextSchedule(NOON - HOUR, 24, NOON), NOON + 23 * HOUR);
  // the phone was off for two days: one buy now, the next at the old time of day (no buys made up)
  assert.equal(nextSchedule(NOON - 49 * HOUR, 24, NOON), NOON + 23 * HOUR);
  assert.equal(nextSchedule(NOON, 4, NOON), NOON + 4 * HOUR);
  assert.deepEqual([1, 2, 3, 4, 9].map(backoffMs), [5, 15, 60, 240, 240].map((minutes) => minutes * 60_000));
});

test('bots: savings plan buys more below its 30-day mean, less well above', () => {
  const state = emptyState();
  // one price a day: the newest of the day counts
  samplePrice(state, 3000, NOON);
  samplePrice(state, 3100, NOON + HOUR);
  assert.deepEqual(state.prices, [[NOON, 3100]]);
  for (let day = 1; day < 7; day++) samplePrice(state, 3100, NOON + day * DAY);
  assert.equal(meanPrice(state, NOON + 6 * DAY), 3100);
  // fewer than 7 days: no change
  assert.equal(meanPrice({ ...emptyState(), prices: state.prices.slice(0, 6) }, NOON + 6 * DAY), undefined);
  assert.equal(dipFactor(2700, 3100), 1.5);
  assert.equal(dipFactor(3000, 3100), 1);
  assert.equal(dipFactor(3800, 3100), 0.5);
  assert.equal(dipFactor(2000, undefined), 1);
  // prices older than 45 days are dropped
  samplePrice(state, 3200, NOON + 60 * DAY);
  assert.deepEqual(state.prices, [[NOON + 60 * DAY, 3200]]);
});

test('bots: a price order fires only when the condition holds at two checks in a row', () => {
  const bot = order(); // take-profit at 4000 $
  const state = emptyState();
  assert.deepEqual(checkOrder(bot, state, 3900, NOON), { holds: false, fire: false, stopUsd: undefined });
  // the first price above arms it, a second one at least 10 s later fires it
  assert.equal(checkOrder(bot, state, 4010, NOON + 20_000).fire, false);
  assert.equal(state.armedAt, NOON + 20_000);
  assert.match(orderNote(bot, 'WETH', 4010, { holds: true, fire: false }), /erfüllt, wird bei der nächsten Prüfung bestätigt/);
  assert.equal(checkOrder(bot, state, 4020, NOON + 25_000).fire, false); // too soon after the first
  // a price below in between starts over (one strange price never fires)
  assert.equal(checkOrder(bot, state, 3990, NOON + 40_000).fire, false);
  assert.equal(state.armedAt, undefined);
  assert.equal(checkOrder(bot, state, 4050, NOON + 60_000).fire, false);
  assert.equal(checkOrder(bot, state, 4060, NOON + 80_000).fire, true);
  // fired and cut into several actions: the rest sells at once while the condition holds
  state.orderLeft = '500000000000000000';
  state.armedAt = undefined;
  assert.equal(checkOrder(bot, state, 4060, NOON + 90_000).fire, true);
  // stop-loss and limit buy fire at or below the price
  const stop = order({ type: 'stop-loss', priceUsd: 3000 });
  const stopState = emptyState();
  checkOrder(stop, stopState, 2990, NOON);
  assert.equal(checkOrder(stop, stopState, 2950, NOON + 20_000).fire, true);
});

test('bots: the trailing stop follows the highest price', () => {
  const bot = order({ type: 'trailing', priceUsd: 0, trailPercent: 10 });
  const state = emptyState();
  assert.equal(checkOrder(bot, state, 3000, NOON).stopUsd, 2700);
  assert.equal(checkOrder(bot, state, 3500, NOON + 20_000).stopUsd, 3150);
  assert.equal(checkOrder(bot, state, 3200, NOON + 40_000).fire, false); // above 3150
  assert.equal(state.peakUsd, 3500);
  assert.equal(checkOrder(bot, state, 3100, NOON + 60_000).fire, false); // armed
  const check = checkOrder(bot, state, 3120, NOON + 80_000);
  assert.equal(check.fire, true);
  assert.equal(orderNote(bot, 'WETH', 3120, check, state.peakUsd), 'WETH 3.120,00 $ · Höchstkurs 3.500,00 $, verkauft bei 3.150,00 $');
});

test('bots: gas guard buys up to its target only below its minimum', () => {
  assert.equal(gasTopUpUsd(5, { minUsd: 3, targetUsd: 10 }), 0);
  assert.equal(gasTopUpUsd(2, { minUsd: 3, targetUsd: 10 }), 8);
  assert.equal(gasTopUpUsd(0, { minUsd: 3, targetUsd: 10 }), 10);
});

const vault = (id: string, apy: number, tvlUsd = 5e7): VaultChoice => ({ id, name: `Vault ${id}`, protocol: 'Morpho', apy, tvlUsd });

test('bots: yield bot parks idle money in the best vault and moves only for a lasting, paying lead', () => {
  const bot = { minAdvantage: 1 };
  const state: BotState = emptyState();
  const args = { bot, state, idleUsd: 1000, parkedUsd: 0, moveGasUsd: 0.05, now: NOON };
  // nothing parked: the best vault (higher APY, then more TVL)
  const first = yieldStep({ ...args, choices: [vault('a', 5), vault('b', 6, 1e6), vault('c', 6, 9e7)] });
  assert.deepEqual(first.kind === 'deposit' && first.into.id, 'c');
  // too little idle money: stays
  assert.equal(yieldStep({ ...args, idleUsd: 10, choices: [vault('a', 5)] }).kind, 'stay');
  assert.equal(yieldStep({ ...args, choices: [] }).kind, 'stay');
  // parked in a: more idle money goes there while b leads by less than a point
  state.vault = { id: 'a', address: '0xa', name: 'Vault a', protocol: 'Morpho' };
  const parked = { ...args, idleUsd: 100, parkedUsd: 10_000 };
  const small = yieldStep({ ...parked, choices: [vault('a', 5), vault('b', 5.5)] });
  assert.deepEqual(small.kind === 'deposit' && small.into.id, 'a');
  assert.equal(state.betterId, undefined);
  // b leads by 2 points: the bot waits a day before it moves
  const lead = yieldStep({ ...parked, idleUsd: 0, choices: [vault('a', 5), vault('b', 7)] });
  assert.equal(lead.kind, 'stay');
  assert.match(lead.kind === 'stay' ? lead.note : '', /wenn das einen Tag lang hält/);
  assert.equal(state.betterSince, NOON);
  const later = yieldStep({ ...parked, idleUsd: 0, now: NOON + YIELD_BETTER_FOR_MS, choices: [vault('a', 5), vault('b', 7)] });
  assert.equal(later.kind, 'move');
  // 10.000 $ × 2 points a year ≈ 16,67 $ a month
  assert.ok(later.kind === 'move' && Math.abs(later.gain - 16.6667) < 0.01);
  // the lead melts away: the day starts anew
  yieldStep({ ...parked, idleUsd: 0, choices: [vault('a', 5), vault('b', 5.2)] });
  assert.equal(state.betterSince, undefined);
  // a month's extra yield must pay the gas of the move three times
  state.betterId = 'b';
  state.betterSince = NOON - YIELD_BETTER_FOR_MS;
  const dear = yieldStep({ ...parked, idleUsd: 0, moveGasUsd: 10, choices: [vault('a', 5), vault('b', 7)] });
  assert.match(dear.kind === 'stay' ? dear.note : '', /nicht genug für das Gas/);
  // the parked vault left the list (TVL fell): out at once
  const gone = yieldStep({ ...parked, idleUsd: 0, choices: [vault('b', 4)] });
  assert.deepEqual(gone.kind === 'move' && gone.into.id, 'b');
});

const reward = (claimable: bigint, price: number | undefined, decimals = 18): MerklClaimable => ({
  token: WETH,
  symbol: 'X',
  decimals,
  amount: claimable,
  claimable,
  price,
  proofs: [],
});

test('bots: harvest claims once the rewards of a chain reach its minimum, without dust', () => {
  const take = (rewards: MerklClaimable[], min: number) => claimSelection(rewards, min).take.length;
  assert.equal(take([reward(10n ** 18n, 3)], 5), 0); // 3 $ < 5 $
  assert.equal(take([reward(10n ** 18n, 3), reward(10n ** 18n, 4)], 5), 2);
  // dust (under 0,10 $) and nothing left to claim are left out; without a price a reward still goes along
  assert.equal(take([reward(10n ** 15n, 50), reward(0n, 10), reward(10n ** 18n, 6), reward(10n ** 18n, undefined)], 5), 2);
  assert.equal(claimSelection([reward(2n * 10n ** 6n, 1, 6)], 0).usd, 2);
});

test('bots: saved bots and states are read leniently', () => {
  assert.deepEqual(loadBots(undefined), []);
  // a token that is no text would stop every page that names it
  assert.deepEqual(loadBots([{ ...dca(), tokenIn: { address: USDC } }, { ...dca(), chainId: 8453 }]), []);
  assert.deepEqual(loadBots([null, { id: 'x', kind: 'unknown' }, { kind: 'dca' }, dca()]).map((bot) => bot.id), ['bot-dca-1']);
  assert.deepEqual(parseState(undefined), emptyState());
  // a state that is there but broken is not an empty one: the bot would buy again what it has bought
  for (const broken of ['kaputt', '', 'null', '[]', '3', '"x"']) assert.equal(parseState(broken), undefined, broken);
  const holey = parseState('{"dayUsd":null,"dayActions":"x","failures":null,"prices":[null,[1],[2,3]],"history":[null,1,{"at":1,"text":"a"}]}')!;
  assert.deepEqual([holey.dayUsd, holey.dayActions, holey.failures, holey.prices, holey.history.length], [0, 0, 0, [[2, 3]], 1]);
  const state = parseState(JSON.stringify({ failures: 2, note: 'x', prices: 'nein' }))!;
  assert.deepEqual([state.failures, state.note, state.prices, state.history, state.dayUsd], [2, 'x', [], [], 0]);
  assert.equal(dayKey(NOON), '2026-12-16');
});

test('bots: amounts typed in German are read as in the rest of the app', () => {
  // a dot before exactly three digits groups thousands: "45.403" to keep in the wallet is 45403, not 45.4
  assert.deepEqual(
    ['45.403', '1.000.000', '1.234,5', '1234,5', '0,5', '0.5', '12.5', '0.500', '1 000', '100'].map(normalizeAmount),
    ['45403', '1000000', '1234.5', '1234.5', '0.5', '0.5', '12.5', '0.500', '1000', '100'],
  );
  assert.equal(normalizeAmount('1,000,000'), '1,000,000', 'ambiguous: left for checkBot to refuse');
  assert.deepEqual(['45403', '1234.5', '0.001', '1000000'].map(amountLabel), ['45.403', '1.234,5', '0,001', '1.000.000']);
  assert.equal(amountLabel('viel'), 'viel');
  assert.deepEqual(['45403', '1234.5', ''].map(amountInput), ['45403', '1234,5', '']);
});

test('what stands beside a field of a form reads only what the bot would take', () => {
  assert.deepEqual(['1.234,5', '12,', ',5', '1 000', '0,5'].map(amountSoFar), [1234.5, 12, 0.5, 1000, 0.5]);
  // "1e99" was worth 1.000.000.000.000… there, far out of the picture, and no bot could be saved with it
  assert.deepEqual(['', '1e99', '-5', 'abc', '0x10', 'Infinity', '1,000,000'].map(amountSoFar), [0, 0, 0, 0, 0, 0, 0]);
});

test('an amount of a bot means the same at every reading, however often it is read, shown and saved again', () => {
  // (up to 2.0.0 "1,234" was kept as "1.234" and then bought as 1234)
  for (const [typed, kept, shown] of [
    ['1,234', '1.234', '1,234'],
    ['12,345', '12.345', '12,345'],
    ['100,125', '100.125', '100,125'],
    ['1234,567', '1234.567', '1.234,567'],
    ['1.234,567', '1234.567', '1.234,567'],
    ['0,123', '0.123', '0,123'],
    ['1.000', '1000', '1.000'],
    ['50', '50', '50'],
  ] as const) {
    assert.equal(normalizeAmount(typed), kept, typed);
    assert.equal(storedAmount(kept), kept, `${typed} read again`);
    assert.equal(amountLabel(kept), shown, `${typed} shown`);
    // the form opened and saved without a change
    assert.equal(normalizeAmount(amountInput(kept)), kept, `${typed} saved again`);
  }
  // what bots from before 1.64.0 kept as it was typed
  assert.equal(storedAmount('0,5'), '0.5');
  assert.equal(storedAmount('1.234,5'), '1234.5');
  assert.equal(storedAmount(' 1 000 '), '1000');
  // the texts of a savings plan: 12.345 SOL are twelve
  const funds = { have: 12.345, need: 1.234, symbol: 'SOL', covers: 10 };
  assert.match(dcaFundsText({ kind: 'dca', everyHours: 24 } as DcaBot, funds as never, undefined, String), /Frei im Wallet: 12,345 SOL/);
  assert.match(dcaFundsText({ kind: 'dca', everyHours: 24 } as DcaBot, { ...funds, have: 0.5, need: 1.234, covers: 0 } as never, undefined, String), /ein Kauf braucht 1,234 SOL/);
});

test('bots: texts of the cards', () => {
  assert.equal(botSummary(dca()), '50 USDC → WETH täglich');
  assert.equal(botSummary(dca({ maxPriceUsd: 3500, dipBoost: true, everyHours: 168 })), '50 USDC → WETH wöchentlich, nur bis 3.500,00 $, mehr bei Rücksetzern');
  assert.equal(botSummary(order()), 'Verkauft 50 % der WETH in USDC, sobald WETH 4.000,00 $ erreicht');
  assert.equal(botSummary(order({ type: 'alarm-below', priceUsd: 0.00123 })), 'Meldet, wenn WETH unter 0,00123 $ fällt');
  const yieldBot = { ...dca(), kind: 'yield' as const, token: USDC, keep: '45403', minAdvantage: 1, minTvlUsd: 1e6, withRewards: false };
  assert.equal(botSummary(yieldBot), 'Parkt USDC im besten Vault, 45.403 USDC bleiben im Wallet');
  assert.equal(botSummary({ ...yieldBot, keep: '' }), 'Parkt USDC im besten Vault');
  assert.equal(botSummary(dca({ amount: '1500.25' })), '1.500,25 USDC → WETH täglich');
  assert.equal(botSummary(order({ type: 'limit-buy', buyAmount: '2500' })), 'Kauft WETH für 2.500 USDC, sobald WETH höchstens 4.000,00 $ kostet');
  assert.equal(tokenLabel({}, WETH), '0x4200…0006');
  assert.equal(tokenLabel({}, 'native'), 'Gas-Coin');
  assert.deepEqual([1, 4, 24, 72, 168].map(everyText), ['stündlich', 'alle 4 Stunden', 'täglich', 'alle 3 Tage', 'wöchentlich']);
});

test('bots: the loss stop counts the position\'s own result, from its start or from now, with money put in later', () => {
  const stop = (patch: Partial<GuardBot> = {}) => guard({ trigger: 'loss', priceUsd: 0, lossPercent: 10, lossFrom: 'start', ...patch });
  checkBot(stop());
  checkBot(stop({ zap: USDC }));
  throwsSetting(stop({ lossPercent: 0.5 }), /zwischen 1 und 90/);
  throwsSetting(stop({ lossPercent: undefined }), /zwischen 1 und 90/);
  throwsSetting(stop({ zap: 'dollar' }), /getauscht wird/);
  // from the start: the result as the position's card shows it
  let state = emptyState();
  assert.deepEqual(guardLoss(stop(), state, { amount: -50, percent: -5, value: 950, payout: 0 }, NOON), { percent: 5, amount: -50 });
  assert.equal(guardLoss(stop(), state, { amount: -50, value: 950, payout: 0 }, NOON), undefined, 'ohne Prozent keine Entscheidung');
  // confirmed only when two looks do not share one cached price
  assert.deepEqual(checkGuardLoss(stop(), state, { percent: 9.99 }, NOON), { holds: false, fire: false });
  assert.deepEqual(checkGuardLoss(stop(), state, { percent: 10 }, NOON), { holds: true, fire: false });
  assert.equal(checkGuardLoss(stop(), state, { percent: 11 }, NOON + 20_000).fire, false);
  assert.equal(checkGuardLoss(stop(), state, { percent: 11 }, NOON + 35_000).fire, true);
  // from now: what it lost before does not count
  state = emptyState();
  const now = stop({ lossFrom: 'now' });
  assert.deepEqual(guardLoss(now, state, { amount: -300, percent: -30, value: 700, payout: 0, since: NOON - HOUR }, NOON), { percent: -0, amount: 0 });
  assert.deepEqual(guardLoss(now, state, { amount: -335, percent: -33.5, value: 665, payout: 0, since: NOON - HOUR }, NOON + HOUR), { percent: 5, amount: -35 });
  // 700 $ put in on top (no loss): the same 35 $ are half as much of the money now
  assert.deepEqual(guardLoss(now, state, { amount: -335, value: 1365, payout: -700, since: NOON - HOUR }, NOON + HOUR), { percent: 2.5, amount: -35 });
  // moved to another pool: nothing is known until the records are joined; never joined, it counts from there
  assert.equal(guardLoss(now, state, { amount: 0, value: 1365, payout: 0, since: NOON + HOUR }, NOON + HOUR + 60_000), undefined);
  assert.deepEqual(guardLoss(now, state, { amount: -10, value: 1355, payout: 0, since: NOON + HOUR }, NOON + 2 * HOUR), { percent: -0, amount: 0 });
  assert.equal(guardLossNote(stop(), { percent: 5.123, amount: -51.2 }, { holds: false, fire: false }), 'Verlust 5,12 % (−51,20 $) seit Beginn · löst bei 10 % Verlust aus');
  // about nothing: neither "Verlust 0 %" nor "Gewinn 0 %"
  const quiet = { holds: false, fire: false };
  assert.deepEqual(
    [{ percent: 0, amount: 0 }, { percent: 0.003, amount: -0.01 }, { percent: -0.004, amount: 0.12 }, { percent: 0.02, amount: -0.6 }].map((loss) => guardLossNote(stop(), loss, quiet).split(' seit ')[0]),
    ['Ohne Gewinn oder Verlust', 'Ohne Gewinn oder Verlust (−0,01 $)', 'Ohne Gewinn oder Verlust (+0,12 $)', 'Verlust 0,02 % (−0,60 $)'],
  );
  assert.match(guardLossNote(now, { percent: -2, amount: 20 }, { holds: false, fire: false }, state.lossBase), /^Gewinn 2 % \(\+20,00 \$\) seit \d\d\.\d\d\. · löst bei 10 % Verlust aus$/);
  assert.equal(botSummary(stop()), 'Löst O/USDC auf, wenn sie 10 % verloren hat (ab Beginn, mit Rebalances und Rewards), und tauscht in USDC');
});

test('bots: the protection takes a gain too, alone or beside a loss, only when it held at two looks', () => {
  const take = (patch: Partial<GuardBot> = {}) => guard({ trigger: 'loss', priceUsd: 0, gainPercent: 20, lossFrom: 'start', ...patch });
  checkBot(take());
  checkBot(take({ lossPercent: 10 }));
  throwsSetting(take({ gainPercent: 0.5 }), /Gewinn muss zwischen 1 und 1000/);
  throwsSetting(take({ gainPercent: Number.NaN }), /Gewinn muss zwischen 1 und 1000/);
  throwsSetting(take({ gainPercent: undefined }), /ab wie viel Verlust .* oder Gewinn/);
  const [only, both] = [take(), take({ lossPercent: 10 })];
  // (what was lost, so a gain is below zero)
  assert.deepEqual([50, 0, -19.9, -20, -35].map((percent) => guardReached(only, percent)), [undefined, undefined, undefined, 'gain', 'gain'], 'ein Verlust löst ohne Verlust-Grenze nichts aus');
  assert.deepEqual([12, 10, 9.9, -19.9, -20].map((percent) => guardReached(both, percent)), ['loss', 'loss', undefined, undefined, 'gain']);
  const state = emptyState();
  assert.deepEqual(checkGuardLoss(both, state, { percent: -21 }, NOON), { holds: true, fire: false });
  assert.deepEqual(checkGuardLoss(both, state, { percent: -19 }, NOON + 40_000), { holds: false, fire: false }, 'ein Ausschlag für einen Block');
  assert.equal(checkGuardLoss(both, state, { percent: -21 }, NOON + 80_000).fire, false);
  assert.equal(checkGuardLoss(both, state, { percent: -20.5 }, NOON + 120_000).fire, true);
  const quiet = { holds: false, fire: false };
  assert.equal(guardLossNote(only, { percent: -12.5, amount: 125 }, quiet), 'Gewinn 12,5 % (+125 $) seit Beginn · löst bei 20 % Gewinn aus');
  assert.equal(guardLossNote(both, { percent: 2, amount: -20 }, quiet), 'Verlust 2 % (−20,00 $) seit Beginn · löst bei 10 % Verlust oder 20 % Gewinn aus');
  assert.equal(botSummary(only), 'Löst O/USDC auf, wenn sie 20 % gewonnen hat (ab Beginn, mit Rebalances und Rewards), und tauscht in USDC');
  assert.equal(botSummary(both), 'Löst O/USDC auf, wenn sie 10 % verloren oder 20 % gewonnen hat (ab Beginn, mit Rebalances und Rewards), und tauscht in USDC');
});

test('bots: the protection of a position fires at its price or below its highest price, twice in a row', () => {
  checkBot(guard());
  checkBot(guard({ trigger: 'trailing', priceUsd: 0 }));
  throwsSetting(guard({ slotId: '' }), /Position wählen/);
  throwsSetting(guard({ priceUsd: 0 }), /Kurs-Grenze/);
  throwsSetting(guard({ token: USDC }), /Token wählen/);
  throwsSetting(guard({ trigger: 'trailing', trailPercent: 0.5 }), /zwischen 1 und 90/);
  // price limit: armed at the first check, fired at the next one at least 10 s later
  let state = emptyState();
  assert.deepEqual(checkGuard(guard(), state, 0.9, NOON), { holds: false, fire: false, stopUsd: 0.8 });
  assert.deepEqual(checkGuard(guard(), state, 0.79, NOON), { holds: true, fire: false, stopUsd: 0.8 });
  assert.equal(checkGuard(guard(), state, 0.78, NOON + 5000).fire, false, 'too soon');
  assert.equal(checkGuard(guard(), state, 0.78, NOON + 20_000).fire, true);
  // back above: disarmed
  state = emptyState();
  checkGuard(guard(), state, 0.79, NOON);
  checkGuard(guard(), state, 0.85, NOON + 20_000);
  assert.equal(checkGuard(guard(), state, 0.79, NOON + 40_000).fire, false);
  // trailing: follows the highest price
  state = emptyState();
  const trailing = guard({ trigger: 'trailing', trailPercent: 10 });
  checkGuard(trailing, state, 1, NOON);
  checkGuard(trailing, state, 1.5, NOON + HOUR);
  const check = checkGuard(trailing, state, 1.36, NOON + 2 * HOUR);
  assert.equal(state.peakUsd, 1.5);
  assert.ok(Math.abs(check.stopUsd! - 1.35) < 1e-9);
  assert.equal(check.holds, false);
  assert.equal(checkGuard(trailing, state, 1.34, NOON + 3 * HOUR).holds, true);
  assert.equal(guardNote(trailing, 'O', 1.34, { holds: true, fire: false, stopUsd: 1.35 }, 1.5), 'O 1,34 $ · Höchstkurs 1,50 $, löst bei 1,35 $ aus · erfüllt, wird bei der nächsten Prüfung bestätigt');
  assert.equal(guardNote(guard(), 'O', 0.9123, { holds: false, fire: false, stopUsd: 0.8 }), 'O 0,9123 $ · löst bei 0,8 $ oder darunter aus');
});

test('bots: explanations name the settings in whole sentences', () => {
  assert.deepEqual(botExplanation(dca({ amount: '100', maxPriceUsd: 3500, dipBoost: true }), CTX), [
    'Kauft täglich WETH für 100 USDC auf Base.',
    'Kostet WETH mehr als 3.500,00 $, lässt er den Kauf aus.',
    'Liegt der Kurs mindestens 10 % unter dem Schnitt von 30 Tagen, kauft er das 1,5-Fache, 20 % darüber die Hälfte.',
    'Fehlt USDC im Wallet, meldet er das bis zu einen Tag vorher (nicht im Testmodus) und lässt den Kauf aus, wenn bis dahin nichts kommt; das Gas darf höchstens 5 % des Betrags kosten.',
  ]);
  assert.deepEqual(botExplanation(order({ type: 'trailing', trailPercent: 10, sellPercent: 100 }), CTX).slice(0, 2), [
    'Merkt sich den Höchstkurs von WETH seit dem Start und verkauft alle freien WETH im Wallet in USDC, sobald der Kurs 10 % darunter liegt (Base).',
    'WETH in deinen Positionen bleibt unberührt.',
  ]);
  assert.equal(botExplanation(order({ type: 'alarm-above', priceUsd: 4000 }), CTX)[0], 'Meldet sich einmal, sobald WETH auf Base 4.000,00 $ oder mehr kostet. Er handelt nicht.');
  const gas = { ...dca(), kind: 'gas' as const, chains: ['8453', '10', '42161'], minUsd: 3, targetUsd: 10 };
  assert.equal(botExplanation(gas, CTX)[0], 'Prüft alle 10 Minuten Base, OP Mainnet und Arbitrum. Liegt dort ETH für weniger als 3,00 $ im Wallet, kauft er bis 10,00 $ nach.');
  assert.deepEqual(botExplanation(guard(), CTX), [
    'Löst O/USDC auf Base auf, sobald O 0,8 $ oder weniger kostet.',
    'Danach tauscht er O in USDC; USDC bleibt im Wallet.',
    'Damit ist der Schutz erledigt: die App verwaltet die Position nicht mehr und stellt sie nicht neu auf.',
  ]);
  assert.equal(botExplanation(guard({ sell: false, trigger: 'trailing' }), CTX)[1], 'O und USDC bleiben danach im Wallet.');
  assert.equal(botSummary(guard()), 'Löst O/USDC auf, wenn O auf 0,8 $ fällt, und tauscht in USDC');
  assert.equal(botSummary(guard({ trigger: 'trailing', sell: false })), 'Löst O/USDC auf, wenn O 15 % unter seinen Höchstkurs fällt');
  assert.match(modeExplanation(dca()), /^Testmodus: rechnet mit echten Kursen/);
  assert.match(modeExplanation(guard({ mode: 'test' })), /Die Position bleibt\.$/);
  assert.match(modeExplanation(order({ type: 'alarm-below' })), /^Nur Meldung/);
  assert.match(modeExplanation(order({ mode: 'ask' })), /gilt eine Stunde/);
  // every kind has a guide with all parts
  for (const kind of Object.keys(BOT_KIND_NAMES) as (keyof typeof BOT_GUIDES)[]) {
    const guide = BOT_GUIDES[kind];
    for (const part of [guide.short, guide.when, guide.what, guide.safety, guide.example, guide.fits]) assert.ok(part.length > 20 && /[.!]$|\)$/.test(part.trim()) || part.endsWith('.'), `${kind}: ${part}`);
  }
});

test('bots: the use of the limits shown on the card is the one of today', () => {
  const state = emptyState();
  recordAction(state, { at: NOON, test: false, ok: true, text: 'a', usd: 40 });
  assert.deepEqual(usedToday(state, NOON), { usd: 40, actions: 1 });
  assert.deepEqual(usedToday(state, NOON + DAY), { usd: 0, actions: 0 });
});

test('bots: the learning trader is checked, explained and counts its capital in its budget', () => {
  checkBot(trader());
  checkBot(trader({ token: 'native' }));
  throwsSetting(trader({ quote: 'native' }), /Stablecoin wählen/);
  throwsSetting(trader({ quote: WETH.toLowerCase() }), /derselbe/);
  throwsSetting(trader({ budgetUsd: 0 }), /Budget über 0/);
  throwsSetting(trader({ budgetUsd: Number.NaN }), /Budget über 0/);
  throwsSetting(trader({ timeframe: '15m' as never }), /Länge der Kerzen/);
  throwsSetting(trader({ maxDrawdownPercent: 60 }), /zwischen 5 und 50/);
  assert.equal(botSummary(trader()), 'WETH/USDC mit 4-Stunden-Kerzen, Budget 500 $');
  const lines = botExplanation(trader({ timeframe: '1d', budgetUsd: 1200 }), CTX);
  assert.equal(lines[0], 'Lernt aus Tages-Kerzen von WETH und handelt WETH gegen USDC auf Base.');
  assert.match(lines[1]!, /^Testet \d+ Varianten bekannter Einstiege .*\(0,3 % je Kauf und Verkauf\)/);
  assert.match(lines[2]!, /Budget von 1\.200 \$/);
  assert.match(lines[3]!, /höchstens 25 % seines Kapitals/);
  assert.match(lines[4]!, /25 % unter seinem Höchststand/);
  assert.match(modeExplanation(trader()), /^Testmodus: lernt und handelt nur auf dem Papier/);
  assert.match(modeExplanation(trader({ mode: 'auto' })), /unter Level Trader handelt er auf dem Papier/);
  // capital: the budget until the bot traded with real money; the open trade's cost counts in it
  const state = emptyState();
  assert.deepEqual(traderCapital(trader(), state), { capital: 500, inTrade: 0, free: 500 });
  state.capitalUsd = 540;
  state.budgetSetUsd = 500;
  state.holding = { amount: '1', decimals: 18, usd: 135, at: NOON };
  assert.deepEqual(traderCapital(trader(), state), { capital: 540, inTrade: 135, free: 405 });
  assert.equal(traderTradeUsd(traderCapital(trader(), state), 0.25), 135);
  assert.equal(traderTradeUsd({ capital: 540, free: 100 }, 0.25), 100, 'at most what is free');
  assert.equal(traderTradeUsd({ capital: 540, free: 405 }, 0), 0, 'no share: paper');
  // a new budget in the settings sets the capital anew
  assert.deepEqual(traderCapital(trader({ budgetUsd: 800 }), state), { capital: 800, inTrade: 135, free: 665 });
  // the state keeps the trader's fields when stored
  const again = parseState(JSON.stringify(state))!;
  assert.deepEqual(again.holding, state.holding);
  assert.equal(again.capitalUsd, 540);
});

test('bots: a savings plan reminds before its buys and counts how far its money reaches', () => {
  assert.equal(defaultRemindHours(24), 12);
  assert.equal(defaultRemindHours(12), 3);
  assert.equal(defaultRemindHours(4), 1);
  assert.equal(defaultRemindHours(1), 0);
  // a plan from before 1.52.0 reminds as a new one; 0 is off; never at or before the buy before
  assert.equal(remindHoursOf(dca()), 12);
  assert.equal(remindHoursOf(dca({ remindHours: 0 })), 0);
  assert.throws(() => checkBot(dca({ remindHours: 24 })), /kürzer als den Abstand/);
  checkBot(dca({ remindHours: 3 }));
  assert.equal(dcaCovers(150, 50), 3);
  assert.equal(dcaCovers(149.99, 50), 2);
  assert.equal(dcaCovers(49.99999999999, 50), 1, 'a rounding rest does not miss a buy');
  assert.equal(dcaCovers(10, 0), 0);
  const when = (at: number) => (at === NOON + DAY ? 'morgen 12:00' : 'am 23.12. 12:00');
  const funds = { at: NOON, symbol: 'USDC', have: 150, need: 50, covers: 3, usd: 1 };
  assert.equal(dcaFundsText(dca(), funds, NOON + DAY, when), 'Frei im Wallet: 150 USDC, reicht für 3 Käufe (der letzte: am 23.12. 12:00).');
  assert.equal(dcaFundsText(dca(), { ...funds, have: 60, covers: 1 }, NOON + DAY, when), 'Frei im Wallet: 60 USDC, reicht nur noch für den nächsten Kauf.');
  assert.equal(
    dcaFundsText(dca(), { ...funds, have: 12.5, covers: 0 }, NOON + DAY, when),
    'Zu wenig USDC für den nächsten Kauf (morgen 12:00): frei sind 12,5 USDC, ein Kauf braucht 50 USDC. Es fehlen 37,5 USDC; ohne Nachschub lässt er den Kauf aus.',
  );
  // what it tells: the reminder 12 hours before, missing money a day before, nothing in the test mode
  const state = { ...emptyState(), nextAt: NOON + 2 * DAY };
  const auto = dca({ mode: 'auto' });
  assert.equal(dcaNotice(auto, state, funds, NOON), undefined);
  assert.equal(dcaNotice(auto, state, funds, NOON + 2 * DAY - 12 * HOUR), 'remind');
  assert.equal(dcaNotice(auto, { ...state, remindedFor: NOON + 2 * DAY }, funds, NOON + 2 * DAY - 6 * HOUR), undefined);
  const short = { ...funds, have: 10, covers: 0 };
  assert.equal(dcaNotice(auto, state, short, NOON + DAY - HOUR), undefined, 'more than a day before the buy');
  assert.equal(dcaNotice(auto, state, short, NOON + DAY + HOUR), 'short');
  assert.equal(dcaNotice(auto, { ...state, shortToldFor: NOON + 2 * DAY, shortToldAt: NOON + DAY }, short, NOON + DAY + 2 * HOUR), undefined);
  assert.equal(dcaNotice(dca(), state, short, NOON + DAY + HOUR), undefined, 'test mode');
  // when it looks: at the reminder, and inside the day before the buy
  assert.equal(dcaNextLook(auto, { ...state, funds }, NOON), NOON + DAY);
  assert.equal(dcaNextLook(auto, { ...state, funds: { ...funds, at: NOON + DAY } }, NOON + DAY + 1000), NOON + DAY + 3 * HOUR);
  assert.equal(dcaNextLook(dca(), state, NOON), NOON + 2 * DAY, 'the test mode waits for its turn');
});

test('bots: a savings plan of whole days keeps its time on the clock across summer time', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    // 09:00 on 27.03.2027 (winter time), daily: the turn after the change on 28.03. is 09:00 summer time again
    const start = new Date(2027, 2, 27, 9, 0).getTime();
    const next = nextSchedule(start, 24, start + 1000);
    assert.equal(new Date(next).getHours(), 9);
    assert.equal(next - start, 23 * HOUR, 'the night of the change has 23 hours');
    // a long gap: still 09:00, the first turn after now
    const late = nextSchedule(start, 24, start + 40 * DAY + 5 * HOUR);
    assert.equal(new Date(late).getHours(), 9);
    assert.ok(late > start + 40 * DAY + 5 * HOUR && late <= start + 41 * DAY + 5 * HOUR);
    const weekly = dcaTurns(dca({ everyHours: 168 }), start, 3).map((at) => new Date(at).getHours());
    assert.deepEqual(weekly, [9, 9, 9]);
    // hours stay hours
    assert.equal(nextSchedule(start, 4, start + 1000), start + 4 * HOUR);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('ein ausgeschalteter Bot sagt, welches echte Geld er noch hält; Papier zählt nicht', () => {
  const plain = (text: string | undefined) => text?.replace(/[\u00a0\u202f]/g, ' ');
  const state = emptyState();
  assert.equal(stillHolds(state), undefined);
  state.holding = { amount: '500000000000000000', decimals: 18, usd: 1_500, at: 1 };
  assert.equal(plain(stillHolds(state)), 'einen offenen Trade (1.500 $)');
  state.vault = { id: 'v', address: '0x1', name: 'Steakhouse USDC', protocol: 'Morpho', inUsd: 100, valueUsd: 101.5 };
  assert.equal(plain(stillHolds(state)), 'einen offenen Trade (1.500 $) und Geld in Steakhouse USDC (102 $)');
  const held = { chainId: '8453', token: '0x2', symbol: 'WETH', amount: '1', decimals: 18, usd: 20, at: 1 };
  const paper = { ...emptyState(), portfolio: { paper: true, holdings: { a: held }, rule: 'x' } } as unknown as ReturnType<typeof emptyState>;
  assert.equal(stillHolds(paper), undefined, 'nur auf dem Papier');
  paper.portfolio!.paper = false;
  assert.equal(plain(stillHolds(paper)), 'WETH (20,00 $)');
  paper.portfolio!.holdings = { a: { ...held, amount: '0' } };
  assert.equal(stillHolds(paper), undefined, 'verkauft');
  const carry = { ...emptyState(), carry: { paper: false, fundingUsd: 0, feesUsd: 0, coin: 'HYPE', valueUsd: 80 } } as unknown as ReturnType<typeof emptyState>;
  assert.equal(plain(stillHolds(carry)), 'einen Carry in HYPE (80,00 $)');
});
