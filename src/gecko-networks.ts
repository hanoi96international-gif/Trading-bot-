// GeckoTerminal's address and its names of the app's chains.

export const GECKO_API = 'https://api.geckoterminal.com/api/v2';

/** The chain (id) of each of its networks. */
export const GECKO_NETWORKS: Readonly<Record<string, string>> = {
  eth: '1',
  optimism: '10',
  bsc: '56',
  polygon_pos: '137',
  base: '8453',
  arbitrum: '42161',
  avax: '43114',
  robinhood: '4663',
  hyperevm: '999',
  unichain: '130',
  ink: '57073',
  'x-layer': '196',
  mantle: '5000',
  arc: '5042',
};

/**
 * Chains DexScreener knows, but none of their pools of Uniswap V4 (31.12.2026: of the 30 with the most trading not one on
 * each of these, all 30 everywhere else): GeckoTerminal names them.
 */
export const V4_UNLISTED: ReadonlySet<string> = new Set(['10', '137', '42161']);

const NETWORK_OF = new Map(Object.entries(GECKO_NETWORKS).map(([network, chainId]) => [chainId, network]));

/** Its network of a chain; undefined where it does not know the chain. */
export const geckoNetwork = (chainId: string): string | undefined => NETWORK_OF.get(chainId);
