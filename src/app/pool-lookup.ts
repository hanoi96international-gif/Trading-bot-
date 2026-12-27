// The pool finder looks for more pools itself while the user searches: the pools of the tokens a search means, and of a
// pasted address (a pool, a Uniswap V4 pool id or a token) on every chain of the app, from DexScreener. Each one is
// checked on its chain (src/pool-verify.ts) before it joins the list; for a pasted address the finder says why the bot
// cannot manage what lies there.
import { CHAINS } from '../chains.ts';
import { type FundAddress, fundsMeant } from '../fund-tokens.ts';
import { type DirectoryPool, directoryEntry } from '../pool-directory.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type NamedPool, listedPool, screenedPool } from '../pool-numbers.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../pool-sources.ts';
import { PoolVerifier, type Refusal } from '../pool-verify.ts';
import type { FinderPool } from '../pools.ts';
import { listV4Keys } from '../uniswap-v4.ts';
import type { AppPlatform } from './device.ts';

/** What was looked up counts this long. */
const GOOD_FOR_MS = 10 * 60_000;
/** A search asks about so many tokens at most (DexScreener allows 300 calls a minute). */
const MOST_TOKENS = 24;
/** … and checks so many pools the finder does not have yet, the largest first. */
const MOST_CHECKS = 24;
const TIMEOUT_MS = 15_000;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const POOL_ID = /^0x[0-9a-f]{64}$/;

/** Why the bot cannot manage a pool, for the user. */
const REASONS: Record<Refusal, string> = {
  stumm: 'Die Chain antwortet gerade nicht',
  'anderer DEX': 'Er gehört zu einem DEX, den die App nicht verwaltet',
  'andere Bauart': 'Diese Art von Pool kennt die App nicht',
  V2: 'Es ist ein V2-Pool: Dort gibt es keine Range, die der Bot nachführen könnte',
  'V4 nicht auf der Chain': 'Uniswap V4 verwaltet die App auf dieser Chain nicht',
  'Schlüssel unbekannt': 'Seine Daten (Gebühr und Hook) sind nirgends hinterlegt',
  'Hook redet mit': 'Sein Hook (ein fremdes Zusatzprogramm) redet bei Ein- und Auszahlungen mit: Er könnte dein Geld festhalten',
  'Hook nicht messbar': 'Was sein Hook bei einem Tausch nimmt, lässt sich nicht messen',
  'Hook zu teuer': 'Sein Hook nimmt mehr als 3 % eines Tauschs oder lässt den Positionen nichts',
  'Gebühr zu hoch': 'Seine Gebühr liegt über 3 %',
};

export interface LookupState {
  /** What was asked for ('' for nothing worth asking). */
  query: string;
  running: boolean;
  /** Pools that joined the list. */
  added: number;
  /** For a pasted address: what lies there, or why it is not in the list. */
  note?: string;
}

/** Where the finder's list is, as far as this needs it. */
export interface LookupList {
  has(chainId: string, address: string): boolean;
  add(pools: readonly FinderPool[]): void;
}

const NOTHING: LookupState = { query: '', running: false, added: 0 };
const chainName = (chainId: string) => CHAINS.find((chain) => chain.id === chainId)?.name ?? chainId;
const CHAIN_OF = new Map(Object.entries(DEXSCREENER_CHAINS).map(([chainId, slug]) => [slug, chainId]));

export class PoolLookup {
  private state: LookupState = NOTHING;
  private readonly tokensAt = new Map<string, number>();
  private readonly refused = new Map<string, { at: number; refusal: Refusal }>();

  constructor(
    private readonly platform: Pick<AppPlatform, 'request'>,
    private readonly verifier: PoolVerifier,
    private readonly list: LookupList,
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** Where the search for these words stands (nothing of another search). */
  of(query: string | undefined): LookupState {
    return this.state.query && this.state.query === cleaned(query) ? this.state : NOTHING;
  }

  /** Looks for what a search means; the same search again does nothing for a while. Never throws. */
  async search(query: string | undefined): Promise<void> {
    const wanted = cleaned(query);
    if (!this.platform.request || wanted === this.state.query) return;
    const pasted = ADDRESS.test(wanted) || POOL_ID.test(wanted);
    const tokens = pasted ? [] : fundsMeant(wanted);
    this.state = NOTHING;
    if (!pasted && !tokens.length) return;
    this.state = { query: wanted, running: true, added: 0 };
    this.onChange();
    const done = pasted ? await this.lookAt(wanted) : { added: await this.ofTokens(tokens) };
    if (this.state.query !== wanted) return;
    this.state = { query: wanted, running: false, ...done };
    this.onChange();
  }

  /** The pools of these tokens the list lacks join it; returns how many did. Asked for again after a while only. */
  async ofTokens(tokens: readonly Pick<FundAddress, 'chainId' | 'address'>[]): Promise<number> {
    if (!this.platform.request) return 0;
    const due = tokens
      .filter(({ chainId, address }) => DEXSCREENER_CHAINS[chainId] && this.now() - (this.tokensAt.get(`${chainId}:${address.toLowerCase()}`) ?? -Infinity) >= GOOD_FOR_MS)
      .slice(0, MOST_TOKENS);
    const named = await Promise.all(
      due.map(async ({ chainId, address }) => {
        const key = `${chainId}:${address.toLowerCase()}`;
        this.tokensAt.set(key, this.now());
        const pairs = await this.ask(`/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`);
        // no answer: the next search asks again
        if (!Array.isArray(pairs)) this.tokensAt.delete(key);
        return (Array.isArray(pairs) ? pairs : []).flatMap((pair): [string, NamedPool][] => {
          const pool = screenedPool(chainId, pair);
          return pool ? [[chainId, pool]] : [];
        });
      }),
    );
    // of tokens nobody knows only what the user pastes: a copy of a fund has its name, never its address
    const known = named.flat().filter(([, { numbers }]) => numbers.knownUsd >= KNOWN_POOL_USD);
    return (await this.check(known)).added;
  }

  /** What lies at a pasted address: a pool, or the pools of a token, on whichever chain. */
  private async lookAt(address: string): Promise<{ added: number; note?: string }> {
    const raw = (await this.ask(`/latest/dex/search?q=${address}`)) as { pairs?: unknown[] } | undefined;
    if (!raw) return { added: 0, note: 'DexScreener antwortet gerade nicht: Suche in ein paar Minuten noch einmal.' };
    const pairs = (raw.pairs ?? []).flatMap((pair): [string, NamedPool][] => {
      const chainId = CHAIN_OF.get(String((pair as { chainId?: unknown } | undefined)?.chainId ?? ''));
      const pool = chainId && screenedPool(chainId, pair);
      return pool ? [[chainId, pool]] : [];
    });
    const elsewhere = [...new Set((raw.pairs ?? []).map((pair) => String((pair as { chainId?: unknown } | undefined)?.chainId ?? '')))].filter((slug) => slug && !CHAIN_OF.has(slug));
    if (!pairs.length) return { added: 0, note: elsewhere.length ? `Diese Adresse gibt es nur auf ${elsewhere.slice(0, 3).join(', ')}: Diese Chain hat die App nicht.` : 'Unter dieser Adresse kennt DexScreener keinen Pool auf den Chains der App.' };
    const own = pairs.find(([, pool]) => pool.address === address);
    if (own) {
      const [chainId, pool] = own;
      if (this.list.has(chainId, pool.address)) return { added: 0 };
      const { added, refused } = await this.check([own], 0);
      const names = [...pool.numbers.symbols.values()].join('/');
      const reason = refused.get(`${chainId}:${pool.address}`);
      return { added, ...(reason ? { note: `${names} auf ${chainName(chainId)} kann der Bot nicht verwalten. ${REASONS[reason]}.` } : added ? {} : { note: `${names} auf ${chainName(chainId)} lässt sich gerade nicht einordnen.` }) };
    }
    // a token: its pools of all chains, whatever it is (the user asked for this very one)
    const { added, refused } = await this.check(pairs);
    const waiting = pairs.some(([chainId, pool]) => this.list.has(chainId, pool.address));
    if (added || waiting) return { added };
    const reasons = [...new Set(refused.values())];
    const best = pairs.reduce((sum, [, pool]) => Math.max(sum, pool.numbers.tvlUsd), 0);
    return { added, note: best < LEAST_POOL_USD ? 'Dieser Token hat keinen Pool mit nennenswertem Geld.' : reasons.length === 1 ? `Keinen Pool dieses Tokens kann der Bot verwalten. ${REASONS[reasons[0]!]}.` : 'Keinen Pool dieses Tokens kann der Bot verwalten.' };
  }

  /** Pools the list lacks are checked on their chain; the good ones join it. */
  private async check(pools: readonly [string, NamedPool][], leastUsd = LEAST_POOL_USD): Promise<{ added: number; refused: Map<string, Refusal> }> {
    const refused = new Map<string, Refusal>();
    const fresh = [...new Map(pools.map((entry) => [`${entry[0]}:${entry[1].address}`, entry])).values()]
      .filter(([chainId, pool]) => pool.numbers.tvlUsd >= leastUsd && !this.list.has(chainId, pool.address))
      .sort((a, b) => b[1].numbers.tvlUsd - a[1].numbers.tvlUsd)
      .slice(0, MOST_CHECKS);
    const good = await Promise.all(
      fresh.map(async ([chainId, { address, tokens, numbers }]): Promise<DirectoryPool | undefined> => {
        const key = `${chainId}:${address}`;
        const known = this.refused.get(key);
        const verdict = known && this.now() - known.at < GOOD_FOR_MS ? { refused: known.refusal } : await this.verifier.verify(chainId, address, tokens);
        if (verdict.refused) {
          refused.set(key, verdict.refused);
          if (verdict.refused !== 'stumm') this.refused.set(key, { at: this.now(), refusal: verdict.refused });
          return undefined;
        }
        return 'pool' in verdict && verdict.pool ? listedPool(verdict.pool, numbers) : undefined;
      }),
    );
    const found = good.filter((pool): pool is DirectoryPool => pool !== undefined);
    listV4Keys(found.flatMap((pool) => (pool.key ? [[pool.address, { tokens: pool.tokens, ...pool.key }] as const] : [])));
    const entries = found.map(directoryEntry).filter((entry): entry is FinderPool => entry !== undefined);
    if (entries.length) this.list.add(entries);
    return { added: entries.length, refused };
  }

  private async ask(path: string): Promise<unknown> {
    try {
      const response = await this.platform.request!({ method: 'GET', url: `${DEXSCREENER_API}${path}` }, TIMEOUT_MS);
      return response.status === 200 ? JSON.parse(response.body) : undefined;
    } catch {
      return undefined;
    }
  }
}

const cleaned = (query: string | undefined): string => (query ?? '').trim().toLowerCase();
