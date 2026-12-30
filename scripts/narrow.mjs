// After the app test: every page it kept (SCREENSHOTS/*.html) once more on narrow phones. Nothing may lie outside the
// screen, no writing may be too pale to read, no number cut off by "…", no word torn in two. (The app test itself runs at 390 points: until 2.0.0 nobody noticed that
// the star of a pool lay outside its card on a phone with 360.) Run by `npm run test:app`.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = join(import.meta.dirname, '..');
const DIR = process.env.SCREENSHOTS ?? join(ROOT, 'dist', 'screenshots');
const WIDTHS = [344, 360, 375, 390, 412];
const css = readFileSync(join(ROOT, 'web', 'style.css'), 'utf8');
const files = readdirSync(DIR).filter((file) => file.endsWith('.html'));
if (!files.length) throw new Error(`${DIR} enthält keine Seiten: zuerst e2e/app-test.ts`);

/** Runs in the page. */
function look() {
  const found = [];
  const shown = (node) => {
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && !node.closest('.toast, .toasts, [aria-hidden="true"]');
  };
  const parse = (text) => {
    const parts = /rgba?\(([^)]+)\)/.exec(text)?.[1].split(/[, /]+/).map(Number);
    return parts && [parts[0], parts[1], parts[2], parts[3] ?? 1];
  };
  const over = (top, below) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);
  const light = (color) => {
    const [r, g, b] = color.map((value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // the colour behind a text: each layer over the next, of a gradient the strongest colour where it has no base
  const behind = (node) => {
    const layers = [];
    for (let at = node; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      const base = parse(style.backgroundColor);
      const colors = style.backgroundImage === 'none' ? [] : [...style.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map((match) => parse(match[0]));
      if (base?.[3] > 0) layers.push(base);
      else if (colors.length) layers.push(colors.sort((a, b) => b[3] - a[3])[0]);
      if (layers.at(-1)?.[3] === 1) break;
    }
    return layers.reverse().reduce((below, layer) => over(layer, below), [8, 10, 19, 1]);
  };
  for (const node of (document.querySelector('.dialog') ?? document.body).querySelectorAll('*')) {
    if (!shown(node) || node.closest('svg')) continue;
    const style = getComputedStyle(node);
    const text = node.textContent.trim().slice(0, 40);
    const name = `${node.tagName.toLowerCase()}.${String(node.className).trim().replace(/\s+/g, '.')} „${text}“`;
    if (node.getBoundingClientRect().right > innerWidth + 1 && style.position !== 'fixed') {
      let scrolls = false;
      for (let at = node.parentElement; at; at = at.parentElement) scrolls ||= getComputedStyle(at).overflowX !== 'visible' && at !== document.body && at !== document.documentElement;
      if (!scrolls) found.push(`ragt über den Rand: ${name}`);
    }
    // a number cut off by "…" is no number any more ("16,6 Mi…"); names may be shortened
    if (style.overflowX !== 'visible' && style.textOverflow === 'ellipsis' && node.scrollWidth > node.clientWidth + 1 && /\d/.test(text) && !/\p{L}{4,}/u.test(text)) found.push(`Zahl abgeschnitten: ${name}`);
    const writes = [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim());
    if (!writes || style.webkitBackgroundClip === 'text' || node.closest(':disabled, .disabled')) continue;
    let seen = 1;
    for (let at = node; at; at = at.parentElement) seen *= Number(getComputedStyle(at).opacity);
    const ground = behind(node);
    const ink = over([...over(parse(style.color), ground).slice(0, 3), seen], ground);
    const [high, low] = [light(ink), light(ground)].sort((a, b) => b - a);
    const size = parseFloat(style.fontSize);
    const ratio = (high + 0.05) / (low + 0.05);
    if (seen === 1 && ratio < (size >= 18.66 || (size >= 14 && Number(style.fontWeight) >= 700) ? 3 : 4.45)) found.push(`zu blass (${ratio.toFixed(1)} zu 1): ${name}`);
  }
  // a word on two lines without a hyphen (addresses and the like may break)
  const words = document.createTreeWalker(document.querySelector('.dialog') ?? document.body, NodeFilter.SHOW_TEXT);
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !shown(parent) || parent.closest('script, style, svg, textarea, .mono, .address')) continue;
    for (const match of node.textContent.matchAll(/(?<![\p{L}\d./:_-])\p{L}{4,24}(?![\p{L}\d./:_-])/gu)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      if (new Set([...range.getClientRects()].filter((box) => box.width).map((box) => Math.round(box.top))).size > 1) found.push(`Wort zerrissen: ${match[0]} in „${node.textContent.trim().slice(0, 60)}“`);
    }
  }
  return found;
}

const browser = await chromium.launch();
const problems = new Map();
await Promise.all(
  WIDTHS.map(async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 780 } });
    for (const file of files) {
      const html = readFileSync(join(DIR, file), 'utf8')
        .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
        .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}\n*, *::before, *::after { animation: none !important; transition: none !important }</style>`)
        .replace(/<script\b[^>]*><\/script>/g, '');
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      for (const problem of await page.evaluate(look)) {
        const at = problems.get(problem) ?? [];
        if (!at.length) problems.set(problem, at);
        at.push(`${file.slice(0, -5)} (${width})`);
      }
    }
  }),
);
await browser.close();
for (const [problem, at] of problems) console.log(`⚠ ${problem} · ${at.length}×, z. B. ${at[0]}`);
if (problems.size) process.exit(1);
console.log(`✔ ${files.length} Ansichten auf ${WIDTHS.join(', ')} Punkten Breite: nichts ragt über den Rand, jeder Text ist lesbar`);
