// Services that count the requests of the last ten seconds and answer "too many requests" (HTTP 429) beyond that: the app
// sends as it likes until one does, then waits for its turn, one request behind the other.
import type { HttpResponse } from '../http.ts';
import { sleep } from '../timers.ts';

const WINDOW_MS = 10_000;
/** After "too many requests" the app keeps to the service's count for this long. */
const CAREFUL_MS = 10 * 60_000;

/** One counter of a service. */
export class Turns {
  private readonly sent: number[] = [];
  private refusedAt?: number;
  private line: Promise<void> = Promise.resolve();

  constructor(
    /** What the service allows in ten seconds. */
    private readonly most: number,
    private readonly now: () => number = Date.now,
    private readonly pause: (ms: number) => Promise<void> = sleep,
    /** So long nothing is sent after a refusal. */
    private readonly againMs = WINDOW_MS,
  ) {}

  /** Sends when it may, again after a 429, at most `longestMs` later: then the refusal is the answer. */
  async take(longestMs: number, send: () => Promise<HttpResponse>): Promise<HttpResponse> {
    const until = this.now() + longestMs;
    let response: HttpResponse | undefined;
    while (await this.next(until)) {
      response = await send();
      if (response.status !== 429) return response;
      this.refusedAt = this.now();
    }
    return response ?? { status: 429, body: '' };
  }

  /** Waits until a request may go out; false: not before `until`. */
  private async next(until: number): Promise<boolean> {
    const before = this.line;
    let done!: () => void;
    this.line = new Promise((resolve) => (done = resolve));
    await before;
    try {
      for (;;) {
        const wait = this.wait();
        if (wait <= 0) break;
        if (this.now() + wait > until) return false;
        await this.pause(wait);
      }
      this.sent.push(this.now());
      return true;
    } finally {
      done();
    }
  }

  private wait(): number {
    const now = this.now();
    // (a clock set back must not hold anything up)
    while (this.sent.length && (now - this.sent[0]! >= WINDOW_MS || this.sent[0]! > now)) this.sent.shift();
    if (this.refusedAt === undefined || this.refusedAt > now || now - this.refusedAt >= CAREFUL_MS) return 0;
    const pause = this.refusedAt + this.againMs - now;
    return Math.max(pause, this.sent.length >= this.most ? this.sent[0]! + WINDOW_MS - now : 0);
  }
}
