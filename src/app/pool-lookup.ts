// The pool finder looks for more pools itself while the user searches: the pools of the tokens a search means, and of a
// pasted address (a pool, a Uniswap V4 pool id or a token) on every chain of the app, from DexScreener. Each one is
// checked on its chain (src/pool-verify.ts) before it joins the list; for a pasted address the finder says why the bot
// cannot manage what lies there. DexScreener leaves out pools nobody traded in for a day or two and does not know every
// chain: what it lacks the chains themselves are asked for (src/pool-factories.ts), a token's only while the app's
// directory is not there, which has asked for all of them. On Solana the account at a pasted address says what lies
// there, and Orca, Raydium and Meteora name their pools themselves (SolanaPositions.placeAt).
import type { Provider } from 'ethers';
import { CHAINS } from '../chains.ts';
import { type FundAddress, fundsMeant } from '../fund-tokens.ts';
import { type DirectoryPool, directoryEntry, solanaDirectoryEntry } from '../pool-directory.ts';
import { GECKO_POOLS, PoolPurse, factoryPools, geckoPoolsPath, geckoTokenPath, partnersOn, readGeckoPools, v4Numbers } from '../pool-factories.ts';
import { KNOWN_POOL_USD, LEAST_POOL_USD, type NamedPool, fairlyPriced, listedPool, loneToken, pricedAs, screenedPool, venueName } from '../pool-numbers.ts';
import { GECKO_API, V4_UNLISTED } from '../gecko-networks.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, MIN_SOURCE_TVL_USD } from '../pool-sources.ts';
import { PoolVerifier, type Refusal } from '../pool-verify.ts';
import { type FinderPool, solanaDexNames } from '../pools.ts';
import { RWA_SOLANA } from '../rwa.ts';
import { isSolanaAddress } from '../solana/base.ts';
import { listV4Keys } from '../uniswap-v4.ts';
import type { AppPlatform } from './device.ts';
import { REFUSAL_TEXT } from './refusal-text.ts';
import { DEX_NAMES, type SolanaPlace } from './solana-positions.ts';

/** What was looked up counts this long. */
const GOOD_FOR_MS = 10 * 60_000;
/** A page that is drawn asks for a token without an answer again after this long; a search asks at once. */
const RETRY_MS = 60_000;
/** A search asks about so many tokens at most (DexScreener allows 300 calls a minute). */
const MOST_TOKENS = 24;
/** … and checks so many pools the finder does not have yet, the largest first. */
const MOST_CHECKS = 24;
const TIMEOUT_MS = 15_000;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const POOL_ID = /^0x[0-9a-f]{64}$/;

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

/** What it needs to look on the chains itself. */
export interface LookupChains {
  provider(chainId: string): Provider;
  /** The price of a token in dollars; undefined where nobody knows it. */
  usd(chainId: string, token: string): Promise<number | undefined>;
  /** The app's directory of pools is there and up to date. */
  listed(): boolean;
  /** What lies at an address on Solana; throws where the chain does not answer. */
  solana?(address: string): Promise<SolanaPlace>;
}

const NOTHING: LookupState = { query: '', running: false, added: 0 };
const chainName = (chainId: string) => CHAINS.find((chain) => chain.id === chainId)?.name ?? chainId;
const CHAIN_OF = new Map(Object.entries(DEXSCREENER_CHAINS).map(([chainId, slug]) => [slug, chainId]));
/** Chains of the app DexScreener does not know (X Layer), or not their pools of Uniswap V4: GeckoTerminal names the pools of a token there. */
const UNSEEN = CHAINS.map(({ id }) => id).filter((id) => !DEXSCREENER_CHAINS[id] || V4_UNLISTED.has(id));

export class PoolLookup {
  private state: LookupState = NOTHING;
  private readonly tokensAt = new Map<string, number>();
  /** Tokens without an answer: when they were asked for last. */
  private readonly silentAt = new Map<string, number>();
  private readonly refused = new Map<string, { at: number; refusal: Refusal }>();

  constructor(
    private readonly platform: Pick<AppPlatform, 'request'>,
    private readonly verifier: PoolVerifier,
    private readonly list: LookupList,
    private readonly onChange: () => void,
    private readonly chains?: LookupChains,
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
    const onSolana = isSolanaAddress(wanted);
    const pasted = onSolana || ADDRESS.test(wanted) || POOL_ID.test(wanted);
    const tokens = pasted ? [] : fundsMeant(wanted);
    this.state = NOTHING;
    if (!pasted && !tokens.length) return;
    this.state = { query: wanted, running: true, added: 0 };
    this.onChange();
    const done = onSolana ? await this.lookOnSolana(wanted) : pasted ? await this.lookAt(wanted) : { added: await this.ofTokens(tokens, true) };
    if (this.state.query !== wanted) return;
    this.state = { query: wanted, running: false, ...done };
    this.onChange();
  }

  /**
   * The pools of these tokens the list lacks join it; returns how many did. Asked for again after a while only, also
   * where no answer came: every drawing of the page calls this, and without a pause the phone would never rest offline.
   */
  async ofTokens(tokens: readonly Pick<FundAddress, 'chainId' | 'address'>[], searched = false): Promise<number> {
    if (!this.platform.request) return 0;
    const alone = this.chains !== undefined && !this.chains.listed();
    const due = tokens
      .filter(({ chainId, address }) => {
        const key = `${chainId}:${address.toLowerCase()}`;
        const since = (at: ReadonlyMap<string, number>) => this.now() - (at.get(key) ?? -Infinity);
        return (alone || DEXSCREENER_CHAINS[chainId]) && since(this.tokensAt) >= GOOD_FOR_MS && (searched || since(this.silentAt) >= RETRY_MS);
      })
      .slice(0, MOST_TOKENS);
    const named = await Promise.all(
      due.map(async ({ chainId, address }) => {
        const key = `${chainId}:${address.toLowerCase()}`;
        this.tokensAt.set(key, this.now());
        if (!DEXSCREENER_CHAINS[chainId]) return [];
        const pairs = await this.ask(`/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`);
        if (Array.isArray(pairs)) this.silentAt.delete(key);
        else this.unanswered(key);
        return (Array.isArray(pairs) ? pairs : []).flatMap((pair): [string, NamedPool][] => {
          const pool = screenedPool(chainId, pair);
          return pool ? [[chainId, pool]] : [];
        });
      }),
    );
    // of tokens nobody knows only what the user pastes: a copy of a fund has its name, never its address
    const mute = new Set<string>();
    const priced = await this.priced(named.flat(), (chainId) => void mute.add(chainId));
    for (const { chainId, address } of due) if (mute.has(chainId)) this.unanswered(`${chainId}:${address.toLowerCase()}`);
    const known = await this.fair(priced.filter(([, { numbers }]) => numbers.knownUsd >= KNOWN_POOL_USD));
    const { added } = await this.check(known);
    return alone ? added + (await this.ofFactories(due, new Set(known.map(([chainId, pool]) => `${chainId}:${pool.address}`)))) : added;
  }

  /** No answer: the token does not count as looked up. */
  private unanswered(key: string): void {
    this.tokensAt.delete(key);
    this.silentAt.set(key, this.now());
  }

  /** The pools the DEXes themselves name for these tokens, with money in them, that neither the list nor DexScreener has. */
  private async ofFactories(tokens: readonly Pick<FundAddress, 'chainId' | 'address'>[], known: ReadonlySet<string>): Promise<number> {
    const added = await Promise.all(
      [...new Set(tokens.map(({ chainId }) => chainId))].map(async (chainId) => {
        const own = tokens.filter((token) => token.chainId === chainId).map(({ address }) => address.toLowerCase());
        const { pools } = await factoryPools(this.verifier, chainId, own, partnersOn(chainId, [], 8), 12);
        const fresh = [...pools].filter(([address]) => !known.has(`${chainId}:${address}`) && !this.list.has(chainId, address));
        return (await this.check(await this.fair((await this.looked(chainId, fresh)).filter(([, { numbers }]) => numbers.knownUsd >= KNOWN_POOL_USD)))).added;
      }).map((chain) => chain.catch(() => 0)),
    );
    return added.reduce((sum, count) => sum + count, 0);
  }

  /** Without the pools of a known token and one nobody knows where the known one costs far more or less than elsewhere. */
  private async fair(pools: readonly [string, NamedPool][]): Promise<[string, NamedPool][]> {
    const { chains } = this;
    if (!chains) return [...pools];
    const prices = new Map<string, Promise<number | undefined>>();
    const priceOf = (chainId: string, token: string) => {
      const key = `${chainId}:${token}`;
      return prices.get(key) ?? prices.set(key, chains.usd(chainId, token).catch(() => undefined)).get(key)!;
    };
    const fair = await Promise.all(
      pools.map(async ([chainId, pool]) => {
        const lone = loneToken(chainId, pool.tokens);
        const usd = lone && (await priceOf(chainId, pricedAs(chainId, lone)));
        return fairlyPriced(chainId, pool, () => usd || undefined);
      }),
    );
    return pools.filter((_, index) => fair[index]);
  }

  /** The pools DexScreener names without a price (isUnpriced) with the numbers of the chain and of GeckoTerminal; without those nothing lies in (`silent`: a chain did not say). */
  private async priced(pools: readonly [string, NamedPool][], silent: (chainId: string) => void = () => undefined): Promise<[string, NamedPool][]> {
    const bare = pools.filter(([, { numbers }]) => numbers.unpriced);
    if (!bare.length) return [...pools];
    const chainIds = this.chains ? [...new Set(bare.map(([chainId]) => chainId))] : [];
    const looked = await Promise.all(chainIds.map((chainId) => this.looked(chainId, bare.flatMap(([id, { address, tokens }]) => (id === chainId ? [[address, tokens] as const] : [])), () => silent(chainId))));
    return [...pools.filter(([, { numbers }]) => !numbers.unpriced), ...looked.flat()];
  }

  /** The money in pools without numbers from the chain, their trading from GeckoTerminal, whose word on the money counts where the chain says nothing; those with neither are left out (`silent`: the chain did not say what lies in one). */
  private async looked(chainId: string, pools: readonly (readonly [string, readonly [string, string]])[], silent: () => void = () => undefined): Promise<[string, NamedPool][]> {
    const { provider, usd } = this.chains!;
    const purse = new PoolPurse(provider(chainId), chainId, (token) => usd(chainId, token));
    const held = await Promise.all(
      pools.map(async ([address, tokens]) => ({ address, tokens, numbers: POOL_ID.test(address) ? undefined : await purse.look(address, tokens).catch(silent) || undefined })),
    );
    const asked = held.filter(({ address, numbers }) => (POOL_ID.test(address) ? true : (numbers?.tvlUsd ?? 0) >= LEAST_POOL_USD)).slice(0, GECKO_POOLS);
    const path = asked.length ? geckoPoolsPath(chainId, asked.map(({ address }) => address)) : undefined;
    const traded = readGeckoPools(chainId, path && (await this.ask(path, GECKO_API)));
    // (what lies in a pool of Uniswap V4 its ticks say)
    const counted = new Map(
      await Promise.all(asked.filter(({ numbers }) => !numbers).map(async ({ address, tokens }) => [address, await v4Numbers(this.verifier, purse, chainId, address, tokens).catch(() => (traded.has(address) ? undefined : silent())) || undefined] as const)),
    );
    return asked.flatMap(({ address, tokens, numbers }): [string, NamedPool][] => {
      const [gecko, own] = [traded.get(address), numbers ?? counted.get(address)];
      const both = own && gecko ? { ...own, volumeUsd1d: gecko.volumeUsd1d, createdAt: gecko.createdAt } : (own ?? gecko);
      return both && both.tvlUsd >= LEAST_POOL_USD ? [[chainId, { address, tokens: [...tokens], numbers: both }]] : [];
    });
  }

  /**
   * The pool at an address no source knows, on whichever chain it lies, or why the bot cannot manage it; undefined where
   * all chains answered and none has one. A chain that did not answer is named: silence is not "no pool".
   */
  private async onChains(address: string): Promise<{ added: number; note?: string } | undefined> {
    if (!this.chains) return undefined;
    const verdicts = await Promise.all(CHAINS.map(async ({ id }) => ({ chainId: id, verdict: await this.verifier.verify(id, address) })));
    for (const { chainId, verdict } of verdicts) {
      if (!verdict.pool) continue;
      if (this.list.has(chainId, address)) return { added: 0 };
      const [a, b] = verdict.pool.tokens;
      const partners = partnersOn(chainId);
      let silent = false;
      const found = await this.looked(chainId, [[address, partners.includes(a) && !partners.includes(b) ? [b, a] : [a, b]]], () => void (silent = true));
      const { added } = await this.check(found, 0);
      return { added, ...(added ? {} : { note: silent ? `Der Pool liegt auf ${chainName(chainId)}. Wie viel Geld darin liegt, sagt die Chain gerade nicht: Suche in ein paar Minuten noch einmal.` : `Der Pool liegt auf ${chainName(chainId)}, ${POOL_ID.test(address) ? 'am Kurs liegt dort aber' : 'es liegt aber'} kaum Geld${POOL_ID.test(address) ? '' : ' darin'}.` }) };
    }
    for (const { chainId, verdict } of verdicts) {
      if (verdict.refused && saysPool(verdict.refused, address)) return { added: 0, note: `Den Pool auf ${chainName(chainId)} kann der Bot nicht verwalten. ${REFUSAL_TEXT[verdict.refused][0]}.` };
    }
    const mute = verdicts.filter(({ verdict }) => verdict.refused === 'stumm').map(({ chainId }) => chainName(chainId));
    if (!mute.length) return undefined;
    const names = mute.length > 3 ? `${mute.length} Chains antworten` : `${mute.join(' und ')} ${mute.length > 1 ? 'antworten' : 'antwortet'}`;
    return { added: 0, note: `Bisher kein Pool gefunden, aber ${names} gerade nicht: Suche in ein paar Minuten noch einmal.` };
  }

  /** What lies at a pasted address: a pool, or the pools of a token, on whichever chain. */
  private async lookAt(address: string): Promise<{ added: number; note?: string }> {
    const [raw, unseen] = await Promise.all([this.ask(`/latest/dex/search?q=${address}`) as Promise<{ pairs?: unknown[] } | undefined>, this.unseenPools(address)]);
    if (!raw && !unseen.pools.length) return { added: 0, note: 'DexScreener antwortet gerade nicht: Suche in ein paar Minuten noch einmal.' };
    const seen = raw?.pairs ?? [];
    const screened = seen.flatMap((pair): [string, NamedPool][] => {
      const chainId = CHAIN_OF.get(String((pair as { chainId?: unknown } | undefined)?.chainId ?? ''));
      const pool = chainId && screenedPool(chainId, pair);
      return pool ? [[chainId, pool]] : [];
    });
    // (of a pool both name, `check` takes the later numbers: DexScreener's)
    const pairs = [...unseen.pools, ...screened];
    const elsewhere = [...new Set(seen.map((pair) => String((pair as { chainId?: unknown } | undefined)?.chainId ?? '')))].filter((slug) => slug && !CHAIN_OF.has(slug));
    if (!pairs.length) {
      const own = elsewhere.length ? undefined : await this.onChains(address);
      if (own) return own;
    }
    const mute = unseen.silent;
    if (!pairs.length && mute.length) return { added: 0, note: `Bisher kein Pool gefunden, aber auf ${mute.length > 3 ? `${mute.length} Chains` : mute.map(chainName).join(' und ')} ließ sich gerade nicht alles nachsehen: Suche in ein paar Minuten noch einmal.` };
    if (!pairs.length) return { added: 0, note: elsewhere.length ? `Diese Adresse gibt es nur auf ${elsewhere.slice(0, 3).join(', ')}: Diese Chain hat die App nicht.` : 'Unter dieser Adresse gibt es auf den Chains der App keinen Pool, den die App kennt.' };
    const named = pairs.find(([, pool]) => pool.address === address);
    if (named) {
      const [chainId, { numbers }] = named;
      if (this.list.has(chainId, address)) return { added: 0 };
      let silent = false;
      const [own] = await this.priced([named], () => void (silent = true));
      const { added, refused } = await this.check([own ?? named], 0);
      if (added) return { added };
      const place = `${[...numbers.symbols.values()].join('/')} auf ${chainName(chainId)}`;
      const reason = refused.get(`${chainId}:${address}`);
      if (reason) return { added, note: `${place} kann der Bot nicht verwalten. ${REFUSAL_TEXT[reason][0]}.` };
      if (own) return { added, note: `${place} lässt sich gerade nicht einordnen.` };
      return { added, note: silent ? `Wie viel Geld in ${place} liegt, sagt die Chain gerade nicht: Suche in ein paar Minuten noch einmal.` : `In ${place} liegt kaum Geld.` };
    }
    // a token: its pools of all chains, whatever it is (the user asked for this very one)
    const priced = await this.priced(pairs);
    const fair = await this.fair(priced);
    if (!fair.length) return { added: 0, note: 'Dieser Token hat nur Pools gegen Token, die niemand kennt, zu einem Preis, den es sonst nirgends gibt.' };
    const { added, refused } = await this.check(fair);
    const waiting = pairs.some(([chainId, pool]) => this.list.has(chainId, pool.address));
    if (added || waiting) return { added };
    const reasons = [...new Set(refused.values())];
    const best = priced.reduce((sum, [, pool]) => Math.max(sum, pool.numbers.tvlUsd), 0);
    return { added, note: best < LEAST_POOL_USD ? 'Dieser Token hat keinen Pool mit nennenswertem Geld.' : reasons.length === 1 ? `Keinen Pool dieses Tokens kann der Bot verwalten. ${REFUSAL_TEXT[reasons[0]!][0]}.` : 'Keinen Pool dieses Tokens kann der Bot verwalten.' };
  }

  /** The pools of a pasted token on the chains where DexScreener is blind; `silent`: those GeckoTerminal did not say anything of. */
  private async unseenPools(token: string): Promise<{ pools: [string, NamedPool][]; silent: string[] }> {
    if (!ADDRESS.test(token)) return { pools: [], silent: [] };
    const silent: string[] = [];
    const found = await Promise.all(
      UNSEEN.map(async (chainId): Promise<[string, NamedPool][]> => {
        const raw = await this.ask(geckoTokenPath(chainId, token)!, GECKO_API, true);
        if (!raw) silent.push(chainId);
        return [...readGeckoPools(chainId, raw)].map(([address, numbers]) => [chainId, { address, tokens: [...numbers.symbols.keys()] as [string, string], numbers }]);
      }),
    );
    return { pools: found.flat(), silent };
  }

  /** The same on Solana: a pool of Orca, Raydium or Meteora, or a token with its pools there. */
  private async lookOnSolana(address: string): Promise<{ added: number; note?: string }> {
    if (this.list.has(RWA_SOLANA, address)) return { added: 0 };
    const place = await this.chains?.solana?.(address).catch(() => undefined);
    if (!place) return { added: 0, note: 'Solana antwortet gerade nicht: Suche in ein paar Minuten noch einmal.' };
    const { kind, dex, pools } = place;
    const mute = `${place.silent.map((id) => DEX_NAMES[id]).join(' und ')} ${place.silent.length > 1 ? 'antworten' : 'antwortet'} gerade nicht`;
    if (kind === 'nothing') return { added: 0, note: 'Unter dieser Adresse gibt es auf Solana weder einen Pool noch einen Token.' };
    if (kind === 'account') return { added: 0, note: `Unter dieser Adresse liegt ${dex ? `etwas von ${DEX_NAMES[dex]}, aber` : 'ein NFT und'} kein Pool. Eine Position fügst du unter „Positionen“ hinzu.` };
    if (kind === 'other') return this.elsewhereOnSolana(address);
    const refusal = (names: string, reason: Refusal) => `${names} kann der Bot nicht verwalten. ${REFUSAL_TEXT[reason][0]}.`;
    if (kind === 'pool') {
      const [found] = pools;
      if (!found) return { added: 0, note: place.silent.length ? `Der Pool liegt auf Solana, aber ${mute}: Suche in ein paar Minuten noch einmal.` : 'Der Pool liegt auf Solana, aber einer seiner Token ist nicht lesbar.' };
      const name = `${found.pool.symbols.join('/')} (${DEX_NAMES[found.pool.dex]}, Solana)`;
      if (found.refused) return { added: 0, note: refusal(name, found.refused) };
      const entry = solanaDirectoryEntry(found.pool);
      if (!entry) return { added: 0, note: found.pool.tvlUsd < MIN_SOURCE_TVL_USD ? `In ${name} liegt kaum Geld.` : `${name} lässt sich gerade nicht einordnen.` };
      this.list.add([entry]);
      return { added: 1 };
    }
    // a token: its pools, whatever it is (the user asked for this very one)
    const worth = pools.filter(({ pool }) => pool.tvlUsd >= LEAST_POOL_USD);
    const open = worth.filter(({ refused }) => !refused);
    const fresh = open.filter(({ pool }) => !this.list.has(RWA_SOLANA, pool.address)).flatMap(({ pool }) => solanaDirectoryEntry(pool) ?? []);
    if (fresh.length) this.list.add(fresh);
    if (place.silent.length) return { added: fresh.length, note: open.length ? `${mute}: Pools von dort können hier fehlen.` : `${mute}: Suche in ein paar Minuten noch einmal.` };
    if (open.length) return { added: fresh.length };
    const reasons = [...new Set(worth.map(({ refused }) => refused!))];
    return { added: 0, note: !worth.length ? `Dieser Token hat bei ${solanaDexNames('und')} keinen Pool mit nennenswertem Geld.` : reasons.length === 1 ? `Keinen Pool dieses Tokens kann der Bot verwalten. ${REFUSAL_TEXT[reasons[0]!][0]}.` : 'Keinen Pool dieses Tokens kann der Bot verwalten.' };
  }

  /** An address of a program the app does not know: DexScreener says whether it is a pool of another DEX. */
  private async elsewhereOnSolana(address: string): Promise<{ added: number; note: string }> {
    const answer = (await this.ask(`/latest/dex/pairs/solana/${address}`)) as { pairs?: unknown } | undefined;
    if (!answer) return { added: 0, note: 'DexScreener antwortet gerade nicht: Suche in ein paar Minuten noch einmal.' };
    const pair = (Array.isArray(answer.pairs) ? answer.pairs : [])[0] as { dexId?: unknown; labels?: unknown; baseToken?: { symbol?: unknown }; quoteToken?: { symbol?: unknown } } | undefined;
    if (!pair) return { added: 0, note: 'Unter dieser Adresse liegt auf Solana kein Pool und kein Token, den die App kennt.' };
    const names = [pair.baseToken, pair.quoteToken].map((token) => String(token?.symbol ?? '?').slice(0, 20)).join('/');
    // (the DEXes of the app have pools without a range too)
    const reason: Refusal = Object.keys(DEX_NAMES).includes(String(pair.dexId)) ? 'keine Range' : 'anderer DEX';
    return { added: 0, note: `${names} (${venueName(pair.dexId, pair.labels)}, Solana) kann der Bot nicht verwalten. ${REFUSAL_TEXT[reason][0]}.` };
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
        const verdict = known && this.now() - known.at < GOOD_FOR_MS ? { refused: known.refusal } : await this.verifier.verify(chainId, address, tokens, numbers.createdAt);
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

  /** The answer of a service, undefined where it gives none (`orNone`: "not found" is an answer, too). */
  private async ask(path: string, at = DEXSCREENER_API, orNone = false): Promise<unknown> {
    try {
      const response = await this.platform.request!({ method: 'GET', url: `${at}${path}` }, TIMEOUT_MS);
      if (orNone && response.status === 404) return {};
      return response.status === 200 ? JSON.parse(response.body) : undefined;
    } catch {
      return undefined;
    }
  }
}

/** This refusal means that a pool does lie there (elsewhere the address is empty, a wallet or another contract). */
const saysPool = (refusal: Refusal, address: string): boolean =>
  refusal !== 'stumm' && refusal !== 'andere Bauart' && refusal !== 'V4 nicht auf der Chain' && !(refusal === 'anderer DEX' && POOL_ID.test(address));

/** (An address of Solana says something else in other letters.) */
const cleaned = (query: string | undefined): string => {
  const text = (query ?? '').trim();
  return isSolanaAddress(text) ? text : text.toLowerCase();
};
