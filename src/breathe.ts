// Long work in pieces: the page draws and answers the finger only between two of them.

/** Longest piece of work in one go (ms): a frame at 60 pictures a second has 16. */
const PIECE_MS = 8;
/**
 * The same while the page is busy with other things: a piece may take as long as it had to wait for its turn, up to
 * this (a finger does not notice it). With 8 ms every time, the pool directory took a minute on a slow phone: each piece
 * stood in line behind the answers of all the nodes.
 */
const MOST_PIECE_MS = 50;
let since = 0;
let piece = PIECE_MS;
let channel: MessageChannel | undefined;
const waiting: (() => void)[] = [];

/** The next turn of the event loop, without a timer: a page in the background gets those only once a second. */
function nextTurn(): Promise<void> {
  if (typeof setImmediate === 'function') return new Promise((resolve) => setImmediate(resolve));
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel!.port2.postMessage(0);
  });
}

/** Call it in every round of a long loop: it lets the page have its turn when this piece took long enough. */
export async function breathe(): Promise<void> {
  const asked = performance.now();
  if (asked - since < piece) return;
  await nextTurn();
  since = performance.now();
  piece = Math.min(MOST_PIECE_MS, Math.max(PIECE_MS, since - asked));
}

/** Does the whole of a piece of work that stops for a moment wherever it may be interrupted (a generator), in pieces. */
export async function inPieces<T>(work: Generator<unknown, T>): Promise<T> {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    await breathe();
  }
}

/** Array.map in pieces; undefined leaves one out. */
export async function mapInPieces<T, R>(list: readonly T[], make: (each: T) => R | undefined): Promise<R[]> {
  const made: R[] = [];
  for (const each of list) {
    const one = make(each);
    if (one !== undefined) made.push(one);
    await breathe();
  }
  return made;
}
