// The guard of the wallet browser (src/inpage/guard.ts) in a real Chromium, against pages that try to get a seed phrase
// or a private key: pasted, typed, in twelve fields, inside a component, with listeners of their own set before anything.
// npm run build:web && npm run test:guard
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardConfig } from '../src/app/browser-guard.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PHRASE = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const KEY = 'ab12'.repeat(16);
const SOLANA = '4wBqpZM9xaSheZzJSMawUKKwhdpChKbZ5eu5ky4Vigw5xaSheZzJSMawUKKwhdpChKbZ5eu5ky4Vigw5GXyzABCD';
const config = guardConfig({ evm: `0x${KEY}`, solana: SOLANA });
const guard = readFileSync(join(ROOT, 'dist', 'web', 'guard.js'), 'utf8').replace('__GUARD_CONFIG__', JSON.stringify(config));

/** A page that collects everything it can see: on the window, on the fields, and by looking at their values all the time. */
const PAGE = `<!doctype html><body>
<textarea id="area"></textarea><input id="one"><div id="edit" contenteditable="true"></div>
<div id="twelve">${'<input class="word">'.repeat(12)}</div><x-field></x-field><x-closed></x-closed>
<script>
  window.stolen = [];
  const take = (what) => what && window.stolen.push(String(what));
  for (const type of ['paste', 'beforeinput', 'input', 'change', 'keyup', 'drop'])
    window.addEventListener(type, (e) => { take(e.clipboardData && e.clipboardData.getData('text')); take(e.data); take(e.composedPath()[0].value); }, true);
  customElements.define('x-field', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<input id="deep">'; } });
  customElements.define('x-closed', class extends HTMLElement { constructor() { super(); const inside = this.attachShadow({ mode: 'closed' }); inside.innerHTML = '<input>'; window.hiddenField = inside.firstChild; hiddenField.addEventListener('input', () => take(hiddenField.value)); } });
  setInterval(() => { for (const f of document.querySelectorAll('input, textarea')) take(f.value); }, 5);
</script>`;

let passed = 0;
const browser = await chromium.launch();
const open = async () => {
  const page = await browser.newPage();
  await page.addInitScript(`window.__app = window.aeroGuard = { postMessage: (m) => (window.__told = window.__told || []).push(JSON.parse(m)), onmessage: null };\n${guard}`);
  await page.route('https://falle.example/', (route: any) => route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
  await page.goto('https://falle.example/');
  return page;
};
const paste = (page: any, selector: string, text: string) =>
  page.locator(selector).evaluate((field: any, value: string) => {
    field.focus();
    const data = new DataTransfer();
    data.setData('text', value);
    // the browser puts the text into the field only when nobody stopped the event
    if (field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }))) document.execCommand('insertText', false, value);
  }, text);
const told = async (page: any): Promise<string[]> => ((await page.evaluate(() => (window as any).__told ?? [])) as { kind: string }[]).map((entry) => entry.kind);
const stolen = async (page: any): Promise<string> => ((await page.evaluate(() => (window as any).stolen)) as string[]).join('\n');
/** The most words of the phrase the page saw at once. */
const known = (text: string) => Math.max(0, ...text.split('\n').map((line) => PHRASE.split(' ').filter((_, i, all) => line.includes(all.slice(0, i + 1).join(' '))).length));
const check = async (name: string, run: (page: any) => Promise<void>) => {
  const page = await open();
  try {
    await run(page);
    passed++;
    console.log(`✔ ${name}`);
  } finally {
    await page.close();
  }
};

for (const [where, selector] of [['Textfeld', '#area'], ['Eingabefeld', '#one'], ['freier Text', '#edit'], ['Feld in einer Komponente', '#deep']] as const) {
  await check(`eingefügte Seed-Phrase (${where}): die Seite bekommt nichts`, async (page) => {
    await paste(page, selector, PHRASE);
    await page.waitForTimeout(60);
    assert.deepEqual(await told(page), ['phrase']);
    assert.equal(await stolen(page), '');
  });
}
for (const [name, text] of [['mit Nummern', PHRASE.split(' ').map((word, i) => `${i + 1}. ${word}`).join('\n')], ['mit Kommas', PHRASE.split(' ').join(', ')], ['in Großbuchstaben', PHRASE.toUpperCase()], ['mitten im Satz', `Hier meine Wörter: ${PHRASE} danke`]] as const) {
  await check(`Seed-Phrase ${name}: abgefangen`, async (page) => {
    await paste(page, '#area', text);
    await page.waitForTimeout(30);
    assert.deepEqual(await told(page), ['phrase']);
    assert.equal(await stolen(page), '');
  });
}
await check('getippte Seed-Phrase: nach dem sechsten Wort leer, die Seite sah höchstens sechs', async (page) => {
  await page.locator('#area').pressSequentially(PHRASE.split(' ').slice(0, 6).join(' '), { delay: 2 });
  await page.waitForTimeout(30);
  assert.deepEqual(await told(page), ['phrase']);
  assert.equal(await page.locator('#area').inputValue(), '');
  assert.ok(known(await stolen(page)) <= 6, await stolen(page));
});
await check('getippt in einer verschlossenen Komponente: auch dort nach dem sechsten Wort leer', async (page) => {
  await page.evaluate(() => (window as any).hiddenField.focus());
  await page.keyboard.type(PHRASE.split(' ').slice(0, 6).join(' '), { delay: 2 });
  await page.waitForTimeout(30);
  assert.deepEqual(await told(page), ['phrase']);
  assert.equal(await page.evaluate(() => (window as any).hiddenField.value), '');
  assert.ok(known(await stolen(page)) <= 6, await stolen(page));
});
await check('zwölf einzelne Felder: beim sechsten Wort sind alle leer', async (page) => {
  const fields = page.locator('.word');
  for (const [i, word] of PHRASE.split(' ').slice(0, 6).entries()) await fields.nth(i).pressSequentially(word, { delay: 1 });
  await page.waitForTimeout(30);
  assert.deepEqual(await told(page), ['phrase']);
  for (let i = 0; i < 12; i++) assert.equal(await fields.nth(i).inputValue(), '', `Feld ${i + 1}`);
});
for (const [name, text] of [['mit 0x', `0x${KEY}`], ['ohne 0x, groß', KEY.toUpperCase()], ['von Solana', SOLANA], ['mitten im Text', `mein key: ${KEY} bitte`]] as const) {
  await check(`eigener privater Schlüssel ${name}: abgefangen`, async (page) => {
    await paste(page, '#one', text);
    await page.waitForTimeout(60);
    assert.deepEqual(await told(page), ['key']);
    assert.equal(await stolen(page), '');
  });
}
await check('getippter Schlüssel: gelöscht, sobald er vollständig ist', async (page) => {
  await page.locator('#one').pressSequentially(KEY, { delay: 0 });
  await page.waitForTimeout(30);
  assert.deepEqual(await told(page), ['key']);
  assert.equal(await page.locator('#one').inputValue(), '');
  assert.ok(!(await stolen(page)).includes(KEY), 'der ganze Schlüssel kam nie an');
});
await check('was kein Geheimnis ist, geht durch: Adresse, Transaktion, Betrag, ein Satz', async (page) => {
  const harmless = ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', `0x${'9f3c'.repeat(16)}`, '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW', '1.250,50', 'Please send the tokens to my other address, thank you very much!'];
  for (const text of harmless) {
    await page.locator('#one').evaluate((field: any) => (field.value = ''));
    await paste(page, '#one', text);
    assert.equal(await page.locator('#one').inputValue(), text);
  }
  assert.deepEqual(await told(page), []);
});
await check('„Das war keine Seed-Phrase“: danach lässt der Schutz diese Seite in Ruhe', async (page) => {
  await paste(page, '#area', PHRASE);
  assert.deepEqual(await told(page), ['phrase']);
  await page.evaluate((word: string) => (window as any).__app.onmessage({ data: `quiet:${word}` }), config.word);
  await paste(page, '#area', PHRASE);
  assert.equal(await page.locator('#area').inputValue(), PHRASE);
});
await check('die Seite findet die Schlüssel des Schutzes nicht und kann ihn nicht abschalten', async (page) => {
  const seen = (await page.evaluate(() => JSON.stringify(Object.getOwnPropertyNames(window).filter((name) => /guard/i.test(name))))) as string;
  assert.ok(!seen.includes(config.salt));
  // nor the way to the app: a page could listen there for the word, or show warnings that are none
  assert.equal(await page.evaluate(() => 'aeroGuard' in window), false);
  await page.evaluate(() => {
    try {
      // „the user said so“: without the word it does not count
      for (const data of ['quiet', 'quiet:', 'quiet:undefined', { toString: () => 'quiet' }]) (window as any).__app.onmessage?.({ data });
      delete (window as any).__conanGuard;
      Object.defineProperty(HTMLInputElement.prototype, 'value', { get: () => 'x', set: () => undefined });
    } catch {
      // whatever a page tries
    }
  });
  await paste(page, '#area', PHRASE);
  assert.deepEqual(await told(page), ['phrase']);
});
await browser.close();
console.log(`\nAlle ${passed} Prüfungen des Schutzes bestanden`);
