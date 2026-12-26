// A drawing asks for what it is missing, and what comes draws again. If an answer is there at once and changes nothing,
// that goes round without a pause: the browser never gets its turn, the app stands still and the memory runs full
// (26.12.2026: the free money of a portfolio trader). Here the drawings the browser had no turn in between are counted.

/** More than this without a turn of the browser: something asks in a circle. */
const MOST = 40;

export class Breather {
  private count = 0;

  constructor(
    /** Called once a round, at the first drawing too many. */
    private readonly circle: () => void,
    private readonly turn: (done: () => void) => void = (done) => void setTimeout(done, 0),
    private readonly most = MOST,
  ) {}

  /** The page was drawn. */
  drawn(): void {
    // the timer only comes once the browser had its turn
    if (!this.count++) this.turn(() => (this.count = 0));
    if (this.count === this.most) this.circle();
  }

  /** The browser needs its turn before the next drawing. */
  get exhausted(): boolean {
    return this.count >= this.most;
  }
}
