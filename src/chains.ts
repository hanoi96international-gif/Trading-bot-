// The chains Aero (aero.xyz) runs on. Position manager, router and quoter have the same address on all of them
// (see config.ts); deployment-addresses/cl-*.json and leaf-*.json of github.com/dromos-labs/metadex-slipstream-public
// and github.com/dromos-labs/metadex-public. Chain ids, public RPCs and explorers from github.com/ethereum-lists/chains.

export interface ChainInfo {
  /** Chain id in decimal. */
  id: string;
  name: string;
  /** Public RPC; an own one (Alchemy, QuickNode …) is more reliable and can be set in the app. */
  rpcUrl: string;
  /**
   * Further public RPCs of well-known operators: used for a while when the first one limits the requests (HTTP 429)
   * or fails. The app checks their chain id before it uses one.
   */
  fallbackRpcUrls?: readonly string[];
  /** Block explorer, transactions under /tx/<hash>. */
  explorer: string;
  /** Token the chain pays gas in. */
  gasSymbol: string;
  /** Below this balance (whole gas tokens) the wallet may soon not pay the gas of a rebalance. */
  lowBalance: string;
  /** Highest base fee in gwei for a rebalance by default (0: no limit). */
  maxGasGwei: number;
}

export const CHAINS: readonly ChainInfo[] = [
  {
    id: '8453',
    name: 'Base',
    rpcUrl: 'https://mainnet.base.org',
    fallbackRpcUrls: ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://1rpc.io/base'],
    explorer: 'https://basescan.org',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    id: '1',
    name: 'Ethereum',
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    fallbackRpcUrls: ['https://eth.drpc.org', 'https://1rpc.io/eth'],
    explorer: 'https://etherscan.io',
    gasSymbol: 'ETH',
    lowBalance: '0.005',
    maxGasGwei: 5,
  },
  {
    id: '4663',
    name: 'Robinhood Chain',
    rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
    explorer: 'https://robinhoodchain.blockscout.com',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    id: '42161',
    name: 'Arbitrum',
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    fallbackRpcUrls: ['https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org', 'https://1rpc.io/arb'],
    explorer: 'https://arbiscan.io',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    id: '10',
    name: 'OP Mainnet',
    rpcUrl: 'https://mainnet.optimism.io',
    fallbackRpcUrls: ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org', 'https://1rpc.io/op'],
    explorer: 'https://optimistic.etherscan.io',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    id: '57073',
    name: 'Ink',
    rpcUrl: 'https://rpc-gel.inkonchain.com',
    fallbackRpcUrls: ['https://rpc-qnd.inkonchain.com'],
    explorer: 'https://explorer.inkonchain.com',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    // gas is paid in USDC; its base fee is not comparable with the gwei of the ETH chains
    id: '5042',
    name: 'Arc',
    rpcUrl: 'https://rpc.mainnet.arc.io',
    explorer: 'https://explorer.arc.io',
    gasSymbol: 'USDC',
    lowBalance: '0.5',
    maxGasGwei: 0,
  },
];

/** The chain with this id, or undefined for chains Aero does not run on (local test chains). */
export function chainInfo(id: bigint | string): ChainInfo | undefined {
  const key = id.toString();
  return CHAINS.find((chain) => chain.id === key);
}

export function chainLabel(id: bigint | string): string {
  return chainInfo(id)?.name ?? `Chain ${id}`;
}
