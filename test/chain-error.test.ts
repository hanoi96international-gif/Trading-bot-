// The words of a refusal and of a silence: a contract said no, or nobody said anything.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSilence, refusal, shortError } from '../src/app/chain-error.ts';
import { TradeError } from '../src/app/trader.ts';
import { NoConnectionError, isSilentService } from '../src/no-connection.ts';

const said = (reason: string) => Object.assign(new Error(`execution reverted: "${reason}"`), { code: 'CALL_EXCEPTION', shortMessage: `execution reverted: "${reason}"`, data: '0x08c379a0', reason });

test('refusal: what the chain said, or that nobody answered and what is open now', () => {
  const [no, noOptions] = refusal('Der Vertrag lehnt die Überweisung ab', 'ob der Vertrag sie annimmt', said('paused'));
  assert.match(no, /^Der Vertrag lehnt die Überweisung ab: .*paused/);
  assert.deepEqual(noOptions, {});
  for (const silent of [Object.assign(new Error('request timeout'), { code: 'TIMEOUT', shortMessage: 'request timeout' }), new NoConnectionError('HTTP 503'), new TradeError('KyberSwap ist nicht erreichbar.', { cause: new NoConnectionError('HTTP 429') })]) {
    const [open, options] = refusal('Der Vertrag lehnt die Überweisung ab', 'ob der Vertrag sie annimmt', silent);
    assert.equal(open, `Die Chain antwortet gerade nicht, ob der Vertrag sie annimmt, weiß die App nicht: ${shortError(silent)}`);
    // it stays a silence, however often it is put in other words: a bot does not count it as its failure
    assert.ok(isSilence(new TradeError(open, options)));
    assert.ok(isSilentService(new TradeError(...refusal('nein', 'offen', new TradeError(open, options)))));
  }
});
