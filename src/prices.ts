// Dollar prices from the pools of a DEX factory, the Aero factory by default, and further factories of the chain
// (Uniswap V3 …) where Aero has no pool of a token (spot prices, for display and cost estimates only).
import { Contract, type Provider, ZeroAddress, getAddress } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, FACTORY_ABI, V4_QUOTER_ABI, V4_STATE_VIEW_ABI } from './abis.ts';
import { contractSaysNo, isDefinite } from './apr.ts';
import { isNoAnswer } from './chain.ts';
import { chainInfo } from './chains.ts';
import type { DexAdapter } from './dex-adapter.ts';
import { V4_UNLISTED } from './gecko-networks.ts';
import type { MarketPrice, MarketQuote } from './market-price.ts';
import { isSilentService } from './no-connection.ts';
import { listedToken, listedTokens } from './token-list.ts';
import { type PoolKey, candidateKeys, isNativeCurrency, poolIdOf } from './uniswap-v4.ts';

const STABLE_SYMBOLS = new Set(['USDC', 'USDBC', 'USDC.E', 'USDT', 'USDT0', 'USD₮0', 'DAI', 'USDS', 'LUSD', 'GHO', 'PYUSD', 'FRAX', 'CRVUSD', 'USD1']);

/** The symbol of a common dollar stablecoin (only for test chains: anyone can name a token USDC). */
export function isStableSymbol(symbol: string): boolean {
  return STABLE_SYMBOLS.has(symbol.toUpperCase());
}
const WETH_SYMBOLS = new Set(['WETH']);
const PRICE_TTL_MS = 60_000;
/** So long the pools found for a pair are used before new ones are looked for; sooner if none was found or a DEX was silent. */
const POOLS_TTL_MS = 60 * 60_000;
const POOLS_RETRY_MS = 5 * 60_000;
/** "No token at this address" is believed for this long. */
const NO_TOKEN_MS = 30 * 60_000;
/** After a pool moved away from the kept price: at most this old. */
const MOVED_MAX_AGE_MS = 3_000;
/** A pool's own price this far from the kept dollar prices of its tokens: they are old. */
const MOVED_SHARE = 0.003;

/** Whether the dollar prices of two tokens no longer fit what the pool trades them at (`price`: token 1 per token 0). */
export function movedAway(usd0: number | undefined, usd1: number | undefined, price: number): boolean {
  return usd0 !== undefined && usd1 !== undefined && usd0 > 0 && usd1 > 0 && price > 0 && Math.abs(Math.log(usd0 / usd1 / price)) > MOVED_SHARE;
}
/**
 * Below this many dollars on one side of the pool (as if its liquidity at the price went over all prices; moving the
 * price by 1 % costs about a 200th of it) a pool may name any price: the market is asked as well.
 */
const THIN_USD = 250_000;
/**
 * With less than this behind its price a pool says nothing (25.12.2026, 64 listed tokens of the Robinhood Chain against
 * the market: the only wrong ones, one by a factor of 1.9, had 73 and 0 dollars there, the others from 2,900 on).
 */
const DUST_USD = 500;
/**
 * Against another pool, whose price is in doubt, a pool speaks from this much on, or where the market names its price as
 * well: a gap of 2 % is worth 5 $ there, and somebody takes them. In a thinner one an old price stands for days. One the
 * market knows and has no word of (nobody trades there, or it is small against the other one) needs THIN_USD.
 */
export const WORD_USD = 50_000;
/**
 * That depth is reckoned from the liquidity at the price, and at an absurd price it costs nothing: on Avalanche KET stood
 * at 10,210 $ instead of 0.00016 in a pool with 1.43 USDT in it and a depth of 44,000 $. So where the market says nothing,
 * a pool needs this much of the other token as well (29.12.2026, 396 tokens on 9 chains against the market: of the 10
 * with less, 5 were wrong, up to 62 million times; of the others none by more than a quarter).
 */
const MONEY_USD = 100;
/** What was in a pool is asked again after this time. */
const MONEY_CHECK_MS = 10 * 60_000;
/** So many pools of a token are left out in a row for having nothing in them; then it has no price. */
const HOLLOW_MAX = 6;
/** A pool of two stablecoins says something about their rate from this much behind its price on (as in THIN_USD). */
const RATE_DEPTH_USD = 100_000;
/** Pools and the market agree up to this much; the pools' price is the newer one then. */
const MARKET_AGREES = 1.03;
/**
 * Liquidity at an absurd price costs next to nothing and looks deep (23.12.2026: a token at 24 times its price): for a
 * token that is none of the chain's main ones the market is asked now and then, and one with real money in it that is
 * this far away counts.
 */
const MARKET_FAR = 1.25;
const MARKET_LIQUIDITY_USD = 10_000;
const MARKET_CHECK_MS = 10 * 60_000;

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

/**
 * Chains whose gas coin is a dollar stablecoin (Arc): price anchors only. The wallet's list and the value of gas do not
 * use them (USDC is the gas coin there, not a token beside it).
 */
const ANCHORS: Record<string, { weth: string; stables: string[] }> = {
  '5042': { weth: '0x128cc466b61f542da60c70e3aa11c10e19b84edb', stables: ['0x3600000000000000000000000000000000000000'] },
};

const wrappedCoins = new Map<string, string | undefined>();
/** The wrapped gas coin of a chain the app knows (WETH, WBNB …; also where Aero has no pools for prices). */
export function knownWeth(chainId: string): string | undefined {
  // (asked thousands of times while the finder puts its list together; the checksum is dear)
  if (!wrappedCoins.has(chainId)) wrappedCoins.set(chainId, KNOWN[chainId] && getAddress(KNOWN[chainId]!.weth));
  return wrappedCoins.get(chainId);
}

/** The dollar stablecoins the app knows on a chain (USDC, USDT …; USDG on Robinhood Chain), the largest first. */
export function knownStables(chainId: string): string[] {
  return (KNOWN[chainId]?.stables ?? []).map((address) => getAddress(address));
}

/**
 * Whether the app's lists call the token at this address a dollar. Undefined where no list speaks: a test chain, or a
 * token whose address nobody told. A coin of another currency is none, and neither is one the lists call by a dollar's
 * name that is worth something else (FRAX are the renamed shares FXS since 2025, 0.24 $ on 31.12.2026).
 */
export function listedDollar(chainId: string | undefined, address: string | undefined): boolean | undefined {
  if (!chainId || !address || !/^0x[0-9a-fA-F]{40}$/.test(address) || !listedTokens(chainId).length) return undefined;
  // (the ones the app is built with stand in them, too: test/currencies.test.ts)
  const listed = listedToken(chainId, address);
  return listed?.kind === 'stable' && !listed.currency;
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
  /** Its quoter says whether a pool has the money its price speaks of. */
  quoter?: string;
  /** Wrapped native coin: its pools with the native coin count for it. */
  weth?: string;
}

export type PriceSource = FactorySource | { v4: V4Source };

interface V4Reader {
  v4: V4Source;
  view: Contract;
  quoter?: Contract;
}
const v4Reader = (v4: V4Source, provider: Provider): V4Reader => ({
  v4,
  view: new Contract(v4.stateView, V4_STATE_VIEW_ABI, provider),
  ...(v4.quoter ? { quoter: new Contract(v4.quoter, V4_QUOTER_ABI, provider) } : {}),
});

/**
 * A pool found for a pair with its first token: a V3-style pool contract (its factory sorts the two tokens), or a V4
 * pool id (WETH for the native coin), with its key and the quoter where they are known.
 */
type FoundPool =
  | { address: string; token0: string; dex?: Pick<DexAdapter, 'pool'> }
  | { v4: string; token0: string; stateView: Contract; key?: PoolKey; quoter?: Contract };

interface Token {
  address: string;
  symbol: string;
  decimals: number;
}

const poolKey = (pool: FoundPool): string => ('v4' in pool ? pool.v4 : pool.address).toLowerCase();

/** Two tokens in any order. */
const pairOf = (a: string, b: string): string => [a, b].sort().join('/');

/** Under what a price is kept: one asked for while a pool of the token is in doubt is another one. */
const priceId = (token: string, doubted?: string): string => (doubted ? `${token} ${doubted}` : token);

/** A pool the app holds a position in or shows: it prices its tokens whatever its fee (the keys of `sources` are the usual ones). */
export type KnownPool = { token0: string; token1: string } & ({ address: string; dex?: Pick<DexAdapter, 'pool'> } | { v4: string; stateView: string });

/** A price with what stands behind it: dollars (or units of the quote token) on one side of the pool. */
/** Dollar prices of a pool's two tokens without that pool; `silent`: one who may know a missing one gave no answer. */
export interface PricesElsewhere {
  usd0?: number;
  usd1?: number;
  silent: boolean;
}

interface Quote {
  price: number;
  depth: number;
  /** The pool the price comes from, and what one of its quote token counts. */
  from?: { pool: FoundPool; quote: string; unit: number };
}

/** A price in units of a token that costs `unit`, in dollars. */
const inDollars = (quote: Quote, unit: number): Quote => ({
  price: quote.price * unit,
  depth: quote.depth * unit,
  ...(quote.from ? { from: { ...quote.from, unit: quote.from.unit * unit } } : {}),
});

/**
 * Tokens a chain's shares trade against besides its main coins (`others`), where the market (DexScreener) does not know
 * the pools: on X Layer wCRCLx/xBTC holds 1 million $, wCRCLx/USDC 3,000 $ at a price 43 % higher (December 2026).
 */
const HUBS: Readonly<Record<string, readonly string[]>> = {
  '196': ['0xe7e553cd128f0011777323a0b44a7b96ea1cb540'], // wSPYx
};

/** How many times the larger of two prices is the smaller one. */
const apart = (a: number, b: number): number => Math.max(a / b, b / a);

const deeper = (quotes: readonly (Quote | undefined)[]): Quote | undefined =>
  quotes.reduce((best, quote) => (quote && (!best || quote.depth > best.depth) ? quote : best), undefined);

/** Stablecoins that lost their dollar ("chain:address", what they are worth), as the stablecoin watch found them. */
const OFF_PEG = new Map<string, number>();

/** Tells every price of the app what a stablecoin is worth now; undefined: a dollar, as usual. */
export function setStablePrice(chainId: string, address: string, usd: number | undefined): void {
  const key = `${chainId}:${getAddress(address)}`;
  if (usd === undefined) OFF_PEG.delete(key);
  else OFF_PEG.set(key, usd);
}

export class PriceOracle {
  private readonly tokens = new Map<string, Token | null>();
  /** When "no token" was the answer (a node that stumbled must not take its price away until the next start). */
  private readonly noToken = new Map<string, number>();
  private readonly pendingTokens = new Map<string, Promise<Token | undefined>>();
  /** `silent`: a further DEX did not answer, its pools are not among them. */
  private readonly pools = new Map<string, { found: Promise<FoundPool[]>; until: number; silent?: unknown }>();
  /** Counts the price anchors learned: a price worked out without the newest one may be none at all. */
  private anchors = 0;
  private readonly prices = new Map<string, { usd: number | undefined; at: number; market?: boolean; silent?: unknown }>();
  private readonly pendingPrices = new Map<string, Promise<number | undefined>>();
  private readonly stables = new Set<string>();
  private weth?: string;
  private readonly gasInEth: boolean;
  /** The chain's own coin is a token (USDC on Arc), not what the wrapped coin wraps: its pools say nothing of that one. */
  private readonly gasIsToken: boolean;
  /** A chain with tokens of its own under the number of a real one (useNames). */
  private testChain = false;
  private readonly sources: ((FactorySource & { list?: Promise<number[]> }) | V4Reader)[];
  /** The main tokens of the chain: their pools are deep enough to believe them. */
  private readonly main: ReadonlySet<string>;
  /** Coins that price a token its pools against stablecoins and wrapped ETH do not price well (HUBS). */
  private readonly hubs: readonly string[];
  /** Pools the app knows (learnPool), by address or V4 id. */
  private readonly own = new Map<string, { found: FoundPool; token1: string }>();
  /** Pools whose money was looked at (hasMoney), by address or V4 id. */
  private readonly money = new Map<string, { at: number; enough: boolean }>();

  /**
   * `factory` finds pools by pair and key: tick spacing (Aero) or fee (Uniswap V3); `poolKeys` lists the keys
   * (Aero's factory by default). `more` are further factories of the chain (or Uniswap V4), asked in the same way.
   * Without `factory` the first of `more` is the one that must answer. `market` prices what these pools do not price,
   * or only with next to no money in them.
   */
  constructor(
    private readonly provider: Provider,
    factory: Contract | undefined,
    private readonly chainId: bigint,
    poolKeys: (factory: Contract) => Promise<number[]> = async (f) => ((await f.tickSpacings()) as bigint[]).map(Number),
    more: readonly PriceSource[] = [],
    private readonly market?: MarketPrice,
  ) {
    const rest = more.map((source) => ('v4' in source ? v4Reader(source.v4, provider) : source));
    this.sources = factory ? [{ factory, keys: poolKeys }, ...rest] : rest;
    const known = KNOWN[chainId.toString()];
    this.gasInEth = known !== undefined;
    this.gasIsToken = chainInfo(chainId)?.gasToken !== undefined;
    this.main = new Set(knownTokens(chainId.toString()));
    const hubs = HUBS[chainId.toString()];
    this.hubs = hubs ? [...hubs, ...(known?.others ?? [])].map((address) => getAddress(address)) : [];
    const anchors = known ?? ANCHORS[chainId.toString()];
    if (anchors) {
      this.weth = getAddress(anchors.weth);
      for (const address of anchors.stables) this.stables.add(getAddress(address));
    }
  }

  /** A DEX whose factory did not answer as the oracle was made: its pools count from now on. */
  addSource(source: PriceSource): void {
    this.sources.push('v4' in source ? v4Reader(source.v4, this.provider) : source);
    this.pools.clear();
    this.lookAgain();
  }

  /** "No price" was said without what is known now. */
  private lookAgain(): void {
    this.anchors += 1;
    for (const [token, price] of this.prices) if (price.usd === undefined) this.prices.delete(token);
  }

  /**
   * Whether a token may be a price anchor for its name. Anybody can call a token USDC: counted as a dollar, it would
   * inflate the wallet and give every token traded against it a price. So on the chains of the app only a token its
   * lists know, and for a dollar only one they call a dollar; by the name alone on test chains.
   */
  private mayAnchor(address: string, dollar: boolean): boolean {
    const chain = this.chainId.toString();
    if (this.testChain || !listedTokens(chain).length) return true;
    return dollar ? listedDollar(chain, address) === true : this.main.has(getAddress(address)) || listedToken(chain, address) !== undefined;
  }

  /** Tokens of the managed pools and of the wallet: stablecoins and WETH among them become price anchors. */
  learn(tokens: Token[]): void {
    const before = this.stables.size + (this.weth ? 1 : 0);
    for (const token of tokens) {
      this.tokens.set(token.address, token);
      const symbol = token.symbol.toUpperCase();
      if (STABLE_SYMBOLS.has(symbol) && this.mayAnchor(token.address, true)) this.stables.add(token.address);
      if (WETH_SYMBOLS.has(symbol) && !this.weth && this.mayAnchor(token.address, false)) this.weth = token.address;
    }
    if (this.stables.size + (this.weth ? 1 : 0) === before) return;
    this.lookAgain();
  }

  /** A pool that prices its two tokens besides those found by the usual keys (tokens: WETH for a V4 pool's native coin). */
  learnPool(pool: KnownPool): void {
    const id = ('v4' in pool ? pool.v4 : pool.address).toLowerCase();
    if (this.own.has(id)) return;
    const [token0, token1] = [getAddress(pool.token0), getAddress(pool.token1)];
    const found: FoundPool = 'v4' in pool ? { v4: pool.v4, token0, stateView: new Contract(pool.stateView, V4_STATE_VIEW_ABI, this.provider) } : { address: pool.address, token0, dex: pool.dex };
    this.own.set(id, { found, token1 });
    // a price without this pool may be none at all: looked at again now
    for (const token of [token0, token1]) this.prices.delete(token);
  }

  /** A test chain wears the number of a real one, with tokens of its own: they go by their names there. */
  useNames(): void {
    this.testChain = true;
  }

  /** The same, and this wrapped coin is the anchor (its gas gets a price with it). */
  useWrappedGas(address: string): void {
    this.useNames();
    const weth = getAddress(address);
    if (!this.gasInEth || this.weth === weth) return;
    this.weth = weth;
    this.anchors += 1;
    this.prices.clear();
  }

  /** Address of wrapped ETH, to value gas; undefined on chains not known to pay gas in ETH. */
  get gasWethAddress(): string | undefined {
    return this.gasInEth ? this.weth : undefined;
  }

  isStable(address: string): boolean {
    return this.stables.has(getAddress(address));
  }

  /** One of the chain's main tokens (wrapped gas coin, dollars, large coins): deep pools, a price without doubt. */
  isMain(address: string): boolean {
    return this.main.has(getAddress(address)) || this.isStable(address);
  }

  /** The dollar stablecoins the oracle prices with: the chain's known ones, then those learned (test chains). */
  stableAddresses(): string[] {
    return [...this.stables];
  }

  /**
   * Dollar price of one whole token, undefined if nothing leads to a stablecoin. The pools against all stablecoins and
   * wrapped ETH are asked together (the provider batches the reads); the one with the most money at its price counts,
   * so a forgotten little pool does not set the price of a token that trades elsewhere. Then the pools the app knows
   * (learnPool) against any other token, and for a price with little behind it the market. A price read less than
   * `maxAgeMs` ago is used again (the price orders of the bots ask for fresher ones, from pools only). `doubted`: a pool
   * (address or V4 id, small letters) whose own price is in question: what the others say of the token (MarketPrice).
   */
  async usd(address: string, maxAgeMs = PRICE_TTL_MS, doubted?: string): Promise<number | undefined> {
    const token = getAddress(address);
    if (this.stables.has(token)) return this.stablePrice(token);
    const market: MarketPrice | undefined = maxAgeMs >= PRICE_TTL_MS && this.market ? (asked, maxAge) => this.market!(asked, maxAge, doubted) : undefined;
    const id = priceId(token, doubted);
    const cached = this.prices.get(id);
    if (cached && Date.now() - cached.at < maxAgeMs && (market || !cached.market)) return cached.usd;
    const key = market ? id : `${id} pools`;
    const pending = this.pendingPrices.get(key);
    if (pending) return pending;
    const { anchors } = this;
    const work = this.price(token, maxAgeMs, market, doubted).then((price) => {
      if (price.usd !== undefined || anchors === this.anchors) this.prices.set(id, { ...price, at: Date.now() });
      return price.usd;
    });
    this.pendingPrices.set(key, work);
    try {
      return await work;
    } finally {
      this.pendingPrices.delete(key);
    }
  }

  /**
   * Who kept silent as `usd` found no price last time: the market, a node, one of the DEXes. Undefined: they all answered,
   * and there is none. (Where not even the first DEX answers, `usd` throws.)
   */
  unanswered(address: string, doubted?: string): unknown {
    const cached = this.prices.get(priceId(getAddress(address), doubted));
    return cached?.usd === undefined ? cached?.silent : undefined;
  }

  /** What the two tokens of a pool cost by everybody but that pool: it is no witness to its own price. */
  async elsewhere(pool: string, token0: string, token1: string): Promise<PricesElsewhere> {
    const doubted = pool.toLowerCase();
    // read anew with each question: held against the pool's price of now, one of a minute ago speaks against any quick move
    for (const id of this.prices.keys()) if (id.endsWith(` ${doubted}`)) this.prices.delete(id);
    let silent = false;
    const [usd0, usd1] = await Promise.all(
      [token0, token1].map(async (token) => {
        try {
          const usd = await this.usd(token, undefined, doubted);
          if (usd === undefined && this.unanswered(token, doubted) !== undefined) silent = true;
          return usd;
        } catch {
          silent = true;
          return undefined;
        }
      }),
    );
    return { usd0, usd1, silent };
  }

  /**
   * The price read again because a pool of the token just moved away from the kept one (that lives for a minute). One the
   * market gave stays: the pools have none worth taking.
   */
  async again(address: string): Promise<number | undefined> {
    const cached = this.prices.get(getAddress(address));
    return cached?.market ? cached.usd : this.usd(address, MOVED_MAX_AGE_MS);
  }

  /** The price of a pool with money in it: one found with next to nothing is left out, and the next deepest counts. */
  private async price(token: string, maxAgeMs: number, market: MarketPrice | undefined, doubted?: string): Promise<{ usd: number | undefined; market?: boolean; silent?: unknown }> {
    for (let left = HOLLOW_MAX; left > 0; left--) {
      const { from, ...price } = await this.look(token, maxAgeMs, market, doubted);
      if (!from || (await this.hasMoney(from))) return price;
    }
    return { usd: undefined };
  }

  /**
   * Real money of the quote token in the pool; a chain that does not answer changes nothing. Uniswap V4 keeps the money of
   * all its pools in one place: there a pool is asked whether it would pay so much out. (USDX on BNB Chain stood at 1 $ on
   * 31.12.2026 in a pool with 50 million USDX and 8 cents in it, whose liquidity looked like a billion dollars; it cost 0.74.)
   */
  private async hasMoney({ pool, quote, unit }: NonNullable<Quote['from']>): Promise<boolean> {
    const id = poolKey(pool);
    const known = this.money.get(id);
    if (known && Date.now() - known.at < MONEY_CHECK_MS) return known.enough;
    try {
      const coin = await this.token(quote);
      if (!coin) return true;
      let enough: boolean;
      if ('v4' in pool) {
        if (!pool.key || !pool.quoter) return true;
        const exactAmount = BigInt(Math.ceil((MONEY_USD / unit) * 10 ** coin.decimals));
        const params = { poolKey: pool.key, zeroForOne: getAddress(quote) !== getAddress(pool.token0), exactAmount, hookData: '0x' };
        enough = await pool.quoter.quoteExactOutputSingle!.staticCall(params).then(
          () => true,
          (error: unknown) => {
            if (contractSaysNo(error)) return false;
            throw error;
          },
        );
      } else {
        const held = (await new Contract(quote, ERC20_ABI, this.provider).balanceOf!(pool.address)) as bigint;
        enough = (Number(held) / 10 ** coin.decimals) * unit >= MONEY_USD;
      }
      this.money.set(id, { at: Date.now(), enough });
      return enough;
    } catch {
      return true;
    }
  }

  /** `from`: the pool behind the price, where nobody but itself speaks for it. */
  private async look(token: string, maxAgeMs: number, market: MarketPrice | undefined, doubted?: string): Promise<{ usd: number | undefined; market?: boolean; from?: Quote['from']; silent?: unknown }> {
    const own = [...this.own].flatMap(([id, pool]) => (id === doubted ? [] : [pool]));
    // (who gave no answer is told with a price that is missing, never with one that was found)
    let silent: unknown;
    const quiet = (error: unknown) => {
      if (isNoAnswer(error) || isSilentService(error)) silent = error;
      return undefined;
    };
    // a market that does not answer changes nothing
    const ask = (address: string, maxAge?: number) => (market ? market(address, maxAge).catch(quiet) : Promise.resolve(undefined));
    let failure: unknown;
    let confirmed = false;
    let wordless = false;
    let best = await this.anchored(token, maxAgeMs, true, doubted).catch((error: unknown) => {
      failure = error;
      return undefined;
    });
    if ((!best || best.depth < THIN_USD) && !this.hubs.includes(token)) {
      const quotes = await Promise.all(
        this.hubs.map(async (hub): Promise<Quote | undefined> => {
          const [usd, quote] = await Promise.all([this.anchored(hub, maxAgeMs, true, doubted).catch(quiet), this.bestPrice(token, hub, doubted).catch(quiet)]);
          return usd && quote && inDollars(quote, usd.price);
        }),
      );
      best = deeper([best, ...quotes]);
    }
    if (!best || best.depth < THIN_USD) {
      const quotes = await Promise.all(
        own.map(async ({ found, token1 }): Promise<Quote | undefined> => {
          const other = found.token0 === token ? token1 : token1 === token ? found.token0 : undefined;
          // against a stablecoin or wrapped ETH it is among the pools asked above
          if (!other || this.isAnchor(other)) return undefined;
          // the price of wrapped ETH itself does not wait for one that is found over wrapped ETH
          const usd = (await this.anchored(other, maxAgeMs, token !== this.weth, doubted).catch(quiet))?.price ?? (await ask(other))?.usd;
          if (usd === undefined) return undefined;
          const quote = await this.bestPrice(token, other, doubted).catch(quiet);
          return quote && inDollars(quote, usd);
        }),
      );
      best = deeper([best, ...quotes]);
    }
    if (!best || best.depth < THIN_USD) {
      const quote = await (market ? market(token).then((named) => ((wordless = !named), named), quiet) : undefined);
      // (with dust behind it the pool's price is none, also where it is the market's)
      if (quote && (!best || best.depth < DUST_USD || apart(quote.usd, best.price) > MARKET_AGREES)) return { usd: quote.usd, market: true };
      confirmed = quote !== undefined;
    } else if (!this.main.has(token)) {
      const far = (quote?: MarketQuote) => quote !== undefined && quote.liquidityUsd >= MARKET_LIQUIDITY_USD && apart(quote.usd, best!.price) > MARKET_FAR;
      let quote = await ask(token, MARKET_CHECK_MS);
      if (far(quote)) {
        quote = await ask(token);
        if (far(quote)) return { usd: quote!.usd, market: true };
      }
      confirmed = quote !== undefined && apart(quote.usd, best.price) <= MARKET_FAR;
    }
    // no answer is not "no price": asked again
    if (!best && failure !== undefined) throw failure;
    // a forgotten pool and a market that is silent: no number is better than a wrong one (the app's own positions do count)
    const mine = !doubted && own.some(({ found, token1 }) => found.token0 === token || token1 === token);
    const listed = wordless && best?.from && !('v4' in best.from.pool && V4_UNLISTED.has(`${this.chainId}`));
    const least = mine ? 0 : !doubted || confirmed ? DUST_USD : listed ? THIN_USD : WORD_USD;
    if (!best || best.depth < least) return { usd: undefined, silent: silent ?? this.silentDex(token) };
    return { usd: best.price, ...(best.from && !confirmed && !mine && !this.main.has(token) ? { from: best.from } : {}) };
  }

  /** The error of a DEX that did not say which pools it has of the token (against what prices are read with). */
  private silentDex(token: string): unknown {
    for (const other of [...this.stables, ...(this.weth ? [this.weth] : []), ...this.hubs]) {
      const silent = this.pools.get(pairOf(token, other))?.silent;
      if (silent !== undefined) return silent;
    }
    return undefined;
  }

  /** A dollar, unless the stablecoin watch found that it lost it. */
  private stablePrice(token: string): number {
    return OFF_PEG.get(`${this.chainId}:${token}`) ?? 1;
  }

  /** What a stablecoin costs in another one of the chain, from the pool with the most behind it; undefined without one. */
  async stableRate(address: string): Promise<{ other: string; rate: number } | undefined> {
    const token = getAddress(address);
    const others = [...this.stables].filter((stable) => stable !== token);
    const quotes = await Promise.all(others.map((other) => this.bestPrice(token, other).then((quote) => quote && { other, rate: quote.price, depth: quote.depth, from: quote.from }, () => undefined)));
    const deep = quotes.filter((quote) => quote !== undefined).filter(({ depth }) => depth >= RATE_DEPTH_USD).sort((a, b) => b.depth - a.depth);
    // (a pool may look deep without money in it)
    for (const { other, rate, from } of deep) if (!from || (await this.hasMoney(from))) return { other, rate };
    return undefined;
  }

  /** Found with next to nothing in it a moment ago, and no pool of the app's own positions. */
  private isHollow(pool: FoundPool): boolean {
    const id = poolKey(pool);
    const known = this.money.get(id);
    return known !== undefined && !known.enough && Date.now() - known.at < MONEY_CHECK_MS && !this.own.has(id);
  }

  private isAnchor(token: string): boolean {
    return token === this.weth || this.stables.has(token);
  }

  /** Price and depth in dollars over the pools against the stablecoins and wrapped ETH; an error if one was missing and the rest is thin. */
  private async anchored(token: string, maxAgeMs: number, overWeth = true, doubted?: string): Promise<Quote | undefined> {
    if (this.stables.has(token)) return { price: this.stablePrice(token), depth: Infinity };
    const { weth } = this;
    const ways: Promise<Quote | undefined>[] = [...this.stables].map((stable) =>
      this.bestPrice(token, stable, doubted).then((quote) => quote && inDollars(quote, this.stablePrice(stable))),
    );
    if (overWeth && weth && token !== weth) {
      ways.push(
        Promise.all([this.bestPrice(token, weth, doubted), this.usd(weth, maxAgeMs, doubted)]).then(([quote, usd]) =>
          quote && usd !== undefined ? inDollars(quote, usd) : undefined,
        ),
      );
    }
    const results = await Promise.allSettled(ways);
    const best = deeper(results.map((result) => (result.status === 'fulfilled' ? result.value : undefined)));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed && (!best || best.depth < THIN_USD)) throw failed.reason;
    return best;
  }

  /** Price of `token` in units of `quote` from the pool of the pair with the most liquidity (`doubted`: not this one), and what stands behind it. */
  private async bestPrice(token: string, quote: string, doubted?: string): Promise<Quote | undefined> {
    const [base, other, pools] = await Promise.all([this.token(token), this.token(quote), this.poolsOf(token, quote)]);
    if (!base || !other) return undefined;
    const mine = [...this.own.values()].flatMap(({ found, token1 }) =>
      (found.token0 === token && token1 === quote) || (found.token0 === quote && token1 === token) ? [found] : [],
    );
    const key = poolKey;
    const seen = new Set(pools.map(key));
    const states = await Promise.all(
      [...pools.filter((found) => !this.isHollow(found)), ...mine.filter((found) => !seen.has(key(found)))].filter((found) => key(found) !== doubted).map(async (found) => {
        if ('v4' in found) {
          const [slot0, active] = await Promise.all([found.stateView.getSlot0(found.v4), found.stateView.getLiquidity(found.v4)]);
          return { sqrtPriceX96: slot0.sqrtPriceX96 as bigint, liquidity: active as bigint, pool: found };
        }
        const pool = found.dex ? found.dex.pool(found.address, this.provider) : new Contract(found.address, COMMON_POOL_ABI, this.provider);
        const [slot0, active] = await Promise.all([pool.slot0(), pool.liquidity()]);
        return { sqrtPriceX96: slot0.sqrtPriceX96 as bigint, liquidity: active as bigint, pool: found };
      }),
    );
    let best: { price: number; liquidity: bigint; pool: FoundPool } | undefined;
    for (const { sqrtPriceX96, liquidity, pool } of states) {
      if (liquidity === 0n || (best && liquidity <= best.liquidity)) continue;
      const sqrt = Number(sqrtPriceX96) / 2 ** 96;
      const raw = sqrt * sqrt; // token1 per token0 in raw units
      const baseIs0 = getAddress(pool.token0) === base.address;
      const price = baseIs0
        ? raw * 10 ** (base.decimals - other.decimals)
        : (1 / raw) * 10 ** (base.decimals - other.decimals);
      if (Number.isFinite(price) && price > 0) best = { price, liquidity, pool };
    }
    // L · √price in raw units is the quote side of the pool as if its liquidity went over all prices
    return best && {
      price: best.price,
      depth: (Number(best.liquidity) * Math.sqrt(best.price * 10 ** (other.decimals - base.decimals))) / 10 ** other.decimals,
      from: { pool: best.pool, quote: other.address, unit: 1 },
    };
  }

  /**
   * The pools of a pair in all sources, asked together; remembered for a while. The app runs for weeks: pools are added,
   * and a DEX that did not answer must not be missing until the next start. While a new search fails, the old list stays.
   */
  private poolsOf(a: string, b: string): Promise<FoundPool[]> {
    const key = pairOf(a, b);
    const known = this.pools.get(key);
    if (known && Date.now() < known.until) return known.found;
    const entry: { found: Promise<FoundPool[]>; until: number; silent?: unknown } = { found: Promise.resolve([]), until: Infinity };
    entry.found = this.findPools(a, b).then(
      async ({ pools, silent }) => {
        entry.silent = silent;
        entry.until = Date.now() + (silent === undefined && pools.length ? POOLS_TTL_MS : POOLS_RETRY_MS);
        if (silent === undefined || !known) return pools;
        // a DEX was silent: its pools of last time still count, or a small pool of another one would make the price
        const found = new Set(pools.map(poolKey));
        return [...pools, ...(await known.found.catch(() => [])).filter((pool) => !found.has(poolKey(pool)))];
      },
      (error: unknown) => {
        if (!known) {
          this.pools.delete(key);
          throw error;
        }
        entry.until = Date.now() + POOLS_RETRY_MS;
        entry.silent = error;
        return known.found;
      },
    );
    this.pools.set(key, entry);
    return entry.found;
  }

  private async findPools(a: string, b: string): Promise<{ pools: FoundPool[]; silent?: unknown }> {
    // the factories of V3-style DEXes sort the two tokens of a pool
    const token0 = BigInt(a) < BigInt(b) ? getAddress(a) : getAddress(b);
    const perSource = await Promise.allSettled(
      this.sources.map(async (source): Promise<FoundPool[]> => {
        if ('v4' in source) {
          const weth = this.gasIsToken ? undefined : (source.v4.weth ?? this.weth);
          const keys = candidateKeys(a, b, weth);
          const slots = await Promise.all(keys.map((k) => source.view.getSlot0(poolIdOf(k))));
          return keys.flatMap((k, i) => {
            if ((slots[i]!.sqrtPriceX96 as bigint) === 0n) return [];
            const first = isNativeCurrency(k.currency0) ? getAddress(weth!) : k.currency0;
            return [{ v4: poolIdOf(k), token0: first, stateView: source.view, key: k, ...(source.quoter ? { quoter: source.quoter } : {}) }];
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
    const failed = perSource.find((result) => result.status === 'rejected');
    return {
      pools: perSource.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
      ...(failed ? { silent: failed.reason as unknown } : {}),
    };
  }

  private async token(address: string): Promise<Token | undefined> {
    const kept = this.tokens.get(address);
    if (kept) return kept;
    if (kept === null && Date.now() - (this.noToken.get(address) ?? 0) < NO_TOKEN_MS) return undefined;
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
      this.noToken.set(address, Date.now());
      return undefined;
    }
  }
}

export function factoryContract(address: string, provider: Provider): Contract {
  return new Contract(address, FACTORY_ABI, provider);
}
