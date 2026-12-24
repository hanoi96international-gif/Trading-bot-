// Jupiter's two doors: lite-api.jup.ag (without a key, to be closed; the date was put off) and api.jup.ag (with a free
// key, or a few requests without one). All of the app's requests go through here, so the parts that ask Jupiter need not
// know which one answers: with a key the new one is asked, without a key the old one until it is gone.
import type { ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';

export const JUPITER_LITE = 'https://lite-api.jup.ag';
export const JUPITER_MAIN = 'https://api.jup.ag';
/** Once the old door was found closed it is not tried again for this long. */
const CLOSED_MS = 6 * 60 * 60_000;
/** A key that was refused is left out for this long (another one saved is tried at once). */
const REFUSED_MS = 60 * 60_000;
const CHECK_TIMEOUT_MS = 20_000;
/** A small question every plan may ask, to try a key. */
const CHECK_PATH = '/tokens/v2/search?query=So11111111111111111111111111111111111111112';

type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;
export type JupiterKeyProblem = 'unknown' | 'forbidden';

/** The old door is closed (not: busy, or an error in the request): gone, moved, or only for those with a key. */
function isClosed(response: HttpResponse): boolean {
  return [301, 302, 308, 401, 403, 410].includes(response.status) || (response.status === 404 && !/^\s*[{[]/.test(response.body));
}

export class JupiterAccess {
  private closedAt?: number;
  private refused?: { key: string; at: number; problem: JupiterKeyProblem };

  constructor(
    private readonly requester: Requester,
    private readonly apiKey: () => string | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** Why Jupiter did not take the saved key when it was used last (undefined: it did, or there is none). */
  get keyProblem(): JupiterKeyProblem | undefined {
    const key = this.apiKey();
    return key !== undefined && this.refused?.key === key ? this.refused.problem : undefined;
  }

  /** The old door did not answer any more: without a key only a few requests are left. */
  get liteClosed(): boolean {
    return this.closedAt !== undefined && this.now() - this.closedAt < CLOSED_MS;
  }

  /** The app's requester, with every request to Jupiter sent through the right door. */
  readonly request: Requester = async (request, timeoutMs) => {
    if (!request.url.startsWith(`${JUPITER_LITE}/`)) return this.requester(request, timeoutMs);
    const path = request.url.slice(JUPITER_LITE.length);
    const key = this.apiKey();
    if (key && !(this.refused?.key === key && this.now() - this.refused.at < REFUSED_MS)) {
      const response = await this.requester(withKey(request, path, key), timeoutMs);
      const problem = response.status === 401 ? 'unknown' : response.status === 403 ? 'forbidden' : undefined;
      if (!problem) {
        this.refused = undefined;
        return response;
      }
      // the key is wrong: the app goes on without it, and the settings say so
      this.refused = { key, at: this.now(), problem };
    }
    if (!this.liteClosed) {
      const response = await this.requester(request, timeoutMs);
      if (!isClosed(response)) {
        this.closedAt = undefined;
        return response;
      }
      this.closedAt = this.now();
    }
    return this.requester({ ...request, url: `${JUPITER_MAIN}${path}` }, timeoutMs);
  };

  /** Whether Jupiter takes a key. Throws when there is no clear answer. */
  async checkKey(key: string): Promise<'ok' | JupiterKeyProblem> {
    const { status } = await this.requester(withKey({ method: 'GET', url: '' }, CHECK_PATH, key), CHECK_TIMEOUT_MS);
    // (too many requests is said to a known key)
    const result = status === 401 ? 'unknown' : status === 403 ? 'forbidden' : status === 200 || status === 429 ? 'ok' : undefined;
    if (!result) throw new Error(`Jupiter antwortet mit HTTP ${status}.`);
    if (key === this.apiKey()) this.refused = result === 'ok' ? undefined : { key, at: this.now(), problem: result };
    return result;
  }
}

function withKey(request: ApiRequest, path: string, key: string): ApiRequest {
  return { ...request, url: `${JUPITER_MAIN}${path}`, headers: { ...request.headers, 'x-api-key': key } };
}
