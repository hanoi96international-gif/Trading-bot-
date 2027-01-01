// The EVM bot and a price of its pool that others do not confirm (src/rebalancer.ts with src/price-trust.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_CONTRACTS } from '../src/app/settings.ts';
import { PRICE_WAIT_MS } from '../src/price-trust.ts';
import { PriceOracle } from '../src/prices.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, emptyState } from '../src/state.ts';

const KEY = `0x${'11'.repeat(32)}`;
const MINUTE = 60_000;
const START = 1_800_000_000_000;
const token = (symbol: string, n: number) => ({ symbol, decimals: 18, address: `0x${n.toString(16).padStart(40, '0')}` });
const META = { address: `0x${'aB'.repeat(20)}`, token0: token('TKN', 1), token1: token('USDC', 2) };

type Bench = Pick<Rebalancer, 'status' | 'resume' | 'offMarket'> & {
  state: BotState;
  waitsOutside(position: object, meta: object, pool: object, now: number): Promise<boolean>;
  waitsForPrice(rb: object, meta: object, pool: object): Promise<boolean>;
  trustOwnSwap(rb: object, meta: object, delta0: bigint, delta1: bigint): void;
};

/** The bot, while the others name `usd` for TKN (`unanswered`: they give no answer). */
function bench(cfg: object = {}) {
  const state: BotState = { ...emptyState(), tokenId: '7' };
  const [logs, told, asked, saved] = [[] as string[], [] as string[], [] as unknown[][], [] as BotState[]];
  const out = { log: (text: string) => logs.push(text), warn: () => undefined, notify: async (text: string) => void told.push(text) };
  const world: { usd: number | undefined; unanswered?: unknown } = { usd: 1 };
  const make = (kept: BotState) => {
    const bot = new Rebalancer({ dex: 'uniswap-v3', compoundHours: 24, ...DEFAULT_CONTRACTS, ...cfg } as never, { chainId: 8453n, chainName: 'Base', provider: {} } as never, { save: (next: BotState) => saved.push(structuredClone(next)) } as never, out as never, KEY);
    return Object.assign(bot, {
      state: kept,
      oracle: {
        usd: async (...args: unknown[]) => {
          asked.push(args);
          return args[0] === META.token0.address ? world.usd : 1;
        },
        unanswered: () => world.unanswered,
        prices: new Map(),
        elsewhere: PriceOracle.prototype.elsewhere,
      },
    }) as unknown as Bench;
  };
  const pool = (price: number, fee = 500) => ({ sqrtPriceX96: BigInt(Math.round(Math.sqrt(price) * 2 ** 48)) * 2n ** 48n, fee });
  return { bot: make(state), again: () => make(JSON.parse(JSON.stringify(saved.at(-1)))), pool, logs, told, asked, saved, world };
}

// 0.95 … 1.05
const POSITION = { tokenId: 7n, tickLower: -513, tickUpper: 488 };

test('out of its range at a price others do not name, the bot leaves the position as it is, and says so', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, again, pool, logs, told, asked, saved, world } = bench();
  // others go along: on with it, without a word
  world.usd = 1.045;
  assert.equal(await bot.waitsOutside(POSITION, META, pool(1.06), START), false);
  assert.deepEqual([logs.length, saved.length], [0, 0]);
  assert.deepEqual([...new Set(asked.map(([, , doubted]) => doubted))], [META.address.toLowerCase()], 'der Pool selbst zählt nicht mit');
  // at the bound of its range the price can be far from the others' already
  world.usd = 1;
  assert.equal(await bench().bot.waitsOutside(POSITION, META, pool(1.06), START), true);
  // others say one dollar, the pool two
  assert.equal(await bot.waitsOutside(POSITION, META, pool(2), START), true);
  assert.equal(logs.at(-1), 'Der Preis im Pool liegt etwa 100 % über dem Marktpreis. Eine neue Position dort verlöre die Differenz an andere: Der Bot wartet, bis der Preis passt. Trotzdem neu aufstellen geht nur in der App.');
  assert.deepEqual([told, saved.length, bot.status().priceDoubt], [[], 1, 'Der Preis im Pool liegt etwa 100 % über dem Marktpreis']);
  // the next look says the same: nothing to save. After five minutes the user hears of it, once, also over a restart
  await bot.waitsOutside(POSITION, META, pool(2.01), START + MINUTE);
  assert.equal(saved.length, 1);
  const later = again();
  assert.equal(await later.waitsOutside(POSITION, META, pool(2), START + 5 * MINUTE), true);
  assert.match(told[0]!, /^⏸ Position #7 \(TKN\/USDC\): Der Preis im Pool liegt etwa 100 % über dem Marktpreis\. Eine neue Position dort /);
  await again().waitsOutside(POSITION, META, pool(2), START + 24 * 60 * MINUTE);
  assert.equal(told.length, 1);
  // the others name it now, too: on with it, and nothing of the doubt stays
  world.usd = 1.99;
  assert.equal(await later.waitsOutside(POSITION, META, pool(2), START + 6 * MINUTE), false);
  assert.deepEqual([later.status().priceDoubt, saved.at(-1)!.doubt], [undefined, undefined]);
});

test('the pool is the only market of a token: a price that jumped is taken after an hour, a silent service is waited for', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, again, pool, saved, world } = bench();
  world.usd = undefined;
  const look = (which: Bench, price: number, minutes: number) => which.waitsOutside(POSITION, META, pool(price), START + minutes * MINUTE);
  assert.equal(await look(bot, 1.06, 0), false);
  assert.equal(await look(bot, 1.2, 0), false, 'ein Sprung von 14 % wird genommen');
  assert.equal(await look(bot, 2, 0), true);
  assert.equal(await look(again(), 2, 59), true);
  assert.equal(await look(again(), 2, 60), false, 'die Zeit läuft über einen Neustart hinweg weiter');
  assert.deepEqual(saved.at(-1)!.doubt, { since: START, told: true });
  // whoever may know it does not answer: ten minutes at most
  const silent = bench();
  Object.assign(silent.world, { usd: undefined, unanswered: new Error('keine Antwort') });
  assert.equal(await look(silent.bot, 1.06, 0), false, 'am Rand der Range wartet er auf niemanden');
  assert.equal(await look(silent.bot, 1.2, 0), true);
  assert.match(silent.logs[0]!, /wer den Kurs von TKN kennt, antwortet gerade nicht/);
  assert.equal(await look(silent.bot, 1.2, 9), true);
  assert.equal(await look(silent.bot, 1.2, 10), false);
  // a test chain has no market, but another pool there that names another price counts
  const anvil = bench({ testChain: true });
  anvil.world.usd = undefined;
  assert.equal(await look(anvil.bot, 2, 0), false);
  anvil.world.usd = 1;
  assert.equal(await look(anvil.bot, 2, 0), true);
});

test('in the middle of a rebalance the price is held against the one it began at, over many small steps too', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, pool, logs, told, asked, world } = bench();
  const rb = { oldTokenId: '7', prices: [1, 1] } as unknown as NonNullable<BotState['rebalance']>;
  bot.state.rebalance = rb;
  // three small steps, each of them close to the one before: the third is far from the start, and others do not go along
  assert.equal(await bot.waitsForPrice(rb, META, pool(1.012)), false);
  assert.equal(await bot.waitsForPrice(rb, META, pool(1.02)), false);
  assert.deepEqual([asked.length, rb.prices], [0, [1, 1]]);
  assert.equal(await bot.waitsForPrice(rb, META, pool(1.035)), true);
  assert.deepEqual([rb.retryAt, rb.retryReason, rb.prices], [START + PRICE_WAIT_MS, 'Der Preis im Pool liegt etwa 3,5 % über dem Marktpreis', [1, 1]]);
  assert.match(logs.at(-1)!, /^Rebalance von Position #7 \(TKN\/USDC\) wartet: Der Preis im Pool liegt etwa 3,5 % über dem Marktpreis\. Eine neue Position dort verlöre die Differenz an andere\. Die Tokens liegen so lange im Wallet, ich sehe alle 2 Minuten nach\./);
  context.mock.timers.tick(5 * MINUTE);
  assert.equal(await bot.waitsForPrice(rb, META, pool(1.035)), true);
  assert.equal(told.length, 1);
  // confirmed: that one is the measure from now on
  world.usd = 1.035;
  assert.equal(await bot.waitsForPrice(rb, META, pool(1.035)), false);
  assert.deepEqual([rb.doubt, rb.prices!.map((price) => Number(price.toFixed(9)))], [undefined, [1.035, 1.035]]);
  // the user goes on with the price there is; a start of the computer's bot says no such thing
  world.usd = 1;
  assert.equal(await bot.waitsForPrice(rb, META, pool(2)), true);
  bot.resume(false);
  assert.equal(await bot.waitsForPrice(rb, META, pool(2)), true);
  bot.resume();
  assert.equal(await bot.waitsForPrice(rb, META, pool(2)), false);
  assert.ok(rb.prices!.every((price) => Math.abs(price - 2) < 1e-9));
  // an operation of an app before 2.3.3 has no price of its start: the first one counts
  const old = { oldTokenId: '7' } as NonNullable<BotState['rebalance']>;
  assert.equal(await bot.waitsForPrice(old, META, pool(3)), false);
  assert.ok(old.prices!.every((price) => Math.abs(price - 3) < 1e-9));
});

test('what the own swap of a rebalance does to the price of a thin pool is nothing to wait out', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: START });
  const { bot, pool, asked } = bench();
  const swapped = (swap: object, sold: bigint, bought: bigint) => {
    const rb = { oldTokenId: '7', prices: [1, 1], swapPrice: 1, ...swap } as unknown as NonNullable<BotState['rebalance']>;
    bot.trustOwnSwap(rb, META, bought, -sold);
    return rb;
  };
  // it bought TKN, and the quote saw the price at 1.08 then: up to there (and 2 % more) nobody is asked, while others say 1
  const quoted = swapped({ swapTo: 1.08 }, 104n * 10n ** 16n, 10n ** 18n);
  assert.deepEqual([quoted.prices, quoted.swapTo], [[1, 1.08], undefined]);
  for (const price of [1.08, 1, 1.1]) assert.equal(await bot.waitsForPrice(quoted, META, pool(price)), false, `${price}`);
  assert.equal(asked.length, 0);
  assert.equal(await bot.waitsForPrice(quoted, META, pool(1.12)), true, 'weiter hat ihn jemand anderes geschoben');
  assert.equal(await bot.waitsForPrice(quoted, META, pool(0.95)), true, 'auch zur anderen Seite');
  // without a quote (over an aggregator): as far as the price it got says at most, 4 % on average are 8 % at the end
  const other = swapped({}, 104n * 10n ** 16n, 10n ** 18n);
  assert.deepEqual(other.prices!.map((price) => price.toFixed(4)), ['1.0000', '1.0816']);
  // a better price than the pool's own did not go through the pool
  assert.deepEqual(swapped({}, 97n * 10n ** 16n, 10n ** 18n).prices, [1, 1]);
  // sold instead: down; an operation without the price of its start (a compound) has nothing to widen
  const down = { oldTokenId: '7', prices: [1, 1], swapPrice: 1 } as unknown as NonNullable<BotState['rebalance']>;
  bot.trustOwnSwap(down, META, -(10n ** 18n), 96n * 10n ** 16n);
  assert.deepEqual(down.prices!.map((price) => price.toFixed(4)), ['0.9216', '1.0000']);
  assert.equal(swapped({ prices: undefined }, 10n ** 18n, 10n ** 18n).prices, undefined);
});

test('before money goes in by hand: how far the pool is off the market, if others name a price', async () => {
  const { bot, pool, world } = bench();
  let price = 1;
  Object.assign(bot, { readPosition: async () => ({ pool: META.address }), poolMeta: async () => META, readPool: async () => pool(price) });
  assert.equal(await bot.offMarket(), undefined);
  price = 1.3;
  assert.ok(Math.abs((await bot.offMarket())! - 0.3) < 1e-9);
  world.usd = undefined;
  assert.equal(await bot.offMarket(), undefined);
  bot.state.tokenId = undefined;
  assert.equal(await bot.offMarket(), undefined);
});
