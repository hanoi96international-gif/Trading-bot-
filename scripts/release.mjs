// Puts the built app into release/: aero-bot-<version>.apk (the name shows the version, so a download is not
// mixed up with an older file on the phone), aero-bot.apk (the same file under a fixed name, which apps up to
// 1.2.1 download), the checksums and version.json, which the installed apps read to show "Update verfügbar"
// (android/.../Updater.java). It also points the download link in README.md to the new file.
// Run after `./gradlew assembleRelease` in android/:
//
//   node scripts/release.mjs "Was neu ist" "Noch etwas Neues"
//
// Without notes the notes of release/version.json are kept, but only for the same version.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRADLE = join(ROOT, 'android', 'app', 'build.gradle');
const BUILT = join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const OUT = join(ROOT, 'release');

function fail(message) {
  console.error(`Fehler: ${message}`);
  process.exit(1);
}

const gradle = readFileSync(GRADLE, 'utf8');
const versionCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1]);
const versionName = /versionName\s+'([^']+)'/.exec(gradle)?.[1];
const minSdk = Number(/minSdk\s+(\d+)/.exec(gradle)?.[1] ?? 26);
if (!versionCode || !versionName) fail('versionCode/versionName nicht in android/app/build.gradle gefunden.');
if (!/^[0-9A-Za-z.-]{1,30}$/.test(versionName)) fail(`versionName „${versionName}“: nur Ziffern, Buchstaben, Punkt und Minus.`);
if (!existsSync(BUILT)) fail(`${BUILT} fehlt: zuerst in android/ ./gradlew assembleRelease ausführen.`);

// the APK must be signed (with the release key): the installed apps only accept an update with the same key
const sdk = process.env.ANDROID_HOME ?? /sdk\.dir=(.*)/.exec(safeRead(join(ROOT, 'android', 'local.properties')))?.[1]?.trim();
const apksigner = sdk ? join(sdk, 'build-tools', '35.0.0', 'apksigner') : undefined;
if (apksigner && existsSync(apksigner)) {
  const certs = execFileSync(apksigner, ['verify', '--print-certs', BUILT], { encoding: 'utf8' });
  const signer = /certificate SHA-256 digest: ([0-9a-f]+)/.exec(certs)?.[1];
  if (!signer) fail('Die APK ist nicht signiert.');
  console.log(`Signiert mit Zertifikat ${signer.slice(0, 16)}…`);
} else {
  console.warn('Hinweis: apksigner nicht gefunden, Signatur nicht geprüft.');
}

let notes = process.argv.slice(2).map((note) => note.trim()).filter(Boolean);
const infoFile = join(OUT, 'version.json');
if (!notes.length) {
  const old = existsSync(infoFile) ? JSON.parse(readFileSync(infoFile, 'utf8')) : undefined;
  if (old?.versionCode === versionCode && Array.isArray(old.notes)) notes = old.notes;
  else fail('Neue Version ohne Hinweise: node scripts/release.mjs "Was neu ist" …');
}

const bytes = readFileSync(BUILT);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const apk = `aero-bot-${versionName}.apk`;
for (const file of readdirSync(OUT)) {
  if (/^aero-bot-.+\.apk$/.test(file) && file !== apk) rmSync(join(OUT, file));
}
copyFileSync(BUILT, join(OUT, apk));
copyFileSync(BUILT, join(OUT, 'aero-bot.apk'));
writeFileSync(join(OUT, 'aero-bot.apk.sha256'), `${sha256}  ${apk}\n${sha256}  aero-bot.apk\n`);
const info = { versionCode, versionName, apk, size: bytes.length, sha256, minSdk, notes };
writeFileSync(infoFile, `${JSON.stringify(info, null, 2)}\n`);

// the web app for iPhone and iPad (dist/pwa from npm run build:web) goes to docs/, which GitHub Pages serves
const PWA = join(ROOT, 'dist', 'pwa');
const DOCS = join(ROOT, 'docs');
if (existsSync(join(PWA, 'app.js'))) {
  const built = JSON.parse(readFileSync(join(PWA, 'version.json'), 'utf8'));
  if (built.versionCode !== versionCode) fail(`dist/pwa ist Version ${built.versionCode}, nicht ${versionCode}: zuerst npm run build:web.`);
  rmSync(DOCS, { recursive: true, force: true });
  mkdirSync(DOCS, { recursive: true });
  cpSync(PWA, DOCS, { recursive: true });
  // GitHub Pages without Jekyll: the files as they are
  writeFileSync(join(DOCS, '.nojekyll'), '');
  writeFileSync(join(DOCS, 'version.json'), `${JSON.stringify({ ...built, notes }, null, 2)}\n`);
  console.log(`docs/: Web-App ${built.versionName} (Service Worker ${built.sw}) für GitHub Pages`);
} else {
  console.warn('Hinweis: dist/pwa fehlt (npm run build:web), die Web-App in docs/ bleibt, wie sie ist.');
}

const readmeFile = join(ROOT, 'README.md');
const readme = readFileSync(readmeFile, 'utf8');
const linked = readme.replace(/aero-bot-[0-9A-Za-z.-]+?\.apk/g, apk);
if (linked === readme && !readme.includes(apk)) console.warn('Hinweis: kein Download-Link aero-bot-….apk in README.md gefunden.');
writeFileSync(readmeFile, linked);
console.log(`release/${apk} ${versionName} (${versionCode}), ${bytes.length} Bytes, sha256 ${sha256}`);
console.log('Nach dem Push nach main sehen die installierten Apps das Update.');

function safeRead(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
