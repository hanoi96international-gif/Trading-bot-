// What a WebView before Chrome 86 (October 2020) lacks of what the page uses. Android's WebView is kept up to date by the
// Play Store; on a phone without it the page stayed empty, although everything else of the app runs from Chrome 80 on
// (scripts/build-web.mjs looks for functions that are newer still). First import of main.ts.

type Texts = { replaceAll?: unknown };
type Parents = { replaceChildren?: unknown };

/** Adds `replaceAll` for a text and `replaceChildren`, each only where it is missing. */
export function fillIn(texts: Texts, parents: readonly Parents[]): void {
  texts.replaceAll ??= function (this: string, search: string | RegExp, replacement: string): string {
    // (the text is meant as it stands, also with "$" in the replacement)
    return typeof search === 'string' ? String(this).split(search).join(replacement) : String(this).replace(search, replacement);
  };
  for (const parent of parents) {
    parent.replaceChildren ??= function (this: ParentNode & Node, ...nodes: (Node | string)[]): void {
      while (this.lastChild) this.removeChild(this.lastChild);
      this.append(...nodes);
    };
  }
}

if (typeof document !== 'undefined') {
  fillIn(String.prototype, [Element.prototype, Document.prototype, DocumentFragment.prototype]);
}
