import { adb, app, pages, talk, sleep } from './cdp.mjs';
const P = 'de.aerobot.rebalancer.test'; const a = await app(P);
const count = async () => JSON.parse(await a.js(`JSON.stringify((()=>{const v=JSON.parse(AeroNative.storageGet('protokoll')||'[]');const l=Array.isArray(v)?v:Object.values(v).find(Array.isArray)||[];return l.filter(e=>/Seed-Phrase auf/.test(e.text)).map(e=>new Date(e.at).toISOString().slice(11,19))})())`));
const win = () => Number(adb('shell', 'dumpsys window windows | grep -cE "Window #.*aerobot"').trim());
const dump = () => { adb('shell', 'rm -f /data/local/tmp/u2.xml; uiautomator dump /data/local/tmp/u2.xml >/dev/null 2>&1; true'); try { return adb('shell', 'cat /data/local/tmp/u2.xml 2>/dev/null; true'); } catch { return ''; } };
const node = (x, re) => { const n = [...x.matchAll(/<node [^>]*>/g)].map((m) => m[0]).find((m) => re.test(m)); const b = n && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n).slice(1).map(Number); return b && [String((b[0] + b[2]) >> 1), String((b[1] + b[3]) >> 1)]; };
const find = async (re, tries = 12) => { for (let i = 0; i < tries; i++) { const p = node(dump(), re); if (p) return p; await sleep(1500); } };
const s = await talk((await pages(P)).find((p) => p.url.includes('seite.conan')));
const seen = JSON.parse(await s.js('JSON.stringify(seen)')); console.log('bisher gesehen', seen.length, 'Anläufe', seen.filter((x) => x.trim() === 't').length, 'Fenster', win());
if (win() > 1) { const p = await find(/text="Hier bleiben"/i); adb('shell', 'input', 'tap', ...p); for (let i = 0; i < 10 && win() > 1; i++) await sleep(1000); }
console.log('Warnung zu, Fenster', win());
await s.js("seen.length=0;t.value='';t.blur();0"); const f = await find(/resource-id="t"/); console.log('Feld bei', f); adb('shell', 'input', 'tap', ...f);
for (let i = 0; i < 20 && !(await s.js('document.activeElement===t')); i++) await sleep(1000); console.log('Cursor im Feld', await s.js('document.activeElement===t'));
const before = (await count()).length; adb('shell', "input text 'test%stest%stest%stest%stest%sjunk%s'");
for (let i = 0; i < 12; i++) { await sleep(2500); if ((await count()).length > before) break; }
console.log('Seite sah', await s.js('JSON.stringify(seen.slice(-3))'), 'Anzahl', await s.js('seen.length'), 'Feld', await s.js('JSON.stringify(t.value)'));
console.log('Warnungen', await count(), 'Fenster', win()); const x = dump(); console.log([...x.matchAll(/text="([^"]{3,})"/g)].map((m) => m[1]).slice(0, 5).join(' · ').slice(0, 480)); process.exit(0);
