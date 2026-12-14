// Test of the app in Chromium: the real page (dist/web) with a stand-in for the Android side (storage, key vault,
// HTTP, alarms), against a local anvil chain with the real Aero contracts. No real money.
// Preparation: e2e/vorbereiten.sh, then: npm run build:web && npm run test:app
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, MaxUint256, type Signer, type Wallet, getAddress, parseUnits, verifyMessage } from 'ethers';
import { KEYS, TestWallet, createPool, deploy, deployAero } from './deploy.ts';
import { MULTICALL3_CREATION_CODE } from './multicall3.ts';
import { MULTICALL3 } from '../src/app/scan.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB = join(ROOT, 'dist', 'web');
const SHOTS = process.env.SCREENSHOTS ?? join(ROOT, 'dist', 'screenshots');
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8547);
const RPC = `http://127.0.0.1:${PORT}`;
const ORIGIN = 'https://appassets.androidplatform.net';
const AERO = 'https://aero.xyz';
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SEED = 'test test test test test test test test test test test junk';

if (!existsSync(join(WEB, 'app.js'))) {
  console.error('dist/web fehlt: zuerst npm run build:web');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

// ------------------------------------------------------------------ chain with the real contracts
const anvil = spawn(ANVIL, ['--chain-id', '8453', '--disable-code-size-limit', '--port', String(PORT), '--silent'], {
  stdio: 'ignore',
});
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
for (let i = 0; ; i++) {
  try {
    await new JsonRpcProvider(RPC, 8453, { staticNetwork: true }).getBlockNumber();
    break;
  } catch {
    if (i > 100) throw new Error('anvil startet nicht');
    await sleep(100);
  }
}

const d = await deployAero(RPC);
const provider = d.provider;
// Multicall3 at its usual address, as on the real chains: the app's search reads in bundles through it
{
  const created = await (await d.deployer.sendTransaction({ data: MULTICALL3_CREATION_CODE })).wait();
  await provider.send('anvil_setCode', [MULTICALL3, await provider.getCode(created!.contractAddress!)]);
  assert.notEqual(await provider.getCode(MULTICALL3), '0x', 'Multicall3 da');
}
const { pool, gauge, token0, token1 } = await createPool(d, d.weth, d.usdc, 100, 3000);
// AERO/USDC pool, so the bot can swap rewards when it compounds
const aeroPool = await createPool(d, d.aero, d.usdc, 200, 1);
const npmAddress = await d.npm.getAddress();
const routerAddress = await d.router.getAddress();
const gaugeAddress = await gauge.getAddress();
const isWethToken0 = (await token0.symbol()) === 'WETH';

const lp = new TestWallet(KEYS[1]!, provider);
const bot = new TestWallet(KEYS[2]!, provider);
const trader = new TestWallet(KEYS[3]!, provider);
const weth = (value: string) => parseUnits(value, 18);
const usdc = (value: string) => parseUnits(value, 6);
const amounts = (wethAmount: string, usdcAmount: string): [bigint, bigint] =>
  isWethToken0 ? [weth(wethAmount), usdc(usdcAmount)] : [usdc(usdcAmount), weth(wethAmount)];
for (const wallet of [lp, bot, trader]) {
  const big = wallet !== bot;
  await (await d.weth.mint(wallet.address, weth(big ? '100000' : '10'))).wait();
  await (await d.usdc.mint(wallet.address, usdc(big ? '300000000' : '50000'))).wait();
}
await (await d.aero.mint(lp.address, weth('10000000'))).wait();

async function tick(): Promise<number> {
  return Number((await pool.slot0()).tick);
}

async function approveMax(token: Contract, signer: Signer, spender: string): Promise<void> {
  await (await (token.connect(signer) as Contract).approve(spender, MaxUint256)).wait();
}

async function mint(
  signer: Wallet,
  tokens: [Contract, Contract],
  tickSpacing: number,
  tickLower: number,
  tickUpper: number,
  [amount0, amount1]: [bigint, bigint],
): Promise<bigint> {
  await approveMax(tokens[0], signer, npmAddress);
  await approveMax(tokens[1], signer, npmAddress);
  const receipt = await (
    await (d.npm.connect(signer) as Contract).mint({
      token0: await tokens[0].getAddress(),
      token1: await tokens[1].getAddress(),
      tickSpacing,
      tickLower,
      tickUpper,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: signer.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  for (const log of receipt.logs) {
    if (log.address === npmAddress && log.topics[0] === TRANSFER && log.topics.length === 4 && BigInt(log.topics[1]) === 0n) {
      return BigInt(log.topics[3]);
    }
  }
  throw new Error('keine Positions-ID');
}

function sqrtAtTick(t: number): bigint {
  return BigInt(Math.floor(Math.sqrt(1.0001 ** t) * 2 ** 48)) * 2n ** 48n;
}

/** Moves the pool price to `target` with one big trade (the price limit stops it there). */
async function moveTo(target: number): Promise<void> {
  const zeroForOne = target < (await tick());
  const [tokenIn, tokenOut] = zeroForOne ? [token0, token1] : [token1, token0];
  await approveMax(tokenIn, trader, routerAddress);
  await (
    await (d.router.connect(trader) as Contract).exactInputSingle({
      tokenIn: await tokenIn.getAddress(),
      tokenOut: await tokenOut.getAddress(),
      tickSpacing: 100,
      recipient: trader.address,
      deadline: 2n ** 40n,
      amountIn: (await tokenIn.symbol()) === 'WETH' ? weth('50000') : usdc('150000000'),
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: sqrtAtTick(target),
    })
  ).wait();
}

async function mine(blocks: number, seconds = 2): Promise<void> {
  for (let i = 0; i < blocks; i++) {
    await provider.send('evm_increaseTime', [seconds]);
    await provider.send('evm_mine', []);
  }
}

async function positionOf(id: bigint): Promise<{ tickLower: number; tickUpper: number; liquidity: bigint }> {
  const p = await d.npm.positions(id);
  return { tickLower: Number(p.tickLower), tickUpper: Number(p.tickUpper), liquidity: p.liquidity as bigint };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Number of a German percentage like „1.234,5 %“; NaN for „–“. */
function percentOf(text: string): number {
  const digits = text.replace(/[^\d,−-]/g, '').replace(',', '.').replace('−', '-');
  return digits ? Number(digits) : NaN;
}

const results: string[] = [];
function ok(message: string): void {
  results.push(`✔ ${message}`);
  console.log(`✔ ${message}`);
}

// market liquidity in both pools (partly staked), and the bot's position (±3 %, not staked)
{
  const start = await tick();
  await mint(lp, [token0, token1], 100, Math.floor((start - 30_000) / 100) * 100, Math.floor((start + 30_000) / 100) * 100, amounts('2000', '6000000'));
  // part of the market liquidity is staked, like in the real pools (the AERO-APR depends on the staked share)
  const stakedId = await mint(lp, [token0, token1], 100, Math.floor((start - 2_000) / 100) * 100, Math.floor((start + 2_000) / 100) * 100, amounts('50', '150000'));
  await (await (d.npm.connect(lp) as Contract).approve(gaugeAddress, stakedId)).wait();
  await (await (gauge.connect(lp) as Contract).deposit(stakedId)).wait();
  const aeroIsToken0 = (await aeroPool.token0.symbol()) === 'AERO';
  const aeroTick = Number((await aeroPool.pool.slot0()).tick);
  await mint(
    lp,
    [aeroPool.token0, aeroPool.token1],
    200,
    Math.floor((aeroTick - 40_000) / 200) * 200,
    Math.floor((aeroTick + 40_000) / 200) * 200,
    aeroIsToken0 ? [weth('1000000'), usdc('1000000')] : [usdc('1000000'), weth('1000000')],
  );
}
const base = Math.floor((await tick()) / 100) * 100;
const firstId = await mint(bot, [token0, token1], 100, base - 300, base + 300, amounts('1', '3000'));
// trading fees for the position
for (let i = 0; i < 2; i++) {
  await moveTo(base + 200);
  await moveTo(base - 200);
}
await moveTo(base);
// history for the APR: the pool tape reports fees of about 0.06 $ per second; the gauge tape has recorded the
// settles of the trades above, and 15 minutes pass
{
  const [fee0, fee1] = amounts('0.00001', '0.03');
  await (await d.poolTape.setFeeRate(await pool.getAddress(), fee0, fee1)).wait();
}
await mine(5, 180);

// ------------------------------------------------------------------ the app in Chromium
const contracts = JSON.stringify({
  positionManager: npmAddress,
  swapRouter: routerAddress,
  quoter: await d.quoter.getAddress(),
  swapPriorityFeeGwei: 0,
  rewardToken: await d.aero.getAddress(),
});

/** Stand-in for the Java side (NativeBridge.java); runs in the page before the app. */
function fakeNative(contractsJson: string): void {
  const w = window as any;
  const store: Record<string, string> = JSON.parse(localStorage.getItem('__fake') ?? '{}');
  const save = () => localStorage.setItem('__fake', JSON.stringify(store));
  if (!store.vertraege) {
    store.vertraege = contractsJson;
    save();
  }
  w.__notifications = [];
  w.__cycles = { begin: 0, end: 0, summary: '' };
  w.__bot = { enabled: false, keepAwake: false };
  // Updater.java: no update until the test looks for one
  w.__update = { currentCode: 7, currentName: '1.0.0-test', notes: [], available: false, state: 'idle', progress: 0 };
  w.AeroNative = {
    storageGet: (key: string) => (key in store ? store[key] : null),
    storageSet: (key: string, value: string) => {
      store[key] = String(value);
      save();
      return true;
    },
    storageRemove: (key: string) => {
      delete store[key];
      save();
    },
    vaultLoad: () => {
      // like the Keystore right after a restart of the phone or after a broken update
      if (localStorage.getItem('__tresorKaputt')) throw new Error('Java exception was raised during method invocation');
      return store.__tresor ?? null;
    },
    vaultSave: (secret: string) => {
      store.__tresor = secret;
      save();
      return true;
    },
    vaultClear: () => {
      delete store.__tresor;
      save();
    },
    httpPost: (id: number, url: string, body: string) => {
      w.__nodePost(url, body).then(
        (response: { status: number; body: string }) => w.__aeroHttp(id, response.status, response.body, null),
        (error: Error) => w.__aeroHttp(id, 0, null, String(error?.message ?? error)),
      );
    },
    notify: (title: string, text: string) => w.__notifications.push(`${title}: ${text}`),
    backgroundStatus: () =>
      JSON.stringify({ notifications: w.__notificationsOn !== false, batteryOptimizationOff: false, exactAlarms: true, serviceRunning: w.__bot.enabled, sdk: 35 }),
    requestNotifications: () => {
      w.__asked = 'benachrichtigungen';
    },
    requestBatteryExemption: () => {
      w.__asked = 'akku';
    },
    requestExactAlarms: () => undefined,
    openAppSettings: () => undefined,
    setBotEnabled: (enabled: boolean, keepAwake: boolean) => {
      w.__bot = { enabled, keepAwake };
      if (!enabled) clearTimeout(w.__alarm);
    },
    cycleBegin: () => {
      w.__cycles.begin++;
    },
    cycleEnd: (seconds: number, summary: string) => {
      w.__cycles.end++;
      w.__cycles.summary = summary;
      clearTimeout(w.__alarm);
      // the test does not wait the real interval
      if (w.__bot.enabled) w.__alarm = setTimeout(() => w.aeroApp?.onAlarm(), Math.min(seconds, 2) * 1000);
    },
    setSecure: (secure: boolean) => {
      w.__secure = secure;
    },
    openUrl: (url: string) => {
      w.__opened = url;
    },
    copyText: (text: string) => {
      w.__copied = text;
    },
    appVersion: () => '1.0.0-test',
    // the browser (BrowserPane.java): the test drives a second page as aero.xyz
    openBrowser: (url: string) => {
      w.__browser = url;
    },
    walletRespond: (id: number, answer: string) => {
      if (w.__walletIntercept) w.__walletIntercept(id, answer);
      else w.__walletRespond(id, answer);
    },
    walletConfirm: (id: number, request: string) => {
      w.__confirms = [...(w.__confirms ?? []), JSON.parse(request)];
      const approved = w.__confirmAnswer !== false;
      setTimeout(() => w.__aeroConfirm(id, approved), 20);
    },
    toast: (text: string) => {
      w.__toasts = [...(w.__toasts ?? []), text];
    },
    updateStatus: () => JSON.stringify(w.__update),
    updateCheck: () => {
      w.__update = { ...w.__update, state: 'checking' };
      setTimeout(() => {
        w.__update = {
          ...w.__update,
          state: 'idle',
          available: true,
          latestCode: 99,
          latestName: '9.9.0',
          size: 1_200_000,
          notes: ['Neu: Update-Anzeige in der App', 'Fehler behoben'],
          checkedAt: Date.now(),
        };
        w.aeroApp?.onUpdate?.();
      }, 100);
    },
    updateInstall: () => {
      w.__updateInstalls = (w.__updateInstalls ?? 0) + 1;
      w.__update = { ...w.__update, state: 'downloading', progress: 40 };
      setTimeout(() => w.aeroApp?.onUpdate?.(), 20);
    },
  };
}

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  locale: 'de-DE',
  timezoneId: 'Europe/Berlin',
});
// like the Android app: only the page's own files, nothing from the internet
await context.route('**/*', (route: any) => route.abort());
await context.route(`${ORIGIN}/**`, (route: any) => {
  const path = new URL(route.request().url()).pathname;
  const file = join(WEB, path === '/' ? 'index.html' : path.slice(1));
  if (!existsSync(file) || path.includes('..')) return route.fulfill({ status: 404, body: '' });
  const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : 'text/css';
  return route.fulfill({ status: 200, body: readFileSync(file), contentType: type });
});
// aero.xyz in the app's browser: an empty page; the test sends the requests a real dApp would send
await context.route(`${AERO}/**`, (route: any) =>
  route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><h1>aero.xyz (Test)</h1></body></html>' }),
);
await context.exposeFunction('__nodePost', async (url: string, body: string) => {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return { status: response.status, body: await response.text() };
});
// tsx keeps function names with a helper (__name) that the page does not have
await context.addInitScript('window.__name = (target) => target;');
await context.addInitScript(fakeNative, contracts);

const page = await context.newPage();
const pageErrors: string[] = [];
page.on('pageerror', (error: Error) => pageErrors.push(error.message));
page.on('console', (message: any) => {
  if (message.type() === 'error') pageErrors.push(message.text());
});
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
/** The tabs at the bottom of the app. */
const gotoTab = async (label: string) => {
  await page.locator('nav.tabbar').getByRole('tab', { name: label }).click();
  await page.locator('nav.tabbar [aria-selected="true"]', { hasText: label }).waitFor();
};
const text = () => page.locator('main').innerText();
async function until(what: string, check: () => Promise<boolean>, seconds = 120): Promise<void> {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > seconds * 1000) {
      await shot('fehler');
      throw new Error(`Zeitüberschreitung: ${what}\n${await text()}`);
    }
    await sleep(500);
  }
}
const storage = async (): Promise<Record<string, string>> => page.evaluate(() => JSON.parse(localStorage.getItem('__fake') ?? '{}'));

// ================================================================== setup
console.log('\n=== Einrichtung ===');
await page.goto(`${ORIGIN}/index.html`);
await page.getByText('Aero-Bot einrichten').waitFor();
assert.equal(await page.evaluate(() => (window as any).__secure), true, 'Einrichtung muss Screenshots sperren');
assert.equal(await page.locator('select').count(), 0, 'keine Netzwerkwahl mehr bei der Einrichtung');
await page.locator('textarea').first().fill('0x1234');
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.getByText('falsche Format').waitFor();
ok('Einrichtung: falscher Schlüssel wird mit Erklärung abgelehnt');

await page.getByRole('button', { name: 'Seed-Phrase' }).click();
await page.locator('textarea').nth(1).fill(SEED);
await page.getByRole('button', { name: 'Konten anzeigen' }).click();
await page.getByText('Konto 5').waitFor();
await shot('1-einrichtung-seed');
const botShort = `${bot.address.slice(0, 6)}…${bot.address.slice(-4)}`;
const accountRow = page.locator('label.account', { hasText: 'Konto 3' });
assert.ok((await accountRow.innerText()).includes(botShort), 'Konto 3 = Adresse wie in MetaMask');
await accountRow.locator('input').check();
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.getByText('Bot im Hintergrund').waitFor();
let saved = await storage();
assert.equal(saved.__tresor, KEYS[2], 'nur der Schlüssel des gewählten Kontos im Tresor');
assert.ok(!JSON.stringify(saved).includes('junk'), 'Seed-Phrase darf nirgends gespeichert sein');
assert.equal(await page.evaluate(() => (window as any).__secure), false);
assert.ok((await text()).includes('noch keine Position'));
ok('Einrichtung über Seed-Phrase: Konto 3 gewählt, nur dessen Schlüssel gespeichert, Seed-Phrase nicht');

// the local chain stands in for Base: its RPC URL goes into the network settings
await gotoTab('Einstellungen');
await page.getByRole('button', { name: 'Netzwerke einstellen' }).click();
const networks = page.locator('.dialog');
for (const name of ['Base', 'Ethereum', 'Robinhood Chain', 'Arbitrum', 'OP Mainnet', 'Ink', 'Arc']) {
  assert.ok(((await networks.textContent()) ?? '').includes(name), `Netzwerk ${name}`);
}
await networks.getByLabel('RPC-URL Base').fill('http://8.8.8.8:8545');
await networks.getByRole('button', { name: 'Speichern' }).click();
await networks.getByText(/Base: .*Heimnetz/).waitFor();
await networks.getByLabel('RPC-URL Base').fill(RPC);
await networks.getByRole('button', { name: 'Speichern' }).click();
await page.getByText('Gespeichert.', { exact: true }).waitFor();
assert.deepEqual(JSON.parse((await storage()).einstellungen!).chains, { '8453': { rpcUrl: RPC } });
ok('Netzwerke: alle Aero-Chains (auch Robinhood Chain und Arc), eigene RPC-URL je Chain, unverschlüsseltes http nur im Heimnetz');

// ================================================================== position, APR, range
console.log('\n=== Position hinzufügen, APR, Range ===');
await gotoTab('Positionen');
await page.getByPlaceholder('Nummer, z. B. 12345').fill(firstId.toString());
await page.getByRole('button', { name: 'Hinzufügen' }).click();
await page.getByText('Position hinzugefügt').waitFor({ timeout: 60_000 });
// asked right away how the bot should manage it; here: only watch for now
await page.getByText(`Neue Position #${firstId}`).waitFor();
await page.locator('.dialog label.option', { hasText: 'Nur beobachten' }).click();
await page.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
const card = page.locator('section.position').first();
await until('Positionskarte', async () => (await card.innerText()).includes('Im Bereich'));
await until('APR', async () => /APR live/i.test(await card.innerText()));
assert.ok((await card.innerText()).includes('wie beim Start: ±'), 'Range wie beim Start');
const cells = await card.locator('.apr-cell strong').allInnerTexts();
assert.equal(cells.length, 2);
for (const cell of cells) assert.ok(percentOf(cell) > 0, `APR-Wert statt „${cell}“`);
assert.ok(!(await card.innerText()).includes('liefert'), 'keine Hinweise auf fehlende Tape-Daten');
await shot('2-position');
ok(`Position #${firstId} hinzugefügt: im Bereich, Modus „Nur beobachten“, APR live (${cells.join(' / ')}), Range wie beim Start`);

await page.getByPlaceholder('Nummer, z. B. 12345').fill('999999');
await page.getByRole('button', { name: 'Hinzufügen' }).click();
await page.getByText(/Position #999999 gibt es im Aero-Position-Manager auf Base nicht/).waitFor({ timeout: 60_000 });
assert.equal(await page.locator('section.position').count(), 1, 'keine Karte für eine falsche Nummer');
assert.equal(JSON.parse((await storage()).einstellungen!).slots.length, 1, 'nichts gespeichert');
ok('Falsche Positionsnummer: klare Meldung, nichts hinzugefügt');

await card.getByRole('button', { name: 'Range & APR' }).click();
const dialog = page.locator('.dialog');
await dialog.getByText('Gebühren-APR').waitFor({ timeout: 60_000 });
for (const label of ['±0,5 %', '±1,5 %', '±3,5 %']) assert.ok((await dialog.innerText()).includes(label), `Vorschlag ${label}`);
const aprRow = async (label: string) =>
  (await dialog.locator('.apr-row', { hasText: label }).first().locator(':scope > span').allInnerTexts()).slice(1).map(percentOf);
const [narrowAero, narrowFees] = await aprRow('±0,5 %');
const [wideAero, wideFees] = await aprRow('±3,5 %');
assert.ok(
  narrowAero! > wideAero! && narrowFees! > wideFees!,
  `enge Range: höhere APR (±0,5 %: ${narrowAero} / ${narrowFees}, ±3,5 %: ${wideAero} / ${wideFees})`,
);
await dialog.getByRole('button', { name: '±10 %' }).click();
await until('Eingabe-Zeile', async () => (await dialog.innerText()).includes('Eingabe'), 60);
await dialog.locator('.apr-row', { hasText: '±1,5 %' }).first().click();
await dialog.locator('select').selectOption('ja');
await shot('3-range-apr');
await dialog.getByRole('button', { name: 'Speichern' }).click();
await until('manuelle Range', async () => (await card.innerText()).includes('manuell: −1,5 % / +1,5 %'), 10);
ok(`Range-Dialog: APR je Vorschlag (±0,5 %: ${narrowAero} / ${narrowFees} %, ±3,5 %: ${wideAero} / ${wideFees} %), eigene Eingabe (±10 %) gelesen, ±1,5 % gewählt, Staken an`);

await card.getByRole('button', { name: 'Einstellungen' }).click();
await dialog.locator('input[type=number]').fill('0');
await dialog.getByRole('button', { name: 'Speichern' }).click();
await card.getByRole('button', { name: 'Automatisch' }).click();
await page.getByText('Automatisch handeln?').waitFor();
await page.getByRole('button', { name: 'Ja, automatisch' }).click();
await page.getByText('Schalte unter „Übersicht“ noch').waitFor();
ok('Einstellungen der Position gespeichert, Modus Automatisch erst nach Bestätigung');

// ================================================================== bot on, out of range, rebalance
console.log('\n=== Bot an, Preis verlässt die Range, Rebalance ===');
await gotoTab('Übersicht');
await page.locator('label.switch', { hasText: 'Bot im Hintergrund' }).click();
await until('erster Durchlauf', async () => (await page.evaluate(() => (window as any).__cycles.end)) > 0, 60);
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true);
assert.match(await page.evaluate(() => (window as any).__cycles.summary), /^1 Position · alle im Bereich · APR \d/, 'APR in der Benachrichtigung');
assert.ok((await page.locator('header').innerText()).includes('Base'), 'Chain mit Guthaben im Kopf');
await gotoTab('Positionen');
const old = await positionOf(firstId);
await moveTo(old.tickUpper + 300);
const stateKey = `position/pos-8453-${firstId}`;
await until(
  'Rebalance fertig',
  async () => {
    const state = JSON.parse((await storage())[stateKey] ?? '{}');
    return state.history?.length === 1 && !state.rebalance;
  },
  180,
);
saved = await storage();
const state = JSON.parse(saved[stateKey]!);
const newId = BigInt(state.tokenId);
assert.equal((await positionOf(firstId)).liquidity, 0n, 'alte Position leer');
assert.equal(getAddress(await d.npm.ownerOf(newId)), gaugeAddress, 'neue Position gestaked (Erträge: AERO)');
const fresh = await positionOf(newId);
const now = await tick();
assert.ok(fresh.tickLower <= now && now < fresh.tickUpper, 'neue Range enthält den Preis');
assert.ok(fresh.tickUpper - fresh.tickLower >= 200 && fresh.tickUpper - fresh.tickLower <= 400, 'Breite ±1,5 % (≈ 300 Ticks)');
await until('Karte nach Rebalance', async () => (await card.innerText()).includes(`vorher #${firstId}`), 30);
await page.locator('summary', { hasText: 'Verlauf' }).click();
await shot('4-nach-rebalance');
const notes: string[] = await page.evaluate(() => (window as any).__notifications);
const done = notes.find((note) => note.startsWith('✅ Rebalanced · '));
assert.ok(done, `Benachrichtigung „Rebalanced“ (${notes.join(' | ')})`);
assert.ok(done!.includes(`#${newId}`) && done!.includes('· Base: ✅ Rebalance fertig.'), done);
assert.ok(notes.some((note) => note.startsWith('🔄 Rebalance startet · ')), 'Benachrichtigung beim Start');
ok(`Automatischer Rebalance aus der App: #${firstId} -> #${newId}, ±1,5 %, gestaked, Benachrichtigung „${done!.split(':')[0]}“`);

// ================================================================== compound
console.log('\n=== Compound (gestaked: AERO -> Pool-Token) ===');
await mine(20, 180); // AERO rewards accrue, minimum stake time passes
const liquidityBefore = fresh.liquidity;
// the chain holds the transactions back for a moment: the compound stays open while the app is tried
await provider.send('evm_setAutomine', [false]);
await card.getByRole('button', { name: 'Jetzt compounden' }).click();
await until('Compound offen', async () => Boolean(JSON.parse((await storage())[stateKey] ?? '{}').rebalance?.pendingTx), 60);
await until('Compound in der Karte', async () => (await card.innerText()).includes('Compound läuft'), 30);
await gotoTab('Übersicht');
await page.locator('label.switch', { hasText: 'Bot im Hintergrund' }).click();
await page.getByText('Bot ausschalten?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Abbrechen' }).click();
assert.equal(await page.locator('label.switch input').first().isChecked(), true, 'ohne Bestätigung bleibt der Bot an');
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true, 'Hintergrunddienst bleibt an');
await gotoTab('Positionen');
await card.getByRole('button', { name: 'Nur beobachten' }).click();
await page.getByText('Auf „Nur beobachten“ stellen?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Abbrechen' }).click();
assert.equal(JSON.parse((await storage()).einstellungen!).slots[0].mode, 'automatisch', 'ohne Bestätigung bleibt der Modus');
await provider.send('evm_setAutomine', [true]);
await provider.send('evm_mine', []);
ok('Während eines offenen Compound: Ausschalten und Wechsel des Modus nur nach Rückfrage');
await until(
  'Compound fertig',
  async () => {
    const s = JSON.parse((await storage())[stateKey] ?? '{}');
    return s.history?.length === 2 && !s.rebalance;
  },
  180,
);
const afterCompound = JSON.parse((await storage())[stateKey]!);
const compoundId = BigInt(afterCompound.tokenId);
assert.equal(afterCompound.history[1].kind, 'compound');
assert.equal(getAddress(await d.npm.ownerOf(compoundId)), gaugeAddress, 'nach dem Compound wieder gestaked');
assert.ok((await positionOf(compoundId)).liquidity > liquidityBefore, 'Liquidität gestiegen');
await until('Compound in der Karte', async () => (await card.innerText()).includes('letzter vor'), 30);
ok(`Compound: Rewards entstaked, in Pool-Token getauscht, eingezahlt, wieder gestaked (#${compoundId})`);

// ================================================================== browser: open a position on aero.xyz
console.log('\n=== Browser: Position auf aero.xyz anlegen ===');
await page.locator('section.aero').getByRole('button', { name: 'Öffnen' }).click();
assert.equal(await page.evaluate(() => (window as any).__browser), AERO);
const aero = await context.newPage();
aero.on('pageerror', (error: Error) => pageErrors.push(`aero.xyz: ${error.message}`));
let nextRequest = 1;
// the message channel of BrowserPane.java: requests to the app page, its answers back to aero.xyz
await aero.exposeFunction('__toApp', async (message: string) => {
  const id = nextRequest++;
  await page.evaluate(([i, m]: readonly [number, string]) => (window as any).aeroApp.walletRequest(i, 'https://aero.xyz', m), [id, message] as const);
});
await page.exposeFunction('__walletRespond', async (_id: number, answer: string) => {
  await aero.evaluate((a: string) => (window as any).aeroWallet.onmessage({ data: a }), answer);
});
await aero.addInitScript(
  `window.aeroWallet = { postMessage: (m) => window.__toApp(m), onmessage: null };\n${readFileSync(join(WEB, 'inpage.js'), 'utf8')}`,
);
await aero.goto(`${AERO}/`);
const wallets: string[] = await aero.evaluate(() => {
  const names: string[] = [];
  window.addEventListener('eip6963:announceProvider', (event: any) => names.push(event.detail.info.name));
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  return names;
});
assert.deepEqual(wallets, ['Aero-Bot'], 'Wallet wird nach EIP-6963 angemeldet');
const eth = <T>(method: string, params: unknown[] = []): Promise<T> =>
  aero.evaluate(([m, p]: readonly [string, unknown[]]) => (window as any).ethereum.request({ method: m, params: p }), [method, params] as const) as Promise<T>;
const ethError = (method: string, params: unknown[] = []): Promise<{ code: number; message: string }> =>
  aero.evaluate(
    ([m, p]: readonly [string, unknown[]]) =>
      (window as any).ethereum
        .request({ method: m, params: p })
        .then(() => ({ code: 0, message: 'kein Fehler' }), (e: any) => ({ code: e.code, message: e.message })),
    [method, params] as const,
  );
assert.deepEqual(await eth('eth_requestAccounts'), [bot.address], 'angemeldet mit der Wallet der App');
assert.equal(await eth('eth_chainId'), '0x2105');
assert.ok(/^0x[0-9a-f]+$/.test(await eth<string>('eth_blockNumber')), 'Lesen über die RPC der App');
await aero.evaluate(() => {
  (window as any).__chainChanges = [];
  (window as any).ethereum.on('chainChanged', (id: string) => (window as any).__chainChanges.push(id));
});
await eth('wallet_switchEthereumChain', [{ chainId: '0x1237' }]); // Robinhood Chain (4663)
assert.equal(await eth('eth_chainId'), '0x1237');
assert.equal((await ethError('wallet_switchEthereumChain', [{ chainId: '0x539' }])).code, 4902, 'unbekannte Chain abgelehnt');
await eth('wallet_switchEthereumChain', [{ chainId: '0x2105' }]);
assert.deepEqual(await aero.evaluate(() => (window as any).__chainChanges), ['0x1237', '0x2105'], 'chainChanged an die Seite');
assert.equal((await ethError('eth_sign', [bot.address, '0x1234'])).code, 4200, 'eth_sign gesperrt');
// only aero.xyz gets the wallet
const foreign = await page.evaluate(
  () =>
    new Promise<string>((resolve) => {
      const w = window as any;
      w.__walletIntercept = (_id: number, answer: string) => {
        w.__walletIntercept = undefined;
        resolve(answer);
      };
      w.aeroApp.walletRequest(999, 'https://evil.example', JSON.stringify({ id: 1, method: 'eth_requestAccounts', params: [] }));
    }),
);
assert.equal(JSON.parse(foreign).error.code, 4100, 'andere Seiten bekommen die Wallet nicht');
ok('Browser: aero.xyz sieht die Wallet „Aero-Bot“ (EIP-6963), Konto der App, Chainwechsel auch auf Robinhood Chain, fremde Seiten und eth_sign abgelehnt');

// approvals and the new position, as aero.xyz would send them
const tokens = [token0, token1];
for (const token of tokens) {
  await eth('eth_sendTransaction', [
    { from: bot.address, to: await token.getAddress(), data: token.interface.encodeFunctionData('approve', [npmAddress, MaxUint256]) },
  ]);
}
let confirms: any[] = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms.length, 2);
assert.match(confirms[0].lines[0], /^Freigabe: unbegrenzt (WETH|USDC) für den Positionsmanager von Aero$/);
assert.ok(confirms[0].lines.some((line: string) => line === 'Netzwerk: Base'));
const spot = await tick();
const lowerTick = Math.floor((spot - 1000) / 100) * 100;
const upperTick = Math.floor((spot + 1000) / 100) * 100;
const [want0, want1] = amounts('0.5', '1500');
const mintData = d.npm.interface.encodeFunctionData('mint', [
  {
    token0: await token0.getAddress(),
    token1: await token1.getAddress(),
    tickSpacing: 100,
    tickLower: lowerTick,
    tickUpper: upperTick,
    amount0Desired: want0,
    amount1Desired: want1,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
    sqrtPriceX96: 0n,
  },
]);
// first the user says no
await page.evaluate(() => ((window as any).__confirmAnswer = false));
assert.equal((await ethError('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: mintData }])).code, 4001, 'abgelehnt');
await page.evaluate(() => ((window as any).__confirmAnswer = true));
const managedBefore = JSON.parse((await storage()).einstellungen!).slots.length;
const mintHash = await eth<string>('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: mintData }]);
confirms = await page.evaluate(() => (window as any).__confirms);
const mintConfirm = confirms[confirms.length - 1];
assert.equal(mintConfirm.title, 'Transaktion senden?');
assert.match(mintConfirm.lines[0], /^Neue Position (WETH\/USDC|USDC\/WETH)$/);
assert.ok(mintConfirm.lines.some((line: string) => line.startsWith('Range: ')), 'Range im Dialog');
assert.equal(mintConfirm.warning, undefined, 'keine Warnung beim Positionsmanager');
const mintReceipt = await provider.waitForTransaction(mintHash);
assert.equal(mintReceipt?.status, 1);
let mintedId = 0n;
for (const log of mintReceipt!.logs) {
  if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) mintedId = BigInt(log.topics[3]!);
}
await until(
  'neue Position in der App',
  async () => JSON.parse((await storage()).einstellungen!).slots.length === managedBefore + 1,
  60,
);
const toasts: string[] = await page.evaluate(() => (window as any).__toasts ?? []);
assert.ok(toasts.some((toast) => toast.includes(`Position #${mintedId} (Base) ist jetzt in der App`)), 'Hinweis über dem Browser');
assert.equal(await page.locator('.dialog').count(), 0, 'kein Dialog, solange der Browser offen ist');
ok(`Browser: Freigaben und neue Position #${mintedId} nur nach Bestätigung (Ablehnen → 4001), Position automatisch in der App`);

// back in the app: how should the bot manage it?
await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
await page.getByText(`Neue Position #${mintedId}`).waitFor();
const setup = page.locator('.dialog');
assert.ok((await setup.innerText()).includes('Base. Wie soll der Bot sie verwalten?'));
await shot('6-neue-position-aus-browser');
await setup.getByRole('button', { name: '±0,5 %' }).click();
await setup.getByRole('button', { name: 'Übernehmen' }).click();
const added = JSON.parse((await storage()).einstellungen!).slots.find((slot: any) => slot.positionId === mintedId.toString());
assert.equal(added.chainId, '8453');
assert.equal(added.mode, 'automatisch');
assert.deepEqual(added.range, { art: 'manuell', unten: 0.5, oben: 0.5 });
await until('zweite Karte', async () => (await page.locator('section.position').count()) === 2, 30);
ok(`Zurück in der App: Dialog für #${mintedId}, ±0,5 %, Automatisch – der Bot verwaltet sie`);

// on aero.xyz the new position is usually staked right away: approve for the gauge, then deposit
const approveData = d.npm.interface.encodeFunctionData('approve', [gaugeAddress, mintedId]);
await provider.waitForTransaction(await eth<string>('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: approveData }]));
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].lines[0], `Position #${mintedId} freigeben für ${gaugeAddress} (zum Staken)`);
const depositData = gauge.interface.encodeFunctionData('deposit', [mintedId]);
const depositReceipt = await provider.waitForTransaction(
  await eth<string>('eth_sendTransaction', [{ from: bot.address, to: gaugeAddress, data: depositData }]),
);
assert.equal(depositReceipt?.status, 1, 'im Browser gestaked');
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].lines[0], `Position #${mintedId} staken`);
assert.equal(getAddress(await d.npm.ownerOf(mintedId)), gaugeAddress);
const mintedCard = page.locator('section.position', { hasText: `#${mintedId}` });
await until('gestaked in der App', async () => (await mintedCard.innerText()).includes('ja (verdient AERO)'), 90);
assert.ok(!(await mintedCard.innerText()).includes('Angehalten'), 'der Bot verwaltet sie gestaked weiter');
ok(`Browser: Position #${mintedId} auf aero.xyz gestaked (Freigabe und Staken im Dialog), die App zeigt sie gestaked und verwaltet sie weiter`);

// aero.xyz "deposit and stake" in one step through a helper contract: the position never reaches the wallet,
// only the gauge's Deposit event names it as owner
const zap = await deploy(d.deployer, 'Mocks', [npmAddress], {}, 'MockZap');
const zapAddress = await zap.getAddress();
for (const token of [token0, token1]) {
  const approveZap = token.interface.encodeFunctionData('approve', [zapAddress, MaxUint256]);
  await provider.waitForTransaction(await eth<string>('eth_sendTransaction', [{ from: bot.address, to: await token.getAddress(), data: approveZap }]));
}
const zapSpot = await tick();
const [zap0, zap1] = amounts('0.2', '600');
const zapData = zap.interface.encodeFunctionData('mintAndStake', [
  {
    token0: await token0.getAddress(),
    token1: await token1.getAddress(),
    tickSpacing: 100,
    tickLower: Math.floor((zapSpot - 2000) / 100) * 100,
    tickUpper: Math.floor((zapSpot + 2000) / 100) * 100,
    amount0Desired: zap0,
    amount1Desired: zap1,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
    sqrtPriceX96: 0n,
  },
  gaugeAddress,
]);
const slotsBeforeZap = JSON.parse((await storage()).einstellungen!).slots.length;
const zapReceipt = await provider.waitForTransaction(
  await eth<string>('eth_sendTransaction', [{ from: bot.address, to: zapAddress, data: zapData }]),
);
assert.equal(zapReceipt?.status, 1, 'angelegt und gestaked in einer Transaktion');
let zapId = 0n;
for (const log of zapReceipt!.logs) {
  if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) zapId = BigInt(log.topics[3]!);
}
assert.equal(getAddress(await d.npm.ownerOf(zapId)), gaugeAddress, 'die Position liegt im Gauge');
assert.equal(await gauge.stakedContains(bot.address, zapId), true, 'gestaked für die Wallet');
await until(
  'gestakte neue Position in der App',
  async () => JSON.parse((await storage()).einstellungen!).slots.length === slotsBeforeZap + 1,
  60,
);
const zapToasts: string[] = await page.evaluate(() => (window as any).__toasts ?? []);
assert.ok(zapToasts.some((toast) => toast.includes(`Position #${zapId} (Base) ist jetzt in der App`)), 'Hinweis über dem Browser');
await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
await page.getByText(`Neue Position #${zapId}`).waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
const zapCard = page.locator('section.position', { hasText: `#${zapId}` });
await until('gestaked in der App', async () => (await zapCard.count()) === 1 && (await zapCard.innerText()).includes('ja (verdient AERO)'), 90);
const zapSlot = JSON.parse((await storage()).einstellungen!).slots.find((slot: any) => slot.positionId === zapId.toString());
assert.equal(zapSlot.mode, 'automatisch');
ok(`Browser: Position #${zapId} auf aero.xyz in einem Schritt angelegt und gestaked (über einen Hilfsvertrag): die App erkennt sie und verwaltet sie`);

// ================================================================== tabs
console.log('\n=== Reiter ===');
await gotoTab('Übersicht');
const summary = page.locator('.summary-row');
await until('Kurzliste', async () => (await summary.count()) === 3, 10);
const overview = await page.locator('main').innerText();
assert.ok(overview.includes('Zuletzt') && overview.includes('Compound'), 'die letzten Rebalances/Compounds auf der Übersicht');
assert.equal(await page.locator('section.position').count(), 0, 'Positionskarten nur im Reiter „Positionen“');
await shot('8-uebersicht');
await summary.nth(1).click();
await page.locator('nav.tabbar [aria-selected="true"]', { hasText: 'Positionen' }).waitFor();
assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), true, 'Zurück-Taste führt zur Übersicht');
await summary.first().waitFor();
assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), false, 'auf der Übersicht schließt Zurück die App');
await gotoTab('Verlauf');
const history = page.locator('section', { hasText: 'Rebalances und Compounds' });
const historyText = await history.innerText();
assert.ok(historyText.includes(`#${firstId} → #${newId}`) && historyText.includes('Compound'), historyText);
assert.ok((await page.locator('main').innerText()).includes('Protokoll'), 'Protokoll im Reiter Verlauf');
await shot('9-verlauf');
await gotoTab('Einstellungen');
for (const label of ['Hintergrund und Berechtigungen', 'Bot und Telegram', 'Netzwerke', 'App', 'Wallet']) {
  assert.ok((await page.locator('main').innerText()).includes(label), `Einstellungen: ${label}`);
}
await shot('10-einstellungen');
await page.getByRole('button', { name: 'Test-Benachrichtigung senden' }).click();
assert.ok(
  ((await page.evaluate(() => (window as any).__notifications)) as string[]).some((note) => note.startsWith('✅ Rebalanced · Test: ')),
  'Test-Benachrichtigung',
);
// notifications off: the overview says so and asks
await page.evaluate(() => {
  (window as any).__notificationsOn = false;
  (window as any).aeroApp.onResume();
});
await gotoTab('Übersicht');
await page.getByText('Benachrichtigungen sind aus').waitFor();
await page.getByRole('button', { name: 'Benachrichtigungen erlauben' }).click();
assert.equal(await page.evaluate(() => (window as any).__asked), 'benachrichtigungen');
await page.evaluate(() => {
  (window as any).__notificationsOn = true;
  (window as any).aeroApp.onResume();
});
await until('Hinweis weg', async () => (await page.getByText('Benachrichtigungen sind aus').count()) === 0, 10);
ok('Reiter: Übersicht mit Kurzliste und „Zuletzt“, Positionen, Verlauf mit allen Rebalances und Protokoll, Einstellungen mit Test-Benachrichtigung; Zurück-Taste; Hinweis, wenn Benachrichtigungen aus sind');

// sign-in message (SIWE)
const message = `aero.xyz wants you to sign in with your Ethereum account:\n${bot.address}\n\nNonce: 12345678`;
const signature = await eth<string>('personal_sign', [`0x${Buffer.from(message).toString('hex')}`, bot.address]);
assert.equal(verifyMessage(message, signature), bot.address, 'Signatur der App-Wallet');
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].title, 'Nachricht signieren?');
assert.ok(confirms[confirms.length - 1].lines[0].startsWith('aero.xyz wants you to sign in'));
await aero.close();
ok('Anmelde-Nachricht: lesbar im Dialog, mit dem Schlüssel der App signiert');

// ================================================================== update of the app
console.log('\n=== Update der App ===');
await gotoTab('Einstellungen');
await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
await page.getByText('Version 9.9.0 ist da.', { exact: true }).waitFor({ timeout: 10_000 });
assert.equal(
  await page.locator('nav.tabbar button', { hasText: 'Übersicht' }).locator('.tab-dot').count(),
  1,
  'Punkt am Reiter Übersicht, wo die Update-Karte ist',
);
await page.getByRole('button', { name: 'Zum Update' }).click();
const updateCard = page.locator('section.update');
await updateCard.waitFor();
const updateText = await updateCard.innerText();
assert.ok(updateText.includes('Version 9.9.0 ist da, du hast 1.0.0-test.'), updateText);
assert.ok(updateText.includes('Neu: Update-Anzeige in der App'), 'Neuerungen in der Karte');
await updateCard.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
const rebalanceOpen = page.getByRole('button', { name: 'Trotzdem aktualisieren' });
if (await rebalanceOpen.isVisible()) await rebalanceOpen.click();
await until('Download in der Karte', async () => (await updateCard.innerText()).includes('Lädt … 40 %'), 10);
assert.equal(await page.evaluate(() => (window as any).__updateInstalls), 1, 'ein Download gestartet');
assert.equal(await updateCard.getByRole('button', { name: 'Jetzt aktualisieren' }).isDisabled(), true, 'kein zweiter Download');
await shot('7-update');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: false, state: 'idle', progress: 0 };
  w.aeroApp.onUpdate();
});
await until('Karte weg', async () => (await updateCard.count()) === 0, 10);

// the automatic look finds a version while the app is open (another tab): one message, dot at Übersicht
await gotoTab('Verlauf');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: true, latestCode: 100, latestName: '9.9.1', state: 'idle' };
  w.aeroApp.onUpdate();
  w.aeroApp.onUpdate();
});
const found = 'Update verfügbar: Version 9.9.1. In der Übersicht oben „Jetzt aktualisieren“.';
await page.getByText(found, { exact: true }).first().waitFor({ timeout: 10_000 });
assert.equal(await page.getByText(found, { exact: true }).count(), 1, 'nur eine Meldung je Version');
assert.equal(
  await page.locator('nav.tabbar button', { hasText: 'Übersicht' }).locator('.tab-dot').count(),
  1,
  'Punkt am Reiter Übersicht',
);
await gotoTab('Übersicht');
assert.ok((await updateCard.innerText()).includes('Version 9.9.1 ist da'), 'Karte oben in der Übersicht');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: false, state: 'idle', progress: 0 };
  w.aeroApp.onUpdate();
});
await until('Karte weg', async () => (await updateCard.count()) === 0, 10);
ok('Update: „Nach Updates suchen“ findet Version 9.9.0, Karte mit Neuerungen, „Jetzt aktualisieren“ startet den Download; von selbst gefunden: Meldung und Punkt an der Übersicht');

// ================================================================== restart of the app
console.log('\n=== Neustart der App (Prozess beendet, Alarm startet sie neu) ===');
// meanwhile, out of the app's sight:
// - aero.xyz minted and staked a position in one step and the app missed it: only its log knows the transaction
// - a position minted and staked for the wallet long ago, not in the log (e.g. with MetaMask)
// - an old unstaked position of the wallet
// - and the user removes position #zapId from the app: it must not come back by itself
const restartSpot = await tick();
const zapParams = (width: number) => ({
  token0: zapToken0,
  token1: zapToken1,
  tickSpacing: 100,
  tickLower: Math.floor((restartSpot - width) / 100) * 100,
  tickUpper: Math.floor((restartSpot + width) / 100) * 100,
  amount0Desired: amounts('0.1', '300')[0],
  amount1Desired: amounts('0.1', '300')[1],
  amount0Min: 0n,
  amount1Min: 0n,
  recipient: bot.address,
  deadline: 2n ** 40n,
  sqrtPriceX96: 0n,
});
const zapToken0 = await token0.getAddress();
const zapToken1 = await token1.getAddress();
const zapMint = async (width: number) => {
  const receipt = await (await (zap.connect(bot) as Contract).mintAndStake(zapParams(width), gaugeAddress)).wait();
  for (const log of receipt!.logs) {
    if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) {
      return { id: BigInt(log.topics[3]!), hash: receipt!.hash as string };
    }
  }
  throw new Error('keine Position angelegt');
};
const missed = await zapMint(3000);
const oldStaked = await zapMint(4000);
const oldUnstaked = await mint(
  bot,
  [token0, token1],
  100,
  Math.floor((restartSpot - 5000) / 100) * 100,
  Math.floor((restartSpot + 5000) / 100) * 100,
  amounts('0.1', '300'),
);
for (const id of [missed.id, oldStaked.id]) assert.equal(await gauge.stakedContains(bot.address, id), true);
assert.equal(getAddress(await d.npm.ownerOf(oldUnstaked)), bot.address);

await gotoTab('Positionen');
const removedCard = page.locator('section.position', { hasText: `#${zapId}` });
await removedCard.getByRole('button', { name: 'Entfernen' }).click();
await page.locator('.dialog').getByRole('button', { name: 'Entfernen' }).click();
await until('entfernt', async () => !JSON.parse((await storage()).einstellungen!).slots.some((slot: any) => slot.positionId === zapId.toString()), 30);
const slotsBeforeRestart = JSON.parse((await storage()).einstellungen!).slots.length;
assert.ok((await storage()).protokoll, 'Protokoll im Speicher');
// the log line as the browser writes it, then the app process ends
await page
  .evaluate((hash) => {
    const fake = JSON.parse(localStorage.getItem('__fake') ?? '{}');
    const entries = JSON.parse(fake.protokoll ?? '[]');
    entries.push({
      id: (entries[entries.length - 1]?.id ?? 0) + 1,
      at: Date.now(),
      level: 'info',
      text: `Browser: Transaktion auf Base gesendet (Aufruf an einen Vertrag): ${hash}`,
    });
    fake.protokoll = JSON.stringify(entries);
    localStorage.setItem('__fake', JSON.stringify(fake));
    location.reload();
  }, missed.hash)
  .catch(() => undefined);
await page.waitForLoadState();
// one dialog after the other for every position the app found
const asked: string[] = [];
for (let i = 0; i < 3; i++) {
  const setupDialog = page.locator('.dialog', { hasText: 'Wie soll der Bot sie verwalten?' });
  await setupDialog.waitFor({ timeout: 90_000 });
  const match = /Neue Position #(\d+)/.exec(await setupDialog.innerText());
  assert.ok(match, 'Dialog nennt die Nummer');
  asked.push(match![1]!);
  await setupDialog.getByRole('button', { name: 'Übernehmen' }).click();
  await until('Dialog zu', async () => !(await page.locator('.dialog', { hasText: `Neue Position #${match![1]}` }).count()), 10);
}
assert.deepEqual(asked.sort(), [missed.id, oldStaked.id, oldUnstaked].map(String).sort(), 'alle drei gefunden');
const slotsAfterRestart = JSON.parse((await storage()).einstellungen!).slots;
assert.equal(slotsAfterRestart.length, slotsBeforeRestart + 3, 'gefundene Positionen übernommen');
assert.ok(!slotsAfterRestart.some((slot: any) => slot.positionId === zapId.toString()), 'die entfernte Position kommt nicht wieder');
assert.ok(JSON.parse((await storage())['browser-geprueft']!).includes(missed.hash.toLowerCase()), 'Transaktion nur einmal ausgewertet');
ok(
  `Nach dem Neustart: alle offenen Positionen der Wallet gefunden und übernommen – die verpasste aus dem Browser (#${missed.id}), ` +
    `eine alte gestakte (#${oldStaked.id}) und eine alte ungestakte (#${oldUnstaked}); die entfernte #${zapId} bleibt draußen`,
);
await gotoTab('Übersicht');
await page.getByText('Bot im Hintergrund').waitFor();
assert.equal(await page.locator('label.switch input').first().isChecked(), true, 'Bot läuft nach dem Neustart weiter');
await gotoTab('Positionen');
await until('Position nach Neustart', async () => /APR live/i.test(await page.locator('section.position').first().innerText()), 60);
await shot('5-nach-neustart');
ok('Nach dem Neustart: Schlüssel aus dem Tresor, Position und Einstellungen da, Bot läuft weiter');

// ================================================================== key vault not readable at the start
console.log('\n=== Tresor beim Start nicht lesbar (Keystore noch nicht bereit) ===');
await page.evaluate(() => localStorage.setItem('__tresorKaputt', '1'));
await page.reload();
await page.getByText(/Schlüssel ist gerade nicht lesbar/).waitFor();
saved = await storage();
assert.equal(JSON.parse(saved.einstellungen!).running, true, 'der Bot bleibt eingeschaltet');
assert.ok(saved.__tresor, 'der Schlüssel bleibt im Tresor');
assert.ok(saved[stateKey], 'die Positionsdaten bleiben');
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true, 'der Hintergrunddienst bleibt an');
await page.evaluate(() => localStorage.removeItem('__tresorKaputt'));
await page.evaluate(() => (window as any).aeroApp.onAlarm());
await page.getByText('Bot im Hintergrund').waitFor();
await gotoTab('Positionen');
await until('Position nach Erholung', async () => /APR live/i.test(await page.locator('section.position').first().innerText()), 60);
ok('Tresor beim Start nicht lesbar: Bot bleibt an, der nächste Weckruf lädt den Schlüssel und macht weiter');

// ================================================================== remove the wallet
console.log('\n=== Wallet entfernen ===');
await gotoTab('Einstellungen');
await page.getByRole('button', { name: 'Wallet entfernen' }).click();
await page.getByText('Wallet aus der App entfernen?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Entfernen' }).click();
await page.getByText('Aero-Bot einrichten').waitFor();
saved = await storage();
assert.equal(saved.__tresor, undefined, 'Schlüssel gelöscht');
assert.equal(saved[stateKey], undefined, 'Positionsdaten gelöscht');
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), false, 'Hintergrunddienst aus');
ok('Wallet entfernt: Schlüssel und Positionsdaten gelöscht, Hintergrunddienst aus');

assert.deepEqual(pageErrors, [], `Fehler in der Seite: ${pageErrors.join('; ')}`);
await browser.close();
console.log(`\nAlle App-Szenarien bestanden (Screenshots: ${SHOTS}):\n${results.join('\n')}`);
process.exit(0);
