// Solana: a node that stands still or is far behind shows prices and balances of long ago. The other one is asked then.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { SolanaRpc } from '../src/solana/rpc.ts';

const A = 'https://a.example';
const B = 'https://b.example';
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Two nodes that answer a balance with their own number, at the slot `slots` says. */
function nodes(slots: Record<string, () => number | 'silent'>, urls = [A, B]) {
  const calls: string[] = [];
  const rpc = new SolanaRpc(async (url, body) => {
    const { id, method } = JSON.parse(body) as { id: number; method: string };
    const slot = slots[url]!();
    calls.push(`${new URL(url).host[0]} ${method}`);
    if (slot === 'silent') return { status: 403, body: '<html>Access forbidden</html>' };
    const result = method === 'getSlot' ? slot : { context: { slot }, value: url === A ? 1 : 2 };
    return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id, result }) };
  }, urls);
  return { rpc, calls };
}

/** The clock of the test: Date.now() only moves by `pass`. */
async function withClock(work: (pass: (seconds: number) => void) => Promise<void>): Promise<void> {
  let now = 1_800_000_000_000;
  const clock = mock.method(Date, 'now', () => now);
  try {
    await work((seconds) => (now += seconds * 1000));
  } finally {
    clock.mock.restore();
  }
}

test('a node that stops: after two and a half minutes the other one answers, for ten minutes', () =>
  withClock(async (pass) => {
    let time = 0;
    let stopped = false;
    let atStop = 0;
    const slotNow = () => 1000 + Math.round(time * 2.5);
    const { rpc, calls } = nodes({ [A]: () => (stopped ? atStop : slotNow()), [B]: slotNow });
    const go = (seconds: number) => {
      time += seconds;
      pass(seconds);
    };
    assert.equal(await rpc.balance('x'), 1n);
    await settle();
    assert.deepEqual(calls, ['a getBalance', 'b getSlot'], 'am Anfang einmal verglichen');
    go(30);
    assert.equal(await rpc.balance('x'), 1n);
    atStop = slotNow();
    stopped = true;
    go(60);
    assert.equal(await rpc.balance('x'), 1n, 'eine Minute kann es auch die Chain sein');
    go(100);
    calls.length = 0;
    assert.equal(await rpc.balance('x'), 2n);
    assert.deepEqual(calls, ['a getBalance', 'b getSlot', 'b getBalance']);
    calls.length = 0;
    assert.equal(await rpc.balance('x'), 2n);
    assert.deepEqual(calls, ['b getBalance']);
  }));

test('far behind from the start: found with the second question', () =>
  withClock(async (pass) => {
    const { rpc } = nodes({ [A]: () => 1000, [B]: () => 9000 });
    assert.equal(await rpc.balance('x'), 1n);
    await settle();
    pass(1);
    assert.equal(await rpc.balance('x'), 2n);
  }));

test('the chain itself stands still, or nobody else answers: the node stays, and the others are not asked each time', () =>
  withClock(async (pass) => {
    for (const other of [() => 1000, () => 'silent' as const]) {
      const { rpc, calls } = nodes({ [A]: () => 1000, [B]: other });
      await rpc.balance('x');
      await settle();
      pass(600);
      calls.length = 0;
      assert.equal(await rpc.balance('x'), 1n);
      pass(10);
      assert.equal(await rpc.balance('x'), 1n);
      assert.deepEqual(calls, ['a getBalance', 'b getSlot', 'a getBalance']);
    }
    const only = nodes({ [A]: () => 1000 }, [A]);
    await only.rpc.balance('x');
    pass(6000);
    assert.equal(await only.rpc.balance('x'), 1n);
    assert.equal(only.calls.length, 2);
  }));

test('the good node falls silent: an old answer is better than none', () =>
  withClock(async (pass) => {
    let silent = false;
    const { rpc } = nodes({ [A]: () => 1000, [B]: () => (silent ? 'silent' : 9000) });
    await rpc.balance('x');
    await settle();
    pass(1);
    assert.equal(await rpc.balance('x'), 2n);
    silent = true;
    assert.equal(await rpc.balance('x'), 1n);
  }));
