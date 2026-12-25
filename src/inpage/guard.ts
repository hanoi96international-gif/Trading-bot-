// Runs in every page of the wallet browser before the page's own scripts: nobody gets the seed phrase or a private key
// through a form. What is pasted is looked at before the page sees it; what is typed is looked at word by word, and the
// field is emptied long before a phrase is complete (six words of twelve say nothing to a thief). The app shows the
// warning itself (the page cannot draw over it).
//
// The words are the public list of BIP-39. The user's own keys are known here only as salted SHA-256 values: a page that
// found them could do nothing with them.
import { sha256Hex } from './sha256.ts';

declare const __BIP39__: string;

interface Channel {
  postMessage(message: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface GuardConfig {
  salt: string;
  /** Salted hashes of the wallet's keys (secretForms in src/app/browser-guard.ts). */
  keys: string[];
  /** Goes before what the app answers. */
  word: string;
}

/** So many words of the list in a row are taken for a phrase. */
export const PHRASE_RUN = 6;

export function startGuard(target: Window & typeof globalThis, channel: Channel, config: GuardConfig, list: string = __BIP39__): void {
  const words = new Set(list.split(' '));
  const keys = new Set(config.keys);
  /** The user said that it was no phrase: this page is left alone. */
  let quiet = false;
  let told = 0;
  channel.onmessage = (event) => {
    // (with the word only the app and this script know: a page could call this itself)
    if (event.data === `quiet:${config.word}`) quiet = true;
  };

  /**
   * Words of the list in a row, as phrases are written: with spaces, lines or numbers between them ("1. legal 2. winner"),
   * or with a comma after every one. A sentence ends its row at a comma or full stop.
   */
  const longestRun = (text: string): number => {
    let best = 0;
    const lower = text.toLowerCase();
    for (const between of [/^[\s\d_|/#-]*(?:\d+[.):]\s*)?$/, /^\s*[,;]\s*$/]) {
      const word = /[a-z]+/g;
      let run = 0;
      let end = 0;
      for (let match = word.exec(lower); match; match = word.exec(lower)) {
        if (run && !between.test(lower.slice(end, match.index))) run = 0;
        run = words.has(match[0]) ? run + 1 : 0;
        end = word.lastIndex;
        if (run > best) best = run;
      }
    }
    return best;
  };
  const isKey = (text: string): boolean => {
    for (const piece of text.trim().split(/[\s"',;]+/)) {
      const hex = /^(?:0x)?([0-9a-fA-F]{64})$/.exec(piece)?.[1]?.toLowerCase();
      if (hex && keys.has(sha256Hex(config.salt + hex))) return true;
      if (piece.length >= 80 && piece.length <= 90 && keys.has(sha256Hex(config.salt + piece))) return true;
    }
    return false;
  };
  const kindOf = (text: string): 'phrase' | 'key' | undefined => (longestRun(text) >= PHRASE_RUN ? 'phrase' : isKey(text) ? 'key' : undefined);

  const tell = (kind: string) => {
    if (Date.now() - told < 1500) return;
    told = Date.now();
    channel.postMessage(JSON.stringify({ kind, page: target.location.host }));
  };
  const stop = (event: Event) => {
    event.stopImmediatePropagation();
    if (event.cancelable) event.preventDefault();
  };

  // the browser's own way to set a field, before the page can put another one in its place
  const setInput = Object.getOwnPropertyDescriptor(target.HTMLInputElement.prototype, 'value')?.set;
  const setArea = Object.getOwnPropertyDescriptor(target.HTMLTextAreaElement.prototype, 'value')?.set;
  const readInput = Object.getOwnPropertyDescriptor(target.HTMLInputElement.prototype, 'value')?.get;
  const readArea = Object.getOwnPropertyDescriptor(target.HTMLTextAreaElement.prototype, 'value')?.get;
  type Field = HTMLInputElement | HTMLTextAreaElement;
  const isInput = (node: unknown): node is HTMLInputElement => node instanceof target.HTMLInputElement;
  const isArea = (node: unknown): node is HTMLTextAreaElement => node instanceof target.HTMLTextAreaElement;
  const valueOf = (field: Field): string => String((isInput(field) ? readInput?.call(field) : readArea?.call(field)) ?? '');
  const empty = (field: Field) => (isInput(field) ? setInput?.call(field, '') : setArea?.call(field, ''));

  /** Fields with one word each, as pages ask for a phrase: in the order they were filled. */
  const single = new Map<Field, string>();

  const clearAll = (event: Event) => {
    for (const field of single.keys()) empty(field);
    single.clear();
    const node = sourceOf(event);
    if (isInput(node) || isArea(node)) empty(node);
    else if (node instanceof target.HTMLElement && node.isContentEditable) node.textContent = '';
  };
  // (inside a component of the page the event names the component: the field is first on its way)
  const sourceOf = (event: Event): EventTarget | null => event.composedPath()[0] ?? event.target;

  const typed = (event: Event) => {
    if (quiet) return;
    const node = sourceOf(event);
    let text = '';
    if (isInput(node) || isArea(node)) {
      text = valueOf(node);
      const word = text.trim().toLowerCase();
      if (words.has(word)) single.set(node, word);
      else single.delete(node);
    } else if (node instanceof target.HTMLElement && node.isContentEditable) text = node.textContent ?? '';
    const kind = kindOf(text) ?? (single.size >= PHRASE_RUN ? 'phrase' : undefined);
    if (!kind) return;
    stop(event);
    clearAll(event);
    tell(kind);
  };
  const given = (event: Event) => {
    if (quiet) return;
    const data = (event as ClipboardEvent).clipboardData ?? (event as DragEvent).dataTransfer ?? (event as InputEvent).dataTransfer;
    const text = data?.getData('text') || (event as InputEvent).data || '';
    const kind = text ? kindOf(text) : undefined;
    if (!kind) return;
    stop(event);
    tell(kind);
  };

  const watch = (place: EventTarget) => {
    for (const type of ['paste', 'drop', 'beforeinput']) place.addEventListener(type, given, true);
    for (const type of ['input', 'change', 'keyup']) place.addEventListener(type, typed, true);
  };
  // on the window and first of all: the page's own listeners come after these
  watch(target);
  // a component that shows nothing of its inside (a closed shadow root) hides its fields from the window too
  const attach = target.Element?.prototype.attachShadow;
  if (attach) {
    target.Element.prototype.attachShadow = function attachShadow(this: Element, init: ShadowRootInit): ShadowRoot {
      const root = attach.call(this, init);
      if (init?.mode === 'closed') watch(root);
      return root;
    };
  }
}
