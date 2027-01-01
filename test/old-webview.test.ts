import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fillIn } from '../src/app/old-webview.ts';

test('Alte WebView: replaceAll und replaceChildren werden ergänzt, wo sie fehlen', () => {
  class Text {
    constructor(private readonly text: string) {}
    toString() {
      return this.text;
    }
  }
  class Node {
    children: unknown[] = ['alt', 'älter'];
    get lastChild() {
      return this.children[this.children.length - 1];
    }
    removeChild(child: unknown) {
      this.children.splice(this.children.indexOf(child), 1);
    }
    append(...nodes: unknown[]) {
      this.children.push(...nodes);
    }
  }
  fillIn(Text.prototype as object, [Node.prototype as object]);
  const text = new Text('a/b/c') as unknown as { replaceAll(search: string | RegExp, by: string): string };
  assert.equal(text.replaceAll('/', '-'), 'a-b-c');
  assert.equal(text.replaceAll('/', '$&'), 'a$&b$&c', 'der Text gilt, wie er dasteht');
  assert.equal(text.replaceAll(/[ab]/g, 'x'), 'x/x/c');
  const node = new Node() as Node & { replaceChildren(...nodes: unknown[]): void };
  node.replaceChildren('neu', 'neuer');
  assert.deepEqual(node.children, ['neu', 'neuer']);
  node.replaceChildren();
  assert.deepEqual(node.children, []);
});

test('Alte WebView: was es schon gibt, bleibt, wie es ist', () => {
  const own = () => 'eigene';
  const texts = { replaceAll: own };
  const parent = { replaceChildren: own };
  fillIn(texts, [parent]);
  assert.equal(texts.replaceAll, own);
  assert.equal(parent.replaceChildren, own);
});

test('Alte WebView: main.ts lädt die Ergänzung vor allem anderen', () => {
  const first = readFileSync(new URL('../src/app/main.ts', import.meta.url), 'utf8').split('\n').find((line) => line.startsWith('import'));
  assert.equal(first, "import './old-webview.ts';");
});
