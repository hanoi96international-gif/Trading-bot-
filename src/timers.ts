// Waiting in the bot (retries, receipts, a lagging node). The Android app replaces the plain timer with one of the
// phone (see device.ts `delay`): a WebView throttles the timers of a page that is not on the screen, which stretched
// a rebalance with the app closed from minutes to hours.

export type Delay = (ms: number) => Promise<void>;

const plain: Delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let current: Delay = plain;

export function sleep(ms: number): Promise<void> {
  return current(Math.max(0, ms));
}

/** Sets how the bot waits (undefined: the plain timer). */
export function useDelay(delay: Delay | undefined): void {
  current = delay ?? plain;
}
