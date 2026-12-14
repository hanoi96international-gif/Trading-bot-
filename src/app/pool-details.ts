// Details of a pool or vault that DefiLlama's big list does not carry: the link to its own page at the DEX or
// protocol (the pool itself, not the start page) and the contract address (from DefiLlama's old id). Asked when the
// user taps, through Java (Http.request, host yields.llama.fi), and kept for the session.
import type { ApiRequest } from './device.ts';
import type { HttpResponse } from '../http.ts';

export type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export interface PoolDetails {
  /** Page of the pool or vault (https). */
  url?: string;
  /** Contract of the pool or vault, where DefiLlama's id names one (not a Morpho market id or a token list). */
  address?: string;
}

const API = 'https://yields.llama.fi/poolsEnriched?pool=';
const TIMEOUT_MS = 15_000;

export class PoolDetailsClient {
  private readonly cache = new Map<string, Promise<PoolDetails>>();

  constructor(private readonly requester: Requester | undefined) {}

  get available(): boolean {
    return this.requester !== undefined;
  }

  details(id: string): Promise<PoolDetails> {
    let found = this.cache.get(id);
    if (!found) {
      found = this.load(id);
      this.cache.set(id, found);
      // a failure is asked again at the next tap
      found.catch(() => this.cache.delete(id));
    }
    return found;
  }

  private async load(id: string): Promise<PoolDetails> {
    if (!this.requester) throw new Error('Diese Version der App kann DefiLlama nicht direkt fragen.');
    if (!/^[\w-]{6,80}$/.test(id)) throw new Error('Unbekannte Kennung des Pools.');
    const response = await this.requester({ method: 'GET', url: API + encodeURIComponent(id) }, TIMEOUT_MS);
    if (response.status !== 200 || !response.body) throw new Error(`DefiLlama antwortet nicht (${response.status || 'kein Netz'}).`);
    return parseDetails(JSON.parse(response.body));
  }
}

/** The answer of poolsEnriched: url and the address in pool_old (or in the url). */
export function parseDetails(raw: unknown): PoolDetails {
  const entry = ((raw as { data?: unknown[] } | undefined)?.data ?? [])[0] as Record<string, unknown> | undefined;
  if (!entry) return {};
  const url = typeof entry.url === 'string' ? safeUrl(entry.url) : undefined;
  const address = addressIn(entry.pool_old) ?? addressIn(url);
  return { url, address };
}

function safeUrl(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** A 20-byte address in the text, not the start of a longer hex string (Morpho market ids, pool ids of V4). */
export function addressIn(text: unknown): string | undefined {
  if (typeof text !== 'string') return undefined;
  const match = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/.exec(text);
  return match?.[0];
}
