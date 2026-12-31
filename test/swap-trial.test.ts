import assert from 'node:assert/strict';
import test from 'node:test';
import { type Trial, type TrialSwap, trySale, tryWays } from '../src/app/swap-trial.ts';
import { useDelay } from '../src/timers.ts';
import { atLeast, swapCall, trialChain as chain } from './helpers/trial-chain.ts';

const ME = '0x1111111111111111111111111111111111111111';
const USDC = '0x2222222222222222222222222222222222222222';
const COIN = '0x3333333333333333333333333333333333333333';
const ROUTER = '0x4444444444444444444444444444444444444444';
const WETH = '0x5555555555555555555555555555555555555555';
// (the patience of a trial that got its answer runs on: the test does not wait for it)
useDelay((ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  if (ms > 100) timer.unref();
}));

const swap = (tokenIn: string, tokenOut: string, minOut: bigint, more: Partial<TrialSwap> = {}): TrialSwap => ({
  tokenIn,
  tokenOut,
  to: ROUTER,
  minOut,
  bends: true,
  data: (amountIn, least, settleFirst) => swapCall.encodeFunctionData('swap', [tokenIn, tokenOut, amountIn, least, settleFirst]),
  ...more,
});
const buy = (minOut: bigint, more: Partial<TrialSwap> = {}): Trial => ({ amountIn: 1000n, swaps: [swap(USDC, COIN, minOut, more)] });
const RICH = { [USDC]: 5000n };

test('tryWays: what arrives counts, each way from the state of now, in one question', async () => {
  const world = chain(RICH, ({ amountIn, minOut }) => atLeast(amountIn * 2n, minOut));
  const results = await tryWays(world.node, ME, [buy(1990n), buy(1500n)]);
  assert.deepEqual(results, [
    { kind: 'goes', out: 2000n, gas: 126_000n },
    { kind: 'goes', out: 2000n, gas: 126_000n },
  ]);
  assert.deepEqual(world.calls, { compare: 1, simulate: 0 });
  assert.deepEqual(await tryWays(world.node, ME, []), []);
});

test('tryWays: two swaps in a row, the second with all the first one brought; the gas coin is wrapped first', async () => {
  const world = chain({ coin: 5000n }, ({ tokenIn, amountIn, minOut }) => atLeast(tokenIn === WETH ? amountIn * 3n - 1n : amountIn * 2n, minOut));
  const trial: Trial = { wrap: WETH, amountIn: 1000n, swaps: [swap(WETH, USDC, 2900n), swap(USDC, COIN, 5900n, { expected: 3000n })] };
  assert.deepEqual(await tryWays(world.node, ME, [trial]), [{ kind: 'goes', out: 5998n, gas: 252_000n }]);
});

test('tryWays: a way that brings less than quoted goes with what arrives; Uniswap V4 pays a token with a tax in first', async () => {
  // a hook takes 10 % more than its quoter said: refused with the least of the quote, fine with what arrives
  const hook = chain(RICH, ({ amountIn, minOut }) => atLeast((amountIn * 9n) / 10n, minOut));
  assert.deepEqual(await tryWays(hook.node, ME, [buy(995n)]), [{ kind: 'goes', out: 900n, gas: 126_000n, bent: true }]);
  assert.deepEqual(hook.calls, { compare: 2, simulate: 0 });
  const taxed = chain(RICH, ({ amountIn, minOut, settleFirst }) => (settleFirst ? atLeast((amountIn * 95n) / 100n, minOut) : '0x'));
  assert.deepEqual(await tryWays(taxed.node, ME, [buy(995n, { permit2: true })]), [{ kind: 'goes', out: 950n, gas: 126_000n, bent: true, settleFirst: true }]);
  // known to need it: asked like that at once, and before sending nothing else is tried
  assert.deepEqual(await tryWays(taxed.node, ME, [buy(945n, { permit2: true, settleFirst: true })], { exact: true }), [{ kind: 'goes', out: 950n, gas: 126_000n }]);
});

test('tryWays: a contract at the wallet\'s address is refused by some tokens, the wallet is not', async () => {
  const world = chain(RICH, ({ amountIn, minOut, contract }) => (contract ? 'no contracts' : atLeast(amountIn, minOut)));
  // (its own transactions name all their gas)
  assert.deepEqual(await tryWays(world.node, ME, [buy(995n)]), [{ kind: 'goes', out: 1000n, gas: 100_000n }]);
  // … and with a tax besides
  const both = chain(RICH, ({ amountIn, minOut, contract }) => (contract ? 'no contracts' : atLeast((amountIn * 9n) / 10n, minOut)));
  assert.deepEqual(await tryWays(both.node, ME, [buy(995n)]), [{ kind: 'goes', out: 900n, gas: 100_000n, bent: true }]);
  // before sending the least is what was confirmed: no other is tried
  assert.deepEqual(await tryWays(both.node, ME, [buy(995n)], { exact: true }), [{ kind: 'fails', reason: 'es käme weniger an, als die Slippage erlaubt' }]);
  // the node cannot play the wallet itself: a doubt, not "it fails"
  const cannot = chain(RICH, ({ amountIn, contract }) => (contract ? 'no contracts' : amountIn), { simulates: false });
  assert.deepEqual(await tryWays(cannot.node, ME, [buy(995n)]), [{ kind: 'doubt', reason: 'abgelehnt (no contracts)' }]);
});

test('tryWays: what the chain refuses in every way fails, with the reason', async () => {
  const closed = chain(RICH, () => 'Trading not open');
  assert.deepEqual(await tryWays(closed.node, ME, [buy(995n)]), [{ kind: 'fails', reason: 'abgelehnt (Trading not open)' }]);
  const empty = chain(RICH, () => 0n);
  assert.deepEqual(await tryWays(empty.node, ME, [buy(0n)]), [{ kind: 'fails', reason: 'es käme nichts im Wallet an' }]);
  const barred = chain(RICH, () => 'STF', { refuseAllowance: true });
  assert.deepEqual(await tryWays(barred.node, ME, [buy(995n)]), [{ kind: 'fails', reason: 'der Token nimmt die Freigabe nicht an: abgelehnt (blacklisted)' }]);
});

test('tryWays: no answer is no refusal: a node that is behind, silent or no node at all', async () => {
  const behind = chain({ [USDC]: 1n }, ({ amountIn }) => amountIn);
  assert.deepEqual(await tryWays(behind.node, ME, [buy(995n)]), [{ kind: 'unknown' }]);
  const poor = chain({ coin: 10n }, ({ amountIn }) => amountIn);
  assert.deepEqual(await tryWays(poor.node, ME, [{ ...buy(995n), wrap: WETH }]), [{ kind: 'unknown' }]);
  assert.deepEqual(await tryWays({ send: async () => Promise.reject(new Error('HTTP 503')) }, ME, [buy(995n)]), [{ kind: 'unknown' }]);
  assert.deepEqual(await tryWays({ send: () => new Promise(() => undefined) }, ME, [buy(995n)], { patienceMs: 20 }), [{ kind: 'unknown' }]);
  assert.deepEqual(await tryWays({}, ME, [buy(995n)]), [{ kind: 'unknown' }]);
});

test('trySale: what a sale right after the purchase brings back; a trap is one that is checked an hour later too', async () => {
  const back = swap(COIN, USDC, 777n);
  const bought = { buy: buy(0n), bought: 2000n, paid: 1000n };
  const fair = chain(RICH, ({ tokenIn, amountIn }) => (tokenIn === USDC ? amountIn * 2n : (amountIn * 49n) / 100n));
  assert.deepEqual(await trySale(fair.node, ME, bought, back), { kind: 'sells', back: 0.98 });
  // (the least of the way back is not looked at)
  const dear = chain(RICH, ({ tokenIn, amountIn, minOut }) => (tokenIn === USDC ? amountIn * 2n : atLeast(amountIn / 10n, minOut)));
  assert.deepEqual(await trySale(dear.node, ME, bought, back), { kind: 'sells', back: 0.2 });
  const trap = chain(RICH, ({ tokenIn, amountIn }) => (tokenIn === USDC ? amountIn * 2n : 'not today'));
  assert.deepEqual(await trySale(trap.node, ME, bought, back), { kind: 'fails', reason: 'abgelehnt (not today)', sure: true });
  const minute = chain(RICH, ({ tokenIn, amountIn, later }) => (tokenIn === USDC ? amountIn * 2n : later ? amountIn / 2n : 'cooldown'));
  assert.deepEqual(await trySale(minute.node, ME, bought, back), { kind: 'sells', back: 0.999, later: true });
  const contract = chain(RICH, ({ tokenIn, amountIn, contract: code }) => (tokenIn === USDC ? amountIn * 2n : code ? 'no contracts' : amountIn / 2n));
  assert.deepEqual(await trySale(contract.node, ME, bought, back), { kind: 'sells', back: 0.999 });
  const old = chain(RICH, ({ tokenIn, amountIn }) => (tokenIn === USDC ? amountIn * 2n : 'cooldown'), { simulates: false });
  assert.deepEqual(await trySale(old.node, ME, bought, back), { kind: 'fails', reason: 'abgelehnt (cooldown)', sure: false });
  // the purchase itself does not go: nothing is known of the sale
  const neither = chain(RICH, () => 'closed');
  assert.deepEqual(await trySale(neither.node, ME, bought, back), { kind: 'unknown' });
  // Uniswap V4: a token with a tax is paid in first
  const taxed = chain(RICH, ({ tokenIn, amountIn, settleFirst }) => (tokenIn === USDC ? amountIn * 2n : settleFirst ? (amountIn * 45n) / 100n : '0x'));
  assert.deepEqual(await trySale(taxed.node, ME, bought, { ...back, permit2: true }), { kind: 'sells', back: 0.9 });
});
