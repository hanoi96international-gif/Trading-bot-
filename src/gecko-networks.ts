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

const NETWORK_OF = new Map(Object.entries(GECKO_NETWORKS).map(([network, chainId]) => [chainId, network]));

/** Its network of a chain; undefined where it does not know the chain. */
export const geckoNetwork = (chainId: string): string | undefined => NETWORK_OF.get(chainId);
