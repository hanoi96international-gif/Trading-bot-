import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JupiterAccess } from '../src/app/jupiter.ts';
import type { ApiRequest } from '../src/app/device.ts';
import { cleanJupiterKey } from '../src/app/settings.ts';

const HOUR = 3_600_000;
const URL_LITE = 'https://lite-api.jup.ag/tokens/v2/search?query=SOL';

/** Jupiter as the test wants it: what each door answers, and what was asked. */
function setup(key?: string) {
  const world = { key, now: 0, lite: 200, main: 200, free: 200, asked: [] as string[] };
  const access = new JupiterAccess(
    async (request: ApiRequest) => {
      const given = request.headers?.['x-api-key'];
      world.asked.push(`${new URL(request.url).host}${given ? ` ${given}` : ''}`);
      const status = request.url.startsWith('https://lite-api') ? world.lite : given ? world.main : world.free;
      return { status, body: status === 404 ? 'not found' : '{}' };
    },
    () => world.key,
    () => world.now,
  );
  const ask = async (url = URL_LITE) => (await access.request({ method: 'GET', url }, 1000)).status;
  return { world, access, ask };
}

test('Jupiter ohne Schlüssel: der alte Zugang, solange er antwortet, danach von selbst der neue', async () => {
  const { world, access, ask } = setup();
  assert.equal(await ask(), 200);
  world.lite = 429;
  assert.equal(await ask(), 429, 'gebremst heißt nicht abgeschaltet');
  world.lite = 500;
  assert.equal(await ask(), 500);
  assert.equal(access.liteClosed, false);
  assert.deepEqual(new Set(world.asked), new Set(['lite-api.jup.ag']));
  world.asked.length = 0;
  world.lite = 410;
  assert.equal(await ask(), 200);
  assert.equal(await ask(), 200);
  assert.deepEqual(world.asked, ['lite-api.jup.ag', 'api.jup.ag', 'api.jup.ag'], 'der alte wird nicht jedes Mal gefragt');
  assert.equal(access.liteClosed, true);
  // tried again some hours later: it may have been a moment only
  world.now += 7 * HOUR;
  world.lite = 200;
  world.asked.length = 0;
  await ask();
  await ask();
  assert.deepEqual(world.asked, ['lite-api.jup.ag', 'lite-api.jup.ag']);
  assert.equal(access.liteClosed, false);
});

test('Jupiter: ein 404 mit einer Antwort in JSON ist eine Antwort, kein geschlossener Zugang', async () => {
  const access = new JupiterAccess(async (request) => ({ status: 404, body: request.url.includes('lite-api') ? '{"error":"Token not found"}' : '' }), () => undefined);
  await access.request({ method: 'GET', url: URL_LITE }, 1000);
  assert.equal(access.liteClosed, false);
});

test('Jupiter mit Schlüssel: der neue Zugang; ein falscher Schlüssel hält nichts auf und wird genannt', async () => {
  const { world, access, ask } = setup('gut-12345678');
  assert.equal(await ask(), 200);
  assert.equal(access.keyProblem, undefined);
  world.main = 429;
  assert.equal(await ask(), 429, 'auch mit Schlüssel gilt eine Bremse');
  world.main = 401;
  world.asked.length = 0;
  assert.equal(await ask(), 200, 'weiter ohne ihn');
  assert.equal(await ask(), 200);
  assert.deepEqual(world.asked, ['api.jup.ag gut-12345678', 'lite-api.jup.ag', 'lite-api.jup.ag']);
  assert.equal(access.keyProblem, 'unknown');
  // another one is tried at once, and only its own state counts
  world.key = 'neu-12345678';
  world.main = 200;
  assert.equal(access.keyProblem, undefined);
  world.asked.length = 0;
  await ask();
  assert.deepEqual(world.asked, ['api.jup.ag neu-12345678']);
});

test('Jupiter: der Schlüssel geht nur an Jupiter, andere Dienste bleiben unberührt', async () => {
  const { world, ask } = setup('gut-12345678');
  await ask('https://api.dexscreener.com/tokens');
  await ask('https://lite-api.jup.ag.example.com/x');
  assert.deepEqual(world.asked, ['api.dexscreener.com', 'lite-api.jup.ag.example.com']);
});

test('Jupiter: Schlüssel prüfen und reinigen', async () => {
  const { world, access } = setup();
  assert.equal(await access.checkKey('gut-12345678'), 'ok');
  world.main = 403;
  assert.equal(await access.checkKey('gut-12345678'), 'forbidden');
  world.main = 503;
  await assert.rejects(access.checkKey('gut-12345678'), /HTTP 503/);
  assert.equal(cleanJupiterKey(' x-api-key: abcd-1234-efgh \n'), 'abcd-1234-efgh');
  assert.throws(() => cleanJupiterKey('abcd…efgh'), /gekürzte/);
  assert.throws(() => cleanJupiterKey('ä'.repeat(12)), /Zeichen/);
});
