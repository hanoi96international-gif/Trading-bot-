// what the page computes in the first seconds: a normal start against one where every contract is missing
import type { Suche } from '../haken.ts';
import { writeFileSync } from 'node:fs';
export default async (ctx: Suche) => {
  const { page, say, kept, origin } = ctx;
  const cdp = await page.context().newCDPSession(page);
  for (const [name, value] of [
    ['normal', undefined],
    ['ohne Vertraege', 'null'],
  ] as const) {
    await page
      .evaluate(
        ([text, v]: any[]) => {
          const all = JSON.parse(text!);
          if (v) {
            const fake = JSON.parse(all.__fake);
            fake.vertraege = v;
            all.__fake = JSON.stringify(fake);
          }
          localStorage.clear();
          for (const [a, b] of Object.entries(all)) localStorage.setItem(a, b as string);
        },
        [kept, value],
      )
      .catch(() => undefined);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
    await page.goto('about:blank');
    await cdp.send('Profiler.start');
    await page.goto(`${origin}/index.html`, { waitUntil: 'commit' });
    const tasks = await page.evaluate(
      () =>
        new Promise<number[][]>((resolve) => {
          const out: number[][] = [];
          new PerformanceObserver((l) => {
            for (const e of l.getEntries()) out.push([Math.round(e.startTime), Math.round(e.duration)]);
          }).observe({ type: 'longtask', buffered: true } as any);
          setTimeout(() => resolve(out), 12000);
        }),
    );
    const { profile } = (await cdp.send('Profiler.stop')) as any;
    writeFileSync(`${process.env.SCREENSHOTS}/profil-${name.replace(/ /g, '-')}.json`, JSON.stringify(profile));
    const self = new Map<string, number>();
    const total = new Map<number, number>();
    const dt = profile.timeDeltas;
    profile.samples.forEach((id: number, i: number) => total.set(id, (total.get(id) ?? 0) + dt[i]));
    for (const n of profile.nodes) {
      const k = `${n.callFrame.functionName || '(anonym)'}@${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`;
      self.set(k, (self.get(k) ?? 0) + (total.get(n.id) ?? 0));
    }
    say(`${name}: lange Aufgaben ${tasks.length}, zusammen ${tasks.reduce((s, t) => s + t[1]!, 0)} ms: ${tasks.map((t) => t.join('+')).join(' ')}`.slice(0, 900));
    for (const [k, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 14)) say(`   ${Math.round(us / 1000)} ms ${k}`);
  }
  await ctx.reset();
};
