// The reward of a position whose offer of an aggregator does not go through (src/rebalancer.ts): it does not hold up the
// operation, whose money lies in the wallet meanwhile.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeError } from 'ethers';
import { AggregatorError } from '../src/app/aggregator.ts';
import { DEFAULT_CONTRACTS } from '../src/app/settings.ts';
import { NoConnectionError } from '../src/no-connection.ts';
import { REWARD_OFFERS, Rebalancer } from '../src/rebalancer.ts';
import { type BotState, type RebalanceState, emptyState } from '../src/state.ts';

const KEY = `0x${'11'.repeat(32)}`;
const token = (symbol: string, n: number) => ({ symbol, decimals: 18, address: `0x${n.toString(16).padStart(40, '0')}` });
const META = { address: `0x${'aB'.repeat(20)}`, token0: token('TKN', 1), token1: token('USDC', 2) };
const REWARD = token('THE', 3);
const ONE = 10n ** 18n;
const reverted = (): Error => makeError('execution reverted: "Return amount is not enough"', 'CALL_EXCEPTION', { action: 'estimateGas', data: '0x', reason: 'Return amount is not enough', transaction: { to: null, data: '0x' }, invocation: null, revert: null });

interface World {
  /** What an aggregator offers for the reward, or what it fails with. */
  offer: bigint | Error | undefined;
  /** What the DEX's own pool pays. */
  own?: bigint;
  /** What the aggregator's transaction fails with. */
  refused?: Error;
  build?: Error;
  kind?: RebalanceState['kind'];
  /** It went out, and nobody knows yet what became of it. */
  open?: boolean;
}

/** A bot that swaps 100 THE: `sent` are the ways its transactions went. */
function bench(world: World) {
  const rb = { kind: world.kind, step: 'swapReward', rewardToken: REWARD.address, rewardAmount: (100n * ONE).toString(), pool: META.address, budget0: '0', budget1: '0' } as unknown as RebalanceState;
  const state: BotState = { ...emptyState(), tokenId: '7', rebalance: rb };
  const [sent, said, paidOut] = [[] as string[], [] as string[], [] as bigint[]];
  const aggregator = {
    id: 'kyberswap',
    name: 'KyberSwap',
    supports: () => true,
    route: async (chainId: string, _in: string, out: string, amountIn: bigint) => {
      if (world.offer instanceof Error) throw world.offer;
      return out === META.token1.address && world.offer ? { aggregator: 'kyberswap', chainId, amountIn, amountOut: world.offer, gas: 1n, sources: [], summary: {} } : undefined;
    },
    build: async (_route: unknown, { minOut }: { minOut: bigint }) => {
      if (world.build) throw world.build;
      return { to: 'aggregator', data: '0x', value: 0n, minOut };
    },
  };
  const out = { log: (text: string) => said.push(text), warn: (text: string) => said.push(text), notify: async (text: string) => void said.push(text) };
  const bot = new Rebalancer({ dex: 'thena-integral', slippagePercent: 1, compoundHours: 24, ...DEFAULT_CONTRACTS } as never, { chainId: 56n, chainName: 'BNB Chain', provider: {} } as never, { save: () => undefined } as never, out as never, KEY, { aggregators: [aggregator] } as never);
  Object.assign(bot, {
    state,
    poolMeta: async () => META,
    tokenInfo: async () => REWARD,
    rewardAmountOf: async () => BigInt(rb.rewardAmount ?? '0'),
    rewardWorthSwapping: async () => true,
    readPool: async () => ({ sqrtPriceX96: 2n ** 96n }),
    rewardRoute: async () => world.own && { tokenOut: META.token1, key: 0, amountOut: world.own },
    hubRewardRoute: async () => undefined,
    deadline: async () => 1n,
    ensureAllowance: async () => undefined,
    recordPayout: async (_token: unknown, amount: bigint) => void paidOut.push(amount),
    dex: { name: 'Thena', swapData: () => '0x' },
    sendSwap: async (_rb: unknown, _kind: string, _label: string, { to }: { to: string }) => {
      if (to === 'aggregator' && world.open) Object.assign(rb, { pendingTx: {} });
      if (to === 'aggregator' && world.refused) throw world.refused;
      sent.push(to === 'aggregator' ? 'KyberSwap' : 'eigener Pool');
      return {};
    },
    complete: async () => void Object.assign(rb, { step: 'swap', rewardAmount: undefined }),
  });
  return { step: () => (bot as unknown as { stepSwapReward(rb: RebalanceState): Promise<void> }).stepSwapReward(rb), rb, state, sent, said, paidOut, world };
}

test('the reward goes to the aggregator that pays more, and into the own pool when that does not go through', async () => {
  const good = bench({ offer: 103n * ONE, own: 100n * ONE });
  await good.step();
  assert.deepEqual([good.sent, good.rb.step], [['KyberSwap'], 'swap']);
  for (const failing of [{ refused: reverted() }, { build: new AggregatorError('KyberSwap antwortet mit HTTP 503.', { cause: new NoConnectionError('HTTP 503') }) }]) {
    const late = bench({ offer: 103n * ONE, own: 100n * ONE, ...failing });
    await late.step();
    assert.deepEqual([late.sent, late.rb.step], [['eigener Pool'], 'swap']);
    assert.match(late.said.join(), /Tausch über KyberSwap ging nicht \(.+\)\. Ich tausche in den Pools von Thena\./);
  }
});

test('where the own pools pay far less or are none, other offers are asked for, and then the operation goes on without', async () => {
  for (const own of [undefined, 97n * ONE]) {
    const { step, rb, state, sent, said, paidOut } = bench({ offer: 103n * ONE, own, refused: reverted() });
    for (let tries = 1; tries < REWARD_OFFERS; tries++) await assert.rejects(step(), /Return amount is not enough/);
    assert.equal(rb.step, 'swapReward');
    await step();
    assert.deepEqual([rb.step, rb.rewardAmount, rb.rewardOffers, sent, paidOut], ['swap', undefined, undefined, [], []]);
    assert.deepEqual(state.rewardCarry, { token: REWARD.address, amount: (100n * ONE).toString() }, 'kommt mit den nächsten Rewards');
    assert.match(said.at(-1)!, /^100 THE ließen sich gerade nicht tauschen \(.+\)\. Ich behalte sie im Wallet und tausche sie mit den nächsten Rewards\.$/);
  }
  // a position that is closed has no next rewards: they are the user's
  const exit = bench({ offer: 103n * ONE, refused: reverted(), kind: 'exit' });
  for (let tries = 1; tries < REWARD_OFFERS; tries++) await assert.rejects(exit.step());
  await exit.step();
  assert.deepEqual([exit.rb.step, exit.paidOut, exit.state.rewardCarry], ['swap', [100n * ONE], undefined]);
  // an offer that goes through after all
  const again = bench({ offer: 103n * ONE, refused: reverted() });
  await assert.rejects(again.step());
  again.world.refused = undefined;
  await again.step();
  assert.deepEqual([again.sent, again.rb.step], [['KyberSwap'], 'swap']);
});

test('a silent aggregator is not "no way", a silent node not its refusal, and an open transaction decides first', async () => {
  const silent = bench({ offer: new AggregatorError('KyberSwap antwortet mit HTTP 503.', { cause: new NoConnectionError('HTTP 503') }) });
  await assert.rejects(silent.step(), /HTTP 503/);
  silent.world.offer = 103n * ONE;
  await silent.step();
  assert.deepEqual(silent.sent, ['KyberSwap']);
  // one that knows no way is no reason to wait
  const none = bench({ offer: new AggregatorError('KyberSwap kennt keinen Weg.') });
  await none.step();
  assert.deepEqual([none.rb.step, none.paidOut], ['swap', [100n * ONE]]);
  for (const world of [{ refused: makeError('timeout', 'TIMEOUT', { operation: 'x', reason: 'x' } as never) }, { refused: reverted(), open: true }]) {
    const { step, rb, sent } = bench({ offer: 103n * ONE, own: 100n * ONE, ...world });
    for (let tries = 0; tries <= REWARD_OFFERS; tries++) await assert.rejects(step());
    assert.deepEqual([rb.step, rb.rewardOffers, sent], ['swapReward', undefined, []]);
  }
});
