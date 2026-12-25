// The page is drawn anew every few seconds (each reading of the positions, each answer of a list, the clock). What the
// user did to the page and the app keeps nowhere else must survive that: a row of chips swiped sideways, a box scrolled,
// a section opened. And a new drawing that nobody asked for must not come while a finger is on the screen, the page
// still scrolls or a text is selected: it would end the swipe (the row under the finger is replaced), lose a tap or
// the text the user wants to copy. A drawing that answers a tap of the user comes at once.
import { percent } from './dom.ts';
import { followTouch } from './gestures.ts';

/** A finger on the screen counts this long without any touch event at most (its end may have gone to a system dialog). */
export const HELD_MS = 10_000;
/** After a touch or a scroll, a drawing that nobody asked for waits this long. */
export const SETTLE_MS = 600;
/** Shares of a year or of the money put in: they move a little with every second that passes. */
const RATES = new Set(['percent', 'apr', 'early']);

/** For the page's signature: a number counts as it is shown. A digit nobody sees must not draw the page anew every two seconds. */
export function asShown(key: string, value: unknown): unknown {
  if (typeof value !== 'number' || Number.isInteger(value) || !Number.isFinite(value)) return value;
  if (RATES.has(key)) return percent(value);
  return Math.abs(value) >= 1e6 ? Number(value.toFixed(2)) : Number(value.toPrecision(8));
}
/**
 * A fling goes on with scroll events after the finger has left: they hold a drawing this long after the last touch.
 * Scrolls without a touch before (the app's own, a test's) hold nothing.
 */
export const FLING_MS = 5_000;
/** A drawing asked for this soon after a tap (click, change, input) answers it: it comes at once. */
export const HANDLED_MS = 100;
/** A text the user selected (to copy it) holds a drawing this long after the last touch at most. */
export const SELECTED_MS = 30_000;

/** A box that scrolled: found again by its tag, its classes and its place among the boxes with the same ones. */
interface ScrollPlace {
  tag: string;
  className: string;
  index: number;
  left: number;
  top: number;
}

/** What one view of the page (a tab and its switch) looked like when it was drawn over. */
interface ViewState {
  scrolled: ScrollPlace[];
  /** Open sections (`details`): key of the section and its place among the sections with that key. */
  open: string[];
}

export class PageMemory {
  /** Boxes in the page that scrolled (by the user, or put back after a drawing). */
  private readonly boxes = new Set<HTMLElement>();
  private readonly views = new Map<string, ViewState>();
  private shown?: string;
  private touches = 0;
  private lastTouchAt = Number.NEGATIVE_INFINITY;
  private lastScrollAt = Number.NEGATIVE_INFINITY;
  private lastHandledAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly root: HTMLElement,
    private readonly now: () => number = Date.now,
    /** True while the user has a text of the page selected. */
    private readonly selected: () => boolean = () => textSelected(root),
  ) {}

  /** Follows the touches and scrolls of the document (all of them, in the capture phase: scroll events do not bubble). */
  listen(target: Document): void {
    const options = { capture: true, passive: true };
    // (also when the element under the finger is drawn anew: else the finger would seem to stay on the screen)
    target.addEventListener('touchstart', (event) => event.target && followTouch(event.target, (told) => this.touched(told.touches?.length ?? 0)), options);
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      target.addEventListener(type, (event) => this.touched((event as TouchEvent).touches?.length ?? 0), options);
    }
    target.addEventListener(
      'scroll',
      (event) => {
        const box = event.target;
        this.scrolled(box instanceof HTMLElement && this.root.contains(box) ? box : undefined);
      },
      options,
    );
    for (const type of ['click', 'change', 'input', 'submit', 'keydown']) target.addEventListener(type, () => this.handled(), options);
  }

  /** The page handles a tap of the user (or a key): what it draws now is the answer. */
  handled(): void {
    this.lastHandledAt = this.now();
  }

  /** A touch event: `fingers` are on the screen now. */
  touched(fingers: number): void {
    this.touches = fingers;
    this.lastTouchAt = this.now();
  }

  /** The page or a box in it scrolled. */
  scrolled(box?: HTMLElement): void {
    this.lastScrollAt = this.now();
    if (box) this.boxes.add(box);
  }

  /**
   * A finger is on the screen, it just left, the page still flings or a text is selected: a drawing nobody asked for
   * waits. Not the answer to a tap.
   */
  busy(): boolean {
    const now = this.now();
    // (a finger put down since then is a new touch: right after the last key it must not lose the button under it)
    if (now - this.lastHandledAt < HANDLED_MS && this.lastHandledAt >= this.lastTouchAt) return false;
    const sinceTouch = now - this.lastTouchAt;
    if (this.touches > 0 && sinceTouch < HELD_MS) return true;
    if (sinceTouch < SETTLE_MS) return true;
    if (now - this.lastScrollAt < SETTLE_MS && sinceTouch < FLING_MS) return true;
    // a text selected with a long press stays until it is copied (the menu of the system sends no touch to the page)
    return sinceTouch < SELECTED_MS && this.selected();
  }

  /** The app went to the background or came back: a touch that was on the screen is over. */
  reset(): void {
    this.touches = 0;
  }

  /** Before the page is cleared: remembers where the boxes of the view on the screen stand and which sections are open. */
  save(): void {
    if (this.shown === undefined) return;
    const scrolled: ScrollPlace[] = [];
    for (const box of [...this.boxes]) {
      if (!this.root.contains(box) || (!box.scrollLeft && !box.scrollTop)) {
        this.boxes.delete(box);
        continue;
      }
      const index = sameKind(this.root, box.tagName, box.className).indexOf(box);
      if (index >= 0) scrolled.push({ tag: box.tagName, className: box.className, index, left: box.scrollLeft, top: box.scrollTop });
    }
    const open = sections(this.root)
      .filter(([details]) => details.open)
      .map(([, key]) => key);
    this.views.set(this.shown, { scrolled, open });
  }

  /** After the page is drawn for `view`: puts its boxes back where they stood and opens its sections again. */
  restore(view: string): void {
    this.shown = view;
    const state = this.views.get(view);
    if (!state) return;
    for (const place of state.scrolled) {
      const box = sameKind(this.root, place.tag, place.className)[place.index];
      if (!box) continue;
      box.scrollLeft = place.left;
      box.scrollTop = place.top;
      this.boxes.add(box);
    }
    if (!state.open.length) return;
    const wanted = new Set(state.open);
    for (const [details, key] of sections(this.root)) if (!details.open && wanted.has(key)) details.open = true;
  }
}

/** A text of the page is selected (not the text in a field: it is the user's input, kept by the field). */
function textSelected(root: HTMLElement): boolean {
  const selection = root.ownerDocument.getSelection();
  const node = selection?.anchorNode;
  if (!selection || !node || selection.isCollapsed || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return false;
  return selection.toString().trim() !== '';
}

/** The elements with this tag and exactly these classes, in the order of the page. */
function sameKind(root: HTMLElement, tag: string, className: string): HTMLElement[] {
  return Array.from(root.getElementsByTagName(tag)).filter((element): element is HTMLElement => element instanceof HTMLElement && element.className === className);
}

/**
 * The sections of the page with a key each: the text of their summary, the `data-key` of the card they are in (so an
 * open note stays with its token when the list is sorted anew) and their place among the sections with the same key.
 */
function sections(root: HTMLElement): [HTMLDetailsElement, string][] {
  const seen = new Map<string, number>();
  return Array.from(root.getElementsByTagName('details')).map((details) => {
    const scope = details.parentElement?.closest<HTMLElement>('[data-key]')?.dataset.key ?? '';
    const summary = details.querySelector('summary')?.textContent?.trim() ?? '';
    const key = `${scope}|${details.className}|${summary}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return [details, `${key}#${count}`];
  });
}
