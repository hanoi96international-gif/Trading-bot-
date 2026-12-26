import type { Suche } from '../haken.ts';
const tabOf = (name: string) => `nav.tabbar [role=tab][aria-label="${name}"]`;
/** Every page of the app and the taps that lead there. */
const WAYS = [
  ['Positionen', tabOf('Positionen')],
  ['Bots', tabOf('Bots')],
  ['Ein Bot', '.bots-row .bots-open'],
  ['Bots (Liste)', '.back-button'],
  ['Pools', tabOf('Finden')],
  ['DEXe', '.finder-modes button:last-child'],
  ['Vaults', '.finder-modes button:nth-child(2)'],
  ['Swap', tabOf('Swap')],
  ['Verlauf', tabOf('Übersicht'), '.open-verlauf'],
  ['Optionen', '.back-button', '.open-einstellungen'],
  ['Übersicht', '.back-button'],
];
// every stored entry broken in every way: the app must start, say something sensible and never lose the keys
export default async (ctx: Suche) => {
  const { page, say, kept, origin, pageErrors } = ctx;
  const base = JSON.parse(kept) as Record<string, string>;
  const store = JSON.parse(base.__fake!) as Record<string, string>;
  const [part, parts] = (process.env.TEIL ?? '1/1').split('/').map(Number) as [number, number];
  const ways: [string, (v: string) => string][] = [
    ['leer', () => ''],
    ['kaputt', (v) => v.slice(0, Math.floor(v.length / 2))],
    ['null', () => 'null'],
    ['Liste', () => '[]'],
    ['Objekt', () => '{}'],
    ['Zahl', () => '123'],
    ['Text', () => '"x"'],
    ['Liste mit null', () => '[null,1,"x",{}]'],
    [
      'Felder null',
      (v) => {
        try {
          const hollow = (x: any): any => (Array.isArray(x) ? x.map(hollow) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k]) => [k, null])) : null);
          return JSON.stringify(hollow(JSON.parse(v)));
        } catch {
          return 'null';
        }
      },
    ],
  ];
  const jobs = Object.keys(store)
    .filter((k) => k !== '__tresor')
    .flatMap((k) => ways.map(([n, f]) => [k, n, f(store[k]!)] as const))
    .filter((_, i) => i % parts === part - 1);
  say(`${jobs.length} Fälle`);
  let done = 0;
  const seen = new Set<string>();
  for (const [key, name, value] of jobs) {
    pageErrors.length = 0;
    await page
      .evaluate(
        ([text, k, v]: string[]) => {
          const all = JSON.parse(text!);
          const fake = JSON.parse(all.__fake);
          fake[k!] = v;
          all.__fake = JSON.stringify(fake);
          localStorage.clear();
          for (const [a, b] of Object.entries(all)) localStorage.setItem(a, b as string);
        },
        [kept, key, value],
      )
      .catch(() => undefined);
    await page.goto(`${origin}/index.html`).catch(() => undefined);
    const ok = await page
      .locator('nav.tabbar')
      .waitFor({ timeout: 8000 })
      .then(
        () => true,
        () => false,
      );
    const told: string[] = [];
    if (!ok)
      told.push(
        `startet nicht: ${(
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        )
          .slice(0, 160)
          .replace(/\n/g, ' | ')}`,
      );
    else
      for (const [tab, ...clicks] of WAYS) {
        // (with the settings gone there is no bot left to open)
        if (key === 'einstellungen' && /^(Ein Bot|Bots \(Liste\))$/.test(tab) && !(await page.locator('.bots-row, .back-button').count())) continue;
        for (const click of clicks)
          await page
            .locator(click)
            .first()
            .click({ timeout: 3000 })
            .catch(() => told.push(`${tab} geht nicht auf`));
        await page.waitForTimeout(120);
        // (what a card keeps behind "Mehr" is built only now)
        await page.evaluate(() => document.querySelectorAll<HTMLElement>('.position .more-button[aria-expanded="false"]').forEach((button) => button.click()));
        const text = await page
          .locator('main')
          .innerText()
          .catch(() => '');
        for (const m of text.matchAll(/.{0,60}(NaN|undefined|\[object |Lässt sich gerade nicht anzeigen|lässt sich nicht anzeigen|Invalid Date|TypeError).{0,60}/g))
          told.push(`${tab}: ${m[0]}`);
      }
    for (const e of pageErrors.splice(0)) if (!/Failed to load resource|net::ERR|WebSocket/.test(e)) told.push(`Seitenfehler: ${e.slice(0, 200)}`);
    const after = JSON.parse((await page.evaluate(() => localStorage.getItem('__fake')).catch(() => '{}')) ?? '{}');
    if (after.__tresor !== store.__tresor) told.push('TRESOR VERÄNDERT');
    for (const t of new Set(told)) {
      const k = `${key}|${t.replace(/\d+/g, '#').slice(0, 90)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      say(`${key} = ${name}: ${t}`);
    }
    if (++done % 40 === 0) say(`… ${done} von ${jobs.length}`);
  }
  await ctx.reset();
  say(`${done} Fälle, ${seen.size} Funde`);
};
