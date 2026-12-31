// The pools of a token as the DEXes themselves know them: their factories are asked for it with each coin most pools of
// its chain are made of, and the chain says what lies in them. DexScreener is no judge of that: it leaves out a pool in
// which nobody traded for a day or two (on 27.12.2026, a Sunday after Christmas, wSPYx/USDC on Mantle with 100,000 $ and
// SQQQon/USDT on BNB Chain with 70,000 $), names 30 pools of a token at most and does not know X Layer at all.
// Shared by the program that makes the directory (scripts/pool-verzeichnis.ts) and the app's own search
// (src/app/pool-lookup.ts).
import { AbiCoder, Contract, type Provider } from 'ethers';
import { isNoAnswer } from './chain.ts';
import { CHAINS } from './chains.ts';
import { currencyAt, currencyCoins } from './currencies.ts';
import { dexContracts } from './dexes.ts';
import { fundAddresses, isMoney } from './fund-tokens.ts';
import { sqrtPriceX96ToNumber } from './math.ts';
import { LEAST_POOL_USD, type PoolNumbers } from './pool-numbers.ts';
import { geckoNetwork } from './gecko-networks.ts';
import { type PoolVerifier, guessV4Key } from './pool-verify.ts';
import { knownTokens, knownWeth } from './prices.ts';
import { MOST_POOL_USD } from './screener.ts';
import { sleep } from './timers.ts';
import { listedTokens } from './token-list.ts';
import { keysForPair, poolIdOf } from './uniswap-v4.ts';

/**
 * The coins a fund is paired with on a chain: its own coin and the dollars every wallet there knows, those other pools
 * there are made of (`seen`, the most frequent first), more dollars of the list and a bitcoin.
 */
export function partnersOn(chainId: string, seen: readonly string[] = [], most = 16): string[] {
  const listed = listedTokens(chainId);
  const dollars = listed.filter(({ kind, address }) => kind === 'stable' && !currencyAt(chainId, address)).slice(0, 5);
  const bitcoin = listed.filter(({ kind, symbol }) => kind === 'crypto' && /btc/i.test(symbol)).slice(0, 1);
  // (the list alone will not do: it is in the order of the money in all pools, where USDT on BNB Chain and Ethereum is not
  // among the first dollars)
  const all = [...knownTokens(chainId), ...seen, ...[...dollars, ...bitcoin].map(({ address }) => address)];
  return [...new Set(all.map((address) => address.toLowerCase()))].slice(0, most);
}

/** Every token the app knows on a chain (trustedToken): its main coins, its list, the coins of the currencies and the funds of the catalog. */
export function everyToken(chainId: string): string[] {
  const funds = [...fundAddresses().values()].filter((token) => token.chainId === chainId);
  return [...new Set([...knownTokens(chainId), ...listedTokens(chainId).map(({ address }) => address), ...currencyCoins(chainId), ...funds.map(({ address }) => address)].map((address) => address.toLowerCase()))];
}

export interface FactoryPools {
  /** By their address (Uniswap V4: the pool id): the tokens of the pool. */
  pools: Map<string, [string, string]>;
  /** So many pairs got no answer, however often they were asked for. */
  silent: number;
}

/**
 * Every pool of these tokens with these partners the DEXes of the app have on a chain, whatever lies in it. Pairs the
 * node did not answer for are asked for again after each of the `waits` (ms), fewer at a time.
 */
export async function factoryPools(verifier: Pick<PoolVerifier, 'v4On' | 'poolsOfPair'>, chainId: string, tokens: readonly string[], partners: readonly string[], atOnce = 40, waits: readonly number[] = [1_500]): Promise<FactoryPools> {
  const pairs = new Map<string, [string, string]>();
  for (const a of tokens) for (const b of partners) if (a !== b) pairs.set([a, b].sort().join(), [a, b]);
  const pools: FactoryPools['pools'] = new Map();
  const v4 = verifier.v4On(chainId);
  const wrapped = knownWeth(chainId);
  const ask = async (list: readonly [string, string][], many: number): Promise<[string, string][]> => {
    const mute: [string, string][] = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(many, list.length) }, async () => {
        while (next < list.length) {
          const pair = list[next++]!;
          try {
            const keys = v4 ? keysForPair(pair[0], pair[1], wrapped).map((key) => poolIdOf(key).toLowerCase()) : [];
            const [found, held] = await Promise.all([verifier.poolsOfPair(chainId, pair[0], pair[1]), Promise.all(keys.map(async (id) => ((await v4!.stateView.getLiquidity!(id)) as bigint) > 0n))]);
            for (const address of [...found, ...keys.filter((_, at) => held[at])]) pools.set(address, pair);
          } catch {
            mute.push(pair);
          }
        }
      }),
    );
    return mute;
  };
  let left = await ask([...pairs.values()], atOnce);
  for (const [turn, wait] of waits.entries()) {
    if (!left.length) break;
    await sleep(wait);
    left = await ask(left, Math.max(2, Math.floor(atOnce / 4 ** (turn + 1))));
  }
  return { pools, silent: left.length };
}

const TOKEN = ['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)'];
/** slot0() of Uniswap's pools and of those made after it, globalState() of Algebra's: the price stands first in both. */
const PRICE_CALLS = ['0x3850c7bd', '0xe76c01e4'];

const NATIVE = /^0x0{40}$/;
const V4_TICKS = ['function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24, uint24)', 'function getLiquidity(bytes32) view returns (uint128)', 'function getTickBitmap(bytes32, int16) view returns (uint256)', 'function getTickLiquidity(bytes32, int24) view returns (uint128 gross, int128 net)'];
const MAX_TICK = 887_272;
/** Words of the tick bitmap read on one side of the price at most: what lies beyond is worth nothing. */
const MOST_WORDS = 1_024;
const rootAt = (tick: number): number => 1.0001 ** (tick / 2);

/** The tick spacing of a pool, or how to find it out (only asked for where a pool may hold enough). */
export type Spacing = number | (() => Promise<number | undefined>);

/** So many words of the tick bitmap on each side tell what lies beside the price: a factor of 4.6 at a tick spacing of 1, everything at 60. */
export const BESIDE_WORDS = 60;

/**
 * What lies in a Uniswap V4 pool at its price, in the smallest units of its tokens: V4's pools share one contract, so no
 * balance tells. Read by its ticks from the price outwards, until no liquidity is left. Undefined without liquidity at
 * the price, or where nobody knows its tick spacing; `enough` says whether a pool with at most these amounts is worth the
 * reading of its ticks. `beside`: where nothing is at the price, look this many words of ticks further (0 and 0: nobody
 * is in it at all). Throws where the chain does not answer.
 */
export async function v4Held(
  stateView: string,
  provider: Provider,
  poolId: string,
  stepOf: Spacing,
  { enough = async () => true, beside = 0 }: { enough?: (most0: number, most1: number) => Promise<boolean>; beside?: number } = {},
): Promise<{ held0: number; held1: number; root: number } | undefined> {
  const view = new Contract(stateView, V4_TICKS, provider);
  const [slot0, liquidity] = await Promise.all([view.getSlot0!(poolId), view.getLiquidity!(poolId) as Promise<bigint>]);
  const [root, tick] = [sqrtPriceX96ToNumber(slot0.sqrtPriceX96 as bigint), Number(slot0.tick)];
  if (!root || (!liquidity && !beside)) return undefined;
  // (as much as if it all reached over every price: no range holds more)
  if (liquidity && !(await enough(Number(liquidity) / root, Number(liquidity) * root))) return { held0: 0, held1: 0, root };
  const spacing = typeof stepOf === 'number' ? stepOf : await stepOf();
  if (!spacing) return undefined;
  const at = Math.floor(tick / spacing);
  const side = async (up: boolean): Promise<number> => {
    let [sum, left, from] = [0, liquidity, root];
    const last = Math.floor((up ? Math.floor(MAX_TICK / spacing) : Math.ceil(-MAX_TICK / spacing)) / 256);
    const step = up ? 1 : -1;
    const until = (tickTo: number) => {
      const to = rootAt(tickTo);
      sum += Number(left) * (up ? 1 / from - 1 / to : from - to);
      from = to;
    };
    for (let [word, many, seen] = [Math.floor(at / 256), 4, 0]; (left > 0n || seen < beside) && (last - word) * step >= 0 && seen < MOST_WORDS; many *= 2) {
      const words = Array.from({ length: Math.min(many, (last - word) * step + 1) }, (_, turn) => word + turn * step);
      const maps = await Promise.all(words.map((index) => view.getTickBitmap!(poolId, index) as Promise<bigint>));
      const ticks = maps.flatMap((map, turn) => Array.from({ length: 256 }, (_, bit) => ((map >> BigInt(bit)) & 1n ? words[turn]! * 256 + bit : undefined)).filter((index): index is number => index !== undefined && (up ? index > at : index <= at)));
      ticks.sort((a, b) => (a - b) * step);
      const nets = await Promise.all(ticks.map(async (index) => (await view.getTickLiquidity!(poolId, index * spacing)).net as bigint));
      for (const [turn, index] of ticks.entries()) {
        until(index * spacing);
        left += up ? nets[turn]! : -nets[turn]!;
      }
      word += words.length * step;
      seen += words.length;
    }
    if (left > 0n) until(step * MAX_TICK);
    return sum;
  };
  const [held0, held1] = await Promise.all([side(true), side(false)]);
  return { held0, held1, root };
}

/** What the chain says of the pools: those with a contract of their own by its balances, Uniswap V4's by their ticks. */
export class PoolPurse {
  private readonly tokens = new Map<string, Promise<{ decimals: number; symbol: string }>>();
  private readonly prices = new Map<string, Promise<number | undefined>>();

  constructor(
    private readonly provider: Provider,
    private readonly chainId: string,
    /** The price of a token in dollars; undefined where nobody knows it. */
    private readonly priceOf: (token: string) => Promise<number | undefined>,
  ) {}

  private token(address: string) {
    const known = this.tokens.get(address);
    if (known) return known;
    // (the chain's own coin, in pools of Uniswap V4)
    if (NATIVE.test(address)) return Promise.resolve({ decimals: 18, symbol: CHAINS.find(({ id }) => id === this.chainId)?.gasSymbol ?? 'ETH' });
    const contract = new Contract(address, TOKEN, this.provider);
    const read = Promise.all([contract.decimals!(), contract.symbol!()]).then(([decimals, symbol]) => ({ decimals: Number(decimals), symbol: String(symbol) }));
    this.tokens.set(address, read);
    read.catch(() => this.tokens.delete(address));
    return read;
  }
  private price(address: string) {
    const token = NATIVE.test(address) ? (knownWeth(this.chainId) ?? address) : address;
    return this.prices.get(token) ?? this.prices.set(token, this.priceOf(token).catch(() => undefined)).get(token)!;
  }

  /** The price of the pool: token1 for a token0, both in their smallest unit. */
  private async rate(pool: string): Promise<number> {
    for (const data of PRICE_CALLS) {
      try {
        const answer = await this.provider.call({ to: pool, data });
        if (answer.length >= 66) return sqrtPriceX96ToNumber(AbiCoder.defaultAbiCoder().decode(['uint160'], answer.slice(0, 66))[0] as bigint) ** 2;
      } catch (error) {
        if (isNoAnswer(error)) throw error;
      }
    }
    return 0;
  }

  /** How much of each token lies in a pool, by address in lower case; throws where the chain does not answer. */
  async amounts(pool: string, tokens: readonly [string, string]): Promise<Map<string, number>> {
    const read = tokens.map(async (token): Promise<[string, number]> => {
      const [held, { decimals }] = await Promise.all([new Contract(token, TOKEN, this.provider).balanceOf!(pool) as Promise<bigint>, this.token(token)]);
      return [token.toLowerCase(), Number(held) / 10 ** decimals];
    });
    return new Map(await Promise.all(read));
  }

  /**
   * The money in a pool, without its trading (nobody named any): `tokens` is a token and its partner. Where the partner
   * has no price (SPYB against a coin nobody lists) the token's own counts. Undefined for an empty pool or one without
   * any price; throws where the chain does not answer.
   */
  async look(pool: string, tokens: readonly [string, string]): Promise<PoolNumbers | undefined> {
    const [held, paired] = (await Promise.all(tokens.map((token) => new Contract(token, TOKEN, this.provider).balanceOf!(pool)))) as [bigint, bigint];
    return this.worth(tokens, Number(held), Number(paired), () => this.rate(pool));
  }

  /**
   * The same for a pool of Uniswap V4 with this tick spacing: the money that earns, by its ticks (v4Held). 0 $ where next to
   * nothing does; undefined only where nobody can count it (no tick spacing, no price of either token).
   */
  async lookV4(stateView: string, poolId: string, tokens: readonly [string, string], spacing: Spacing): Promise<PoolNumbers | undefined> {
    const [first, second] = [...tokens].map((token) => token.toLowerCase()).sort() as [string, string];
    let unknown = false;
    const stepOf = async () => {
      const step = typeof spacing === 'number' ? spacing : await spacing();
      unknown ||= !step;
      return step;
    };
    const enough = async (...most: [number, number]) => {
      const usd = await Promise.all([first, second].map(async (token, at) => ((await this.price(token)) ?? 0) * (most[at]! / 10 ** (await this.token(token)).decimals)));
      unknown = !(usd[0] || usd[1]);
      return 2 * Math.max(...usd) >= LEAST_POOL_USD;
    };
    const held = await v4Held(stateView, this.provider, poolId, stepOf, { enough });
    if (unknown) return undefined;
    if (!held?.held0 && !held?.held1) return { symbols: new Map(), tvlUsd: 0, knownUsd: 0, volumeUsd1d: 0, gecko: true };
    return this.worth([first, second], held.held0, held.held1, async () => held.root ** 2);
  }

  /** `held` and `paired`: what lies in the pool of both tokens, in their smallest unit; `rateOf`: its price. */
  private async worth(tokens: readonly [string, string], held: number, paired: number, rateOf: () => Promise<number>): Promise<PoolNumbers | undefined> {
    if (!held && !paired) return undefined;
    const usd = await this.price(tokens[1]);
    if (!usd) return (await this.price(tokens[0])) ? this.worth([tokens[1], tokens[0]], paired, held, rateOf) : undefined;
    const [own, partner, rate] = await Promise.all([this.token(tokens[0]), this.token(tokens[1]), rateOf()]);
    const partnerUsd = (paired / 10 ** partner.decimals) * usd;
    // the token at the price of the pool itself, or of the market where that is less: a pool with next to nothing on the
    // other side can name any price
    const first = tokens[0].toLowerCase() < tokens[1].toLowerCase();
    const inPool = rate > 0 ? (first ? rate : 1 / rate) * 10 ** (own.decimals - partner.decimals) * usd : 0;
    const amount = held / 10 ** own.decimals;
    const most = amount * inPool;
    const market = partnerUsd + most >= LEAST_POOL_USD ? await this.price(tokens[0]) : undefined;
    const ownUsd = Math.min(most, market ? amount * market : partnerUsd);
    return {
      symbols: new Map([[tokens[0].toLowerCase(), own.symbol], [tokens[1].toLowerCase(), partner.symbol]]),
      tvlUsd: partnerUsd + ownUsd,
      knownUsd: (isMoney(this.chainId, tokens[1]) ? partnerUsd : 0) + (isMoney(this.chainId, tokens[0]) ? ownUsd : 0),
      prices: new Map([[tokens[0].toLowerCase(), market ?? inPool], [tokens[1].toLowerCase(), usd]]),
      volumeUsd1d: 0,
      gecko: true,
    };
  }
}

/**
 * What the ticks of a Uniswap V4 pool say lies in it: 0 $ where that is next to nothing, undefined where nobody can count it
 * (`lookV4`). `spacing`: its tick spacing where that is known; `search` finds it where neither the position manager
 * nor the usual keys say it (dear, so last, and only for a pool that may hold enough). Throws where the chain does not answer.
 */
export async function v4Numbers(verifier: Pick<PoolVerifier, 'v4On'>, purse: Pick<PoolPurse, 'lookV4'>, chainId: string, poolId: string, tokens: readonly [string, string], spacing?: number, search?: () => Promise<number | undefined>): Promise<PoolNumbers | undefined> {
  const [v4, stateView] = [verifier.v4On(chainId), dexContracts('uniswap-v4', chainId)?.stateView];
  if (!v4 || !stateView) return undefined;
  return purse.lookV4(stateView, poolId, tokens, spacing ?? (async () => (await v4.poolKey(poolId).catch(() => guessV4Key(poolId, tokens)))?.tickSpacing ?? search?.()));
}

/** So many pools GeckoTerminal answers for in one call. */
export const GECKO_POOLS = 30;

/** The call for the numbers of these pools at GeckoTerminal (it knows quiet pools too); undefined for a chain it lacks. */
export function geckoPoolsPath(chainId: string, addresses: readonly string[]): string | undefined {
  const network = geckoNetwork(chainId);
  return network && `/networks/${network}/pools/multi/${addresses.slice(0, GECKO_POOLS).join(',')}`;
}

/** The call for the 20 largest pools of a token there; undefined for a chain it lacks. */
export function geckoTokenPath(chainId: string, token: string): string | undefined {
  const network = geckoNetwork(chainId);
  return network && `/networks/${network}/tokens/${token.toLowerCase()}/pools?page=1`;
}

/** The call for 20 pools of one DEX there, those with the most trading of the last 24 hours first. */
export const geckoDexPath = (chainId: string, dex: string, page: number): string => `/networks/${geckoNetwork(chainId)}/dexes/${dex}/pools?page=${page}&sort=h24_volume_usd_desc`;

/**
 * Its answer: what was traded in each pool in the last 24 hours, by address, with the money and the names it knows. In which
 * of the two tokens the money lies it does not say: beside one nobody knows none of it counts as known (31.12.2026: a
 * billion pieces of false gold against a little PAXG, "3.85 billion $").
 */
export function readGeckoPools(chainId: string, raw: unknown): Map<string, PoolNumbers> {
  const list = (raw as { data?: unknown } | undefined)?.data;
  const pools = new Map<string, PoolNumbers>();
  for (const item of Array.isArray(list) ? (list as { attributes?: Record<string, any>; relationships?: Record<string, any> }[]) : []) {
    const at = item?.attributes;
    const address = String(at?.address ?? '').toLowerCase();
    const tokens = ['base_token', 'quote_token'].map((side) => String(item?.relationships?.[side]?.data?.id ?? '').split('_').pop()!.toLowerCase());
    const [tvlUsd, volumeUsd1d] = [Number(at?.reserve_in_usd), Number(at?.volume_usd?.h24)];
    if (!address || !tokens[0] || !tokens[1] || !(tvlUsd >= 0 && tvlUsd <= MOST_POOL_USD)) continue;
    const names = String(at!.name ?? '').split(' / ');
    const created = Date.parse(at!.pool_created_at ?? '');
    const prices = [at!.base_token_price_usd, at!.quote_token_price_usd].map(Number) as [number, number];
    pools.set(address, {
      symbols: new Map([[tokens[0], names[0] ?? ''], [tokens[1], (names[1] ?? '').replace(/\s+[\d.]+%$/, '')]]),
      tvlUsd,
      knownUsd: tokens.every((token) => isMoney(chainId, token)) ? tvlUsd : 0,
      ...(prices[0] > 0 && prices[1] > 0 ? { prices: new Map([[tokens[0], prices[0]], [tokens[1], prices[1]]]) } : {}),
      volumeUsd1d: volumeUsd1d >= 0 ? volumeUsd1d : 0,
      gecko: true,
      ...(created ? { createdAt: created } : {}),
    });
  }
  return pools;
}
