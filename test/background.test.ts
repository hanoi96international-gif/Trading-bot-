import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sleep, useDelay } from '../src/timers.ts';

// device.ts talks to the page's window; in Node the global object stands in for it
(globalThis as unknown as { window: unknown }).window = globalThis;
const { nativePlatform } = await import('../src/app/device.ts');
const { CycleDriver } = await import('../src/app/engine.ts');

type Bridge = Parameters<typeof nativePlatform>[0];
const win = globalThis as unknown as { __aeroTimer?: (id: number) => void };

function bridge(extra: Record<string, unknown>): Bridge {
  const noop = () => undefined;
  return new Proxy(extra, { get: (target, key) => (key in target ? target[key as string] : noop) }) as unknown as Bridge;
}

test('the bot waits on the phone timer: it ends the wait even when the page timer would take much longer', async () => {
  const asked: [number, number][] = [];
  const platform = nativePlatform(
    bridge({
      timer: (id: number, ms: number) => {
        asked.push([id, ms]);
        // the phone answers right away (standing in for a page whose own timers are throttled)
        queueMicrotask(() => win.__aeroTimer?.(id));
      },
    }),
  )!;
  assert.ok(platform.delay, 'delay with a timer of the phone');
  const started = Date.now();
  await platform.delay!(60_000);
  assert.ok(Date.now() - started < 1000, 'vom Timer des Handys beendet');
  assert.deepEqual(asked, [[1, 60_000]]);
  // a second answer for the same timer changes nothing
  win.__aeroTimer?.(1);
});

test('without an answer of the phone the page timer ends the wait; old apps keep the page timer', async () => {
  const platform = nativePlatform(bridge({ timer: () => undefined }))!;
  const started = Date.now();
  await platform.delay!(30);
  assert.ok(Date.now() - started >= 25);
  const old = nativePlatform(bridge({ timer: undefined }))!;
  assert.equal(old.delay, undefined, 'App ohne Timer: die Seite wartet wie bisher');
  const broken = nativePlatform(
    bridge({
      timer: () => {
        throw new Error('weg');
      },
    }),
  )!;
  await broken.delay!(10);
});

test('sleep uses the delay the app sets', async () => {
  const waits: number[] = [];
  useDelay(async (ms) => {
    waits.push(ms);
  });
  try {
    await sleep(15_000);
    await sleep(-5);
    assert.deepEqual(waits, [15_000, 0]);
  } finally {
    useDelay(undefined);
  }
  const started = Date.now();
  await sleep(20);
  assert.ok(Date.now() - started >= 15, 'ohne App der normale Timer');
});

test('the restart note of the phone is read once', () => {
  let note: string | null = 'Der Prüflauf kam seit 7 min nicht weiter';
  const platform = nativePlatform(
    bridge({
      takeRestartNote: () => {
        const text = note;
        note = null;
        return text;
      },
    }),
  )!;
  assert.equal(platform.takeRestartNote?.(), 'Der Prüflauf kam seit 7 min nicht weiter');
  assert.equal(platform.takeRestartNote?.(), undefined);
});

test('each pass of the cycle driver tells the host it starts, so the phone looks after that pass', async () => {
  const events: string[] = [];
  let release: (() => void) | undefined;
  let passes = 0;
  const engine = {
    runCycle: () =>
      new Promise<number>((resolve) => {
        passes++;
        events.push(`pass ${passes}`);
        if (passes === 1) release = () => resolve(30);
        else resolve(45);
      }),
    summary: () => 'ok',
  };
  const driver = new CycleDriver(engine as never, {
    begin: () => events.push('begin'),
    end: (seconds: number) => events.push(`end ${seconds}`),
  });
  driver.trigger();
  // an alarm while the first pass runs: a second pass right after it
  driver.trigger();
  await new Promise((resolve) => setImmediate(resolve));
  release!();
  for (let i = 0; i < 50 && !events.some((event) => event.startsWith('end')); i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(events, ['begin', 'pass 1', 'begin', 'pass 2', 'end 45']);
});
