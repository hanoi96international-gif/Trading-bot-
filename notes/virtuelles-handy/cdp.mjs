// Looks into the pages of an app on the virtual phone (their page core offers the developer view on a test system).
import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process';
const S = '/tmp/claude-0/s/468608137354/scratchpad'; const ADB = S + '/emu/sdk/platform-tools/adb';
/** (more patience while other tests share the machine) */
const WEILE = Number(process.env.WEILE ?? 1);
export const adb = (...a) => execFileSync(ADB, ['-s', 'emulator-5582', ...a], { encoding: 'utf8', timeout: 60000 * WEILE });
export async function pages(pkg, port = 9333) {
  const pid = adb('shell', 'pidof', pkg).trim().split(' ')[0]; if (!pid) throw new Error('App läuft nicht');
  adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  return list.filter((p) => p.type === 'page');
}
export function talk(page) {
  return new Promise((ok, no) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl); let id = 0; const open = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    ws.onerror = no; ws.onopen = () => ok({ send, close: () => ws.close(), js: async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'Fehler'); return r.result?.result?.value; } });
  });
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, test, seconds = 40) { const end = Date.now() + seconds * WEILE * 1000; let last; while (Date.now() < end) { try { const v = await test(); if (v) return v; } catch (e) { last = e; } await sleep(700); } throw new Error('Zeit um: ' + what + (last ? ' (' + last.message.split('\n')[0] + ')' : '')); }
export const app = async (pkg) => talk(await until('App-Seite', async () => (await pages(pkg)).find((p) => /appassets|index\.html|androidplatform/.test(p.url)), 50));
