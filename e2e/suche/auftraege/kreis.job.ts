import type { Suche } from '../haken.ts';
// does a page ask in a circle: something it shows is too old, the answer changes nothing, it is drawn and asks again.
// Every page is left alone for a while after the clock went on, with the net there and with every answer failing; the
// drawings are counted. (Up to 2.1.1 the free money of a portfolio trader did this without a pause: the app hung.)
const LOOK_MS = 4_000;
/** The first drawings after the clock went on are fine: every source is asked once. */
const SETTLE_MS = 3_500;
const MOST = 5;
const LATER_MS = 15_000;
/** A page nobody touches has nothing to work on: more of the time than this is a circle too, also without a drawing. */
const MOST_LOAD = 0.5;
/** TEIL=2/3: only the second of three parts of the pages; MODI=ohne Netz,Bot an: only these rounds. */
const [PART, PARTS] = (process.env.TEIL ?? '1/1').split('/').map(Number) as [number, number];
const ROUNDS = process.env.MODI?.split(',');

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
  // (30.12.2026: without the net the page of the funds asked the factories of all chains again with every drawing: few
  // drawings, but the processor never came to rest. Only a click that hung gave it away.)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const clock = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }: { name: string; value: number }) => [name, value])) as Record<string, number>;
  const watched = async (ms: number) => {
    const before = await clock();
    const count = await drawings(ms);
    const after = await clock();
    return { count, load: (after.TaskDuration! - before.TaskDuration!) / (after.Timestamp! - before.Timestamp!) };
  };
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
  const mine = pages.filter((_, i) => i % PARTS === PART - 1);
  say(`${mine.length} von ${pages.length} Seiten`);
  let found = 0;
  const look = async (how: string) => {
    if (ROUNDS && !ROUNDS.includes(how)) return;
    for (const [name, open] of mine) {
      const where = `${name} (${how})`;
      await alive(where, open());
      for (const minutes of [2, 25, 180]) {
        pageErrors.length = 0;
        await alive(where, shift(minutes * 60_000));
        await alive(where, page.evaluate(() => (window as any).aeroApp.onResume()));
        await page.waitForTimeout(SETTLE_MS);
        let { count, load } = await alive(`${where}, ${minutes} min später`, watched(LOOK_MS));
        if (count > MOST || load > MOST_LOAD) {
          // (after hours everything is read anew, one source after the other: only a circle still goes on then)
          await page.waitForTimeout(LATER_MS);
          ({ count, load } = await alive(`${where}, ${minutes} min später`, watched(LOOK_MS)));
        }
        const circle = pageErrors.some((text) => /immer wieder neu/.test(text));
        if (count > MOST || load > MOST_LOAD || circle) {
          found++;
          say(`${where}, ${minutes} min später: ${count}-mal gezeichnet in ${LOOK_MS / 1000} s, ${Math.round(load * 100)} % Rechenzeit${circle ? ', im Kreis' : ''}`);
        }
      }
    }
    say(`${how}: durch`);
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
