import type { Suche } from '../haken.ts';
// does a page ask in a circle: something it shows is too old, the answer changes nothing, it is drawn and asks again.
// Every page is left alone for a while after the clock went on, with the net there and with every answer failing; the
// drawings are counted. (Up to 2.1.1 the free money of a portfolio trader did this without a pause: the app hung.)
const LOOK_MS = 4_000;
/** The first drawings after the clock went on are fine: every source is asked once. */
const SETTLE_MS = 3_500;
const MOST = 5;
const LATER_MS = 15_000;

export default async ({ page, say, reset, gotoTab, pageErrors, chaos }: Suche) => {
  chaos.rate = 0;
  await reset();
  await page.waitForTimeout(8_000);
  const alive = async <T>(where: string, what: Promise<T>): Promise<T> => {
    const answer = await Promise.race([what.then((value) => ({ value })), new Promise<undefined>((done) => setTimeout(done, 40_000))]);
    if (!answer) throw new Error(`HÄNGT: ${where}`);
    return answer.value;
  };
  const shift = (ms: number) =>
    page.evaluate((by) => {
      const w = window as any;
      if (!w.__shifted) {
        const real = Date.now.bind(Date);
        w.__shifted = { by: 0 };
        Date.now = () => real() + w.__shifted.by;
      }
      w.__shifted.by += by;
    }, ms);
  const drawings = (ms: number) =>
    page.evaluate(async (wait) => {
      const main = document.querySelector('main')!;
      let count = 0;
      // (a drawing empties the page and fills it: both come in one record of the observer)
      const watch = new MutationObserver((records) => {
        if (records.some((record) => record.target === main && record.removedNodes.length)) count++;
      });
      watch.observe(main, { childList: true });
      await new Promise((done) => setTimeout(done, wait));
      watch.disconnect();
      return count;
    }, ms);
  const press = async (selector: string, name: string) => {
    const button = page.locator(selector).getByRole('button', { name, exact: true });
    if (!(await button.count())) throw new Error(`kein Knopf „${name}“ in ${selector}`);
    await button.first().click();
  };
  const pages: [string, () => Promise<void>][] = [
    ...['Übersicht', 'Positionen', 'Verlauf', 'Einstellungen', 'Bots'].map((name): [string, () => Promise<void>] => [name, () => gotoTab(name)]),
    ...['Pools', 'Vaults', 'ETFs, Aktien', 'DEXe'].map((name): [string, () => Promise<void>] => [`Finden, ${name}`, async () => (await gotoTab('Finden'), await press('.finder-modes', name))]),
    ...['Tauschen', 'Solana', 'HyperCore', 'Bridge'].map((name): [string, () => Promise<void>] => [`Swap, ${name}`, async () => (await gotoTab('Swap'), await press('.swap-modes', name))]),
  ];
  await gotoTab('Bots');
  const finished = page.locator('.bots-finished:not([open]) > summary');
  if (await finished.count()) await finished.click();
  const bots = await page.locator('li.bots-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-id')!));
  for (const id of bots) {
    pages.push([
      `Bot ${id}`,
      async () => {
        await gotoTab('Bots');
        const closed = page.locator('.bots-finished:not([open]) > summary');
        if (!(await page.locator(`li.bots-row[data-id="${id}"]`).isVisible()) && (await closed.count())) await closed.click();
        await page.locator(`li.bots-row[data-id="${id}"] .bots-open`).click();
      },
    ]);
  }
  say(`${pages.length} Seiten`);
  let found = 0;
  const look = async (how: string) => {
    for (const [name, open] of pages) {
      const where = `${name} (${how})`;
      await alive(where, open());
      for (const minutes of [2, 25, 180]) {
        pageErrors.length = 0;
        await alive(where, shift(minutes * 60_000));
        await alive(where, page.evaluate(() => (window as any).aeroApp.onResume()));
        await page.waitForTimeout(SETTLE_MS);
        let count = await alive(`${where}, ${minutes} min später`, drawings(LOOK_MS));
        if (count > MOST) {
          // (after hours everything is read anew, one source after the other: only a circle still goes on then)
          await page.waitForTimeout(LATER_MS);
          count = await alive(`${where}, ${minutes} min später`, drawings(LOOK_MS));
        }
        const circle = pageErrors.some((text) => /immer wieder neu/.test(text));
        if (count > MOST || circle) {
          found++;
          say(`${where}, ${minutes} min später: ${count}-mal gezeichnet in ${LOOK_MS / 1000} s${circle ? ', im Kreis' : ''}`);
        }
      }
    }
  };
  const bot = async (on: boolean) => {
    await gotoTab('Übersicht');
    await page.locator('.home-account').click();
    const toggle = page.locator('.dialog label.switch', { hasText: 'Bot im Hintergrund' });
    if ((await toggle.locator('input').isChecked()) !== on) await toggle.click();
    await page.waitForTimeout(1_500);
    await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
  };
  // (with the bot off nothing but the page itself reads anew)
  await bot(false);
  await look('Bot aus');
  const { kinds } = chaos;
  chaos.rate = 1;
  chaos.kinds = ['fail'];
  await look('ohne Netz');
  chaos.kinds = ['429'];
  await look('alle weisen ab');
  chaos.rate = 0;
  chaos.kinds = kinds;
  await bot(true);
  await look('Bot an');
  say(`${found} Funde`);
};
