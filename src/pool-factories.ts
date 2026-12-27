// The pools of a token as the DEXes themselves know them: their factories are asked for it with each coin most pools of
// its chain are made of, and the chain says what lies in them. DexScreener is no judge of that: it leaves out a pool in
// which nobody traded for a day or two (on 27.12.2026, a Sunday after Christmas, wSPYx/USDC on Mantle with 100,000 $ and
// SQQQon/USDT on BNB Chain with 70,000 $), names 30 pools of a token at most and does not know X Layer at all.
// Shared by the program that makes the directory (scripts/pool-verzeichnis.ts) and the app's own search
// (src/app/pool-lookup.ts).
import { AbiCoder, Contract, type Provider } from 'ethers';
import { isNoAnswer } from './chain.ts';
import { trustedToken } from './fund-tokens.ts';
import { sqrtPriceX96ToNumber } from './math.ts';
import { LEAST_POOL_USD, type PoolNumbers } from './pool-numbers.ts';
import { GECKO_NETWORKS } from './pool-sources.ts';
import type { PoolVerifier } from './pool-verify.ts';
import { knownTokens, knownWeth } from './prices.ts';
import { sleep } from './timers.ts';
import { listedTokens } from './token-list.ts';
import { keysForPair, poolIdOf } from './uniswap-v4.ts';

/**
 * The coins a fund is paired with on a chain: its own coin and the dollars every wallet there knows, those other pools
 * there are made of (`seen`, the most frequent first), more dollars of the list and a bitcoin.
 */
export function partnersOn(chainId: string, seen: readonly string[] = [], most = 16): string[] {
  const listed = listedTokens(chainId);
  const dollars = listed.filter(({ kind }) => kind === 'stable').slice(0, 5);
  const bitcoin = listed.filter(({ kind, symbol }) => kind === 'crypto' && /btc/i.test(symbol)).slice(0, 1);
  // (the list alone will not do: it is in the order of the money in all pools, where USDT on BNB Chain and Ethereum is not
  // among the first dollars)
  const all = [...knownTokens(chainId), ...seen, ...[...dollars, ...bitcoin].map(({ address }) => address)];
  return [...new Set(all.map((address) => address.toLowerCase()))].slice(0, most);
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

/** What the chain says of the pools with a contract of their own (not Uniswap V4: its pools share one). */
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
    const contract = new Contract(address, TOKEN, this.provider);
    const read = Promise.all([contract.decimals!(), contract.symbol!()]).then(([decimals, symbol]) => ({ decimals: Number(decimals), symbol: String(symbol) }));
    this.tokens.set(address, read);
    read.catch(() => this.tokens.delete(address));
    return read;
  }
  private price(address: string) {
    return this.prices.get(address) ?? this.prices.set(address, this.priceOf(address).catch(() => undefined)).get(address)!;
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
    if (!held && !paired) return undefined;
    const usd = await this.price(tokens[1]);
    if (!usd) return (await this.price(tokens[0])) ? this.look(pool, [tokens[1], tokens[0]]) : undefined;
    const [own, partner, rate] = await Promise.all([this.token(tokens[0]), this.token(tokens[1]), this.rate(pool)]);
    const partnerUsd = (Number(paired) / 10 ** partner.decimals) * usd;
    // the token at the price of the pool itself, or of the market where that is less: a pool with next to nothing on the
    // other side can name any price
    const first = tokens[0].toLowerCase() < tokens[1].toLowerCase();
    const inPool = rate > 0 ? (first ? rate : 1 / rate) * 10 ** (own.decimals - partner.decimals) * usd : 0;
    const amount = Number(held) / 10 ** own.decimals;
    const most = amount * inPool;
    const market = partnerUsd + most >= LEAST_POOL_USD ? await this.price(tokens[0]) : undefined;
    const ownUsd = Math.min(most, market ? amount * market : partnerUsd);
    return {
      symbols: new Map([[tokens[0].toLowerCase(), own.symbol], [tokens[1].toLowerCase(), partner.symbol]]),
      tvlUsd: partnerUsd + ownUsd,
      knownUsd: (trustedToken(this.chainId, tokens[1]) ? partnerUsd : 0) + (trustedToken(this.chainId, tokens[0]) ? ownUsd : 0),
      prices: new Map([[tokens[0].toLowerCase(), market ?? inPool], [tokens[1].toLowerCase(), usd]]),
      volumeUsd1d: 0,
      gecko: true,
    };
  }
}

/** So many pools GeckoTerminal answers for in one call. */
export const GECKO_POOLS = 30;
const NETWORK_OF = new Map(Object.entries(GECKO_NETWORKS).map(([network, chainId]) => [chainId, network]));

/** The call for the numbers of these pools at GeckoTerminal (it knows quiet pools too); undefined for a chain it lacks. */
export function geckoPoolsPath(chainId: string, addresses: readonly string[]): string | undefined {
  const network = NETWORK_OF.get(chainId);
  return network && `/networks/${network}/pools/multi/${addresses.slice(0, GECKO_POOLS).join(',')}`;
}

/** Its answer: what was traded in each pool in the last 24 hours, by address, with the money and the names it knows. */
export function readGeckoPools(chainId: string, raw: unknown): Map<string, PoolNumbers> {
  const list = (raw as { data?: unknown } | undefined)?.data;
  const pools = new Map<string, PoolNumbers>();
  for (const item of Array.isArray(list) ? (list as { attributes?: Record<string, any>; relationships?: Record<string, any> }[]) : []) {
    const at = item?.attributes;
    const address = String(at?.address ?? '').toLowerCase();
    const tokens = ['base_token', 'quote_token'].map((side) => String(item?.relationships?.[side]?.data?.id ?? '').split('_').pop()!.toLowerCase());
    const [tvlUsd, volumeUsd1d] = [Number(at?.reserve_in_usd), Number(at?.volume_usd?.h24)];
    if (!address || !tokens[0] || !tokens[1] || !(tvlUsd >= 0)) continue;
    const names = String(at!.name ?? '').split(' / ');
    const created = Date.parse(at!.pool_created_at ?? '');
    const prices = [at!.base_token_price_usd, at!.quote_token_price_usd].map(Number) as [number, number];
    pools.set(address, {
      symbols: new Map([[tokens[0], names[0] ?? ''], [tokens[1], (names[1] ?? '').replace(/\s+[\d.]+%$/, '')]]),
      tvlUsd,
      knownUsd: tokens.some((token) => trustedToken(chainId, token)) ? tvlUsd : 0,
      ...(prices[0] > 0 && prices[1] > 0 ? { prices: new Map([[tokens[0], prices[0]], [tokens[1], prices[1]]]) } : {}),
      volumeUsd1d: volumeUsd1d >= 0 ? volumeUsd1d : 0,
      gecko: true,
      ...(created ? { createdAt: created } : {}),
    });
  }
  return pools;
}
