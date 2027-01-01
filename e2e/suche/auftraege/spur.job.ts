import { existsSync } from 'node:fs';
import { rng, walk } from '../affe.ts';
import type { Suche } from '../haken.ts';
// Where the code stumbles over answers with holes: every mistake the engine throws with its place, and which of them reach
// the user ("die Antwort war unvollständig"). SPUR=<app.js> is a page built for it: `READABLE=1 npm run build:web` with
// `if (text.search(ENGINE) >= 0) console.error('ENGINE ' + text);` before the replacement of ENGINE in src/readable.ts.
const PAGE = process.env.SPUR ?? '';
export default async (ctx: Suche) => {
  const { chaos, page } = ctx;
  if (!existsSync(PAGE)) throw new Error('SPUR=<app.js> fehlt');
  const places = new Map<string, Set<string>>();
  const told = new Set<string>();
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Debugger.paused', (event: any) => {
    void cdp.send('Debugger.resume').catch(() => undefined);
    if (!/^(?:Type|Range|Syntax|Reference)Error$/.test(event.data?.className ?? '')) return;
    const message = String(event.data.description ?? '').split('\n')[0]!.replace(/^\w+Error: /, '');
    const at = event.callFrames.slice(0, 6).map((frame: any) => `${frame.functionName || '?'}:${frame.location.lineNumber + 1}`).join(' < ');
    const known = places.get(message) ?? new Set<string>();
    known.add(at); places.set(message, known);
  });
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.setPauseOnExceptions', { state: 'all' });
  await cdp.send('Debugger.setAsyncCallStackDepth', { maxDepth: 0 });
  await page.route('**/app.js*', (route) => route.fulfill({ path: PAGE, contentType: 'text/javascript' }));
  const onConsole = (message: { text(): string }) => {
    const text = message.text();
    if (!text.startsWith('ENGINE ') || told.has(text)) return;
    told.add(text);
    ctx.say(text.slice(0, 300));
    for (const [what, where] of places) if (text.includes(what)) for (const at of where) ctx.say(`      ${at}`);
  };
  page.on('console', onConsole);
  const { kinds } = chaos;
  for (const [s, kind] of [[42, kinds], [60, ['nulls']], [61, ['nulls', 'cut']], [62, ['nulls']], [63, ['nulls', 'empty']]] as [number, string[]][]) {
    chaos.rate = 0;
    await ctx.reset();
    chaos.kinds = kind;
    chaos.next = rng(s);
    chaos.rate = 0.33;
    await walk(ctx, s, 45_000, 'spur');
  }
  chaos.rate = 0;
  chaos.kinds = kinds;
  page.off('console', onConsole);
  ctx.say(`${told.size} Texte beim Nutzer; alle ${places.size} Fehler der Maschine:`);
  for (const [what, where] of places) ctx.say(`- ${what.slice(0, 160)}: ${[...where].slice(0, 3).join(' | ').slice(0, 500)}`);
  await cdp.detach();
  await page.unroute('**/app.js*');
  await ctx.reset();
};
