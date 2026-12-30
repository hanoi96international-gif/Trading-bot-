// A service that does not answer is not a service that says no: from the phone's Java side through the clients to the bots.
import assert from 'node:assert/strict';
import { test } from 'node:test';

(globalThis as { window?: unknown }).window = globalThis;
const { nativePlatform } = await import('../src/app/device.ts');
const { isNoAnswer } = await import('../src/chain.ts');
const { NoConnectionError, busyCause, isSilentService } = await import('../src/no-connection.ts');
const { KyberClient } = await import('../src/app/aggregator.ts');
const { RelayClient } = await import('../src/app/relay.ts');
type Bridge = Parameters<typeof nativePlatform>[0];

/** The Java side: it answers a line without an answer with its error and status 0 (Http.java, catch). */
function phone(error: string) {
  const answer = (id: number) => queueMicrotask(() => (globalThis as unknown as { __aeroHttp: (...args: unknown[]) => void }).__aeroHttp(id, 0, null, error));
  return nativePlatform({ httpPost: answer, httpRequest: answer, yieldPools: answer, openFile: answer } as unknown as Bridge)!;
}

const problem = async (promise: Promise<unknown>) => promise.then(() => assert.fail('kein Fehler'), (error: unknown) => error as Error);

test('phone: a line without an answer is "no answer" for every kind of request, a refusal of the app itself is not', async () => {
  for (const text of ['Zeitüberschreitung', 'Adresse nicht gefunden (kein Internet?)', 'Verbindung abgebrochen']) {
    const platform = phone(text);
    for (const error of [
      await problem(platform.request!({ method: 'GET', url: 'https://api.example' }, 1000)),
      await problem(platform.post('https://rpc.example', '{}', 1000)),
      await problem(platform.yieldPools!(1000)),
    ]) {
      assert.ok(error instanceof NoConnectionError, text);
      assert.equal(error.message, text);
      assert.equal(isSilentService(error), true);
    }
  }
  for (const text of ['Adresse nicht erlaubt: a.example', 'nur https-Adressen', 'Nur https-Adressen (oder http zum eigenen Rechner).', 'Antwort zu groß']) {
    assert.equal(isSilentService(await problem(phone(text).request!({ method: 'GET', url: 'https://a.example' }, 1000))), false, text);
  }
});

test('clients: their own error around it still counts as "no answer", what a service refuses does not', async () => {
  const silent = phone('Zeitüberschreitung').request!;
  const relay = await problem(new RelayClient(silent, () => undefined).chains());
  assert.match(relay.message, /Relay ist gerade nicht erreichbar \(Zeitüberschreitung\)/);
  assert.equal(isSilentService(relay), true);
  const relayWith = async (status: number) => problem(new RelayClient(async () => ({ status, body: '{}' }), () => undefined).chains());
  assert.equal(isSilentService(await relayWith(503)), true);
  assert.equal(isSilentService(await relayWith(429)), true);
  assert.equal(isSilentService(await relayWith(400)), false);
  const kyber = new KyberClient(silent) as unknown as { call(request: unknown): Promise<unknown> };
  assert.equal(isSilentService(await problem(kyber.call({ method: 'GET', url: 'https://aggregator-api.kyberswap.com/base' }))), true);
  assert.deepEqual(busyCause(400), {});
  assert.equal(isSilentService(new Error('kein Weg', busyCause(502))), true);
  assert.equal(isSilentService(new Error('kein Weg')), false);
  // the position bot waits for its node (isNoAnswer), and goes on without a silent server of rewards
  assert.equal(isNoAnswer(new NoConnectionError('Zeitüberschreitung')), false);
  assert.equal(isNoAnswer(relay), false);
});
