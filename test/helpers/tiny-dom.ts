// As much of a page as the app's lists and sheets need to be built and tapped in a unit test: elements with classes,
// attributes, texts and listeners, and a search by class, attribute or tag.
type Listener = (event: unknown) => void;

export class TinyElement {
  readonly children: TinyElement[] = [];
  readonly attributes: Record<string, string> = {};
  readonly listeners: Record<string, Listener[]> = {};
  parent?: TinyElement;
  className = '';
  value = '';
  checked = false;
  disabled = false;
  selected = false;
  spellcheck = false;
  open = false;
  readonly nodeName: string;
  private words = '';

  constructor(
    readonly tag: string,
    text = '',
  ) {
    this.nodeName = tag.toUpperCase();
    this.words = text;
  }

  get classList() {
    const all = () => this.className.split(' ').filter(Boolean);
    return {
      contains: (name: string) => all().includes(name),
      add: (name: string) => void (this.className = [...new Set([...all(), name])].join(' ')),
      remove: (name: string) => void (this.className = all().filter((each) => each !== name).join(' ')),
    };
  }
  get firstChild(): TinyElement | null {
    return this.children[0] ?? null;
  }
  get isConnected(): boolean {
    return this.parent !== undefined;
  }
  get textContent(): string {
    return this.tag === '#text' ? this.words : this.children.map((child) => child.textContent).join('');
  }
  set textContent(text: string) {
    this.children.length = 0;
    if (text) this.appendChild(new TinyElement('#text', text));
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  addEventListener(name: string, listener: Listener): void {
    (this.listeners[name] ??= []).push(listener);
  }
  appendChild(child: TinyElement): TinyElement {
    child.parent?.removeChild(child);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  removeChild(child: TinyElement): void {
    this.children.splice(this.children.indexOf(child), 1);
    child.parent = undefined;
  }
  /** Everything below that matches ".class", "[name=value]" or "tag". */
  all(what: string): TinyElement[] {
    const [, name, value] = /^\[([\w-]+)=(.*)\]$/.exec(what) ?? [];
    const fits = (each: TinyElement) => (name ? each.attributes[name] === value : what.startsWith('.') ? each.classList.contains(what.slice(1)) : each.tag === what);
    return this.children.flatMap((child) => [...(fits(child) ? [child] : []), ...child.all(what)]);
  }
  fire(name: string): void {
    for (const listener of this.listeners[name] ?? []) listener({ target: this });
  }
}

/** Puts the tiny page in place for this test file. */
export function useTinyDom(): void {
  Object.assign(globalThis, {
    document: { createElement: (tag: string) => new TinyElement(tag), createElementNS: (_: string, tag: string) => new TinyElement(tag), createTextNode: (text: string) => new TinyElement('#text', text) },
    SVGElement: class {},
  });
}

/** The element as the tests look at it. */
export const tiny = (element: unknown): TinyElement => element as TinyElement;
