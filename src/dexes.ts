// The DEXes the bot can manage positions on, and their contracts per chain. Aero (aero.xyz, Metadex Slipstream)
// has the same addresses on all of its chains (config.ts); Uniswap V3 has its own per chain
// (docs.uniswap.org/contracts/v3/reference/deployments, checked on-chain: position manager, router and quoter
// belong to the same factory). PancakeSwap V3 has the same addresses on Ethereum, Base and Arbitrum: factory, pool
// deployer, position manager and QuoterV2 from its SDK (npm @pancakeswap/v3-sdk 3.10.4 and smart-router 7.8.1), the
// V3 SwapRouter from deployments/eth.json and bscMainnet.json of github.com/pancakeswap/pancake-v3-contracts (one
// deterministic deployment: every other contract has the same address on all these chains). The bot checks at the
// start that router and position manager belong to the same factory.
import { AERO_METAQUOTER, AERO_POSITION_MANAGER, AERO_SWAP_ROUTER } from './config.ts';
import { CHAINS } from './chains.ts';

export type DexId = 'aero' | 'uniswap-v3' | 'pancake-v3';

export const DEX_IDS: readonly DexId[] = ['aero', 'uniswap-v3', 'pancake-v3'];

/** The DEXes besides Aero (tab "DEXe" of the app). */
export const OTHER_DEX_IDS: readonly DexId[] = ['uniswap-v3', 'pancake-v3'];

export interface DexContracts {
  positionManager: string;
  swapRouter: string;
  quoter: string;
}

export interface DexInfo {
  id: DexId;
  name: string;
  /** Web app of the DEX: opened in the built-in browser (its wallet works there). */
  url: string;
  /** Pools have a gauge: staked positions earn the reward token instead of fees. */
  gauges: boolean;
  /** Contracts by chain id (decimal). */
  chains: Record<string, DexContracts>;
}

const AERO_CONTRACTS: DexContracts = {
  positionManager: AERO_POSITION_MANAGER,
  swapRouter: AERO_SWAP_ROUTER,
  quoter: AERO_METAQUOTER,
};

/** Ethereum, Arbitrum and OP Mainnet share the addresses of the first deployment. */
const UNISWAP_V3_MAIN: DexContracts = {
  positionManager: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', // SwapRouter02
  quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', // QuoterV2
};

const PANCAKE_V3: DexContracts = {
  positionManager: '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364',
  swapRouter: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
  quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
};

export const DEXES: Record<DexId, DexInfo> = {
  aero: {
    id: 'aero',
    name: 'Aero',
    url: 'https://aero.xyz',
    gauges: true,
    chains: Object.fromEntries(CHAINS.map((chain) => [chain.id, AERO_CONTRACTS])),
  },
  'uniswap-v3': {
    id: 'uniswap-v3',
    name: 'Uniswap V3',
    url: 'https://app.uniswap.org',
    gauges: false,
    chains: {
      '8453': {
        positionManager: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
        swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
        quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
      },
      '1': UNISWAP_V3_MAIN,
      '42161': UNISWAP_V3_MAIN,
      '10': UNISWAP_V3_MAIN,
    },
  },
  'pancake-v3': {
    id: 'pancake-v3',
    name: 'PancakeSwap V3',
    url: 'https://pancakeswap.finance',
    gauges: false,
    chains: { '8453': PANCAKE_V3, '1': PANCAKE_V3, '42161': PANCAKE_V3 },
  },
};

export function dexInfo(id: DexId | undefined): DexInfo {
  return DEXES[id ?? 'aero'] ?? DEXES.aero;
}

export function isDexId(value: unknown): value is DexId {
  return typeof value === 'string' && (DEX_IDS as readonly string[]).includes(value);
}

/** Chains (decimal ids) on which the bot can manage positions of this DEX. */
export function dexChainIds(id: DexId): string[] {
  return Object.keys(DEXES[id].chains);
}

export function dexContracts(id: DexId, chainId: string): DexContracts | undefined {
  return DEXES[id].chains[chainId];
}
