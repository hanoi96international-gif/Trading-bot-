// a random walk through the app: clicks, types, scrolls; names what must never be seen
import type { Suche } from './haken.ts';
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const WORDS = [
  '',
  '0',
  '-1',
  '1e99',
  '1.000',
  '1,5',
  '0,0000000001',
  '99999999999999999999',
  'abc',
  '😀',
  '<b>x</b>',
  '100',
  '5',
  '25',
  '0x',
  '0x000000000000000000000000000000000000dEaD',
  ' 12 ',
  '1.234,56',
  '١٢٣',
  'usdc',
  'a'.repeat(400),
  'https://x.y',
  '-',
  ',',
  '.',
  '00',
  '+5',
  '5%',
];
const BAD = /\bNaN\b|\bundefined\b|\[object |\bInfinity\b|TypeError|ReferenceError|RangeError|is not a function|Cannot read|JSON\.parse|Unexpected token|SyntaxError|\bnull\b(?!;)/;
export async function walk(ctx: Suche, seed: number, ms: number, label: string, options: { avoid?: RegExp } = {}) {
  const { page, pageErrors, pageFaults, say } = ctx;
  const next = rng(seed);
  const pick = <T>(l: T[]) => l[Math.floor(next() * l.length)]!;
  const steps: string[] = [];
  const found = new Map<string, string>();
  const end = Date.now() + ms;
  let count = 0;
  // (what a walk really touched: one whose taps all miss finds nothing either)
  let landed = 0;
  const missed = new Map<string, number>();
  pageErrors.length = 0;
  const note = async (what: string) => {
    const key = what.replace(/\d+/g, '#').slice(0, 160);
    if (found.has(key)) return;
    found.set(key, what);
    say(`[${label}/${seed}] ${what}\n      Weg: ${steps.slice(-7).join(' → ')}`);
    await page.screenshot({ path: `${process.env.SCREENSHOTS}/affe-${label}-${seed}-${found.size}.png` }).catch(() => undefined);
  };
  // it gets through the window "Wallet entfernen" too (the test's fingerprint always says yes): the app is right to stand at
  // its setup then, but a walk has little to find there
  let removed = 0;
  let waited = 0;
  const startOver = async (): Promise<boolean> => {
    if (!(await page.getByText('Conan Money einrichten').count().catch(() => 0))) return false;
    removed++;
    steps.push('(Wallet entfernt, neu begonnen)');
    const { rate } = ctx.chaos;
    ctx.chaos.rate = 0;
    await ctx.reset();
    ctx.chaos.rate = rate;
    pageErrors.length = 0;
    return true;
  };
  /** Something to use: the tabs, a window or the setup. (After "Wallet entfernen" the app loads anew: "Wird geladen …" may stand for a moment, not for ten seconds.) */
  const usable = () =>
    page
      .locator('nav.tabbar, .overlay, .scanner')
      .or(page.getByText('Conan Money einrichten'))
      .first()
      .waitFor({ state: 'attached', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
  while (Date.now() < end) {
    count++;
    const things: { i: number; tag: string; text: string; type: string }[] = await page
      .evaluate(() => {
        const top = document.querySelector('.scanner') ?? [...document.querySelectorAll('.overlay')].at(-1);
        const root = top ?? document.body;
        const out: any[] = [];
        // the marks of the last step go first: the page behind a window kept its own, and every tap went there, onto the cover
        document.querySelectorAll('[data-affe]').forEach((node: any) => delete node.dataset.affe);
        [...root.querySelectorAll('button, summary, input, select, textarea, a, [role=tab], label.switch')].forEach((node: any) => {
          if (!node.offsetParent && getComputedStyle(node).position !== 'fixed') return;
          // (inside a closed <details> a button still has its place and size)
          if (!node.checkVisibility({ visibilityProperty: true })) return;
          const box = node.getBoundingClientRect();
          if (!box.width || !box.height || node.disabled) return;
          node.dataset.affe = String(out.length);
          out.push({ i: out.length, tag: node.tagName, type: node.type ?? '', text: (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 40) });
        });
        return out;
      })
      .catch(() => []);
    const free = things.filter((t) => !(options.avoid ?? /^$/).test(t.text));
    // the app ends something and starts anew (the wallet goes, a backup comes back): nothing to tap for up to 13 seconds
    if (!things.length && (await page.locator('.overlay.leaving, #app:has-text("Wird geladen")').count().catch(() => 1)) && ++waited < 40) {
      await page.waitForTimeout(500);
      continue;
    }
    waited = 0;
    if (!free.length) {
      await note('nichts mehr zum Tippen da');
      await page.keyboard.press('Escape').catch(() => undefined);
      await page.goto(`${ctx.origin}/index.html`).catch(() => undefined);
      await page.waitForTimeout(1500);
      continue;
    }
    const t = pick(free);
    const at = page.locator(`[data-affe="${t.i}"]`).first();
    const act = `${t.tag === 'INPUT' || t.tag === 'TEXTAREA' ? '✎' : ''}${t.text || t.type}`;
    try {
      if ((t.tag === 'INPUT' && !['checkbox', 'radio', 'range', 'file'].includes(t.type)) || t.tag === 'TEXTAREA') {
        const w = pick(WORDS);
        steps.push(`${act}=${w.slice(0, 14)}`);
        await at.fill(w, { timeout: 1200 });
        if (next() < 0.3) await at.press('Enter', { timeout: 800 });
      } else if (t.tag === 'SELECT') {
        const n = await at.locator('option').count();
        steps.push(`${act}#`);
        if (n) await at.selectOption({ index: Math.floor(next() * n) }, { timeout: 1200 });
      } else {
        steps.push(act);
        await at.click({ timeout: 1200, noWaitAfter: true });
      }
      landed++;
    } catch (error) {
      // redrawn or covered: the next one
      const lines = String((error as Error).message).split('\n').map((line) => line.trim());
      const why = (lines.find((line) => /intercepts pointer events|not visible|not enabled|outside of the viewport|not stable|detached/.test(line)) ?? lines.at(-1) ?? '')
        .replace(/\u001b\[\d+m/g, '')
        .replace(/^[\s-]+/, '')
        .slice(0, 120);
      const what = `${t.tag} „${t.text}“ ${why}`;
      missed.set(what, (missed.get(what) ?? 0) + 1);
    }
    await page.waitForTimeout(60 + next() * 240);
    for (const error of pageErrors.splice(0))
      if (!/Failed to load resource|net::ERR|WebSocket|the server responded/.test(error)) await note(`Seitenfehler: ${error.slice(0, 300)}`);
    if (count % 3 === 0) {
      const seen: string[] = await page
        .evaluate((bad: string) => {
          const re = new RegExp(bad);
          const out: string[] = [];
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode(); n; n = w.nextNode()) {
            const p = n.parentElement as HTMLElement;
            if (!p || p.closest('script,style,textarea') || (!p.offsetParent && getComputedStyle(p).position !== 'fixed')) continue;
            const x = (n.textContent ?? '').trim();
            if (re.test(x) && !/über null|Technischer Grund: /.test(x)) out.push(x.slice(0, 200));
          }
          return out;
        }, BAD.source)
        .catch(() => []);
      for (const s of seen) await note(`zu sehen: ${s}`);
    }
    if (count % 12 === 0) {
      for (const f of await pageFaults().catch(() => [])) await note(`Bild: ${f}`);
      const there = await usable();
      if (!(await startOver()) && !there) await note('weder Reiter noch Fenster zu sehen');
    }
  }
  await startOver();
  // (said as a finding: up to 2.3.0 most taps went nowhere, and every walk looked fine)
  if (landed * 2 < count) await note(`nur ${landed} von ${count} Klicks kamen an: Der Lauf sagt nichts aus`);
  const reasons = [...missed].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([why, times]) => `${times}× ${why}`);
  say(`[${label}/${seed}] ${count} Schritte, davon ${landed} angekommen, ${found.size} Funde${removed ? `, ${removed}× die Wallet entfernt` : ''}${reasons.length ? `\n      Daneben: ${reasons.join(' | ')}` : ''}`);
  if (process.env.WEG) say(`      Weg: ${steps.join(' → ')}`);
}
