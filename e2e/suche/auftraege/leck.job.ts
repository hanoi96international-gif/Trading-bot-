import type { Suche } from '../haken.ts';
// does anything pile up: many switches of the tabs, dialogs, passes of the bot
export default async (ctx: Suche) => {
  const { page, say, reset } = ctx;
  await reset();
  await page.waitForTimeout(8000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  const look = async (what: string) => {
    await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(400);
    await cdp.send('HeapProfiler.collectGarbage');
    const h = await cdp.send('Runtime.getHeapUsage');
    const c = await cdp.send('Memory.getDOMCounters');
    const store = await page.evaluate(() => (localStorage.getItem('__fake') ?? '').length);
    say(`${what}: Speicher ${(h.usedSize / 1e6).toFixed(1)} MB, Elemente ${c.nodes}, Lauscher ${c.jsEventListeners}, gespeichert ${(store / 1e3).toFixed(0)} KB`);
  };
  const tabs = async (rounds: number) =>
    page.evaluate(async (n: number) => {
      const names = ['Positionen', 'DEXe', 'Pools', 'Swap', 'Bots', 'Verlauf', 'Einstellungen', 'Übersicht'];
      for (let i = 0; i < n; i++)
        for (const name of names) {
          ([...document.querySelectorAll('nav.tabbar [role=tab]')].find((x) => x.getAttribute('aria-label') === name) as HTMLElement).click();
          await new Promise((r) => setTimeout(r, 60));
        }
    }, rounds);
  await tabs(2);
  await look('Anfang');
  for (let i = 1; i <= 3; i++) {
    await tabs(20);
    await look(`nach ${i * 160} Reiterwechseln`);
  }
  const passes = async (n: number) => {
    for (let i = 0; i < n; i++) {
      const before = await page.evaluate(() => (window as any).__cycles.end);
      await page.evaluate(() => (window as any).aeroApp.onAlarm());
      for (let w = 0; w < 100 && (await page.evaluate(() => (window as any).__cycles.end)) === before; w++) await page.waitForTimeout(150);
    }
  };
  for (let i = 1; i <= 3; i++) {
    await passes(12);
    await look(`nach ${i * 12} Durchläufen des Bots`);
  }
  const dialogs = async (n: number) =>
    page.evaluate(async (m: number) => {
      for (let i = 0; i < m; i++) {
        ([...document.querySelectorAll('.quick')].find((x) => /Senden/.test(x.textContent ?? '')) as HTMLElement)?.click();
        await new Promise((r) => setTimeout(r, 60));
        ([...document.querySelectorAll('.dialog button')].find((x) => /Abbrechen/.test(x.textContent ?? '')) as HTMLElement)?.click();
        await new Promise((r) => setTimeout(r, 30));
      }
    }, n);
  await dialogs(100);
  await look('nach 100 Fenstern');
};
