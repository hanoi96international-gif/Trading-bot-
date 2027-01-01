// The swap of what a position paid out into the token the user chose (zap out): which tokens are swapped, the gas
// coin unwrapped, what stays in the wallet, failures, waiting for an open operation and old jobs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnits } from 'ethers';
import type { PositionPayout } from '../src/app/engine.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { silentCause } from '../src/no-connection.ts';
import type { SwapPlan, SwapRequest, TokenRef } from '../src/app/trader.ts';
import { ZAP_MAX_TRIES, type ZapHost, type ZapJob, ZapQueue, zapProblem } from '../src/app/zap.ts';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const AERO = '0x940181a94A35A4569E4529A3CDfB74e38FD98631';
const TOKENS: Record<string, TokenRef> = {
  [USDC]: { address: USDC, symbol: 'USDC', decimals: 6 },
  [WETH]: { address: WETH, symbol: 'WETH', decimals: 18 },
  [AERO]: { address: AERO, symbol: 'AERO', decimals: 18 },
};
const USD: Record<string, number> = { [USDC]: 1, [WETH]: 3000, [AERO]: 0.5 };

interface Fake {
  host: ZapHost;
  requests: SwapRequest[];
  swaps: SwapPlan[];
  unwraps: bigint[];
  notes: { title: string; text: string }[];
  logs: string[];
  swapped: string[];
  balances: Map<string, bigint>;
  busy: { value: boolean };
  fail: { left: number };
  /** The app is closed after the swap went out: `steps` are told, nothing comes back. */
  closed?: ('first' | 'last')[];
  /** What the chain says about a transaction. */
  receipts: Map<string, boolean>;
  neverOut: boolean;
}

function plan(request: SwapRequest, gasUsd = 0.05, loss = 0): SwapPlan {
  const tokenIn = TOKENS[request.tokenIn!]!;
  const tokenOut = request.tokenOut ? TOKENS[request.tokenOut]! : { address: WETH, symbol: 'ETH', decimals: 18 };
  const amountIn = parseUnits(request.amount, tokenIn.decimals);
  const usdIn = USD[tokenIn.address]!;
  const usdOut = request.tokenOut ? USD[request.tokenOut]! : USD[WETH]!;
  const valueIn = Number(request.amount) * usdIn * (1 - loss);
  const quoteOut = parseUnits((valueIn / usdOut).toFixed(tokenOut.decimals > 8 ? 12 : 6), tokenOut.decimals);
  return {
    chainId: '8453',
    via: 'pool',
    tokenIn,
    tokenOut,
    nativeIn: false,
    nativeOut: !request.tokenOut,
    wrapIn: false,
    unwrapOut: !request.tokenOut,
    amountIn,
    quoteOut,
    minOut: (quoteOut * 99n) / 100n,
    slippagePercent: request.slippagePercent ?? 0.5,
    symbolIn: tokenIn.symbol,
    symbolOut: tokenOut.symbol,
    usdIn,
    usdOut,
    wayLabel: 'Aero CL100',
    quotes: [{ id: 'pool:aero:0x1', via: 'pool', label: 'Aero CL100', amountOut: quoteOut, gasUsd, best: true, chosen: true }],
    lines: [],
    warnings: [],
  };
}

function fake(options: { gasUsd?: number; loss?: number } = {}): Fake {
  const storage = memoryStorage();
  const f: Fake = {
    requests: [],
    swaps: [],
    unwraps: [],
    notes: [],
    logs: [],
    swapped: [],
    balances: new Map([
      [USDC, parseUnits('1000', 6)],
      [WETH, parseUnits('2', 18)],
      [AERO, parseUnits('500', 18)],
    ]),
    busy: { value: false },
    fail: { left: 0 },
    receipts: new Map(),
    neverOut: false,
    host: undefined as unknown as ZapHost,
  };
  f.host = {
    storage,
    prepareSwap: async (request) => {
      f.requests.push(request);
      return plan(request, options.gasUsd, options.loss);
    },
    swap: async (swapPlan, _progress, watch) => {
      if (f.closed) {
        f.swaps.push(swapPlan);
        for (const step of f.closed) watch.signed?.(`0x${step}${f.swaps.length}`, step, 7);
        return new Promise(() => undefined);
      }
      if (f.fail.left > 0) {
        f.fail.left--;
        // signed and then refused: nothing is left of it
        watch.signed?.('0xrefused', 'last', 7);
        watch.refused?.('0xrefused', 'last');
        throw new Error('execution reverted: Too little received');
      }
      f.swaps.push(swapPlan);
      return { swapHash: `0xswap${f.swaps.length}`, received: swapPlan.quoteOut };
    },
    unwrapNative: async (_chainId, amount) => {
      f.unwraps.push(amount);
      return '0xunwrap';
    },
    outcome: async (_chainId, hashes) => {
      const hash = hashes.find((each) => f.receipts.has(each));
      return hash === undefined ? undefined : { hash, ok: f.receipts.get(hash)! };
    },
    neverOut: async () => f.neverOut,
    wrappedGas: async () => TOKENS[WETH],
    balanceOf: async (_chainId, token) => f.balances.get(token) ?? 0n,
    chainBusy: () => f.busy.value,
    gasSymbol: () => 'ETH',
    log: (_level, text) => f.logs.push(text),
    notify: (title, text) => f.notes.push({ title, text }),
    swapped: (_job, title) => f.swapped.push(title),
  };
  return f;
}

function payout(zapTo: string | undefined, tokens: { address: string; amount: string }[], at = Date.now()): PositionPayout {
  return {
    at,
    kind: 'decrease',
    zapTo,
    chainId: '8453',
    position: 'WETH/USDC #7',
    tokens: tokens.map(({ address, amount }) => ({ address, symbol: TOKENS[address]!.symbol, decimals: TOKENS[address]!.decimals, amount })),
  };
}

test('nothing is queued without a target or without tokens', () => {
  const f = fake();
  const queue = new ZapQueue(f.host);
  assert.equal(queue.add(payout(undefined, [{ address: WETH, amount: '1' }])), undefined);
  assert.equal(queue.add(payout(USDC, [])), undefined);
  assert.deepEqual(queue.list(), []);
});

test('every token paid out is swapped into the target; the target itself stays as it is', async () => {
  const f = fake();
  const queue = new ZapQueue(f.host);
  const job = queue.add(
    payout(USDC.toLowerCase(), [
      { address: WETH, amount: parseUnits('0.5', 18).toString() },
      { address: USDC, amount: parseUnits('1500', 6).toString() },
      { address: AERO, amount: parseUnits('40', 18).toString() },
    ]),
  );
  assert.ok(job);
  assert.equal(job.to, USDC, 'the target is checksummed');
  await queue.run();
  assert.deepEqual(
    f.requests.map((request) => [request.tokenIn, request.tokenOut, request.amount]),
    [
      [WETH, USDC, '0.5'],
      [AERO, USDC, '40.0'],
    ],
  );
  assert.equal(f.swaps.length, 2);
  assert.deepEqual(queue.list(), [], 'the job is done');
  assert.equal(f.notes.length, 1);
  assert.match(f.notes[0]!.text, /WETH\/USDC #7: 0,5 WETH → 1\.500 USDC, 40 AERO → 20 USDC/);
  assert.equal(f.swapped.length, 2);
});

test('the swap takes at most what the wallet holds', async () => {
  const f = fake();
  f.balances.set(WETH, parseUnits('0.2', 18));
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
  await queue.run();
  assert.equal(f.requests[0]!.amount, '0.2');
});

test('into the gas coin: the wrapped gas coin is unwrapped 1:1, the other tokens are swapped into the gas coin', async () => {
  const f = fake();
  const queue = new ZapQueue(f.host);
  queue.add(
    payout('native', [
      { address: WETH, amount: parseUnits('0.5', 18).toString() },
      { address: USDC, amount: parseUnits('300', 6).toString() },
    ]),
  );
  await queue.run();
  assert.deepEqual(f.unwraps, [parseUnits('0.5', 18)]);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0]!.tokenIn, USDC);
  assert.equal(f.requests[0]!.tokenOut, undefined, 'undefined is the gas coin');
  assert.deepEqual(queue.list(), []);
});

test('a token worth less than twice its gas, or a way that loses too much, stays in the wallet', async () => {
  const cheap = fake({ gasUsd: 15 });
  const queue = new ZapQueue(cheap.host);
  queue.add(payout(USDC, [{ address: AERO, amount: parseUnits('40', 18).toString() }]));
  await queue.run();
  assert.equal(cheap.swaps.length, 0);
  assert.match(cheap.logs.join('\n'), /bleibt im Wallet: weniger wert \(20,00 \$\) als das Doppelte des Gases \(15,00 \$\)/);
  assert.deepEqual(queue.list(), [], 'nothing more to do');

  const thin = fake({ loss: 0.05 });
  const second = new ZapQueue(thin.host);
  second.add(payout(USDC, [{ address: WETH, amount: parseUnits('1', 18).toString() }]));
  await second.run();
  assert.equal(thin.swaps.length, 0);
  assert.match(thin.logs.join('\n'), /brächte 5 % weniger als den Wert/);
});

test('a failed swap is tried again at the next run; after the last try the token stays in the wallet', async () => {
  const f = fake();
  f.fail.left = ZAP_MAX_TRIES;
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
  await queue.run();
  assert.equal(queue.list()[0]?.tokens[0]?.tries, 1, 'kept for the next run');
  assert.equal(f.notes.length, 0);
  await queue.run();
  await queue.run();
  assert.deepEqual(queue.list(), []);
  assert.equal(f.notes.length, 1);
  assert.match(f.notes[0]!.text, /WETH aus WETH\/USDC #7 ließ sich nicht in den gewählten Token tauschen \(execution reverted: Too little received\)\. Er bleibt im Wallet\./);
});

test('the swap waits while an operation of a position runs on the chain, and is dropped after 7 days', async () => {
  const f = fake();
  f.busy.value = true;
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
  await queue.run();
  assert.equal(f.requests.length, 0);
  assert.equal(queue.list().length, 1);

  const old = new ZapQueue(fake().host);
  old.add(payout(USDC, [{ address: WETH, amount: '1' }], Date.now() - 8 * 24 * 60 * 60_000));
  await old.run();
  assert.deepEqual(old.list(), []);
});

test('nobody answers: that is no failed try, the swap is made once somebody does, and giving up after a week is said', async () => {
  const f = fake();
  const { prepareSwap } = f.host;
  let trouble: Error | undefined = new Error('Kein Weg gefunden: KyberSwap antwortet nicht', silentCause());
  f.host.prepareSwap = async (request) => {
    if (trouble) throw trouble;
    return prepareSwap(request);
  };
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
  for (let i = 0; i < ZAP_MAX_TRIES + 2; i++) await queue.run();
  trouble = Object.assign(new Error('RPC base nicht erreichbar'), { code: 'NETWORK_ERROR' });
  await queue.run();
  assert.equal(queue.list()[0]?.tokens[0]?.tries ?? 0, 0);
  assert.equal(f.logs.filter((text) => /wartet:/.test(text)).length, 1, 'einmal im Protokoll');
  assert.deepEqual([f.notes.length, f.swaps.length], [0, 0]);
  trouble = undefined;
  await queue.run();
  assert.deepEqual([queue.list().length, f.swaps.length], [0, 1]);

  const old = fake();
  const late = new ZapQueue(old.host);
  late.add(payout(USDC, [{ address: WETH, amount: '1' }], Date.now() - 8 * 24 * 60 * 60_000));
  await late.run();
  assert.match(old.notes[0]!.text, /verworfen: älter als 7 Tage, die Token bleiben im Wallet/);
});

test('without a price, a payout is not swapped as long as nobody could measure what the swap costs', async () => {
  for (const unmeasured of ['silent', 'small'] as const) {
    const f = fake();
    const { prepareSwap } = f.host;
    f.host.prepareSwap = async (request) => ({ ...(await prepareSwap(request)), usdOut: undefined, unmeasured });
    const queue = new ZapQueue(f.host);
    queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
    await queue.run();
    assert.equal(f.swaps.length, 0, unmeasured);
    // silent: asked again later; too small to measure: it stays in the wallet
    assert.equal(queue.list().length, unmeasured === 'silent' ? 1 : 0);
    if (unmeasured === 'small') assert.match(f.logs.join('\n'), /bleibt im Wallet: für einen der Token fehlt der Kurs, und was der Tausch kostet, lässt sich nicht nachrechnen/);
  }
});

test('two runs at once swap each token only once', async () => {
  const f = fake();
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: WETH, amount: parseUnits('0.5', 18).toString() }]));
  await Promise.all([queue.run(), queue.run()]);
  assert.equal(f.swaps.length, 1);
});

test('zapProblem passes a swap without prices (the minimum of the trader protects it)', () => {
  const request = { chainId: '8453', tokenIn: WETH, tokenOut: USDC, amount: '1' };
  const without = { ...plan(request), usdIn: undefined, usdOut: undefined };
  assert.equal(zapProblem(without, parseUnits('1', 18), 18), undefined);
  assert.equal(zapProblem(plan(request), parseUnits('1', 18), 18), undefined);
});

/** Runs the queue until its swap is out, then "closes" the app: a new queue over the same storage goes on. */
async function closedDuring(f: Fake, steps: ('first' | 'last')[]): Promise<ZapQueue> {
  const queue = new ZapQueue(f.host);
  queue.add(payout(USDC, [{ address: AERO, amount: parseUnits('40', 18).toString() }]));
  f.closed = steps;
  void queue.run();
  await new Promise((resolve) => setTimeout(resolve, 5));
  f.closed = undefined;
  assert.equal(f.swaps.length, 1);
  return new ZapQueue(f.host);
}

test('an app closed while a swap was on its way looks up what became of it and never swaps twice', async () => {
  const f = fake();
  const queue = await closedDuring(f, ['last']);
  // not in a block yet: it waits, however often it is asked
  await queue.run();
  await queue.run();
  assert.equal(f.swaps.length, 1);
  assert.equal(queue.list().length, 1);
  // the wallet still holds 500 AERO of its own: they are not touched
  f.receipts.set('0xlast1', true);
  await queue.run();
  assert.equal(f.swaps.length, 1);
  assert.deepEqual(queue.list(), []);
  assert.equal(f.swapped.length, 1);
  assert.match(f.swapped[0]!, /^40 AERO → ≈ /);
});

test('a swap the chain refused after the app was closed is tried again', async () => {
  const f = fake();
  const queue = await closedDuring(f, ['last']);
  f.receipts.set('0xlast1', false);
  await queue.run();
  assert.equal(f.swaps.length, 2);
  assert.deepEqual(queue.list(), []);
});

test('the first of two swaps went through, then the app was closed: said, and the wallet\'s own tokens stay', async () => {
  const f = fake();
  const queue = await closedDuring(f, ['first']);
  f.receipts.set('0xfirst1', true);
  await queue.run();
  assert.equal(f.swaps.length, 1);
  assert.deepEqual(queue.list(), []);
  assert.match(f.notes.at(-1)!.title, /zur Hälfte/);
  // both went out and the second was refused: the same
  const g = fake();
  const other = await closedDuring(g, ['first', 'last']);
  g.receipts.set('0xfirst1', true);
  g.receipts.set('0xlast1', false);
  await other.run();
  assert.equal(g.swaps.length, 1);
  assert.match(g.notes.at(-1)!.title, /zur Hälfte/);
});

test('a swap that was signed but never went out is tried again after half an hour', async () => {
  const f = fake();
  const queue = await closedDuring(f, ['last']);
  await queue.run();
  assert.equal(f.swaps.length, 1, 'first it waits: it may still be on its way');
  const stored = JSON.parse(f.host.storage.get('zapQueue')!) as ZapJob[];
  stored[0]!.tokens[0]!.sent!.at -= 31 * 60_000;
  f.host.storage.set('zapQueue', JSON.stringify(stored));
  f.neverOut = true;
  await queue.run();
  assert.equal(f.swaps.length, 2);
  assert.deepEqual(queue.list(), []);
});

test('a swap that never gets into a block is left alone after half an hour, and said', async () => {
  const f = fake();
  const queue = await closedDuring(f, ['last']);
  const stored = JSON.parse(f.host.storage.get('zapQueue')!) as ZapJob[];
  stored[0]!.tokens[0]!.sent!.at -= 31 * 60_000;
  f.host.storage.set('zapQueue', JSON.stringify(stored));
  await queue.run();
  assert.equal(f.swaps.length, 1);
  assert.deepEqual(queue.list(), []);
  assert.match(f.notes.at(-1)!.title, /unklar/);
});
