// The web app for iPhone and iPad (dist/pwa, src/app/web-main.ts) in Chromium, in the size of an iPhone:
// vault with password (and Face ID through a virtual passkey with PRF, where Chromium has one), the wallet set up,
// reload and unlock, wrong password, the vault holds no readable key, a second tab, confirmation of an action,
// the logo service of the service worker and DefiLlama's list filtered like Yields.java.
// Run after `npm run build:web`: npm run test:web
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { Wallet } from 'ethers';

const ROOT = join(import.meta.dirname, '..');
const PWA = join(ROOT, 'dist', 'pwa');
const SHOTS = process.env.SCREENSHOTS ?? join(ROOT, 'dist', 'screenshots');
const PORT = Number(process.env.WEB_PORT ?? 8590);
/** Like GitHub Pages: the app in a folder of the host. */
const BASE = '/Trading-bot-/';
const URL_APP = `http://localhost:${PORT}${BASE}`;
const PASSWORD = 'katze-conan-2026';

if (!existsSync(join(PWA, 'app.js'))) {
  console.error('dist/pwa fehlt: zuerst npm run build:web');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  if (!path.startsWith(BASE)) {
    res.writeHead(404).end();
    return;
  }
  const file = normalize(join(PWA, path.slice(BASE.length) || 'index.html'));
  if (!file.startsWith(PWA) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const passed: string[] = [];
const ok = (text: string) => {
  passed.push(text);
  console.log(`✔ ${text}`);
};

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
// nothing leaves the computer: RPCs and APIs are refused, DefiLlama's list is a small stand-in
const yields = {
  status: 'success',
  data: [
    { pool: 'a', chain: 'Base', project: 'aero-slipstream', symbol: 'WETH-USDC', tvlUsd: 5_000_000, apy: 30, exposure: 'multi', extra: 'weg' },
    { pool: 'b', chain: 'Base', project: 'aero-slipstream', symbol: 'TINY-USDC', tvlUsd: 500, apy: 300, exposure: 'multi' },
    { pool: 'c', chain: 'Base', project: 'morpho-blue', symbol: 'USDC', tvlUsd: 2_000_000, apy: 6, exposure: 'single' },
    { pool: 'd', chain: 'Base', project: 'aave-v3', symbol: 'WETH', tvlUsd: 9_000_000, apy: 0, exposure: 'single' },
  ],
};
/** A picture of one colour, 1800 by 900. */
const bigPicture = (() => {
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(1800, 0);
  head.writeUInt32BE(900, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.alloc(900 * (1 + 1800 * 3)))), part('IEND', Buffer.alloc(0))]);
})();
/** What the picture service asked for. */
const pictureAsked: string[] = [];
await context.route('**/*', (route: any) => {
  const url = new URL(route.request().url());
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue();
  if (['ipfs.filebase.io', 'arweave.net', 'evil.example'].includes(url.hostname)) {
    pictureAsked.push(url.href);
    const big = url.pathname.endsWith('.png');
    return route.fulfill({ status: 200, contentType: big ? 'image/png' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: big ? bigPicture : '{"name":"Eins"}' });
  }
  if (url.href === 'https://yields.llama.fi/pools') return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(yields) });
  return route.abort();
});
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (error: Error) => errors.push(error.message));

// a virtual passkey with PRF (Face ID on the iPhone), where this Chromium has one
let passkey = false;
try {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });
  passkey = true;
} catch (error) {
  console.log(`(kein virtueller Passkey mit PRF in diesem Chromium: ${String(error).split('\n')[0]})`);
}

async function until(what: string, check: () => Promise<boolean>, seconds = 30): Promise<void> {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > seconds * 1000) throw new Error(`Zeitüberschreitung: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

// ------------------------------------------------------------------ first start: the vault
await page.goto(URL_APP);
await page.getByRole('heading', { name: 'Passwort für den Tresor' }).waitFor();
await page.screenshot({ path: join(SHOTS, 'web-1-tresor.png') });
await page.getByLabel('Neues Passwort').fill('kurz');
await page.getByLabel('Passwort wiederholen').fill('kurz');
await page.getByRole('button', { name: 'Tresor anlegen' }).click();
await page.getByText('mindestens 8 Zeichen.').waitFor();
await page.getByLabel('Neues Passwort').fill(PASSWORD);
await page.getByLabel('Passwort wiederholen').fill(`${PASSWORD}x`);
await page.getByRole('button', { name: 'Tresor anlegen' }).click();
await page.getByText('nicht gleich').waitFor();
await page.getByLabel('Passwort wiederholen').fill(PASSWORD);
await page.getByRole('button', { name: 'Tresor anlegen' }).click();
let faceId = false;
if (passkey) {
  const offer = page.getByRole('button', { name: 'Face ID / Touch ID einrichten' });
  await Promise.race([offer.waitFor({ timeout: 20_000 }), page.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 })]);
  if (await offer.isVisible()) {
    await page.screenshot({ path: join(SHOTS, 'web-2-face-id.png') });
    await offer.click();
    await page.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 }).catch(async () => {
      throw new Error(`Face ID nicht eingerichtet: ${await page.locator('.error').allInnerTexts()}`);
    });
    faceId = true;
  }
}
await page.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 });
ok(`Erster Start: Passwort für den Tresor (zu kurz und ungleich abgelehnt)${faceId ? ', Face ID über einen Passkey mit PRF eingerichtet' : ''}, dann die Einrichtung der App`);

// ------------------------------------------------------------------ the wallet
const wallet = Wallet.createRandom();
await page.locator('textarea').first().fill(wallet.privateKey);
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await until('Übersicht mit der Adresse', async () => (await page.locator('.home-account').count()) > 0);
const short = wallet.address.slice(2, 6).toLowerCase();
/** The account's address: in the menu behind the account in the header. */
const shownAddress = async (): Promise<string> => {
  await page.locator('.home-account').click();
  const text = (await page.locator('.dialog .account-row.active').innerText()).toLowerCase();
  await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
  return text;
};
assert.ok((await shownAddress()).includes(short), 'Adresse der Wallet');
await page.screenshot({ path: join(SHOTS, 'web-3-uebersicht.png') });
// what the browser stores: the vault holds no readable key, the settings are in IndexedDB
const stored = await page.evaluate(
  () =>
    new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('conan-money');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['kv', 'vault'], 'readonly');
        const all: unknown[] = [];
        tx.objectStore('vault').get('record').onsuccess = (event) => all.push((event.target as IDBRequest).result);
        tx.objectStore('kv').getAllKeys().onsuccess = (event) => all.push((event.target as IDBRequest).result);
        tx.objectStore('kv').getAll().onsuccess = (event) => all.push((event.target as IDBRequest).result);
        tx.oncomplete = () => resolve(JSON.stringify(all));
      };
    }),
);
assert.ok(!stored.toLowerCase().includes(wallet.privateKey.slice(2).toLowerCase()), 'kein lesbarer Schlüssel im Speicher');
const [vaultRecord, kvKeys] = JSON.parse(stored) as [Record<string, unknown>, string[]];
assert.ok(vaultRecord.secret && (!faceId || vaultRecord.passkey), `Tresor in IndexedDB: ${Object.keys(vaultRecord)}`);
assert.ok(kvKeys.includes('protokoll'), `Daten der App in IndexedDB: ${kvKeys.join(', ')}`);
assert.equal(await page.evaluate(() => localStorage.length), 0, 'nichts im localStorage');
ok('Wallet eingetragen: Übersicht mit der Adresse; im Speicher des Browsers liegt der Schlüssel nur verschlüsselt (IndexedDB)');

// ------------------------------------------------------------------ a second tab: refused (the bot would run twice)
const second = await context.newPage();
await second.goto(URL_APP);
await second.getByRole('heading', { name: 'Schon geöffnet' }).waitFor();
assert.equal(await second.getByRole('button', { name: 'Hier öffnen' }).count(), 1, 'Knopf „Hier öffnen“');
await second.close();
ok('Zweiter Tab: „Schon geöffnet“ mit „Hier öffnen“, die App läuft nur einmal');

// ------------------------------------------------------------------ confirmation of an action (fingerprint/PIN on Android)
const confirmed = page.evaluate(
  () =>
    new Promise<boolean>((resolve) => {
      const w = window as any;
      const original = w.__aeroConfirm;
      w.__aeroConfirm = (id: number, approved: boolean) => {
        if (id === 4711) resolve(approved);
        else original?.(id, approved);
      };
      w.AeroNative.authenticate(4711, 'Senden bestätigen');
    }),
);
const lock = page.locator('.web-lock');
await lock.waitFor();
await lock.getByLabel('Passwort des Tresors').fill('falsch-falsch');
await lock.getByRole('button', { name: 'Bestätigen', exact: true }).click();
await lock.getByText('Das Passwort stimmt nicht.').waitFor();
await lock.getByLabel('Passwort des Tresors').fill(PASSWORD);
await lock.getByRole('button', { name: 'Bestätigen', exact: true }).click();
assert.equal(await confirmed, true);
ok('Bestätigen einer Aktion: falsches Passwort abgelehnt, richtiges bestätigt');

// ------------------------------------------------------------------ service worker: logo service, files kept
await until('Service Worker aktiv', () => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active)));
await page.reload();
await page.getByRole('heading', { name: 'Entsperren' }).waitFor();
assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'Seite vom Service Worker');
const refused = await page.evaluate(async () => (await fetch(`logo?src=${encodeURIComponent('https://evil.example/x.png')}`)).status);
assert.equal(refused, 404, 'fremde Logo-Quelle abgelehnt');
ok('Service Worker: hält die Dateien der App, Logo-Dienst lehnt fremde Quellen ab');
// pictures of NFTs: only from the two gateways, made small, kept; a text is none
const gateway = 'https://ipfs.filebase.io/ipfs/QmeSjSinHpPnmXmspMjwiXyN6zS4E9zccariGR3jxcaWtq';
const pictures: string[] = [];
for (const source of [`${gateway}/gross.png`, `${gateway}/1.json`, 'https://evil.example/x.png', 'http://arweave.net/x', `${gateway}/gross.png`]) {
  pictures.push(
    await page.evaluate(
      (from: string) =>
        new Promise<string>((resolve) => {
          const image = new Image();
          image.onload = () => resolve(`${image.naturalWidth}x${image.naturalHeight}`);
          image.onerror = () => resolve('keins');
          image.src = `bild?src=${encodeURIComponent(from)}`;
        }),
      source,
    ),
  );
}
assert.deepEqual(pictures, ['1280x640', 'keins', 'keins', 'keins', '1280x640'], 'Bilder über den Service Worker');
assert.deepEqual(pictureAsked, [`${gateway}/gross.png`, `${gateway}/1.json`], 'jede Quelle einmal, fremde nie');
ok('Bilder von NFTs: nur über die beiden Gateways, verkleinert und behalten, fremde Seiten nie gefragt');

// ------------------------------------------------------------------ unlock after a reload
await page.screenshot({ path: join(SHOTS, 'web-4-entsperren.png') });
await page.getByLabel('Passwort', { exact: true }).fill('nicht-das-passwort');
await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
await page.getByText('Das Passwort stimmt nicht.').waitFor();
if (faceId) {
  await page.getByRole('button', { name: 'Mit Face ID / Touch ID entsperren' }).click();
} else {
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entsperren', exact: true }).click();
}
await until('Übersicht nach dem Entsperren', async () => (await page.locator('.home-account').count()) > 0);
assert.ok((await shownAddress()).includes(short));
ok(`Neu geladen: falsches Passwort abgelehnt, ${faceId ? 'mit Face ID (Passkey)' : 'mit dem Passwort'} entsperrt, dieselbe Wallet`);

// ------------------------------------------------------------------ DefiLlama's list, filtered like Yields.java
const pools = await page.evaluate(
  () =>
    new Promise<any[]>((resolve, reject) => {
      const w = window as any;
      const original = w.__aeroHttp;
      w.__aeroHttp = (id: number, status: number, body: string | null, error: string | null) => {
        if (id !== 9001) return original?.(id, status, body, error);
        if (error) reject(new Error(error));
        else resolve(JSON.parse(body!));
      };
      w.AeroNative.yieldPools(9001, 20_000);
    }),
);
assert.deepEqual(
  pools.map((pool) => pool.pool),
  ['a', 'c'],
);
assert.equal(pools[0].extra, undefined, 'nur die Felder der Finder');
ok('DefiLlama-Liste: wie Yields.java gefiltert (kleine Pools und Märkte ohne Zins raus)');

// Arweave sends a file's data on to a name under its own: followed there, to nowhere else, and for no other host
const hops: unknown[] = await page.evaluate(async () => {
  const w = window as any;
  const [realFetch, realAnswer] = [w.fetch, w.__aeroHttp];
  const out: unknown[] = [];
  const cases = [
    ['https://arweave.net/abc', 'https://name.arweave.net/abc'],
    ['https://arweave.net/abc', 'https://evil.example/abc'],
    ['https://ipfs.filebase.io/ipfs/abc', ''],
  ];
  for (const [url, to] of cases) {
    out.push(
      await new Promise((resolve) => {
        let mode = '';
        w.fetch = async (_: string, init: RequestInit) => {
          mode = `${init.redirect} ${(init.headers as Record<string, string>).accept}`;
          const response = new Response('{"name":"Eins"}');
          Object.defineProperties(response, { url: { value: to || url }, redirected: { value: Boolean(to) } });
          return response;
        };
        w.__aeroHttp = (_: number, status: number, body: string | null) => resolve([mode, status, body]);
        w.AeroNative.httpRequest(987654, 'GET', url, '', '{"accept":"*/*"}', 5000);
      }),
    );
  }
  [w.fetch, w.__aeroHttp] = [realFetch, realAnswer];
  return out;
});
assert.deepEqual(hops, [['follow */*', 200, '{"name":"Eins"}'], ['follow */*', 0, null], ['error */*', 200, '{"name":"Eins"}']], 'Weiterleitung von Arweave');
ok('Angaben über Arweave: Weiterleitung nur zu einem Namen unter arweave.net');

// ------------------------------------------------------------------ settings: background as on the iPhone
await page.locator('.open-einstellungen').click();
await page.getByText('Bot und Benachrichtigungen').waitFor();
assert.ok((await page.locator('main').innerText()).includes('Bildschirm anlassen'));
await page.screenshot({ path: join(SHOTS, 'web-5-optionen.png'), fullPage: true });
ok('Optionen: Karte „Bot und Benachrichtigungen“ mit „Bildschirm anlassen“ statt der Android-Berechtigungen');

// ------------------------------------------------------------------ the tab bar stays at the bottom (web-viewport.ts)
{
  // iOS left the bar in the middle after the keyboard: played here by a visible area that iOS reports elsewhere
  // (visualViewport.offsetTop/height); no named functions in the page (tsx's __name is missing there)
  const bar = page.locator('nav.tabbar');
  // measured in one step: a redraw between two calls leaves the old bar without a box
  const bottom = () => page.evaluate(() => document.querySelector('nav.tabbar')!.getBoundingClientRect().bottom);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('web-app')), 'Klasse web-app');
  assert.ok(Math.abs((await bottom()) - 844) < 2, `Leiste unten (${await bottom()})`);
  await page.evaluate(() => {
    const w = window as any;
    const proto = Object.getPrototypeOf(w.visualViewport);
    for (const name of ['offsetTop', 'height']) {
      const real = Object.getOwnPropertyDescriptor(proto, name)!.get!;
      Object.defineProperty(proto, name, {
        configurable: true,
        get() {
          const fake = w.__vv?.[name];
          return fake ?? real.call(this);
        },
      });
    }
    w.__vv = { offsetTop: 300 };
    w.visualViewport.dispatchEvent(new Event('resize'));
  });
  await until('Leiste folgt dem sichtbaren Bereich', async () => Math.abs((await bottom()) - 1144) < 2, 5);
  await page.evaluate(() => {
    const w = window as any;
    w.__vv = {};
    w.visualViewport.dispatchEvent(new Event('resize'));
  });
  await until('Leiste wieder an ihrem Platz', async () => Math.abs((await bottom()) - 844) < 2, 5);
  // the keyboard opens (a field has the focus, the visible area is much shorter): the bar hides, and comes back
  await page.evaluate(() => {
    const w = window as any;
    const field = document.createElement('input');
    field.id = 'tastatur-test';
    document.querySelector('main')!.append(field);
    w.__vv = { height: 480 };
    field.focus();
  });
  await until('Leiste weg, solange die Tastatur offen ist', async () => !(await bar.isVisible()), 5);
  await page.evaluate(() => {
    const w = window as any;
    w.__vv = {};
    (document.getElementById('tastatur-test') as HTMLInputElement).blur();
  });
  await until('Leiste nach der Tastatur wieder unten', async () => (await bar.isVisible()) && Math.abs((await bottom()) - 844) < 2, 5);
  await page.evaluate(() => document.getElementById('tastatur-test')?.remove());
  assert.ok(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bar-shift-y').trim() === '0px'));
  ok('Reiter-Leiste: bleibt unten, wenn iOS den sichtbaren Bereich verschiebt; während der Tastatur ausgeblendet');

  // 1.36.1: the document never scrolls, the page scrolls inside #app (iOS moved the fixed bar and the strip behind the
  // clock with the document after the keyboard); scrolled far down, both stay where they belong
  const scroll = () =>
    page.evaluate(() => {
      const doc = document.scrollingElement!;
      const app = document.getElementById('app')!;
      return { doc: doc.scrollHeight - doc.clientHeight, docTop: window.scrollY, app: app.scrollHeight - app.clientHeight, appTop: app.scrollTop };
    });
  const before = await scroll();
  assert.ok(before.doc <= 0 && before.app > 300, `nur #app scrollt (${JSON.stringify(before)})`);
  await page.evaluate(() => (document.getElementById('app')!.scrollTop = 600));
  assert.equal((await scroll()).appTop, 600, 'Seite in #app gescrollt');
  assert.ok(Math.abs((await bottom()) - 844) < 2, `Leiste nach dem Scrollen unten (${await bottom()})`);
  const strip = await page.evaluate(() => {
    const style = getComputedStyle(document.body, '::before');
    return { position: style.position, top: style.top };
  });
  assert.deepEqual(strip, { position: 'fixed', top: '0px' }, 'Streifen hinter der Uhr oben');
  await page.screenshot({ path: join(SHOTS, 'web-7-gescrollt.png') });
  // iOS scrolled the document to show a field above the keyboard and left it there: once no field has the focus, the
  // app puts it back to the top (played here with a body taller than the screen)
  const reset = await page.evaluate(async () => {
    document.body.style.height = '3000px';
    window.scrollTo(0, 300);
    const moved = window.scrollY;
    await new Promise((resolve) => setTimeout(resolve, 300));
    const after = window.scrollY;
    document.body.style.height = '';
    return { moved, after };
  });
  assert.deepEqual(reset, { moved: 300, after: 0 }, 'Dokument wieder oben');
  // a re-drawing of the page keeps where #app stands (a switch of the page draws it anew; clicked twice, as it was)
  await page.evaluate(() => (document.getElementById('app')!.scrollTop = 400));
  for (let twice = 0; twice < 2; twice++) {
    await page.evaluate(() => document.querySelector<HTMLInputElement>('main input[aria-label="Handy wach halten"], main input[aria-label="Bildschirm anlassen"]')!.click());
    await page.waitForTimeout(200);
  }
  assert.equal((await scroll()).appTop, 400, 'Stelle nach dem Neuzeichnen');
  // switching the tab starts at the top
  await page.locator('nav.tabbar').getByRole('tab', { name: 'Übersicht', exact: true }).click();
  await until('neuer Reiter oben', async () => (await scroll()).appTop === 0, 5);
  ok('Web-App: nur der Inhalt scrollt (#app), das Dokument bleibt oben; Leiste und Streifen hinter der Uhr bleiben beim Scrollen an ihrem Platz, ein von iOS verschobenes Dokument kommt zurück');
}

// ------------------------------------------------------------------ an operation of the bot runs: the screen stays on
{
  // no named functions in here: the test runs through tsx, whose helper (__name) the page does not have
  const screen = (await page.evaluate(async () => {
    const w = window as any;
    const calls = { requested: 0, released: 0 };
    const lock: any = {};
    const sentinel: any = {};
    sentinel.release = async () => void calls.released++;
    sentinel.addEventListener = () => undefined;
    lock.request = async () => {
      calls.requested++;
      return sentinel;
    };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: lock });
    const settings = JSON.parse(w.AeroNative.storageGet('einstellungen') ?? '{}');
    w.AeroNative.setBotEnabled(true, false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const before = calls.requested;
    w.AeroNative.setOperation(true, 'Rebalance WETH/USDC');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const during = calls.requested;
    w.AeroNative.setOperation(false, '');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const released = calls.released;
    w.AeroNative.setBotEnabled(Boolean(settings.running), Boolean(settings.keepAwake));
    return { before, during, released };
  })) as { before: number; during: number; released: number };
  assert.deepEqual(screen, { before: 0, during: 1, released: 1 }, 'Bildschirm an nur während des Rebalance');
  ok('Rebalance läuft: der Bildschirm bleibt an (Wake Lock), danach wieder frei; ohne „Bildschirm anlassen“');
}

// ------------------------------------------------------------------ "Hier öffnen": the new copy takes over, the old one stops
{
  const other = await context.newPage();
  await other.goto(URL_APP);
  await other.getByRole('heading', { name: 'Schon geöffnet' }).waitFor();
  await other.getByRole('button', { name: 'Hier öffnen' }).click();
  await other.getByRole('heading', { name: 'Entsperren' }).waitFor();
  // the first window reloads and finds the other copy alive
  await page.getByRole('heading', { name: 'Schon geöffnet' }).waitFor({ timeout: 20_000 });
  await other.close();
  // the closed copy held the lock: the next start takes it without asking
  await page.reload();
  await page.getByRole('heading', { name: 'Entsperren' }).waitFor({ timeout: 20_000 });
  ok('„Hier öffnen“: die neue Kopie übernimmt, die alte lädt neu und zeigt „Schon geöffnet“; ohne laufende Kopie startet die App gleich');

  // a copy that holds the app but does not answer (an old version from before this check, an iPhone app suspended in
  // the background): a new start takes over at once, the old one learns it when it runs again
  await page.close();
  const stale = await context.newPage();
  await stale.goto(`${URL_APP}manifest.webmanifest`);
  await stale.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const w = window as any;
        w.__lost = 'held';
        void navigator.locks
          .request('conan-money-app', (lock: unknown) => {
            resolve();
            return lock ? new Promise(() => undefined) : Promise.resolve();
          })
          .catch((error: Error) => (w.__lost = error.name));
      }),
  );
  const fresh = await context.newPage();
  await fresh.goto(URL_APP);
  await fresh.getByRole('heading', { name: 'Entsperren' }).waitFor({ timeout: 20_000 });
  assert.equal(await fresh.getByRole('heading', { name: 'Schon geöffnet' }).count(), 0, 'keine Karte bei einer Kopie, die nicht antwortet');
  assert.equal(await stale.evaluate(() => (window as any).__lost), 'AbortError', 'die alte Kopie verliert die App');
  await stale.close();
  await fresh.close();
  ok('Alte oder angehaltene Kopie, die nicht antwortet: die neue übernimmt ohne Rückfrage, die alte verliert die App');
}

// ------------------------------------------------------------------ an older iPad: Touch ID without PRF
{
  const ipad = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  await ipad.route('**/*', (route: any) => {
    const url = new URL(route.request().url());
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  const tab = await ipad.newPage();
  tab.on('pageerror', (error: Error) => errors.push(`iPad: ${error.message}`));
  let virtual = false;
  try {
    const cdp = await ipad.newCDPSession(tab);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: false, automaticPresenceSimulation: true },
    });
    virtual = true;
  } catch (error) {
    console.log(`(kein virtueller Passkey in diesem Chromium: ${String(error).split('\n')[0]})`);
  }
  if (virtual) {
    await tab.goto(URL_APP);
    await tab.getByLabel('Neues Passwort').fill(PASSWORD);
    await tab.getByLabel('Passwort wiederholen').fill(PASSWORD);
    await tab.getByRole('button', { name: 'Tresor anlegen' }).click();
    await tab.getByRole('button', { name: 'Face ID / Touch ID einrichten' }).click();
    await tab.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 }).catch(async () => {
      throw new Error(`Touch ID ohne PRF nicht eingerichtet: ${await tab.locator('.error').allInnerTexts()}`);
    });
    const kept = await tab.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const open = indexedDB.open('conan-money');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction('vault', 'readonly');
            const out: string[] = [];
            tx.objectStore('vault').get('record').onsuccess = (event) => out.push(Object.keys((event.target as IDBRequest).result ?? {}).join(','));
            tx.objectStore('vault').get('device-key').onsuccess = (event) => {
              const key = (event.target as IDBRequest).result as CryptoKey | undefined;
              out.push(key instanceof CryptoKey ? `CryptoKey extractable=${key.extractable}` : 'kein Schlüssel');
            };
            tx.oncomplete = () => resolve(out.join(' | '));
          };
        }),
    );
    assert.ok(/device/.test(kept) && !/passkey/.test(kept) && kept.includes('CryptoKey extractable=false'), `Tresor ohne PRF: ${kept}`);
    await tab.reload();
    await tab.getByRole('button', { name: 'Mit Face ID / Touch ID entsperren' }).click();
    await tab.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 });
    await tab.screenshot({ path: join(SHOTS, 'web-6-touch-id.png') });
    ok('Älteres iPad (Passkey ohne PRF): Touch ID eingerichtet über einen Geräte-Schlüssel, der nicht auslesbar ist; nach dem Neuladen damit entsperrt');
  }
  await ipad.close();
}

assert.deepEqual(errors, [], `Fehler der Seite: ${errors.join(' | ')}`);
await browser.close();
server.close();
console.log(`\n${passed.length} ✔ (Web-App)`);
