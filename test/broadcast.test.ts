// Sending a signed transaction over a network that breaks: nothing goes out twice, nothing that is on its way is called
// a failure (broadcast in chain.ts, sendAndWait in tx.ts, the transfer in wallet-home.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Transaction, type TransactionReceipt, Wallet, makeError } from 'ethers';
import { silence } from '../src/app/chain-error.ts';
import { HalfwayError, type SwapPlan, TradeError, Trader, WayRefusedError } from '../src/app/trader.ts';
import { minedOf, neverOut, sendAndWait } from '../src/app/tx.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { SendLock, broadcast } from '../src/chain.ts';
import { NoConnectionError, isSilentService } from '../src/no-connection.ts';
import { useDelay } from '../src/timers.ts';

const TO = '0x5555555555555555555555555555555555555555';
const wallet = new Wallet(`0x${'12'.repeat(32)}`);
const raw = await wallet.signTransaction({ type: 2, chainId: 8453n, nonce: 3, to: TO, value: 5n, gasLimit: 21_000n, maxPriorityFeePerGas: 1n, maxFeePerGas: 10n });
const hash = Transaction.from(raw).hash!;
const lost = () => makeError('RPC nicht erreichbar', 'NETWORK_ERROR', { event: 'request' });
const said = (message: string) => makeError('could not coalesce error', 'UNKNOWN_ERROR', { error: { code: -32000, message } } as never);

/** A node: `answers` to each try to send (an error, or taken), `knows` what it says about the hash. */
function node(answers: (Error | 'ok')[], knows: () => unknown) {
  const sent: string[] = [];
  return {
    sent,
    send: async (method: string, params: unknown[]) => {
      if (method === 'eth_sendRawTransaction') {
        sent.push(params[0] as string);
        const answer = answers[Math.min(sent.length, answers.length) - 1]!;
        if (answer !== 'ok') throw answer;
        return hash;
      }
      if (method === 'eth_getTransactionByHash') {
        const known = knows();
        if (known instanceof Error) throw known;
        return known;
      }
      throw new Error(method);
    },
  };
}

test('broadcast: a lost answer is asked about, never called a failure', async () => {
  useDelay(() => Promise.resolve());
  try {
    let unclear = 0;
    const count = () => void unclear++;
    // taken at once
    assert.equal(await broadcast(node(['ok'], () => null), raw, count), true);
    assert.equal(unclear, 0);
    // the answer was lost, the chain has it: not sent again
    const kept = node([lost()], () => ({ hash }));
    assert.equal(await broadcast(kept, raw, count), true);
    assert.equal(kept.sent.length, 1);
    // the chain does not know it yet: the very same transaction once more
    const again = node([lost(), said('already known')], () => null);
    assert.equal(await broadcast(again, raw, count), true);
    assert.deepEqual(again.sent, [raw, raw]);
    assert.equal(unclear, 1);
    // it was mined meanwhile: its number is used up
    assert.equal(await broadcast(node([lost(), makeError('nonce has already been used', 'NONCE_EXPIRED', { transaction: {} } as never)], () => lost()), raw), true);
    // nobody answers at all: open, not failed
    assert.equal(await broadcast(node([lost()], () => lost()), raw, undefined, 0), false);
  } finally {
    useDelay(undefined);
  }
});

test('broadcast: a refusal is one, in whatever words, unless the chain has the transaction', async () => {
  useDelay(() => Promise.resolve());
  try {
    await assert.rejects(broadcast(node([makeError('insufficient funds', 'INSUFFICIENT_FUNDS', { transaction: {} } as never)], () => null), raw), /insufficient/);
    await assert.rejects(broadcast(node([said('nonce too low')], () => null), raw));
    const odd = node([said('rejected by policy 7')], () => null);
    await assert.rejects(broadcast(odd, raw));
    assert.equal(odd.sent.length, 1);
    assert.equal(await broadcast(node([said('rejected by policy 7')], () => ({ hash })), raw), true);
    // first no answer, then a refusal: the first try is asked about before it counts
    await assert.rejects(broadcast(node([lost(), said('fee cap too low')], () => null), raw));
  } finally {
    useDelay(undefined);
  }
});

const homeWith = (provider: unknown, lock = new SendLock()) =>
  ({
    requireEngine: () => ({ address: wallet.address, sendLock: () => lock, signerOn: () => wallet }),
    provider: () => provider,
    fees: async () => ({ tip: 1_000_000n, maxFee: 3_000_000n }),
  }) as unknown as WalletHome;

test('sendAndWait: a swap whose answer got lost is waited for, and told before it goes out', async () => {
  useDelay(() => new Promise((resolve) => setTimeout(resolve, 1)));
  try {
    const events: string[] = [];
    let out = '';
    const provider = {
      send: async (method: string, params: unknown[]) => {
        if (method === 'eth_estimateGas') return '0x186a0';
        if (method === 'eth_sendRawTransaction') {
          events.push('out');
          out = Transaction.from(params[0] as string).hash!;
          throw lost();
        }
        if (method === 'eth_getTransactionByHash') return { hash: params[0] };
        throw new Error(method);
      },
      getTransactionCount: async () => 9,
      getBalance: async () => 10n ** 18n,
      getTransactionReceipt: async (each: string) => (each === out ? ({ hash: each, blockNumber: 55, status: 1, logs: [] } as unknown as TransactionReceipt) : null),
    };
    const receipt = await sendAndWait(homeWith(provider), '8453', { to: TO, data: '0x' }, (message) => new Error(message), 60_000, undefined, {
      signed: (_hash, nonce) => events.push(`signed ${nonce}`),
      sent: () => events.push('sent'),
      refused: () => events.push('refused'),
    });
    assert.equal(receipt.hash, out);
    assert.deepEqual(events, ['signed 9', 'out', 'sent']);
    // a chain that does not answer the question before is no "would fail"
    const silent = { ...provider, send: async () => Promise.reject(lost()) };
    await assert.rejects(sendAndWait(homeWith(silent), '8453', { to: TO, data: '0x' }, (message) => new Error(message)), /antwortet gerade nicht, nichts gesendet/);
    // refused: said, and taken back
    const refusing = { ...provider, send: async (method: string) => { if (method === 'eth_estimateGas') return '0x186a0'; throw makeError('replacement fee too low', 'REPLACEMENT_UNDERPRICED', { transaction: {} } as never); } };
    events.length = 0;
    await assert.rejects(sendAndWait(homeWith(refusing), '8453', { to: TO, data: '0x' }, (message) => new Error(message), 60_000, undefined, { signed: () => events.push('signed'), sent: () => events.push('sent'), refused: () => events.push('refused') }), /Senden fehlgeschlagen/);
    assert.deepEqual(events, ['signed', 'refused']);
  } finally {
    useDelay(undefined);
  }
});

test('sendAndWait: the chain\'s "no" is told apart from its silence and from a transaction nobody took', async () => {
  useDelay(() => new Promise((resolve) => setTimeout(resolve, 1)));
  try {
    const reverted = makeError('execution reverted', 'CALL_EXCEPTION', { action: 'estimateGas', data: '0x', reason: null, transaction: { to: TO, data: '0x' }, invocation: null, revert: null } as never);
    const attempt = async (estimate: () => string, taken = true, status = 1): Promise<{ error: Error; refused: boolean | undefined }> => {
      let out = '';
      const provider = {
        send: async (method: string, params: unknown[]) => {
          if (method === 'eth_estimateGas') return estimate();
          if (method === 'eth_sendRawTransaction') {
            if (!taken) throw makeError('replacement fee too low', 'REPLACEMENT_UNDERPRICED', { transaction: {} } as never);
            return (out = Transaction.from(params[0] as string).hash!);
          }
          throw new Error(method);
        },
        getTransactionCount: async () => 9,
        getBalance: async () => 10n ** 18n,
        getTransactionReceipt: async (each: string) => (each === out ? ({ hash: each, blockNumber: 55, status, logs: [] } as unknown as TransactionReceipt) : null),
      };
      let refused: boolean | undefined;
      const fail = (message: string, no?: boolean) => {
        refused = no;
        return new Error(message);
      };
      return sendAndWait(homeWith(provider), '8453', { to: TO, data: '0x' }, fail, 60_000).then(() => assert.fail('ging durch'), (error: Error) => ({ error, refused }));
    };
    const no = await attempt(() => { throw reverted; });
    assert.match(no.error.message, /^Die Transaktion würde fehlschlagen/);
    assert.deepEqual([no.refused, isSilentService(no.error)], [true, false]);
    const failed = await attempt(() => '0x186a0', true, 0);
    assert.match(failed.error.message, /^Transaktion fehlgeschlagen: 0x/);
    assert.deepEqual([failed.refused, isSilentService(failed.error)], [true, false]);
    // no answer: nobody refused anything, and a bot does not count it
    const silent = await attempt(() => { throw lost(); });
    assert.match(silent.error.message, /^Die Chain antwortet gerade nicht, nichts gesendet/);
    assert.deepEqual([silent.refused, isSilentService(silent.error)], [undefined, true]);
    // not taken for its number or its fee: that says nothing about the way of a swap
    const untaken = await attempt(() => '0x186a0', false);
    assert.match(untaken.error.message, /^Senden fehlgeschlagen/);
    assert.deepEqual([untaken.refused, isSilentService(untaken.error)], [undefined, false]);
  } finally {
    useDelay(undefined);
  }
});

test('silence: hung on an error only where nobody answered', () => {
  assert.ok(silence(lost()).cause instanceof NoConnectionError);
  assert.ok(silence(new Error('Relay ist gerade nicht erreichbar.', { cause: new NoConnectionError('HTTP 503') })).cause instanceof NoConnectionError);
  assert.deepEqual(silence(new Error('kein Weg')), {});
  assert.deepEqual(silence(said('nonce too low')), {});
  assert.deepEqual(silence(undefined), {});
  // (an error made with it can be told apart wherever it goes)
  assert.ok(isSilentService(new TradeError('Kein Weg gefunden.', silence(lost()))));
  assert.ok(!isSilentService(new TradeError('Kein Weg gefunden.', silence(new Error('nein')))));
});

test('a transfer by hand whose answer got lost: no failure, the user is told not to send it again', async () => {
  useDelay(() => Promise.resolve());
  try {
    const plan = { chainId: '8453', to: TO, amount: 5n, gasLimit: 21_000n, maxFeePerGas: 10n, maxPriorityFeePerGas: 1n } as Parameters<WalletHome['send']>[0];
    const provider = (answers: (Error | 'ok')[], knows: () => unknown) => ({ ...node(answers, knows), getTransactionCount: async () => 3 });
    const told: string[] = [];
    const watch = { unclear: (each: string) => void told.push(`unclear ${each === hash}`), refused: () => void told.push('refused') };
    const send = (each: unknown) => WalletHome.prototype.send.call(homeWith(each), plan, watch);
    assert.equal(await send(provider([lost(), 'ok'], () => null)), hash);
    assert.deepEqual(told, ['unclear true']);
    told.length = 0;
    await assert.rejects(send(provider([lost(), said('intrinsic gas too low')], () => null)), /Senden fehlgeschlagen/);
    assert.deepEqual(told, ['unclear true', 'refused']);
  } finally {
    useDelay(undefined);
  }
});

test('minedOf and neverOut: certain, or no answer', async () => {
  const receipt = { hash: 'b', status: 1 } as unknown as TransactionReceipt;
  const provider = (answers: Record<string, TransactionReceipt | null | Error>) => ({
    getTransactionReceipt: async (each: string) => {
      const answer = answers[each]!;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  assert.equal(await minedOf(provider({ a: null, b: receipt }), ['a', 'b']), receipt);
  assert.equal(await minedOf(provider({ a: lost(), b: receipt }), ['a', 'b']), receipt);
  assert.equal(await minedOf(provider({ a: null }), ['a']), undefined);
  assert.equal(await minedOf(provider({}), []), undefined);
  await assert.rejects(minedOf(provider({ a: null, b: lost() }), ['a', 'b']));
  const counts = (latest: number, pending: number) => ({ getTransactionCount: async (_: unknown, tag?: unknown) => (tag === 'pending' ? pending : latest) });
  assert.equal(await neverOut(counts(4, 4), TO, 4), true);
  assert.equal(await neverOut(counts(4, 5), TO, 4), false);
  assert.equal(await neverOut(counts(5, 5), TO, 4), false);
});

test('a swap that is through never ends as a failure, whatever breaks after it', async () => {
  useDelay(() => Promise.resolve());
  try {
    const WETH = { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', decimals: 18 };
    const USDC = { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', decimals: 6 };
    const USDG = { address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', symbol: 'USDG', decimals: 6 };
    const base = { chainId: '8453', via: 'pool', dex: 'uniswap-v3', pool: TO, key: 500, amountIn: 10n ** 18n, minOut: 90n, quoteOut: 100n, slippagePercent: 0.5, symbolIn: 'ETH', symbolOut: 'ETH', tokenIn: WETH, tokenOut: USDC } as unknown as SwapPlan;
    /** `fails`: the calls (by what they do) that break. */
    const world = (fails: Record<string, string>, quotes: (bigint | undefined)[] = [100n]) => {
      const done: string[] = [];
      const trader = Object.create(Trader.prototype) as Record<string, unknown>;
      trader.wallet = homeWith({});
      trader.swapInPool = async (_chain: string, _leg: unknown, tokenIn: { symbol: string }, tokenOut: { symbol: string }) => {
        const name = `${tokenIn.symbol}-${tokenOut.symbol}`;
        if (fails[name]) throw new TradeError(fails[name]);
        done.push(name);
        return { hash: name, received: 77n };
      };
      trader.quoteLeg = async () => (quotes.length > 1 ? quotes.shift() : quotes[0]);
      trader.send = async (_chain: string, _to: string, data: string) => {
        const name = data.startsWith('0xd0e30db0') ? 'wrap' : 'unwrap';
        if (fails[name]) throw new TradeError(fails[name]);
        done.push(name);
        return name;
      };
      const swap = (patch: object) => (trader as unknown as Trader).swap({ ...base, ...patch } as SwapPlan, () => undefined);
      return { done, swap, trader };
    };
    // the coin bought could not be unwrapped: bought all the same, and said
    const open = world({ unwrap: 'keine Antwort' });
    const bought = await open.swap({ unwrapOut: true, tokenIn: USDC, tokenOut: WETH });
    assert.equal(bought.received, 77n);
    assert.match(bought.note!, /liegt als WETH im Wallet/);
    // the coin was wrapped and the swap refused: unwrapped again, unless the swap may still come
    const back = world({ 'WETH-USDC': 'Die Transaktion würde fehlschlagen.' });
    await assert.rejects(back.swap({ wrapIn: true }), /würde fehlschlagen\. Deine 1 ETH sind zurück\./);
    assert.deepEqual(back.done, ['wrap', 'unwrap']);
    // … and what kind of failure it was stays with it: refused (another way may go), or no answer (a bot looks again later)
    for (const [thrown, refused, silent] of [
      [new WayRefusedError('Transaktion fehlgeschlagen: 0x3'), true, false],
      [new TradeError('Die Chain antwortet gerade nicht, nichts gesendet.', silence(lost())), false, true],
      [new TradeError('Der Token ist gesperrt.'), false, false],
    ] as const) {
      const lasting = world({});
      lasting.trader.swapInPool = async () => Promise.reject(thrown);
      const error = await lasting.swap({ wrapIn: true }).then(() => assert.fail('ging durch'), (each: Error) => each);
      assert.match(error.message, /Deine 1 ETH sind zurück\.$/);
      assert.deepEqual([error instanceof WayRefusedError, isSilentService(error)], [refused, silent], thrown.message);
    }
    const waiting = world({ 'WETH-USDC': 'Keine Bestätigung nach 10 Minuten: 0x1' });
    await assert.rejects(waiting.swap({ wrapIn: true }), /Keine Bestätigung.*liegen dafür als WETH bereit/);
    assert.deepEqual(waiting.done, ['wrap']);
    // two swaps: the second one is asked for until the chain answers, else it is half done
    const next = { dex: 'uniswap-v3', pool: TO, key: 500, mid: USDG, midOut: 50n };
    const slow = world({}, [undefined, undefined, 100n]);
    assert.equal((await slow.swap({ next, minOut: 90n })).received, 77n);
    for (const [fails, quotes, text] of [
      [{}, [undefined], /antwortet Base gerade nicht/],
      [{}, [10n], /weniger als das Minimum/],
      [{ 'USDG-USDC': 'Transaktion fehlgeschlagen: 0x2' }, [100n], /der zweite nicht: Transaktion fehlgeschlagen/],
    ] as const) {
      const half = world(fails as Record<string, string>, [...quotes]);
      await assert.rejects(half.swap({ next, minOut: 90n, wrapIn: true }), (error: Error) => error instanceof HalfwayError && text.test(error.message));
      assert.deepEqual(half.done, ['wrap', 'WETH-USDG']);
    }
  } finally {
    useDelay(undefined);
  }
});
