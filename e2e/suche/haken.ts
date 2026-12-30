// The search for faults beyond the written tests: the app of the app test stays open with everything in it (positions,
// bots, history), its answers can be spoiled, and jobs are done as they appear in a folder. See README.md here.
import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';

/** Answers spoiled on purpose: share of the requests, by a seeded chance. */
export const chaos: { rate: number; next: () => number; kinds: string[]; seen: Record<string, number> } = {
  rate: 0,
  next: Math.random,
  kinds: ['fail', 'slow', 'html', 'empty', 'cut', 'nulls', '429', '500'],
  seen: {},
};
const spoil = async <T extends { status: number; body: string }>(answer: () => Promise<T>): Promise<T> => {
  if (chaos.next() >= chaos.rate) return answer();
  const kind = chaos.kinds[Math.floor(chaos.next() * chaos.kinds.length)]!;
  chaos.seen[kind] = (chaos.seen[kind] ?? 0) + 1;
  if (kind === 'fail') throw new Error('Test: Verbindung abgebrochen');
  if (kind === 'slow') {
    await new Promise((done) => setTimeout(done, 4000));
    return answer();
  }
  if (kind === 'html') return { status: 200, body: '<html><body>Just a moment...</body></html>' } as T;
  if (kind === 'empty') return { status: 200, body: '' } as T;
  if (kind === '429') return { status: 429, body: '{"error":"rate limited"}' } as T;
  if (kind === '500') return { status: 500, body: 'Internal Server Error' } as T;
  const real = await answer();
  if (kind === 'cut') return { ...real, body: real.body.slice(0, Math.floor(real.body.length / 2)) };
  const hollow = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(hollow)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, chaos.next() < 0.3 && !['id', 'jsonrpc'].includes(k) ? null : hollow(v)]))
        : value;
  try {
    return { ...real, body: JSON.stringify(hollow(JSON.parse(real.body))) };
  } catch {
    return real;
  }
};

/** From now on the page's requests to nodes and services go through `spoil` (call it before they are exposed). */
export function spoilAnswers(context: BrowserContext): void {
  const expose = context.exposeFunction.bind(context) as (name: string, fn: (...args: any[]) => any) => Promise<void>;
  (context as any).exposeFunction = (name: string, fn: (...args: any[]) => any) =>
    expose(name, name === '__nodePost' || name === '__apiRequest' ? (...args: any[]) => spoil(async () => fn(...args)) : fn);
}

export interface Suche {
  page: Page;
  origin: string;
  provider: { send(method: string, params: unknown[]): Promise<any> };
  gotoTab(name: string): Promise<void>;
  pageFaults(): Promise<string[]>;
  pageErrors: string[];
  openEnds(): Promise<string[]>;
  /** The spoiling of answers. (Never by import: a job outside the repo gets a copy of this file of its own, and spoiled nothing.) */
  chaos: typeof chaos;
  /** What the page had saved when the search began. */
  kept: string;
  /** The app and the chain as they were when the search began. */
  reset(): Promise<void>;
  /** A line for the result (the .txt beside the job). */
  say(text: string): void;
}

/** Waits for jobs (*.job.ts with a default function) in `folder` and does one after the other, until a file named `ende` appears there: the test goes on then. */
export async function serveJobs(folder: string, app: Omit<Suche, 'chaos' | 'kept' | 'reset' | 'say'>): Promise<void> {
  const { page, provider, origin } = app;
  const kept = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))));
  let snapshot = await provider.send('evm_snapshot', []);
  const reset = async () => {
    await provider.send('evm_revert', [snapshot]);
    snapshot = await provider.send('evm_snapshot', []);
    await page
      .evaluate((text) => {
        localStorage.clear();
        for (const [key, value] of Object.entries(JSON.parse(text) as Record<string, string>)) localStorage.setItem(key, value);
      }, kept)
      .catch(() => undefined);
    await page.goto(`${origin}/index.html`);
    await page.locator('nav.tabbar').waitFor({ timeout: 60_000 });
  };
  console.log(`BEREIT: Aufträge (*.job.ts) nach ${folder} legen, eine Datei „ende“ lässt den Test weiterlaufen`);
  for (;;) {
    const job = readdirSync(folder)
      .filter((name) => name.endsWith('.job.ts'))
      .sort()[0];
    if (!job && existsSync(join(folder, 'ende'))) {
      chaos.rate = 0;
      return reset();
    }
    if (!job) {
      await new Promise((done) => setTimeout(done, 500));
      continue;
    }
    const path = join(folder, job.replace('.job.ts', '.lauf.ts'));
    renameSync(join(folder, job), path);
    const lines: string[] = [];
    const say = (text: string) => {
      lines.push(text);
      writeFileSync(path.replace('.lauf.ts', '.txt'), `${lines.join('\n')}\n`);
    };
    try {
      await ((await import(path)) as { default(suche: Suche): Promise<void> }).default({ ...app, chaos, kept, reset, say });
      say('FERTIG');
    } catch (error) {
      say(`ABBRUCH ${(error as Error).stack}`);
    }
  }
}
