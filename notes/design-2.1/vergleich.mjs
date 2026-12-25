// The app as it is (pages saved by the app test, with small example numbers) beside the proposal, one picture per page.
// node notes/design-2.1/vergleich.mjs <SCREENSHOTS folder of the app test> <folder with the pictures of entwurf.mjs>
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [, , SHOTS, OUT] = process.argv;
const { chromium } = createRequire(import.meta.url)('playwright');
const OLD = join(OUT, 'jetzt');
mkdirSync(OLD, { recursive: true });
copyFileSync(new URL('../../web/style.css', import.meta.url), join(OLD, 'style.css'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });

const open = async (name) => {
  copyFileSync(join(SHOTS, `${name}.html`), join(OLD, `${name}.html`));
  await page.goto(`file://${join(OLD, `${name}.html`)}`);
  await page.evaluate(() => document.querySelector('.toasts')?.remove());
};
const shoot = async (name) => {
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, `jetzt-${name}.png`) });
  return page.evaluate(() => document.documentElement.scrollHeight);
};

await open('44x-ohne-dienste-uebersicht');
await page.evaluate(() => {
  const text = [
    ['31.822.384,94', '8.469,72'], ['+1.862.878,97', '+52,41'], ['(+6,22 %)', '(+0,62 %)'], ['31.803.883,68', '2.508,89'], ['14.196,00', '1.655,57'], ['31.729.742,75', '1.332,48'], ['9.999,73', '0,42'],
    ['45.681,87', '1.046,12'], ['45.681,9', '1.046,12'], ['952,91', '95,29'], ['952,013', '95,2'], ['46,60', '9,60'], ['38,44', '1,44'], ['1.163 %', '38,4 %'], ['157.864 %', '0 %'], ['+30,31', '−4,12'], ['(+14,6 %)', '(−1,7 %)'],
    ['0,0298244 WETH + 105,319 USDC', '238,39 USDC'], ['13.933,81', '1.393,38'], ['19,1816 GLDx + 7.479,15', '1,91816 GLDx + 747,92'], ['17.589,07', '5.048,64'],
  ];
  const nbsp = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const [from, to] of text) if (nbsp(node.data).includes(from)) node.data = nbsp(node.data).replace(from, to);
  document.querySelector('.wallet-without')?.remove();
  document.querySelector('.worth-flow')?.remove();
  for (const row of document.querySelectorAll('.wallet-token')) if (/^(HYPE|WETH)$/.test(row.querySelector('strong')?.textContent ?? '')) row.remove();
  for (const el of document.querySelectorAll('.good')) if (!el.children.length && el.textContent.trim().startsWith('−')) el.classList.replace('good', 'bad');
});
console.log('Übersicht jetzt', await shoot('uebersicht'), 'px');
await open('37-bots');
// (a saved page does not know which switches were on; here all nine bots were)
await page.evaluate(() => document.querySelectorAll('input[type=checkbox]').forEach((box) => (box.checked = true)));
console.log('Bots jetzt', await shoot('bots'), 'px');

// a page of its own: the rules of the app's page (CSP) would forbid the styles of this one
const sheet = await browser.newPage({ viewport: { width: 920, height: 1200 }, deviceScaleFactor: 2 });
const data = (file) => `data:image/png;base64,${readFileSync(join(OUT, file)).toString('base64')}`;
const compare = async (name, title, facts) => {
  const column = (label, file, lines, fresh) =>
    `<div class="c${fresh ? ' new' : ''}"><h2>${label}</h2><div class="p"><img src="${data(file)}"></div>${lines.map((l) => `<p>${l}</p>`).join('')}</div>`;
  await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{background:#23272f;color:#fff;font:21px/1.4 system-ui,sans-serif}.w{padding:28px 28px 30px}h1{font-size:34px;margin-bottom:18px;text-align:center}.r{display:flex;gap:32px}.c{flex:1}
    h2{font-size:26px;text-align:center;margin-bottom:12px;color:#aab2c2}.new h2{color:#8fb0ff}.p{border-radius:30px;overflow:hidden;border:3px solid #3a4150;margin-bottom:16px}.new .p{border-color:#5b8cff}img{width:100%;display:block}p{padding-left:16px;position:relative;margin-top:6px;color:#dfe3ea}p:before{content:'';position:absolute;left:0;top:12px;width:6px;height:6px;border-radius:3px;background:#7b8496}</style>
    <div class="w"><h1>${title}</h1><div class="r">${column('Jetzt', `jetzt-${name}.png`, facts[0])}${column('Neu', `erster-${name}.png`, facts[1], true)}</div></div>`);
  await sheet.locator('.w').screenshot({ path: join(OUT, `vergleich-${name}.png`) });
};
await compare('uebersicht', 'Übersicht', [
  ['Positionen erst nach mehrmaligem Scrollen', '8 Reiter, fast jeder in eigener Farbe'],
  ['Alle Positionen sofort im Blick', '5 Reiter, eine Hauptfarbe'],
]);
await compare('bots', 'Bots', [
  ['Jede Karte zeigt fast alles auf einmal', '15 Bots: über 20 Bildschirme lang'],
  ['Eine Zeile je Bot, Antippen zeigt alles', '15 Bots: 1,3 Bildschirme lang'],
]);
await browser.close();
