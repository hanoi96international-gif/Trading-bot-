// Builds the app page: one script (engine + screens) plus the static files, into dist/web and into the
// assets of the Android app; and the web app for iPhone and iPad (src/app/web-main.ts) into dist/pwa, which
// scripts/release.mjs copies to docs/ for GitHub Pages.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LangEn } from 'ethers';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'web');
const assets = join(root, 'android', 'app', 'src', 'main', 'assets', 'web');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(root, 'src', 'app', 'main.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  // Android System WebView of Android 8 and newer (updated through the Play Store)
  target: ['chrome80'],
  minify: !process.env.READABLE,
  legalComments: 'none',
  outfile: join(out, 'app.js'),
  loader: { '.webp': 'dataurl' },
  logLevel: 'warning',
});
// the wallet provider the app's browser puts into aero.xyz (read by BrowserPane.java)
await build({
  entryPoints: [join(root, 'src', 'inpage', 'provider.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome80'],
  minify: !process.env.READABLE,
  legalComments: 'none',
  outfile: join(out, 'inpage.js'),
  loader: { '.webp': 'dataurl' },
  logLevel: 'warning',
});
// the browser's guard for the seed phrase and the keys, in every page it shows (read by BrowserPane.java, which puts its
// settings where __GUARD_CONFIG__ stands)
const english = LangEn.wordlist();
await build({
  entryPoints: [join(root, 'src', 'inpage', 'guard-start.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome80'],
  minify: !process.env.READABLE,
  legalComments: 'none',
  outfile: join(out, 'guard.js'),
  define: { __BIP39__: JSON.stringify(Array.from({ length: 2048 }, (_, i) => english.getWord(i)).join(' ')) },
  logLevel: 'warning',
});
// esbuild lowers new syntax to the target, but not new built-in functions: older WebViews do not have these
// (src/app/old-webview.ts adds the two the app uses that are newer than its target, in the app's own page only)
const TOO_NEW = [
  'structuredClone(', '.at(', '.findLast(', '.findLastIndex(', 'Object.hasOwn(', 'Object.groupBy(', 'Map.groupBy(', 'Array.fromAsync(', 'Promise.any(',
  'Promise.withResolvers(', '.toSorted(', '.toReversed(', '.toSpliced(', 'new WeakRef(', 'AbortSignal.any(', '.checkVisibility(', '.isWellFormed(', 'Intl.Segmenter',
];
for (const file of ['app.js', 'inpage.js', 'guard.js']) {
  const code = readFileSync(join(out, file), 'utf8');
  const tooNew = [...TOO_NEW, ...(file === 'app.js' ? [] : ['.replaceAll(', '.replaceChildren('])].filter((api) => code.includes(api));
  if (tooNew.length) throw new Error(`${file} nutzt Funktionen, die ältere WebViews nicht kennen: ${tooNew.join(', ')}`);
}
for (const file of ['index.html', 'style.css', 'check.js']) cpSync(join(root, 'web', file), join(out, file));

if (existsSync(join(root, 'android'))) {
  rmSync(assets, { recursive: true, force: true });
  mkdirSync(assets, { recursive: true });
  cpSync(out, assets, { recursive: true });
}
const size = statSync(join(out, 'app.js')).size;
console.log(`Web-App gebaut: dist/web/app.js (${Math.round(size / 1024)} KB)`);

// ------------------------------------------------------------------ web app (iPhone, iPad)
const pwa = join(root, 'dist', 'pwa');
const gradle = readFileSync(join(root, 'android', 'app', 'build.gradle'), 'utf8');
const versionCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1] ?? 0);
const versionName = /versionName\s+'([^']+)'/.exec(gradle)?.[1] ?? '0';
rmSync(pwa, { recursive: true, force: true });
mkdirSync(pwa, { recursive: true });
await build({
  entryPoints: [join(root, 'src', 'app', 'web-main.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  // Safari of iOS 16.4 (web apps on the home screen with notifications)
  target: ['safari16'],
  minify: !process.env.READABLE,
  legalComments: 'none',
  outfile: join(pwa, 'app.js'),
  loader: { '.webp': 'dataurl' },
  define: {
    __AERO_WEB__: 'true',
    __AERO_VERSION__: JSON.stringify({ name: `${versionName}-web`, code: versionCode }),
  },
  logLevel: 'warning',
});
for (const file of ['index.html', 'check.js', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) {
  cpSync(join(root, 'web', 'pwa', file), join(pwa, file));
}
cpSync(join(root, 'web', 'style.css'), join(pwa, 'style.css'));
// the service worker's version: a new one whenever a file of the app changed (the phone then takes the new files)
const hash = createHash('sha256');
for (const file of ['app.js', 'style.css', 'index.html', 'check.js']) hash.update(readFileSync(join(pwa, file)));
const swVersion = `${versionCode}-${hash.digest('hex').slice(0, 12)}`;
writeFileSync(join(pwa, 'sw.js'), readFileSync(join(root, 'web', 'pwa', 'sw.js'), 'utf8').replace('__VERSION__', swVersion));
const released = (() => {
  try {
    return JSON.parse(readFileSync(join(root, 'release', 'version.json'), 'utf8'));
  } catch {
    return undefined;
  }
})();
const notes = released?.versionCode === versionCode && Array.isArray(released.notes) ? released.notes : [];
writeFileSync(join(pwa, 'version.json'), `${JSON.stringify({ versionCode, versionName: `${versionName}-web`, sw: swVersion, notes }, null, 2)}\n`);
const pwaSize = statSync(join(pwa, 'app.js')).size;
console.log(`Web-App für iPhone gebaut: dist/pwa/app.js (${Math.round(pwaSize / 1024)} KB), Service Worker ${swVersion}`);
