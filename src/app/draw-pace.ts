// What comes in from the background (the sources of the pool list, the liquidity of the pools on screen, prices, logos)
// is drawn with a pause in between. A long list takes a while to draw, on a slow phone more so: drawn anew with every
// answer the page did nothing else for seconds and no tap came through (30.12.2026: "Aktualisieren" with 216 pools drew
// five to eight times without a pause). What the user just tapped does not wait here.

/** Things that come in shortly after each other go to the screen together. */
export const TOGETHER_MS = 100;
/** The next drawing waits this many times as long as the last one took, and at most this long. */
const DRAW_SHARE = 5;
export const PAUSE_MOST_MS = 5_000;

/**
 * Calls back when the browser is through with a drawing: laying out and painting a long list takes three times as long
 * as making it (27.12.2026: 211 pools, 300 ms of 400 after the page was built). Never in a page nobody sees.
 */
const whenPainted = (done: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(done, 0));
};

export class DrawPace {
  private timer?: ReturnType<typeof setTimeout>;
  /** No drawing before this (`now`). */
  private quietUntil = 0;
  private readonly asked = new Set<() => void>();

  constructor(
    private readonly painted: (done: () => void) => void = whenPainted,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Something waits to be drawn. */
  get waiting(): boolean {
    return this.timer !== undefined;
  }

  /** Something new to show: drawn after `soonest` ms at the earliest, once for all that asked with the same `draw`. */
  ask(draw: () => void, soonest = TOGETHER_MS): void {
    this.asked.add(draw);
    if (this.timer === undefined) this.wait(soonest);
  }

  private wait(soonest: number): void {
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        // (a drawing meanwhile, or the last one took longer than it looked when this was set)
        if (this.now() < this.quietUntil) return this.wait(0);
        const draws = [...this.asked];
        this.asked.clear();
        const from = this.now();
        for (const draw of draws) draw();
        this.drew(from);
      },
      Math.max(soonest, Math.ceil(this.quietUntil - this.now())),
    );
  }

  /** The page was drawn, whatever the reason: how long it took decides when the background may draw again. */
  drew(from: number): void {
    const took = () => {
      const now = this.now();
      this.quietUntil = Math.max(this.quietUntil, now + Math.min(PAUSE_MOST_MS, DRAW_SHARE * (now - from)));
    };
    took();
    this.painted(took);
  }
}
