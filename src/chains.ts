// The chains of the app: those Aero (aero.xyz) runs on, and further EVM chains of the other DEXes (Uniswap,
// PancakeSwap, SushiSwap). Aero's position manager, router and quoter have the same address on all of its chains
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
  /** The public node for the state of yesterday, where `rpcUrl` takes half a minute for it (src/pool-books.ts). */
  pastRpcUrl?: string;
  /** Block explorer, transactions under /tx/<hash>. */
  explorer: string;
  /** Token the chain pays gas in. */
  gasSymbol: string;
  /** Where the coin the chain pays gas in is itself an ERC-20 token at this address (Arc's USDC): there is nothing to wrap. */
  gasToken?: string;
  /** Below this balance (whole gas tokens) the wallet may soon not pay the gas of a rebalance. */
  lowBalance: string;
  /** Highest base fee in gwei for a rebalance by default (0: no limit). */
  maxGasGwei: number;
  /** Aero runs on the chain (default); false for chains of the other DEXes only. */
  aero?: boolean;
  /**
   * Most gas one transaction may ask for, where a block holds little: nodes refuse more ("exceeds block gas limit").
   * Undefined: blocks hold far more than any transaction of the app needs.
   */
  txGasLimit?: number;
  /**
   * Most gas one transaction may ask for once its sender moved to the chain's big blocks (HyperEVM: HyperCore's
   * action evmUserModify; every transaction of that sender then waits for a big block).
   */
  bigBlockGasLimit?: number;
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
    // (the second address of Ink's documentation, rpc-qnd.inkonchain.com, is switched off: 1 January 2027)
    fallbackRpcUrls: ['https://ink.drpc.org'],
    explorer: 'https://explorer.inkonchain.com',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
  },
  {
    id: '56',
    name: 'BNB Chain',
    rpcUrl: 'https://bsc-rpc.publicnode.com',
    fallbackRpcUrls: ['https://bsc-dataseed.bnbchain.org', 'https://1rpc.io/bnb'],
    explorer: 'https://bscscan.com',
    gasSymbol: 'BNB',
    lowBalance: '0.003',
    maxGasGwei: 3,
    aero: false,
  },
  {
    id: '137',
    name: 'Polygon',
    rpcUrl: 'https://polygon-bor-rpc.publicnode.com',
    fallbackRpcUrls: ['https://polygon.drpc.org', 'https://1rpc.io/matic'],
    explorer: 'https://polygonscan.com',
    gasSymbol: 'POL',
    lowBalance: '2',
    maxGasGwei: 500,
    aero: false,
  },
  {
    id: '43114',
    name: 'Avalanche',
    rpcUrl: 'https://avalanche-c-chain-rpc.publicnode.com',
    fallbackRpcUrls: ['https://api.avax.network/ext/bc/C/rpc', 'https://1rpc.io/avax/c'],
    pastRpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    explorer: 'https://snowtrace.io',
    gasSymbol: 'AVAX',
    lowBalance: '0.02',
    maxGasGwei: 25,
    aero: false,
  },
  {
    id: '130',
    name: 'Unichain',
    rpcUrl: 'https://mainnet.unichain.org',
    fallbackRpcUrls: ['https://unichain-rpc.publicnode.com'],
    explorer: 'https://uniscan.xyz',
    gasSymbol: 'ETH',
    lowBalance: '0.0005',
    maxGasGwei: 1,
    aero: false,
  },
  {
    // X Layer (OKX): Uniswap V3 and V4 with the wrapped xStocks (wQQQx, wSPYx …); gas in OKB
    id: '196',
    name: 'X Layer',
    rpcUrl: 'https://rpc.xlayer.tech',
    fallbackRpcUrls: ['https://xlayerrpc.okx.com'],
    explorer: 'https://www.oklink.com/xlayer',
    gasSymbol: 'OKB',
    lowBalance: '0.002',
    maxGasGwei: 1,
    aero: false,
  },
  {
    // Mantle: Fluxion (a Uniswap V3 copy) with the wrapped xStocks; gas in MNT, whose gwei are not comparable with
    // those of the ETH chains (about 50 gwei of MNT on 17.12.2026, a fraction of a cent per transaction)
    id: '5000',
    name: 'Mantle',
    rpcUrl: 'https://rpc.mantle.xyz',
    fallbackRpcUrls: ['https://mantle-rpc.publicnode.com'],
    explorer: 'https://mantlescan.xyz',
    gasSymbol: 'MNT',
    lowBalance: '1',
    maxGasGwei: 0,
    aero: false,
  },
  {
    // HyperEVM (Hyperliquid's EVM): Project X, HyperSwap V3 and Ramses V3; gas in HYPE (base fee 0.1 gwei on
    // 17.12.2026, a HYPE was worth about 65 $). Its small blocks (one a second) hold 3 million gas, and the nodes
    // refuse a transaction asking for more unless its sender moved to the big blocks (30 million, one a minute). A
    // Ramses position that has not been touched for a while needs nearly all of it to be withdrawn (2.9 million on
    // 18.12.2026). rpc.hyperliquid.xyz limits the requests per minute and sometimes answers "invalid block height"
    // for the block it has just named; both RPCs allow state overrides (the quoter of Project X and HyperSwap is code
    // of the app, src/swap-quoter.ts).
    id: '999',
    name: 'HyperEVM',
    rpcUrl: 'https://rpc.hyperliquid.xyz/evm',
    fallbackRpcUrls: ['https://rpc.hypurrscan.io'],
    explorer: 'https://hyperevmscan.io',
    gasSymbol: 'HYPE',
    lowBalance: '0.02',
    maxGasGwei: 20,
    aero: false,
    txGasLimit: 3_000_000,
    bigBlockGasLimit: 30_000_000,
  },
  {
    // gas is paid in USDC; its base fee is not comparable with the gwei of the ETH chains
    id: '5042',
    name: 'Arc',
    rpcUrl: 'https://rpc.mainnet.arc.io',
    fallbackRpcUrls: ['https://rpc.quicknode.mainnet.arc.io', 'https://rpc.blockdaemon.mainnet.arc.io', 'https://rpc.drpc.mainnet.arc.io'],
    explorer: 'https://explorer.arc.io',
    gasSymbol: 'USDC',
    gasToken: '0x3600000000000000000000000000000000000000',
    lowBalance: '0.5',
    maxGasGwei: 0,
  },
];

/** The chains Aero runs on. */
export const AERO_CHAINS: readonly ChainInfo[] = CHAINS.filter((chain) => chain.aero !== false);

/** The chain with this id, or undefined for chains the app does not know (local test chains). */
export function chainInfo(id: bigint | string): ChainInfo | undefined {
  const key = id.toString();
  return CHAINS.find((chain) => chain.id === key);
}

/** Relay's id of Solana: the app keeps Solana's transfers (bridge) in the same history as the EVM chains'. */
export const SOLANA_RELAY_ID = '792703809';
/** Relay's id of HyperCore (Hyperliquid's own chain under HyperEVM): transfers and swaps there in the history. */
export const HYPERCORE_ID = '1337';

export function chainLabel(id: bigint | string): string {
  const key = String(id);
  // ('solana': as the lists of funds and pools write it, RWA_SOLANA)
  return chainInfo(id)?.name ?? (key === SOLANA_RELAY_ID || key === 'solana' ? 'Solana' : key === HYPERCORE_ID ? 'HyperCore' : `Chain ${id}`);
}

/** Block explorer of a chain of the app, or Solscan for Solana. */
export function explorerOf(id: string): string | undefined {
  return chainInfo(id)?.explorer ?? (id === SOLANA_RELAY_ID ? 'https://solscan.io' : undefined);
}
