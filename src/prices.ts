// Dollar prices from the pools of a DEX factory, the Aero factory by default, and further factories of the chain
// (Uniswap V3 …) where Aero has no pool of a token (spot prices, for display and cost estimates only).
import { Contract, type Provider, ZeroAddress, getAddress } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, FACTORY_ABI, V4_STATE_VIEW_ABI } from './abis.ts';
import { isDefinite } from './apr.ts';
import type { DexAdapter } from './dex-adapter.ts';
import { candidateKeys, isNativeCurrency, poolIdOf } from './uniswap-v4.ts';

const STABLE_SYMBOLS = new Set(['USDC', 'USDBC', 'USDC.E', 'USDT', 'USDT0', 'USD₮0', 'DAI', 'USDS', 'LUSD', 'GHO', 'PYUSD', 'FRAX', 'CRVUSD', 'USD1']);

/** The symbol of a common dollar stablecoin (only for test chains: anyone can name a token USDC). */
export function isStableSymbol(symbol: string): boolean {
  return STABLE_SYMBOLS.has(symbol.toUpperCase());
}
const WETH_SYMBOLS = new Set(['WETH']);
const PRICE_TTL_MS = 60_000;

/**
 * The wrapped gas coin (WETH, WBNB, WPOL, WAVAX), dollar stablecoins and a few more common tokens per chain, for
 * prices and the wallet's balance list (the anvil test chain finds its tokens by symbol). Arc pays gas in USDC: its
 * gas is not valued with a wrapped coin.
 */
const KNOWN: Record<string, { weth: string; stables: string[]; others?: string[] }> = {
  '1': {
    weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    stables: [
      '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    ],
    others: ['0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0'],
  },
  '10': {
    weth: '0x4200000000000000000000000000000000000006',
    stables: ['0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', '0x7F5c764cBc14f9669B88837ca1490cCa17c31607', '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58'],
    others: ['0x4200000000000000000000000000000000000042', '0x68f180fcCe6836688e9084f035309E29Bf0A2095'],
  },
  '8453': {
    weth: '0x4200000000000000000000000000000000000006',
    stables: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA', '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2'],
    others: ['0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', '0x940181a94A35A4569E4529A3CDfB74e38FD98631', '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42'],
  },
  '42161': {
    weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    stables: ['0xaf88d065e77c8cC2239327C5EDb3A432268e5831', '0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'],
    others: ['0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', '0x912CE59144191C1204E64559FE8253a0e49E6548'],
  },
  // Ink: USDC (Circle), USD₮0 and the bridged USDC.e, as Aero's pools there hold them (read on-chain, December 2026)
  '57073': {
    weth: '0x4200000000000000000000000000000000000006',
    stables: ['0x2D270e6886d130D724215A266106e6832161EAEd', '0x0200C29006150606B650577BBE7B6248F58470c1', '0xF1815bd50389c46847f0Bda824eC8da914045D14', '0xe343167631d89B6Ffc58B88d6b7fB0228795491D'], // + USDG (Uniswap pools of the wrapped xStocks)
  },
  // Robinhood Chain: WETH9 of the Aero router and USDG (Global Dollar, the quote token of the stock pools there);
  // other stablecoins are found by symbol in the managed pools
  '4663': { weth: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73', stables: ['0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168'] },
  '56': {
    weth: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB
    stables: ['0x55d398326f99059fF775485246999027B3197955', '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d'],
    others: ['0x2170Ed0880ac9A755fd29B2688956BD959F933F8', '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82'],
  },
  '137': {
    weth: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', // WPOL
    stables: ['0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'],
    others: ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6'],
  },
  '43114': {
    weth: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7', // WAVAX
    stables: ['0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', '0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7'],
    others: ['0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB', '0x152b9d0FdC40C096757F570A51E494bd4b943E50'],
  },
  // Mantle: WMNT, USDC, USDT, USDT0 (Fluxion's pools, read on-chain December 2026)
  '5000': {
    weth: '0x78c1b0C915c4FAA5FffA6CAbf0219DA63d7f4cb8',
    stables: ['0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9', '0x201EBa5CC46D216Ce6DC03F6a759e8E766e956aE', '0x779Ded0c9e1022225f8E0630b35a9b54bE713736'],
    others: ['0xdEAddEaDdeadDEadDEADDEAddEADDEAddead1111', '0xCAbAE6f6Ea1ecaB08Ad02fE02ce9A44F09aebfA2'], // WETH, WBTC
  },
  // HyperEVM: WHYPE, USDC (Circle), USD₮0, UBTC and UETH (Unit), the tokens of the largest pools of Project X,
  // HyperSwap and Ramses (read on-chain 17.12.2026)
  '999': {
    weth: '0x5555555555555555555555555555555555555555',
    stables: ['0xb88339CB7199b77E23DB6E890353E22632Ba630f', '0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb'],
    others: ['0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463', '0xBe6727B535545C67d5cAa73dEa54865B92CF7907'],
  },
  '196': {
    weth: '0xe538905cf8410324e03A5A23C1c177a474D59b2b', // WOKB
    // USDC, USDG, USD₮0
    stables: ['0xb6ceceab302e2e4948951ee7843fc24e92933061', '0x4ae46a509f6b1d9056937ba4500cb143933d2dc8', '0x779ded0c9e1022225f8e0630b35a9b54be713736'],
    others: ['0xb7c00000bcdeef966b20b3d884b98e64d2b06b4f', '0xe7b000003a45145decf8a28fc755ad5ec5ea025a'], // xBTC, xETH
  },
  '130': {
    weth: '0x4200000000000000000000000000000000000006',
    stables: ['0x078D782b760474a361dDA0AF3839290b0EF57AD6', '0x9151434b16b9763660705744891fA906F660EcC5'],
    others: ['0x8f187aA05619a017077f5308904739877ce9eA21'],
  },
};

/** The wrapped gas coin of a chain the app knows (WETH, WBNB …; also where Aero has no pools for prices). */
export function knownWeth(chainId: string): string | undefined {
  const known = KNOWN[chainId];
  return known ? getAddress(known.weth) : undefined;
}

/** The dollar stablecoins the app knows on a chain (USDC, USDT …; USDG on Robinhood Chain), the largest first. */
export function knownStables(chainId: string): string[] {
  return (KNOWN[chainId]?.stables ?? []).map((address) => getAddress(address));
}

/** Wrapped gas coin, dollar stablecoins and common tokens the app knows on a chain (the wallet's balance list). */
export function knownTokens(chainId: string): string[] {
  const known = KNOWN[chainId];
  return known ? [known.weth, ...known.stables, ...(known.others ?? [])].map((address) => getAddress(address)) : [];
}

/**
 * Index of the token of a pool that is a dollar stablecoin of the chain (by address; on a chain the app has no list
 * of, such as a test chain, by symbol). Undefined when none is, or both are (nothing to sell then).
 */
export function poolStableIndex(chainId: string, tokens: readonly { address: string; symbol: string }[]): number | undefined {
  const known = KNOWN[chainId];
  const list = known ? new Set(known.stables.map((address) => address.toLowerCase())) : undefined;
  const stable = tokens.map((token) =>
    list && list.size ? list.has(token.address.toLowerCase()) : STABLE_SYMBOLS.has(token.symbol.toUpperCase()),
  );
  const count = stable.filter(Boolean).length;
  return count === 1 ? stable.indexOf(true) : undefined;
}

/** A further DEX factory to find prices in, with the keys of its pools. */
export interface FactorySource {
  factory: Contract;
  keys: (factory: Contract) => Promise<number[]>;
  /** How the DEX finds and reads its pools (Algebra: poolByPair and globalState); Uniswap V3's way by default. */
  dex?: Pick<DexAdapter, 'poolOf' | 'pool'>;
}

/** Uniswap V4: the hook-less pools of the usual fee tiers, read through StateView; native coin = the wrapped one. */
export interface V4Source {
  stateView: string;
  /** Wrapped native coin: its pools with the native coin count for it. */
  weth?: string;
}

export type PriceSource = FactorySource | { v4: V4Source };

/**
 * A pool found for a pair with its first token: a V3-style pool contract (its factory sorts the two tokens), or a V4
 * pool id (WETH for the native coin).
 */
type FoundPool =
  | { address: string; token0: string; dex?: Pick<DexAdapter, 'pool'> }
  | { v4: string; token0: string; stateView: Contract };

interface Token {
  address: string;
  symbol: string;
  decimals: number;
}

export class PriceOracle {
  private readonly tokens = new Map<string, Token | null>();
  private readonly pendingTokens = new Map<string, Promise<Token | undefined>>();
  private readonly pools = new Map<string, Promise<FoundPool[]>>();
  private readonly prices = new Map<string, { usd: number | undefined; at: number }>();
  private readonly pendingPrices = new Map<string, Promise<number | undefined>>();
  private readonly stables = new Set<string>();
  private weth?: string;
  private readonly gasInEth: boolean;
  private readonly sources: ((FactorySource & { list?: Promise<number[]> }) | { v4: V4Source; view: Contract })[];

  /**
   * `factory` finds pools by pair and key: tick spacing (Aero) or fee (Uniswap V3); `poolKeys` lists the keys
   * (Aero's factory by default). `more` are further factories of the chain (or Uniswap V4), asked in the same way.
   * Without `factory` the first of `more` is the one that must answer.
   */
  constructor(
    private readonly provider: Provider,
    factory: Contract | undefined,
    chainId: bigint,
    poolKeys: (factory: Contract) => Promise<number[]> = async (f) => ((await f.tickSpacings()) as bigint[]).map(Number),
    more: readonly PriceSource[] = [],
  ) {
    const rest = more.map((source) => ('v4' in source ? { v4: source.v4, view: new Contract(source.v4.stateView, V4_STATE_VIEW_ABI, provider) } : source));
    this.sources = factory ? [{ factory, keys: poolKeys }, ...rest] : rest;
    const known = KNOWN[chainId.toString()];
    this.gasInEth = known !== undefined;
    if (known) {
      this.weth = getAddress(known.weth);
      for (const address of known.stables) this.stables.add(getAddress(address));
    }
  }

  /** Tokens of the managed pools: stablecoins and WETH among them become price anchors (test chains). */
  learn(tokens: Token[]): void {
    for (const token of tokens) {
      this.tokens.set(token.address, token);
      const symbol = token.symbol.toUpperCase();
      if (STABLE_SYMBOLS.has(symbol)) this.stables.add(token.address);
      if (WETH_SYMBOLS.has(symbol) && !this.weth) this.weth = token.address;
    }
  }

  /** Address of wrapped ETH, to value gas; undefined on chains not known to pay gas in ETH. */
  get gasWethAddress(): string | undefined {
    return this.gasInEth ? this.weth : undefined;
  }

  isStable(address: string): boolean {
    return this.stables.has(getAddress(address));
  }

  /** The dollar stablecoins the oracle prices with: the chain's known ones, then those learned (test chains). */
  stableAddresses(): string[] {
    return [...this.stables];
  }

  /**
   * Dollar price of one whole token, undefined if no pool leads to a stablecoin. The pools of all stablecoins are
   * asked together (the provider batches the reads); the first stablecoin with a pool gives the price. A price
   * read less than `maxAgeMs` ago is used again (the price orders of the bots ask for fresher ones).
   */
  async usd(address: string, maxAgeMs = PRICE_TTL_MS): Promise<number | undefined> {
    const token = getAddress(address);
    if (this.stables.has(token)) return 1;
    const cached = this.prices.get(token);
    if (cached && Date.now() - cached.at < maxAgeMs) return cached.usd;
    const pending = this.pendingPrices.get(token);
    if (pending) return pending;
    const work = (async () => {
      // in the order of the stablecoins, as one after the other: an error counts only before the first price
      let usd: number | undefined;
      for (const result of await Promise.allSettled([...this.stables].map((stable) => this.bestPrice(token, stable)))) {
        if (result.status === 'rejected') throw result.reason;
        if (result.value !== undefined) {
          usd = result.value;
          break;
        }
      }
      if (usd === undefined && this.weth && token !== this.weth) {
        const [inWeth, wethUsd] = await Promise.all([this.bestPrice(token, this.weth), this.usd(this.weth, maxAgeMs)]);
        if (inWeth !== undefined && wethUsd !== undefined) usd = inWeth * wethUsd;
      }
      this.prices.set(token, { usd, at: Date.now() });
      return usd;
    })();
    this.pendingPrices.set(token, work);
    try {
      return await work;
    } finally {
      this.pendingPrices.delete(token);
    }
  }

  /** Price of `token` in units of `quote` from the pool of the pair with the most liquidity. */
  private async bestPrice(token: string, quote: string): Promise<number | undefined> {
    const [base, other, pools] = await Promise.all([this.token(token), this.token(quote), this.poolsOf(token, quote)]);
    if (!base || !other) return undefined;
    const states = await Promise.all(
      pools.map(async (found) => {
        if ('v4' in found) {
          const [slot0, active] = await Promise.all([found.stateView.getSlot0(found.v4), found.stateView.getLiquidity(found.v4)]);
          return { sqrtPriceX96: slot0.sqrtPriceX96 as bigint, liquidity: active as bigint, token0: found.token0 };
        }
        const pool = found.dex ? found.dex.pool(found.address, this.provider) : new Contract(found.address, COMMON_POOL_ABI, this.provider);
        const [slot0, active] = await Promise.all([pool.slot0(), pool.liquidity()]);
        return { sqrtPriceX96: slot0.sqrtPriceX96 as bigint, liquidity: active as bigint, token0: found.token0 };
      }),
    );
    let best: { price: number; liquidity: bigint } | undefined;
    for (const { sqrtPriceX96, liquidity, token0 } of states) {
      if (liquidity === 0n || (best && liquidity <= best.liquidity)) continue;
      const sqrt = Number(sqrtPriceX96) / 2 ** 96;
      const raw = sqrt * sqrt; // token1 per token0 in raw units
      const baseIs0 = getAddress(token0) === base.address;
      const price = baseIs0
        ? raw * 10 ** (base.decimals - other.decimals)
        : (1 / raw) * 10 ** (base.decimals - other.decimals);
      if (Number.isFinite(price) && price > 0) best = { price, liquidity };
    }
    return best?.price;
  }

  /** The pools of a pair in all sources, asked together; remembered (a failed search is asked again). */
  private poolsOf(a: string, b: string): Promise<FoundPool[]> {
    const key = [a, b].sort().join('/');
    let found = this.pools.get(key);
    if (!found) {
      found = this.findPools(a, b);
      this.pools.set(key, found);
      found.catch(() => this.pools.delete(key));
    }
    return found;
  }

  private async findPools(a: string, b: string): Promise<FoundPool[]> {
    // the factories of V3-style DEXes sort the two tokens of a pool
    const token0 = BigInt(a) < BigInt(b) ? getAddress(a) : getAddress(b);
    const perSource = await Promise.allSettled(
      this.sources.map(async (source): Promise<FoundPool[]> => {
        if ('v4' in source) {
          const weth = source.v4.weth ?? this.weth;
          const keys = candidateKeys(a, b, weth);
          const slots = await Promise.all(keys.map((k) => source.view.getSlot0(poolIdOf(k))));
          return keys.flatMap((k, i) => {
            if ((slots[i]!.sqrtPriceX96 as bigint) === 0n) return [];
            const first = isNativeCurrency(k.currency0) ? getAddress(weth!) : k.currency0;
            return [{ v4: poolIdOf(k), token0: first, stateView: source.view }];
          });
        }
        source.list ??= source.keys(source.factory);
        let list: number[];
        try {
          list = await source.list;
        } catch (error) {
          source.list = undefined; // asked again next time
          throw error;
        }
        const { dex } = source;
        const pools = await Promise.all(
          list.map(async (k) => (dex ? dex.poolOf(source.factory, a, b, k) : getAddress(await source.factory.getPool(a, b, k)))),
        );
        return pools.filter((pool) => pool !== ZeroAddress).map((address) => ({ address, token0, dex }));
      }),
    );
    // a further source that does not answer is left out; the first one must
    if (perSource[0]?.status === 'rejected') throw perSource[0].reason;
    return perSource.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  }

  private async token(address: string): Promise<Token | undefined> {
    if (this.tokens.has(address)) return this.tokens.get(address) ?? undefined;
    let pending = this.pendingTokens.get(address);
    if (!pending) {
      pending = this.readToken(address).finally(() => this.pendingTokens.delete(address));
      this.pendingTokens.set(address, pending);
    }
    return pending;
  }

  private async readToken(address: string): Promise<Token | undefined> {
    try {
      const erc20 = new Contract(address, ERC20_ABI, this.provider);
      const [symbol, decimals] = await Promise.all([erc20.symbol().catch(() => '?'), erc20.decimals()]);
      const token = { address, symbol: String(symbol), decimals: Number(decimals) };
      this.tokens.set(address, token);
      return token;
    } catch (error) {
      // remembered only if it is no token at all; after a network hiccup it is asked again (an error here)
      if (!isDefinite(error)) throw error;
      this.tokens.set(address, null);
      return undefined;
    }
  }
}

export function factoryContract(address: string, provider: Provider): Contract {
  return new Contract(address, FACTORY_ABI, provider);
}
