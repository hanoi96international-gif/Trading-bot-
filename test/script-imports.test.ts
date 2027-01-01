// The scripts that make the app's lists, the chain tests and the probes of the notes are not part of the type check: a
// name taken out of src/ breaks them without a word until somebody needs them (scripts/token-liste.mjs did not start
// from 2.3.2 on). Here every name they import from a file of the repo has to be exported there.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = /\.(ts|mts|mjs|js)$/;

/** Every script below `folder`, without what was fetched or built there. */
function scripts(folder: string): string[] {
  return readdirSync(join(ROOT, folder)).flatMap((name) => {
    const path = join(folder, name);
    if (name === 'node_modules' || name.startsWith('.') || /artefakte|contracts$|slipstream/.test(name)) return [];
    return statSync(join(ROOT, path)).isDirectory() ? scripts(path) : SOURCE.test(name) ? [path] : [];
  });
}

const known = new Map<string, Set<string>>();
/** The names a file exports (`export *` followed). */
function exportsOf(file: string): Set<string> {
  const before = known.get(file);
  if (before) return before;
  const names = new Set<string>();
  known.set(file, names);
  const text = readFileSync(file, 'utf8');
  for (const [, name] of text.matchAll(/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+enum|const|let|var|function\*?|class|interface|type|enum)\s+([\w$]+)/gm)) names.add(name!);
  if (/^export\s+default\b/m.test(text)) names.add('default');
  for (const [, list] of text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) for (const name of list!.split(',')) if (name.trim()) names.add(name.trim().split(/\s+as\s+/).at(-1)!.replace(/^type\s+/, ''));
  for (const [, from] of text.matchAll(/^export\s+\*\s+from\s+'(\.[^']+)'/gm)) for (const name of exportsOf(join(dirname(file), from!))) names.add(name);
  return names;
}

test('Skripte, Ketten-Tests und Proben: jeder Name, den sie aus dem Repo holen, ist dort noch da', () => {
  const broken: string[] = [];
  let read = 0;
  for (const path of ['scripts', 'e2e', 'notes'].flatMap(scripts)) {
    // (without the text a script writes into another file)
    const text = readFileSync(join(ROOT, path), 'utf8').replace(/`(?:[^`\\]|\\.)*`/g, '``');
    for (const [, what, from] of text.matchAll(/^import\s+([^;'"]*?)\s+from\s+['"](\.[^'"]+)['"]/gm)) {
      const file = join(ROOT, dirname(path), from!);
      if (!existsSync(file)) {
        broken.push(`${path}: ${from} gibt es nicht`);
        continue;
      }
      if (!SOURCE.test(file)) continue;
      const names = exportsOf(file);
      for (const name of (/\{([^}]*)\}/.exec(what!)?.[1] ?? '').split(',')) {
        const wanted = name.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!;
        if (!wanted) continue;
        read++;
        if (!names.has(wanted)) broken.push(`${path}: ${wanted} fehlt in ${relative(ROOT, file)}`);
      }
    }
  }
  assert.ok(read > 500, `nur ${read} Namen geprüft`);
  assert.deepEqual(broken, []);
});
