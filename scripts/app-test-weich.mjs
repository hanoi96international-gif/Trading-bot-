// The app test (e2e/app-test.ts) that only reports what is wrong and goes on, instead of stopping at the first thing: one
// run shows many places after a larger change. It proves nothing: the strict one must pass afterwards. What Playwright
// itself waits for in vain still ends it. Usage: E2E_PORT=8711 node scripts/app-test-weich.mjs (as npm run test:app).
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const copy = join(root, 'e2e', 'app-test-weich.ts');
const SOFT = `import strict from 'node:assert/strict';
let complaints = 0;
const complain = (error: unknown): void => {
  const place = String((error as Error).stack ?? '').split('\\n').find((line) => line.includes('app-test-weich.ts:')) ?? '';
  console.log(\`✘ \${++complaints}. \${String((error as Error).message ?? error).slice(0, 700)}\\n    \${place.trim()}\`);
};
process.on('exit', () => console.log(\`\\n\${complaints} Meldungen\`));
const soft = (check: (...args: any[]) => unknown) => (...args: any[]) => {
  try {
    const done = check(...args);
    return done instanceof Promise ? done.catch(complain) : done;
  } catch (error) {
    complain(error);
  }
};
const assert: any = new Proxy(soft(strict as any), { get: (_, name) => (typeof (strict as any)[name] === 'function' ? soft((strict as any)[name].bind(strict)) : (strict as any)[name]) });
`;
const text = readFileSync(join(root, 'e2e', 'app-test.ts'), 'utf8');
const changes = [
  ["import assert from 'node:assert/strict';\n", SOFT],
  ['      throw new Error(`Zeitüberschreitung: ${what}\\n${state}`);\n', '      void state;\n      return complain(new Error(`Zeitüberschreitung: ${what}`));\n'],
];
let soft = text;
for (const [old, now] of changes) {
  if (soft.split(old).length !== 2) throw new Error(`Stelle nicht gefunden: ${old.slice(0, 60)}`);
  soft = soft.replace(old, () => now);
}
writeFileSync(copy, soft);
const run = spawnSync('npx', ['tsx', copy], { cwd: root, stdio: 'inherit' });
rmSync(copy, { force: true });
process.exit(run.status ?? 1);
