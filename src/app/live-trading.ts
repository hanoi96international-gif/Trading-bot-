// What was traded in a pool in the 24 hours up to now, from DexScreener (one call for up to 30 pools of a chain; 300 a
// minute are free). The pool finder checks its lists with it (src/pool-check.ts): theirs are up to a day old. The same
// from GeckoTerminal for Raydium, whose own statistics and DexScreener miss a part of the trades.
import { type LiveTrading, paceOf } from '../pool-check.ts';
import { GECKO_API } from '../gecko-networks.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../pool-sources.ts';
import { isUnpriced } from '../screener.ts';
import type { ApiRequest } from './device.ts';
import type { HttpResponse } from './platform.ts';

/** DexScreener's name of Solana (its other chains: DEXSCREENER_CHAINS, by chain id). */
export const LIVE_SOLANA = 'solana';
/** Answers are kept this long. */
export const LIVE_FRESH_MS = 5 * 60_000;
const PER_CALL = 30;
const TIMEOUT_MS = 8_000;
/** The pools asked for within this time go in one call. */
const GATHER_MS = 150;

type Pair = { pairAddress?: unknown; liquidity?: { usd?: unknown }; volume?: { h24?: unknown; h6?: unknown; h1?: unknown } };
type Waiting = { address: string; resolve: (live: LiveTrading | undefined) => void };

const amount = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined);

/** DexScreener's answer by the pool's address in lower case. */
export function parseLiveTrading(raw: unknown): Map<string, LiveTrading> {
  const out = new Map<string, LiveTrading>();
  const pairs = (raw as { pairs?: unknown } | undefined)?.pairs;
  if (!Array.isArray(pairs)) return out;
  for (const pair of pairs as Pair[]) {
    const day = amount(pair?.volume?.h24);
    if (typeof pair?.pairAddress !== 'string' || day === undefined || isUnpriced(pair)) continue;
    const hours = amount(pair.volume?.h6) ?? 0;
    const tvlUsd = amount(pair.liquidity?.usd);
    // (left out by DexScreener when nobody traded)
    const hourUsd = amount(pair.volume?.h1) ?? (day > 0 ? 0 : undefined);
    out.set(pair.pairAddress.toLowerCase(), { volumeUsd1d: day, recent: paceOf(hours, day), ...(hourUsd !== undefined ? { hourUsd } : {}), ...(tvlUsd ? { tvlUsd } : {}) });
  }
  return out;
}

/** GeckoTerminal's answer of the same kind (its numbers are texts). */
export function parseGeckoTrading(raw: unknown): Map<string, LiveTrading> {
  const out = new Map<string, LiveTrading>();
  const pools = (raw as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(pools)) return out;
  for (const pool of pools as ({ attributes?: { address?: unknown; volume_usd?: { h24?: unknown; h6?: unknown } } } | null)[]) {
    const attributes = pool?.attributes;
    const number = (value: unknown) => (typeof value === 'string' && value !== '' ? amount(Number(value)) : undefined);
    const day = number(attributes?.volume_usd?.h24);
    if (typeof attributes?.address !== 'string' || day === undefined) continue;
    out.set(attributes.address.toLowerCase(), { volumeUsd1d: day, recent: paceOf(number(attributes.volume_usd?.h6) ?? 0, day) });
  }
  return out;
}

/** Who is asked: the address for up to 30 pools of a chain and how its answer reads. */
interface TradingSource {
  url(chain: string, addresses: string): string;
  parse(raw: unknown): Map<string, LiveTrading>;
}
const DEXSCREENER: TradingSource = { url: (chain, addresses) => `${DEXSCREENER_API}/latest/dex/pairs/${chain}/${addresses}`, parse: parseLiveTrading };
/** GeckoTerminal (Solana has the same name there; it allows about 30 calls a minute). */
export const GECKO_TRADING: TradingSource = { url: (chain, addresses) => `${GECKO_API}/networks/${chain}/pools/multi/${addresses}`, parse: parseGeckoTrading };

export class LiveTradingReader {
  private readonly kept = new Map<string, { at: number; live?: LiveTrading }>();
  private readonly waiting = new Map<string, Waiting[]>();
  /** Asked and not answered yet: whoever wants the same pool meanwhile waits for that answer. */
  private readonly underway = new Map<string, Promise<LiveTrading | undefined>>();

  constructor(
    private readonly request: ((request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>) | undefined,
    private readonly now: () => number = Date.now,
    private readonly source: TradingSource = DEXSCREENER,
  ) {}

  /** Undefined where the source (DexScreener) has no such chain or pool, or does not answer. */
  of(chain: string, address: string | undefined): Promise<LiveTrading | undefined> {
    const name = chain === LIVE_SOLANA ? LIVE_SOLANA : DEXSCREENER_CHAINS[chain];
    if (!this.request || !name || !address) return Promise.resolve(undefined);
    const key = `${name}:${address.toLowerCase()}`;
    const known = this.kept.get(key);
    if (known && this.now() - known.at < LIVE_FRESH_MS) return Promise.resolve(known.live);
    const underway = this.underway.get(key);
    if (underway) return underway;
    const answer = new Promise<LiveTrading | undefined>((resolve) => {
      const list = this.waiting.get(name);
      if (list) list.push({ address, resolve });
      else {
        this.waiting.set(name, [{ address, resolve }]);
        setTimeout(() => {
          const asked = this.waiting.get(name) ?? [];
          this.waiting.delete(name);
          for (let start = 0; start < asked.length; start += PER_CALL) void this.ask(name, asked.slice(start, start + PER_CALL));
        }, GATHER_MS);
      }
    });
    this.underway.set(key, answer);
    void answer.then(() => this.underway.delete(key));
    return answer;
  }

  /** False when the source should know the pool but did not answer just now (`of` then gives undefined as well). */
  answered(chain: string, address: string | undefined): boolean {
    const name = chain === LIVE_SOLANA ? LIVE_SOLANA : DEXSCREENER_CHAINS[chain];
    if (!this.request || !name || !address) return true;
    const known = this.kept.get(`${name}:${address.toLowerCase()}`);
    return known !== undefined && this.now() - known.at < LIVE_FRESH_MS;
  }

  private async ask(name: string, asked: Waiting[]): Promise<void> {
    let found: Map<string, LiveTrading> | undefined;
    try {
      const addresses = [...new Set(asked.map((entry) => entry.address))];
      const response = await this.request!({ method: 'GET', url: this.source.url(name, addresses.join(',')) }, TIMEOUT_MS);
      if (response.status === 200) found = this.source.parse(JSON.parse(response.body));
    } catch {
      // the numbers of the source stay
    }
    for (const { address, resolve } of asked) {
      const live = found?.get(address.toLowerCase());
      // no answer at all is not kept: asked again with the next reading
      if (found) this.kept.set(`${name}:${address.toLowerCase()}`, { at: this.now(), live });
      resolve(live);
    }
  }
}
