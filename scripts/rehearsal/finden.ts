// The tab "Finden" as a phone sees it: the built web app (dist/pwa) in Chromium with a fresh wallet, the real lists and
// nodes behind it, at most four requests at a time and 40 ms on top of each (Android's bridge), the processor slowed down.
// Says how long the list takes, how long a new order takes to show and when the cards have their APR by range. Nothing is
// sent: the wallet is made up and empty.
//   npm run build:web && NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/finden.ts [gruppe] [bremse]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { Wallet } from 'ethers';

const PWA = join(import.meta.dirname, '..', '..', 'dist', 'pwa');
const PORT = Number(process.env.PORT ?? 8690);
const GROUP = process.argv[2] ?? 'Stables';
const SLOW = Number(process.argv[3] ?? 4);
/** Android's bridge until 2.3.3 had four lanes for everything (LANES=alle), since then four for each host and 24 in all. */
const EACH_HOST = process.env.LANES !== 'alle';
const LANES = 4;
const MOST_LANES = 24;
const EXTRA_MS = 40;
/** A reading is given up after this. */
const MOST_MS = Number(process.env.MOST_MS ?? 40_000);
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

const server = createServer((req, res) => {
  const file = normalize(join(PWA, decodeURIComponent((req.url ?? '/').split('?')[0]!).replace(/^\/$/, '/index.html')));
  if (!file.startsWith(PWA) || !existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--disable-web-security'] });
const context = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });

// ------------------------------------------------------------------ the four lanes
const began = Date.now();
const since = () => ((Date.now() - began) / 1000).toFixed(1);
const queue: { host: string; run: () => Promise<void> }[] = [];
const busy = new Map<string, number>();
const asked = new Map<string, number>();
const failed = new Map<string, number>();
const trace: string[] = [];
/** What the calls to the contracts are for, by their selectors (in a batch they stand beside each other). */
const inner = new Map<string, number>();
const SELECTORS: [string, string][] = [
  ['getPool', '1698ee82'], ['getPool (Abstand)', '28af8d0b'], ['poolByPair', 'd9a641e1'], ['slot0', '3850c7bd'], ['globalState', 'e76c01e4'], ['liquidity', '1a686502'],
  ['balanceOf', '70a08231'], ['V4 getSlot0', 'c815641c'], ['V4 getLiquidity', 'fa6793d5'], ['decimals', '313ce567'], ['symbol', '95d89b41'], ['feeGrowth0', 'f3058399'], ['ticks', 'f30dba93'],
];
const count = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const pump = (): void => {
  for (let at = 0; at < queue.length; ) {
    const lane = EACH_HOST ? queue[at]!.host : 'alle';
    const all = [...busy.values()].reduce((a, b) => a + b, 0);
    if (all >= (EACH_HOST ? MOST_LANES : LANES)) return;
    if ((busy.get(lane) ?? 0) >= LANES) {
      at++;
      continue;
    }
    const [job] = queue.splice(at, 1);
    count(busy, lane);
    void job!.run().finally(() => {
      count(busy, lane, -1);
      pump();
    });
  }
};
await context.route(/^https:/, (route: any) => {
  const request = route.request();
  const url = new URL(request.url());
  // (pictures do not go through the bridge)
  if (request.resourceType() === 'image') return route.abort();
  const came = Date.now();
  const run = async () => {
    count(asked, url.hostname);
    const from = Date.now();
    try {
      const response = await fetch(url, { method: request.method(), headers: { accept: 'application/json', 'content-type': 'application/json' }, ...(request.method() === 'POST' ? { body: request.postData() ?? '' } : {}), signal: AbortSignal.timeout(20_000) });
      const body = Buffer.from(await response.arrayBuffer());
      if (!response.ok) count(failed, `${url.hostname} ${response.status}`);
      await new Promise((resolve) => setTimeout(resolve, EXTRA_MS));
      await route.fulfill({ status: response.status, contentType: response.headers.get('content-type') ?? 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
    } catch (error) {
      count(failed, `${url.hostname} ${(error as Error).name}`);
      await route.abort().catch(() => undefined);
    }
    const body = request.postData() ?? '';
    for (const [name, selector] of SELECTORS) count(inner, `${url.hostname}\t${name}`, body.split(selector).length - 1);
    trace.push([((came - began) / 1000).toFixed(2), `+${from - came}`, `${Date.now() - from} ms`, url.hostname, body ? (/"method":"([^"]+)"/.exec(body)?.[1] ?? '') + ` ${body.length}` : url.pathname.slice(0, 90)].join('\t'));
  };
  queue.push({ host: url.hostname, run });
  pump();
});

// ------------------------------------------------------------------ a wallet, then the tab
const page = await context.newPage();
page.on('pageerror', (error: Error) => console.log(`Seitenfehler: ${error.message}`));
await page.goto(`http://localhost:${PORT}/index.html`);
await page.getByLabel('Neues Passwort').fill('katze-conan-2026');
await page.getByLabel('Passwort wiederholen').fill('katze-conan-2026');
await page.getByRole('button', { name: 'Tresor anlegen' }).click();
await page.getByText('Conan Money einrichten').waitFor({ timeout: 20_000 });
await page.locator('textarea').first().fill(Wallet.createRandom().privateKey);
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.locator('.home-account').waitFor({ timeout: 20_000 });
// (what the app says while somebody looks for the slow part: console.log('ZEIT', …))
page.on('console', (message: { text(): string }) => message.text().startsWith('ZEIT') && console.log(`   ${message.text()}`));
const cdp = await context.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
if (process.env.PROFILE) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
}
console.log(`${since()} s: App offen, Prozessor auf ein ${SLOW}tel`);

/** What the cards on the page say: names, and how many have an APR by range, wait for one, or have none. */
const look = (): Promise<{ first: string; rows: number; ready: number; reading: number; count: string; open: string }> =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('.pool-list > li')];
    return {
      first: rows
        .slice(0, 5)
        .map((row) => row.innerText.split('\n').slice(0, 3).join(' '))
        .join(' | '),
      rows: rows.length,
      ready: rows.filter((row) => row.querySelector('.range-strip:not(.reading) .range-cell')).length,
      reading: rows.filter((row) => row.querySelector('.range-strip.reading')).length,
      count: document.querySelector('.pool-count')?.textContent ?? '',
      open: rows
        .filter((row) => row.querySelector('.range-strip.reading'))
        .map((row) => row.innerText.split('\n').slice(0, 3).join(' '))
        .join(' | '),
    };
  });
async function watch(name: string, before?: string): Promise<void> {
  const from = Date.now();
  let changed: number | undefined;
  const marks: string[] = [];
  let last = '';
  let most = 0;
  while (Date.now() - from < MOST_MS) {
    const now = await look();
    const at = ((Date.now() - from) / 1000).toFixed(1);
    if (changed === undefined && now.rows && now.first !== before) {
      changed = Date.now() - from;
      marks.push(`neue Liste nach ${at} s`);
    }
    const state = `${now.ready}/${now.rows}`;
    if (changed !== undefined && state !== last) marks.push(`${at}s:${state}`);
    last = state;
    // (the sources come in one after the other, the directory with its ten thousand pools among them)
    const pools = Number(now.count.replace(/\D/g, ''));
    if (pools > most * 1.3) marks.push(`[${at}s: ${pools} Pools]`);
    most = Math.max(most, pools);
    if (changed !== undefined && now.rows && !now.reading) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const end = await look();
  console.log(`\n${name}: ${changed === undefined ? `NICHTS geändert in ${MOST_MS / 1000} s` : marks.join(' ')}\n   am Ende ${end.count}, mit APR je Range ${end.ready} von ${end.rows}, noch am Lesen ${end.reading}; Anfragen bisher ${[...asked.values()].reduce((a, b) => a + b, 0)}, in der Schlange ${queue.length}${end.open ? `\n   offen: ${end.open}` : ''}`);
}

await page.locator('.tab-bar button, nav button').filter({ hasText: 'Finden' }).first().click();
await page.locator('.pool-list > li').first().waitFor({ timeout: 30_000 });
console.log(`${since()} s: erste Pools`);
await page.locator('.groups button').filter({ hasText: new RegExp(`^${GROUP}`) }).first().click();
await watch(`Gruppe ${GROUP}`, 'x');
for (const [value, name] of [['apy', 'APR (24 h)']] as const) {
  const before = (await look()).first;
  const select = page.getByLabel('Reihenfolge', { exact: true });
  // (as a finger does it: the field keeps the focus after the choice)
  await select.focus();
  await select.selectOption(value);
  await watch(`Reihenfolge ${name}`, before);
}
console.log(`\nAnfragen: ${[...asked].sort((a, b) => b[1] - a[1]).map(([host, n]) => `${host} ${n}`).join(', ')}`);
if (failed.size) console.log(`Ohne Antwort: ${[...failed].map(([host, n]) => `${host} ${n}`).join(', ')}`);
if (process.env.PROFILE) writeFileSync(process.env.PROFILE, JSON.stringify((await cdp.send('Profiler.stop')).profile));
if (process.env.TRACE) {
  const sums = new Map<string, number>();
  for (const [key, times] of inner) count(sums, key.split('\t')[1]!, times);
  console.log(`Aufrufe an Verträge: ${[...sums].map(([name, times]) => `${name} ${times}`).join(', ')}`);
}
if (process.env.TRACE) writeFileSync(process.env.TRACE, `${trace.join('\n')}\n`);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close();
server.close();
process.exit(0);
