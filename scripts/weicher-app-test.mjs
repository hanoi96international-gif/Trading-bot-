// The app test in a soft version: what an assertion or a wait finds is only reported, and the test goes on, also with the
// next section where one breaks off. One run then shows many places at once (after a larger change of the app), where the strict test stops at the first one.
// Writes e2e/app-test-weich.ts (gitignored) and runs it; 0 reports count like a passed test, the strict one stays the
// one that decides. Usage: node scripts/weicher-app-test.mjs [port] (screenshots: dist/screenshots-weich)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const port = process.argv[2] ?? '8747';
let code = readFileSync(join(ROOT, 'e2e', 'app-test.ts'), 'utf8');
const swap = (from, to) => {
  if (code.split(from).length !== 2) throw new Error(`Stelle im App-Test nicht (genau einmal) gefunden: ${from}`);
  code = code.replace(from, () => to);
};
swap(
  "import assert from 'node:assert/strict';\n",
  `import strictAssert from 'node:assert/strict';
let weicheMeldungen = 0;
const melden = (was: string, error: unknown) => {
  const stelle = String(new Error().stack).split('\\n').find((line) => /app-test-weich\\.ts:\\d+/.test(line) && !/melden|weich\\b/.test(line))?.trim() ?? '';
  console.log(\`WEICH \${++weicheMeldungen}: \${was} \${String((error as Error)?.message ?? error).split('\\n').slice(0, 14).join(' | ').slice(0, 700)} \${stelle}\`);
};
const weich = <T extends (...args: any[]) => any>(check: T): T =>
  ((...args: any[]) => {
    try {
      const result = check(...args);
      return result instanceof Promise ? result.catch((error) => melden('assert', error)) : result;
    } catch (error) {
      melden('assert', error);
    }
  }) as T;
const abschnitt = async (run: () => Promise<void>) => {
  try {
    await run();
  } catch (error) {
    melden('Abschnitt abgebrochen:', error);
  }
};
const assert = new Proxy(weich(strictAssert as never) as never, {
  get: (_target, name) => weich((strictAssert as never)[name]),
}) as unknown as {
  (value: unknown, message?: string): void;
  [name: string]: (...args: any[]) => any;
};
`,
);
swap(
  `      const state = await stateOfApp();
      stateShown = true;
      throw new Error(\`Zeitüberschreitung: \${what}\\n\${state}\`);`,
  `      melden('until', \`Zeitüberschreitung: \${what} | \${(await text()).replace(/\\s+/g, ' ').slice(0, 500)}\`);
      return;`,
);
// a section (a block at the left margin) that breaks off for another reason (a button that is not there) is reported too,
// and the next one begins: what it reports can come from the one before it
let inSection = false;
code = code
  .split('\n')
  .map((line) => {
    if (line === '{') {
      inSection = true;
      return 'await abschnitt(async () => {';
    }
    if (line !== '}' || !inSection) return line;
    inSection = false;
    return '});';
  })
  .join('\n');
code += '\nconsole.log(`Weiche Meldungen: ${weicheMeldungen}`);\n';
code = code.replaceAll('process.exit(0)', '(console.log(`Weiche Meldungen: ${weicheMeldungen}`), process.exit(0))');
const file = join(ROOT, 'e2e', 'app-test-weich.ts');
writeFileSync(file, code);
const run = spawn('npx', ['tsx', file], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, E2E_PORT: port, SCREENSHOTS: join(ROOT, 'dist', 'screenshots-weich') } });
run.on('exit', (code) => process.exit(code ?? 1));
