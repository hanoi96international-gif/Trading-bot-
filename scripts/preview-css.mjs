// Shows a page saved by the app test (dist/screenshots/<name>.html) with the current web/style.css, so a change of
// the look can be checked in seconds instead of a whole test run:
//   node scripts/preview-css.mjs 13-pool-finder 22-dexe   ->  dist/screenshots/<name>-preview.png
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// like the app test: require finds the Playwright that is installed globally in the sandbox
const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'dist', 'screenshots');
const css = readFileSync(join(root, 'web', 'style.css'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 900 }, deviceScaleFactor: 1 });
for (const name of process.argv.slice(2)) {
  const html = readFileSync(join(shots, `${name}.html`), 'utf8')
    // no scripts and no policy: only the saved markup with the new styles
    .replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<link[^>]*rel="stylesheet"[^>]*>/i, () => `<style>${css}</style>`);
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: join(shots, `${name}-preview.png`), fullPage: true });
  console.log(`${name}-preview.png`);
}
await browser.close();
