import { cpSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Suche } from '../haken.ts';
// The update over an installed version: the old page (ALT=<folder with its dist/web>) works on the data of the test for a
// while, then the new one starts on what the old one left. Keys, settings and bots have to stay, nothing may get lost, every
// page opens. (The Java part is not in this: that takes the virtual phone, notes/virtuelles-handy.)
const WEB = join(process.cwd(), 'dist', 'web');
const OLD = process.env.ALT ?? '';
const tabOf = (name: string) => `nav.tabbar [role=tab][aria-label="${name}"]`;
export default async ({ page, say, reset, origin, pageErrors, pageFaults, gotoTab }: Suche) => {
  if (!existsSync(join(OLD, 'app.js'))) throw new Error('ALT=<dist/web der alten Fassung> fehlt');
  const kept = mkdtempSync(join(tmpdir(), 'neu-'));
  cpSync(WEB, kept, { recursive: true });
  const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('__fake') ?? '{}') as Record<string, string>);
  const start = async () => {
    await page.goto(`${origin}/index.html`);
    await page.locator('nav.tabbar').waitFor({ timeout: 60_000 });
  };
  try {
    cpSync(OLD, WEB, { recursive: true });
    await reset();
    for (const tab of ['Positionen', 'Bots', 'Übersicht']) {
      await gotoTab(tab);
      await page.waitForTimeout(8_000);
    }
    pageErrors.length = 0;
    // (nothing may write between the look and the start of the new version)
    await page.goto('about:blank').catch(() => undefined);
    cpSync(kept, WEB, { recursive: true });
    await start();
    const [before] = [await store()];
    say(`Einträge beim Start der neuen Fassung: ${Object.keys(before).length}`);
    for (const tab of ['Positionen', 'Bots', 'Pools', 'DEXe', 'Swap', 'Verlauf', 'Einstellungen', 'Übersicht']) {
      await gotoTab(tab);
      await page.waitForTimeout(4_000);
      const text = await page.locator('main').innerText();
      const faults = await pageFaults();
      say(`${tab}: ${text.length} Zeichen${/undefined|NaN|\[object/.test(text) ? ', FUND: unlesbarer Wert' : ''}${faults.length ? `, FUND: ${faults.join(' | ')}` : ''}`);
    }
    await start();
    const after = await store();
    const gone = Object.keys(before).filter((key) => !(key in after));
    say(`Weg: ${gone.join(', ') || 'nichts'}`);
    say(`Tresor: ${before.__tresor && before.__tresor === after.__tresor ? 'gleich' : 'FUND: anders'}`);
    const list = (text: string | undefined): unknown[] => {
      try {
        const value = JSON.parse(text ?? 'null') as unknown;
        return Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value as object) : [];
      } catch {
        return [];
      }
    };
    for (const key of Object.keys(before).sort())
      if (before[key] !== after[key]) say(`geändert: ${key} (${before[key]!.length} → ${after[key]?.length ?? 0} Zeichen, ${list(before[key]).length} → ${list(after[key]).length} Einträge)`);
    say(`Seitenfehler: ${pageErrors.filter((error) => !/Failed to load resource|net::ERR|WebSocket/.test(error)).join(' | ') || 'keine'}`);
    say(`Bots in der Liste: ${(await page.locator(tabOf('Bots')).click(), await page.waitForTimeout(3_000), await page.locator('.bots-row').count())}`);
  } finally {
    cpSync(kept, WEB, { recursive: true });
  }
};
