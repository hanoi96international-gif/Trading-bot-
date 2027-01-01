const NODES: Record<string, string[]> = {
  '1': ['https://ethereum-rpc.publicnode.com', 'https://1rpc.io/eth'], '10': ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io'], '56': ['https://bsc-rpc.publicnode.com'], '137': ['https://polygon-bor-rpc.publicnode.com'], '8453': ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'], '42161': ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'], '43114': ['https://avalanche-c-chain-rpc.publicnode.com'],
  '4663': ['https://rpc.mainnet.chain.robinhood.com'], '999': ['https://hyperliquid.drpc.org', 'https://rpc.hyperliquid.xyz/evm'], '130': ['https://unichain-rpc.publicnode.com'], '57073': ['https://rpc-gel.inkonchain.com'], '196': ['https://rpc.xlayer.tech'], '5000': ['https://mantle-rpc.publicnode.com'], '5042': ['https://rpc.mainnet.arc.io'],
};
export const rpcUrls = (chainId: string) => NODES[chainId]!;
