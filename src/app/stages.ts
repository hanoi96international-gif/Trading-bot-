// A tab with many cards comes in stages: what fits on the screen is drawn at once, the cards below follow right after
// the first picture, a few at a time, so that the tap is answered at once and the page can be scrolled meanwhile. Only
// for a page seen from its top (a tab just opened): a page drawn again where it stands needs its full height at once.
import type { Child } from './dom.ts';

/** Drawing goes on this long (ms) before the page gets the turn again. */
export const STAGE_MS = 8;
/** Without a picture for this long (the app is not on the screen) the rest comes anyway. */
const NO_FRAME_MS = 150;

interface Part {
  mark: Comment;
  build: () => Child;
}

export interface StageTiming {
  now(): number;
  /** After the next picture. */
  frame(run: () => void): void;
  /** At the next turn. */
  turn(run: () => void): void;
}

const BROWSER: StageTiming = {
  now: () => performance.now(),
  frame: (run) => {
    let done = false;
    const once = () => {
      if (!done) run();
      done = true;
    };
    requestAnimationFrame(() => setTimeout(once));
    setTimeout(once, NO_FRAME_MS);
  },
  turn: (run) => void setTimeout(run),
};

export class Stages {
  private collecting = false;
  private parts: Part[] = [];
  private round = 0;

  constructor(private readonly timing: StageTiming = BROWSER) {}

  /** Something of the page is still to come. */
  get pending(): boolean {
    return this.parts.length > 0;
  }

  /** A new drawing begins: what was left of the one before is dropped (its page is gone). */
  begin(staged: boolean): void {
    this.round++;
    this.parts = [];
    this.collecting = staged;
  }

  /** A part below the screen: built now, or a moment later in a drawing in stages. */
  later(build: () => Child): Child {
    if (!this.collecting) return build();
    const mark = document.createComment('');
    this.parts.push({ mark, build });
    return mark;
  }

  /** The first part of the page is in place: the others follow. `done` when all are there. */
  finish(done: () => void, failed: (error: unknown) => void): void {
    this.collecting = false;
    if (!this.parts.length) return;
    const round = this.round;
    const step = () => {
      if (round !== this.round) return;
      const end = this.timing.now() + STAGE_MS;
      while (this.parts.length && this.timing.now() < end) {
        const { mark, build } = this.parts.shift()!;
        // (the list it belongs to may have been drawn anew by itself meanwhile)
        if (!mark.parentNode) continue;
        let child: Child;
        try {
          child = build();
        } catch (error) {
          failed(error);
          child = null;
        }
        if (child === null || child === undefined || child === false) mark.remove();
        else mark.replaceWith(typeof child === 'number' ? String(child) : child);
      }
      if (this.parts.length) this.timing.turn(step);
      else done();
    };
    this.timing.frame(step);
  }
}

/** The page's stages (one page is drawn at a time). */
export const stages = new Stages();

/** A part of the page below the screen, see `Stages`. */
export const later = (build: () => Child): Child => stages.later(build);
