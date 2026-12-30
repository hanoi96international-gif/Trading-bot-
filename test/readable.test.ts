// No "HTTP 503" on the page: codes in words, everything else untouched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readable, reasonOf } from '../src/readable.ts';

test('readable: codes of servers and the phone in words', () => {
  const cases: [string, string][] = [
    ['Base: RPC 127.0.0.1:8900 antwortet mit HTTP 0. Ich nutze vorübergehend eine Ersatz-RPC.', 'Base: RPC 127.0.0.1:8900 antwortet nicht. Ich nutze vorübergehend eine Ersatz-RPC.'],
    ['RPC a.example antwortet mit HTTP 429.', 'RPC a.example begrenzt gerade die Anfragen.'],
    ['RPC a.example antwortet mit HTTP 400: block range greater than 1000 max', 'RPC a.example lehnt die Anfrage ab (Fehler 400): block range greater than 1000 max'],
    ['fables.fi antwortet mit HTTP 502', 'fables.fi ist gerade gestört (Fehler 502)'],
    ['limited.example begrenzt die Anfragen (HTTP 429): Ich frage vorübergehend', 'limited.example begrenzt die Anfragen: Ich frage vorübergehend'],
    ['Merkl antwortet nicht (HTTP 503).', 'Merkl antwortet nicht (Fehler 503).'],
    ['HyperCore antwortet nicht (HTTP –)', 'HyperCore antwortet nicht'],
    ['KyberSwap: HTTP 503 · Merkl: HTTP 429', 'KyberSwap: gerade gestört, Fehler 503 · Merkl: zu viele Anfragen, später noch einmal'],
    ['Kurse nicht geladen: HTTP ohne Antwort', 'Kurse nicht geladen: keine Antwort'],
    ['Unichain: RPC a.example nicht erreichbar (Keine Verbindung zu a.example (Load failed)). Ich nutze', 'Unichain: RPC a.example nicht erreichbar (Keine Verbindung zu a.example). Ich nutze'],
    ['RPC a.example antwortet mit HTTP 429 (request=null, response=null, info={ "status": 429 }, code=SERVER_ERROR, version=6.17.0)', 'RPC a.example begrenzt gerade die Anfragen'],
    ['missing revert data (action="call", data=null, transaction={ "to": "0x1" }, code=CALL_EXCEPTION, version=6.17.0). Später', 'missing revert data. Später'],
    ['Kurse nicht geladen: Failed to fetch', 'Kurse nicht geladen: keine Verbindung'],
    ['nicht lesbar (Java exception was raised during method invocation).', 'nicht lesbar (der Speicher des Handys antwortet nicht).'],
  ];
  for (const [from, to] of cases) {
    assert.equal(readable(from), to);
    assert.equal(readable(to), to, 'zweimal ändert nichts');
  }
  for (const text of ['https://hc-ping.com/…', 'Seite nur mit http', 'WETH/USDC 0,05 %']) assert.equal(readable(text), text);
});

test('readable: an error in brackets brings no full stop of its own', () => {
  for (const [from, to] of [
    ['Die Einstellungen waren nicht lesbar (Unbekanntes Format der Einstellungen.). Die App startet neu.', 'Die Einstellungen waren nicht lesbar (Unbekanntes Format der Einstellungen). Die App startet neu.'],
    ['Der Kauf ging nicht (Jupiter kennt keinen Weg.): Ich warte.', 'Der Kauf ging nicht (Jupiter kennt keinen Weg): Ich warte.'],
    ['Nicht lesbar (RPC a.example antwortet mit HTTP 503.).', 'Nicht lesbar (RPC a.example ist gerade gestört (Fehler 503)).'],
  ] as const) assert.equal(readable(from), to);
  for (const text of ['Aktien, Fonds (usw.).', 'Selten (z. B.).', 'Gekauft (am 30.12.).', 'Kein Kurs. (Später noch einmal.)']) assert.equal(readable(text), text);
});

test('readable: an answer that came and says nothing is no refusal', () => {
  assert.equal(readable('Raydium: HTTP 200'), 'Raydium: unlesbare Antwort');
  assert.equal(readable('Relay antwortet mit HTTP 200'), 'Relay antwortet unlesbar');
});

test('reasonOf: the name of a service stands there once', () => {
  assert.equal(reasonOf('KyberSwap', 'KyberSwap antwortet mit HTTP 503'), 'KyberSwap antwortet mit HTTP 503');
  assert.equal(reasonOf('Relay', 'Relay bekommt gerade zu viele Anfragen.'), 'Relay bekommt gerade zu viele Anfragen.');
  assert.equal(reasonOf('Relay', 'Relays Antwort fehlt'), 'Relay: Relays Antwort fehlt');
  assert.equal(reasonOf('Jupiter', 'kein Weg'), 'Jupiter: kein Weg');
  assert.equal(reasonOf('Uniswap V4 0,01 %', 'HTTP 503'), 'Uniswap V4 0,01 %: HTTP 503');
});

test('readable: what the engine says about a mistake of the app never reaches the user', () => {
  for (const [text, words] of [
    ["Nicht lesbar: Cannot read properties of null (reading 'value')", 'Nicht lesbar: die Antwort war unvollständig'],
    ['Lesen: TypeError: Cannot read properties of undefined (reading \'map\').', 'Lesen: die Antwort war unvollständig.'],
    ["Guthaben: null is not an object (evaluating 'e.value')", 'Guthaben: die Antwort war unvollständig'],
    ['Preis: list is not iterable', 'Preis: die Antwort war unvollständig'],
    ['Unexpected token < in JSON at position 0', 'die Antwort war unvollständig'],
    [`Unexpected token '<', "<html>" is not valid JSON`, 'die Antwort war unvollständig'],
    ['Unexpected end of JSON input', 'die Antwort war unvollständig'],
    ['Cannot convert undefined to a BigInt', 'die Antwort war unvollständig'],
  ] as const) assert.equal(readable(text), words, text);
  for (const text of ['Kein Kurs für WETH auf Base.', 'Die Position ist nicht mehr in der App.']) assert.equal(readable(text), text);
});
