// A sign of life for a watchdog service (healthchecks.io, Better Stack, Uptime Kuma …): the app calls the address the
// user got there after a good check. When the calls stop (phone off, no network, app ended by Android), the service
// sends the user a mail or a message; the phone itself cannot report that it is off. The call says nothing about the
// wallet: an empty request to that address.
import type { PostFn } from '../http.ts';

/** Checks come every minute; the service hears from the app this often at most. */
export const HEARTBEAT_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;

export class Heartbeat {
  private last = 0;
  /** Why the last call failed (shown in the settings); undefined: it went well or none was made yet. */
  problem?: string;
  okAt?: number;

  constructor(
    private readonly post: PostFn,
    private readonly now: () => number = Date.now,
  ) {}

  /** After a check: `healthy` is false when no chain answered. */
  async beat(url: string | undefined, healthy: boolean): Promise<void> {
    if (!url || !healthy || this.now() - this.last < HEARTBEAT_MS) return;
    this.last = this.now();
    await this.call(url);
  }

  /** The call itself; true if the service took it. */
  async call(url: string): Promise<boolean> {
    try {
      const response = await this.post(url, '', TIMEOUT_MS);
      if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
      this.problem = undefined;
      this.okAt = this.now();
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
      return false;
    }
  }
}
