// The DEXes the bot can manage positions on, and their contracts per chain. Aero (aero.xyz, Metadex Slipstream)
// has the same addresses on all of its chains (config.ts); Uniswap V3 has its own per chain
// (docs.uniswap.org/contracts/v3/reference/deployments, checked on-chain: position manager, router and quoter
// belong to the same factory). PancakeSwap V3 has the same addresses on Ethereum, Base and Arbitrum: factory, pool
// deployer, position manager and QuoterV2 from its SDK (npm @pancakeswap/v3-sdk 3.10.4 and smart-router 7.8.1), the
// V3 SwapRouter from deployments/eth.json and bscMainnet.json of github.com/pancakeswap/pancake-v3-contracts (one
// deterministic deployment: every other contract has the same address on all these chains). SushiSwap V3 is a fork
// of Uniswap V3 with the first SwapRouter (deadline in the parameters), addresses from github.com/sushiswap/sushiswap
// (packages/sushi config). Uniswap V4 (one PoolManager per chain, positions at its PositionManager, swaps through the
// UniversalRouter, approvals through Permit2) from docs.uniswap.org/contracts/v4/deployments. Every address here was
// checked on-chain (December 2026): position manager, router and quoter answer with the same factory or pool
// manager. The bot checks the same at the start. QuickSwap V3 (Polygon) and Camelot V3 (Arbitrum) run on Algebra:
// one pool per pair with a dynamic fee (src/dex-adapter.ts); addresses from their docs and the Algebra deployments,
// checked on-chain the same way (December 2026). Pharaoh V3 (Avalanche) is a fork of Ramses V3: pools keyed by
// tick spacing like Aero, no factory() at the position manager and router (deployer() leads to it), rewards paid to
// the position itself without staking; addresses from github.com/PharaohExchange/pharaoh-docs-main, checked
// on-chain (December 2026): position manager, SwapRouter and QuoterV2 report the same pool deployer, whose factory
// knows the pools. Blackhole CLMM (Avalanche) and Thena Integral (BSC) run on Algebra Integral 1.2: pools of the
// factory's default deployer or of custom deployers (Blackhole: one per tick spacing), the deployer goes into mint,
// router and quoter; all swap fees go to the voters, positions earn the reward token by eternal farming while they
// stay in the wallet (src/algebra-farming.ts). Addresses found on-chain from the position managers and the deployers'
// contracts (December 2026): position manager, SwapRouter and QuoterV2 report the same factory and pool deployer.
// up. (up33.io, Robinhood Chain) is a fork of the first Aerodrome Slipstream: pools keyed by tick spacing, classic
// gauges that pay UP at a fixed rate (rewardRate, periodFinish) without a minimum stake time; its contracts were
// found from the deployer's nonces and checked on-chain (December 2026): all report the same factory. Ramses V3
// (ramses.xyz, Robinhood Chain) is Pharaoh's code (github.com/RamsesExchange/ramses-v3-contracts): position manager
// 0x2eBd…6590 and SwapRouter 0xFCBB…D2Ae report the pool deployer 0x4b37…Dca9, whose factory 0xE0c4…54A8 knows the
// pools (their addresses follow the source's init code hash); its voter is 0, so no rewards. It has no quoter on the
// chain: quotes run the code of src/swap-quoter.ts in eth_call (December 2026). On HyperEVM Ramses V3 has the same
// contracts with a QuoterV2 and a voter whose gauges pay RAM to the positions (like Pharaoh's PHAR). Project X and
// HyperSwap V3 (HyperEVM) are copies of Uniswap V3 with the first SwapRouter; their routers were found from the
// senders of their pools' Swap events (both report their factory and WHYPE), neither has a quoter on the chain
// (HyperSwap's app quotes through its own server), so quotes run the code of src/swap-quoter.ts (December 2026). Nest CL
// (HyperEVM) is a ve(3,3) DEX on Algebra Integral pools with the position manager and router of Algebra 1.x; all swap
// fees of its pools with emissions go to the voters, NEST is paid for the whole wallet (src/nest.ts). KittenSwap
// (HyperEVM) runs on Algebra Integral 1.2 like Thena: its farms run on the default pools (one per pair, all swap fees
// to the voters) and pay KITTEN by eternal farming; position manager and farming center from the farm of a pool, the
// SwapRouter from the senders of the pools' Swap events (it reports the factory, the pool deployer and WHYPE). No
// quoter was found on the chain: quotes run the code of src/swap-quoter.ts, which answers Algebra's callback (December
// 2026). Supernova CL (Ethereum) runs on Algebra Integral 1.2 like Blackhole: no default pools, one custom deployer per
// tick spacing (found from all positions of its position manager), farms pay NOVA by eternal farming, the SwapRouter from
// the senders of the pools' Swap events; no quoter on the chain either (December 2026). Alandale (Robinhood Chain) is
// built like Nest: Algebra Integral pools (one per pair) with the position manager and router of Algebra 1.x (found
// from the Mint and Swap events of its pools; both report the factory), all swap fees of the pools with a gauge go to
// the voters, LUTE is paid for the whole wallet by a GaugeRewarder against the signature of Alandale's server
// (src/nest.ts); no quoter on the chain (December 2026). CommunityV3 (Ethereum, since September 2026) is Uniswap V3 as it
// is: compared byte by byte with Uniswap's own contracts on 31.12.2026, the only difference is the address of the factory,
// whose owner is the zero address, so nobody can turn on a share for the protocol or add fee tiers. Agni (Mantle) is
// PancakeSwap V3's code without a MasterChef. The first Aerodrome (Base: three factories, each with its own position
// manager, router and quoter) and Velodrome (OP Mainnet, Ink, Unichain) became aero.xyz in autumn 2026: their pools go on,
// their gauges have paid nothing since 22.10.2026, and with that no pool holds back a part of the fees any more. The
// contracts of both were found from the Mint and Swap events of their pools and the nonces of their deployers and checked on
// the chain (31.12.2026: each reports its factory); the four position managers and the four routers of Aerodrome and
// Velodrome differ in the addresses built into them only.
import { AERO_METAQUOTER, AERO_POSITION_MANAGER, AERO_SWAP_ROUTER } from './config.ts';
import { AERO_CHAINS } from './chains.ts';
import { SWAP_QUOTER_ADDRESS } from './swap-quoter.ts';

export type DexId =
  | 'aero'
  | 'uniswap-v3'
  | 'uniswap-v4'
  | 'pancake-v3'
  | 'sushi-v3'
  | 'quickswap-v3'
  | 'camelot-v3'
  | 'pharaoh-v3'
  | 'blackhole-clmm'
  | 'thena-integral'
  | 'up'
  | 'ramses-v3'
  | 'fluxion'
  | 'project-x'
  | 'hyperswap-v3'
  | 'nest-cl'
  | 'kittenswap'
  | 'hybra'
  | 'supernova-cl'
  | 'alandale'
  | 'community-v3'
  | 'agni'
  | 'aerodrome'
  | 'aerodrome-2'
  | 'aerodrome-3'
  | 'velodrome'
  | 'fables';

export const DEX_IDS: readonly DexId[] = [
  'aero',
  'uniswap-v3',
  'uniswap-v4',
  'pancake-v3',
  'sushi-v3',
  'quickswap-v3',
  'camelot-v3',
  'pharaoh-v3',
  'blackhole-clmm',
  'thena-integral',
  'up',
  'ramses-v3',
  'fluxion',
  'project-x',
  'hyperswap-v3',
  'nest-cl',
  'kittenswap',
  'hybra',
  'supernova-cl',
  'alandale',
  'community-v3',
  'agni',
  'aerodrome',
  'aerodrome-2',
  'aerodrome-3',
  'velodrome',
  'fables',
];

/**
 * The DEXes whose positions the bot manages: the V3-style position managers, Uniswap V4 (pools without hook;
 * src/uniswap-v4.ts) and Fables (V4 pools whose hook keeps the positions, src/fables.ts).
 */
export const BOT_DEX_IDS: readonly DexId[] = DEX_IDS;

export interface DexContracts {
  positionManager: string;
  /** Uniswap V4: the UniversalRouter. */
  swapRouter: string;
  quoter: string;
  /** Uniswap V4 only: the singleton that holds all pools, and the lens to read them. */
  poolManager?: string;
  stateView?: string;
  /**
   * Token the gauges pay to the positions themselves (Pharaoh: PHAR), or the farms pay to farmed positions
   * (Blackhole: BLACK, Thena: THE).
   */
  rewardToken?: string;
  /**
   * Algebra farming: the bonus token of the farms (Blackhole: BLACK again, Thena and KittenSwap: the wrapped gas coin),
   * to find a farm's key.
   */
  bonusRewardToken?: string;
  /**
   * PancakeSwap V3: the MasterChef V3 that farms positions for CAKE (the NFT lies in it while farmed, see
   * src/masterchef.ts). rewardToken is then CAKE of the chain.
   */
  masterChef?: string;
}

/** Permit2 (Uniswap): the same address on every chain. */
export const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

export interface DexInfo {
  id: DexId;
  name: string;
  /**
   * One DEX may have several sets of contracts on a chain (the first Aerodrome made a new factory twice). Each has an id of
   * its own, for a position's number and a pool's tick spacing only mean something at one of them; the app shows them as
   * one: the DEX this one belongs to.
   */
  partOf?: DexId;
  /** Web app of the DEX: opened in the built-in browser (its wallet works there). */
  url: string;
  /**
   * Positions can be staked: in Aero's gauges, or in the farms of Algebra Integral (farming). Staked positions earn
   * the reward token instead of fees.
   */
  gauges: boolean;
  /**
   * Symbol of the reward token of a farm (BLACK, THE, CAKE): staking is called farming. Algebra farming: the position
   * stays in the wallet (src/algebra-farming.ts); MasterChef (masterChef): the NFT lies in the MasterChef. Unset for
   * Aero's gauges.
   */
  farming?: string;
  /**
   * PancakeSwap V3: the farm is the MasterChef V3 of the chain (DexContracts.masterChef). A farmed position still
   * earns its swap fees, on top of CAKE.
   */
  masterChef?: boolean;
  /**
   * Symbol of the token a gauge pays to the positions themselves, without staking (Pharaoh: PHAR); the bot collects
   * it together with the fees.
   */
  positionRewards?: string;
  /**
   * Nest: the rewards (positionRewards) are paid for the whole wallet, not by the position: Nest's server counts what
   * the wallet's positions earned while in range, its GaugeRewarder pays them against the server's signature
   * (src/nest.ts). The bot claims them before a rebalance or compound like Aero's rewards.
   */
  walletRewards?: boolean;
  /** Symbol of the token the gauges pay to staked positions, when it is not AERO (up.: UP, Fables: FABLES). */
  gaugeReward?: string;
  /**
   * Fables: positions are ranges in the ledger of a V4 hook (ERC-6909 shares, no NFT); staked shares stay in the
   * wallet, FABLES come from the emission stream for the whole wallet (src/fables.ts).
   */
  ledger?: boolean;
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

/**
 * PancakeSwap's MasterChef V3 and CAKE per chain. Checked on-chain 18.12.2026: nonfungiblePositionManager() is the
 * position manager above, CAKE() the token; BNB Chain and Ethereum from the deployments of pancake-v3-contracts,
 * Base and Arbitrum through pool.lmPool().masterChef(). Farms run only where a pool has allocation points (December
 * 2026: BNB Chain, 54 pools; Ethereum, Base and Arbitrum ended on 15.11.2026, totalAllocPoint 0).
 */
export const PANCAKE_MASTERCHEFS: Record<string, { masterChef: string; cake: string }> = {
  '56': { masterChef: '0x556B9306565093C855AEA9AE92A594704c2Cd59e', cake: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82' },
  '1': { masterChef: '0x556B9306565093C855AEA9AE92A594704c2Cd59e', cake: '0x152649eA73beAb28c5b49B26eb48f7EAD6d4c898' },
  '8453': { masterChef: '0xC6A2Db661D5a5690172d8eB0a7DEA2d3008665A3', cake: '0x3055913c90Fcc1A6CE9a358911721eEb942013A1' },
  '42161': { masterChef: '0x5e09ACf80C0296740eC5d6F643005a4ef8DaA694', cake: '0x1b896893dfc86bb67Cf57767298b9073D2c1bA2c' },
};

function pancake(chainId: string): DexContracts {
  const { masterChef, cake } = PANCAKE_MASTERCHEFS[chainId]!;
  return { ...PANCAKE_V3, masterChef, rewardToken: cake };
}

/** The first Velodrome on the chains it came to after OP Mainnet: the same addresses on each. */
const VELODROME_NEXT: DexContracts = {
  positionManager: '0x991d5546C4B442B4c5fdc4c8B8b8d131DEB24702',
  swapRouter: '0x63951637d667f23D5251DEdc0f9123D22d8595be',
  quoter: '0x3FA596fAC2D6f7d16E01984897Ac04200Cb9cA05',
};

/** SushiSwap V3: QuoterV2 has the same address on most chains. */
const SUSHI_QUOTER = '0xb1E835Dc2785b52265711e17fCCb0fd018226a6e';

function v4(poolManager: string, positionManager: string, stateView: string, quoter: string, universalRouter: string): DexContracts {
  return { poolManager, positionManager, stateView, quoter, swapRouter: universalRouter };
}

export const DEXES: Record<DexId, DexInfo> = {
  aero: {
    id: 'aero',
    name: 'Aero',
    url: 'https://aero.xyz',
    gauges: true,
    chains: Object.fromEntries(AERO_CHAINS.map((chain) => [chain.id, AERO_CONTRACTS])),
  },
  up: {
    id: 'up',
    name: 'Up',
    url: 'https://www.up33.io',
    gauges: true,
    gaugeReward: 'UP',
    chains: {
      // up. (up33.io), a fork of the first Aerodrome Slipstream. Factory 0x1ac9…B7F3 (tick spacings 1, 10, 50, 60,
      // 100, 200, 2000), voter 0x7F74…32a7, gauge factory 0x6Bdf…8863, WETH9 0x0Bd7…AD73; the deployer's contracts
      // 49 (position manager), 57 (QuoterV2) and 58 (SwapRouter) by nonce, all with factory() = the factory
      '4663': {
        positionManager: '0x07F44c47743A2f36414A82b9F558ECFCf0EEdCEf',
        swapRouter: '0xC062b870E813fcA720f1e002c234369Ab3aB9415',
        quoter: '0x03983AB2C057a2eac211ff01738a1e49ff325B49',
        rewardToken: '0x57C0E45cB534413D1C20A4240955d6bB250BB4F1', // UP
      },
    },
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
      '137': UNISWAP_V3_MAIN,
      '56': {
        positionManager: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
        swapRouter: '0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2',
        quoter: '0x78D78E420Da98ad378D7799bE8f4AF69033EB077',
      },
      '43114': {
        positionManager: '0x655C406EBFa14EE2006250925e54ec43AD184f8B',
        swapRouter: '0xbb00FF08d01D300023C629E8fFfFcb65A5a578cE',
        quoter: '0xbe0F5544EC67e9B3b2D979aaA43f18Fd87E6257F',
      },
      // Robinhood Chain (Uniswap's deployments list, checked on-chain: factory 0x1f7d…2EfA for all three,
      // SwapRouter02 with factoryV2, WETH9 0x0Bd7…AD73)
      '4663': {
        positionManager: '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3',
        swapRouter: '0xCaf681a66D020601342297493863E78C959E5cb2',
        quoter: '0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7',
      },
      // Unichain (checked on-chain: factory 0x1F98…0003 for all three, SwapRouter02 with factoryV2, WETH9 0x4200…0006)
      '130': {
        positionManager: '0x943e6e07a7E8E791dAFC44083e54041D743C46E9',
        swapRouter: '0x73855d06DE49d0fe4A9c42636Ba96c62da12FF9C',
        quoter: '0x385A5cf5F83e99f7BB2852b6A19C3538b9FA7658',
      },
      // Ink (deployments/57073.md, checked on-chain 17.12.2026: factory 0x6408…3424 for all three, SwapRouter02 with
      // factoryV2 0 (no V2 there), WETH9 0x4200…0006)
      '57073': {
        positionManager: '0xC0836E5B058BBE22ae2266e1AC488A1A0fD8DCE8',
        swapRouter: '0x177778F19E89dD1012BdBe603F144088A95C4B53',
        quoter: '0x96b572D2d880cf2Fa2563651BD23ADE6f5516652',
      },
      // X Layer (github.com/Uniswap/contracts deployments/196.md, checked on-chain 17.12.2026: factory 0x4B2a…6804
      // for all three, SwapRouter02 with factoryV2 0xDf38…7E95, WETH9 = WOKB 0xe538…9b2b)
      '196': {
        positionManager: '0x315e413a11ab0df498ef83873012430ca36638ae',
        swapRouter: '0x4f0c28f5926afda16bf2506d5d9e57ea190f9bca',
        quoter: '0xd1b797d92d87b688193a2b976efc8d577d204343',
      },
      // HyperEVM and Arc (deployments/999.md and 5042.md, made in September and May 2026; checked on-chain 31.12.2026:
      // factory 0xf0db…3918 for all three; WETH9 is WHYPE on HyperEVM, Arc has no wrapped coin: its own one is USDC)
      '999': {
        positionManager: '0x39654a85a4c05127f5fd6ed22caec077a0fb1377',
        swapRouter: '0x7adf4701abcdbc5dcf5cb58b526f897e048f0d11',
        quoter: '0x7dfd4f31be6814d2906bde155c3e1b146eac1468',
      },
      '5042': {
        positionManager: '0x39654a85a4c05127f5fd6ed22caec077a0fb1377',
        swapRouter: '0x53bf6b0684ec7ef91e1387da3d1a1769bc5a6f77',
        quoter: '0x7dfd4f31be6814d2906bde155c3e1b146eac1468',
      },
    },
  },
  'uniswap-v4': {
    id: 'uniswap-v4',
    name: 'Uniswap V4',
    url: 'https://app.uniswap.org',
    gauges: false,
    chains: {
      '1': v4(
        '0x000000000004444c5dc75cB358380D2e3dE08A90',
        '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e',
        '0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227',
        '0x52F0E24D1c21C8A0cB1e5a5dD6198556BD9E1203',
        '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
      ),
      '8453': v4(
        '0x498581fF718922c3f8e6A244956aF099B2652b2b',
        '0x7C5f5A4bBd8fD63184577525326123B519429bDc',
        '0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71',
        '0x0d5e0F971ED27FBfF6c2837bf31316121532048D',
        '0x6fF5693b99212Da76ad316178A184AB56D299b43',
      ),
      '42161': v4(
        '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
        '0xd88F38F930b7952f2DB2432Cb002E7abbF3dD869',
        '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990',
        '0x3972C00f7ed4885e145823eb7C655375d275A1C5',
        '0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3',
      ),
      '10': v4(
        '0x9a13F98Cb987694C9F086b1F5eB990EeA8264Ec3',
        '0x3C3Ea4B57a46241e54610e5f022E5c45859A1017',
        '0xc18a3169788F4F75A170290584ECA6395C75Ecdb',
        '0x1f3131A13296FB91C90870043742C3CDBFF1A8d7',
        '0x851116D9223fabED8E56C0E6b8Ad0c31d98B3507',
      ),
      '56': v4(
        '0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF',
        '0x7A4a5c919aE2541AeD11041A1AEeE68f1287f95b',
        '0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4',
        '0x9F75dD27D6664c475B90e105573E550ff69437B0',
        '0x1906c1d672b88cD1B9aC7593301cA990F94Eae07',
      ),
      '137': v4(
        '0x67366782805870060151383F4BbFF9daB53e5cD6',
        '0x1Ec2eBf4F37E7363FDfe3551602425af0B3ceef9',
        '0x5eA1bD7974c8A611cBAB0bDCAFcB1D9CC9b3BA5a',
        '0xb3d5c3Dfc3a7aEbFF71895A7191796BFFc2c81b9',
        '0x1095692A6237d83C6a72F3F5eFEdb9A670C49223',
      ),
      '43114': v4(
        '0x06380C0e0912312B5150364B9DC4542BA0DbBc85',
        '0xB74b1F14d2754AcfcbBe1a221023a5cf50Ab8ACD',
        '0xc3c9e198C735a4b97e3e683f391cCBDD60B69286',
        '0xbE40675BB704506a3c2Ccfb762DCFd1e979845C2',
        '0x94b75331AE8d42C1b61065089B7d48FE14aA73b7',
      ),
      // Robinhood Chain (checked on-chain: PositionManager and StateView point to this PoolManager)
      '4663': v4(
        '0x8366a39CC670B4001A1121B8F6A443A643e40951',
        '0x58daec3116aae6D93017bAAea7749052E8a04fA7',
        '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
        '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
        '0x204FAca1764B154221e35c0d20aBb3c525710498',
      ),
      '130': v4(
        '0x1F98400000000000000000000000000000000004',
        '0x4529A01c7A0410167c5740C487A8DE60232617bf',
        '0x86e8631A016F9068C3f085fAF484Ee3F5fDee8f2',
        '0x333E3C607B141b18fF6de9f258db6e77fE7491E0',
        '0xEf740bf23aCaE26f6492B10de645D6B98dC8Eaf3',
      ),
      // Ink (deployments/57073.md; PositionManager, StateView and V4Quoter report the PoolManager, checked on-chain)
      '57073': v4(
        '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
        '0x1b35d13a2e2528f192637f14b05f0dc0e7deb566',
        '0x76fd297e2d437cd7f76d50f01afe6160f86e9990',
        '0x8928074CA1b241D8Ec02815881c1Af11E8bC5219',
        '0x661E93cca42AfacB172121EF892830cA3b70F08d',
      ),
      // X Layer (deployments/196.md; PositionManager, StateView and V4Quoter report the PoolManager, checked on-chain)
      '196': v4(
        '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
        '0xcf1eafc6928dc385a342e7c6491d371d2871458b',
        '0x76fd297e2d437cd7f76d50f01afe6160f86e9990',
        '0x8928074ca1b241d8ec02815881c1af11e8bc5219',
        '0x1cd182C94fcF42277B80DBB9060F88024809E61E',
      ),
      // HyperEVM and Arc (deployments/999.md and 5042.md; PositionManager, StateView, V4Quoter and router report the
      // PoolManager, checked on-chain 31.12.2026)
      '999': v4(
        '0x12d4fd9c5dedd00ab8a0bce2cf0167bbf94b6b1f',
        '0x0d7ab5b3db668128aff6f70c4ebc71d7d4da9bf9',
        '0x1656326235cb9e34cb58cade53ae30789ab32a1a',
        '0x108bfe38532c98f8cd8d7ab49c9ddaa3675a1c5e',
        '0xed270a1bcdc63cf1356d695e7f40961d4819d6bf',
      ),
      '5042': v4(
        '0x8366a39cc670b4001a1121b8f6a443a643e40951',
        '0x6049c9a0e26405c0985f9e3685c87d0ae917f82b',
        '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b',
        '0x8dc178efb8111bb0973dd9d722ebeff267c98f94',
        '0x8702463e73f74d0b6765abceb314ef07acb92650',
      ),
    },
  },
  fables: {
    id: 'fables',
    name: 'Fables',
    url: 'https://www.fables.fi',
    gauges: true,
    gaugeReward: 'FABLES',
    ledger: true,
    chains: {
      // Robinhood Chain: Uniswap V4 of the chain (Fables' pools are V4 pools with its hooks); FABLES checked on-chain
      // 18.12.2026 (symbol, 18 decimals, minted to the wallet by a claim of the stream), see src/fables.ts
      '4663': {
        ...v4(
          '0x8366a39CC670B4001A1121B8F6A443A643e40951',
          '0x58daec3116aae6D93017bAAea7749052E8a04fA7',
          '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
          '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
          '0x204FAca1764B154221e35c0d20aBb3c525710498',
        ),
        rewardToken: '0xb63d07CEf74bE747231d601bb2FAa6B252c68106', // FABLES
      },
    },
  },
  'pancake-v3': {
    id: 'pancake-v3',
    name: 'PancakeSwap V3',
    url: 'https://pancake.xyz',
    // the CAKE farms of the MasterChef V3 (the position's NFT lies in it while farmed)
    gauges: true,
    farming: 'CAKE',
    masterChef: true,
    // Robinhood Chain (checked on-chain 20.12.2026: the same factory, deployer, position manager and SwapRouter, 920
    // positions, WETH/USDG pools with liquidity): no QuoterV2 there, the app's own quoter answers PancakeSwap's
    // callback; no MasterChef (no CAKE farms)
    chains: { '8453': pancake('8453'), '1': pancake('1'), '42161': pancake('42161'), '56': pancake('56'), '4663': { ...PANCAKE_V3, quoter: SWAP_QUOTER_ADDRESS } },
  },
  // Fluxion (fluxion.network, Mantle): a copy of Uniswap V3 with the first SwapRouter (deadline in the parameters,
  // no factoryV2) like SushiSwap V3, fee tiers 0.05/0.3/1 %. Addresses from its docs
  // (fluxion-network.gitbook.io, developer-resources), checked on-chain 17.12.2026: position manager ("Fluxion
  // Positions NFT"), SwapRouter and QuoterV2 report the factory 0xF883…737C, WETH9 = WMNT 0x78c1…4cb8.
  fluxion: {
    id: 'fluxion',
    name: 'Fluxion',
    url: 'https://app.fluxion.network',
    gauges: false,
    chains: {
      '5000': {
        positionManager: '0x2b70C4e7cA8E920435A5dB191e066E9E3AFd8DB3',
        swapRouter: '0x5628a59dF0ECAC3f3171f877A94bEb26BA6DFAa0',
        quoter: '0x3E4eE18Ac7280813236a1EB850679Da5322E14CE',
      },
    },
  },
  // Project X (prjx.com, HyperEVM): position manager "PRJX V3 Positions NFT-V1" and SwapRouter (exactInputSingle
  // with deadline) report the factory 0xFf7B…b072 and WHYPE; fee tiers 0.01/0.05/0.3/1/2 % (checked 17.12.2026)
  'project-x': {
    id: 'project-x',
    name: 'Project X',
    url: 'https://www.prjx.com',
    gauges: false,
    chains: {
      '999': {
        positionManager: '0xeaD19AE861c29bBb2101E834922B2FEee69B9091',
        swapRouter: '0x1EbDFC75FfE3ba3de61E7138a3E8706aC841Af9B',
        quoter: SWAP_QUOTER_ADDRESS,
      },
    },
  },
  // HyperSwap V3 (hyperswap.exchange, HyperEVM): position manager "Hyperswap V3 Positions NFT-V1" and SwapRouter
  // report the factory 0xB1c0…02E3 and WHYPE; fee tiers 0.01/0.05/0.3/1 % (checked 17.12.2026)
  'hyperswap-v3': {
    id: 'hyperswap-v3',
    name: 'HyperSwap V3',
    url: 'https://app.hyperswap.exchange',
    gauges: false,
    chains: {
      '999': {
        positionManager: '0x6eDA206207c09e5428F281761DdC0D300851fBC8',
        swapRouter: '0x4E2960a8cd19B467b82d26D83fAcb0fAE26b094D',
        quoter: SWAP_QUOTER_ADDRESS,
      },
    },
  },
  // CommunityV3 (communityv3.org, Ethereum): Uniswap V3's code with the first SwapRouter and QuoterV2, made in one go by one
  // wallet on 03.09.2026 (factory 0x00a3…6B38 nonce 0, router 1, quoter 2, position manager 5); fee tiers from 0.01 to 5 %
  // (checked 31.12.2026: all three report the factory and WETH; most pools are of Ondo's stocks)
  'community-v3': {
    id: 'community-v3',
    name: 'CommunityV3',
    url: 'https://communityv3.org',
    gauges: false,
    chains: {
      '1': {
        positionManager: '0xDd2Bf86EFEf5C67F16ca43FD2Db63bE63729987a',
        swapRouter: '0xd53bE749711E7DFf31F4940D42386310b23c4C1E',
        quoter: '0xCC1c929D41106D78D798315AFfFEF6A832eDe90A',
      },
    },
  },
  // Agni Finance (agni.finance, Mantle): PancakeSwap V3's code with the first SwapRouter and QuoterV2 (WMNT() instead of
  // WETH9()), fee tiers 0.01/0.05/0.25/1 %, no MasterChef; factory 0x2578…2035, position manager "Agni Positions NFT-V1"
  // (checked 31.12.2026: all three report the factory, 327,896 positions)
  agni: {
    id: 'agni',
    name: 'Agni',
    url: 'https://agni.finance',
    gauges: false,
    chains: {
      '5000': {
        positionManager: '0x218bf598D1453383e2F4AA7b14fFB9BfB102D637',
        swapRouter: '0x319B69888b0d11cEC22caA5034e25FfFBDc88421',
        quoter: '0xc4aaDc921E1cdb66c5300Bc158a313292923C0cb',
      },
    },
  },
  // The first Aerodrome Slipstream. Factory 0x5e7B…809A (2024)
  aerodrome: {
    id: 'aerodrome',
    name: 'Aerodrome (alt)',
    url: 'https://aerodrome.finance',
    gauges: false,
    chains: {
      '8453': {
        positionManager: '0x827922686190790b37229fd06084350E74485b72',
        swapRouter: '0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5',
        quoter: '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0',
      },
    },
  },
  // Its second factory 0xaDe6…716a (since October 2025)
  'aerodrome-2': {
    id: 'aerodrome-2',
    name: 'Aerodrome (alt)',
    partOf: 'aerodrome',
    url: 'https://aerodrome.finance',
    gauges: false,
    chains: {
      '8453': {
        positionManager: '0xa990C6a764b73BF43cee5Bb40339c3322FB9D55F',
        swapRouter: '0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D',
        quoter: '0x3d4C22254F86f64B7eC90ab8F7aeC1FBFD271c6C',
      },
    },
  },
  // Its third factory 0xf8f2…61Ef (since April 2026)
  'aerodrome-3': {
    id: 'aerodrome-3',
    name: 'Aerodrome (alt)',
    partOf: 'aerodrome',
    url: 'https://aerodrome.finance',
    gauges: false,
    chains: {
      '8453': {
        positionManager: '0xe1f8cd9AC4e4A65F54f38a5CdAfCA44f6dD68b53',
        swapRouter: '0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F',
        quoter: '0x514c8B5f54112481E28028F1166Bd78501089259',
      },
    },
  },
  // The first Velodrome Slipstream: OP Mainnet factory 0xCc0b…d12F, Ink and Unichain 0x0462…a55F (the same contracts)
  velodrome: {
    id: 'velodrome',
    name: 'Velodrome (alt)',
    url: 'https://velodrome.finance',
    gauges: false,
    chains: {
      '10': {
        positionManager: '0x416b433906b1B72FA758e166e239c43d68dC6F29',
        swapRouter: '0x0792a633F0c19c351081CF4B211F68F79bCc9676',
        quoter: '0x89D8218ed5fF1e46d8dcd33fb0bbeE3be1621466',
      },
      '57073': VELODROME_NEXT,
      '130': VELODROME_NEXT,
    },
  },
  'sushi-v3': {
    id: 'sushi-v3',
    name: 'SushiSwap V3',
    url: 'https://www.sushi.com',
    gauges: false,
    chains: {
      '8453': { positionManager: '0x80C7DD17B01855a6D2347444a0FCC36136a314de', swapRouter: '0xFB7eF66a7e61224DD6FcD0D7d9C3be5C8B049b9f', quoter: SUSHI_QUOTER },
      '1': {
        positionManager: '0x2214A42d8e2A1d20635c2cb0664422c528B6A432',
        swapRouter: '0x2E6cd2d30aa43f40aa81619ff4b6E0a41479B13F',
        quoter: '0x64e8802FE490fa7cc61d3463958199161Bb608A7',
      },
      '42161': {
        positionManager: '0xF0cBce1942A68BEB3d1b73F0dd86C8DCc363eF49',
        swapRouter: '0x8A21F6768C1f8075791D08546Dadf6daA0bE820c',
        quoter: '0x0524E833cCD057e4d7A296e3aaAb9f7675964Ce1',
      },
      '10': { positionManager: '0x1af415a1EbA07a4986a52B6f2e7dE7003D82231e', swapRouter: '0x8c32Fd078B89Eccb06B40289A539D84A4aA9FDA6', quoter: SUSHI_QUOTER },
      '137': { positionManager: '0xb7402ee99F0A008e461098AC3A27F4957Df89a40', swapRouter: '0x0aF89E1620b96170e2a9D0b68fEebb767eD044c3', quoter: SUSHI_QUOTER },
      '56': { positionManager: '0xF70c086618dcf2b1A461311275e00D6B722ef914', swapRouter: '0x909662a99605382dB1E8d69cc1f182bb577d9038', quoter: SUSHI_QUOTER },
      // Robinhood Chain (since October 2026; from the Mint and Swap events of its pools, checked on-chain 31.12.2026: both
      // report the factory 0xE519…433B and WETH 0x0Bd7…AD73, 13,698 positions; tiers 0.05, 0.3 and 1 %): no QuoterV2 there
      '4663': { positionManager: '0x51d0e5188afe12d502e29D982d20C190e7816107', swapRouter: '0x1e406484F1F204b23cE84B9901C0171a738fd406', quoter: SWAP_QUOTER_ADDRESS },
    },
  },
  'quickswap-v3': {
    id: 'quickswap-v3',
    name: 'QuickSwap V3',
    url: 'https://quickswap.exchange',
    gauges: false,
    chains: {
      // factory 0x411b…3A28 for all three, WNativeToken WPOL
      '137': {
        positionManager: '0x8eF88E4c7CfbbaC1C163f7eddd4B578792201de6',
        swapRouter: '0xf5b509bB0909a69B1c207E495f687a596C168E12',
        quoter: '0xa15F0D7377B2A0C0c10db057f641beD21028FC89',
      },
    },
  },
  'camelot-v3': {
    id: 'camelot-v3',
    name: 'Camelot V3',
    url: 'https://app.camelot.exchange',
    gauges: false,
    chains: {
      // factory 0x1a3c…d35B for all three, WNativeToken WETH
      '42161': {
        positionManager: '0x00c7f3082833e796A5b3e4Bd59f6642FF44DCD15',
        swapRouter: '0x1F721E2E82F6676FCE4eA07A5958cF098D339e18',
        quoter: '0x0Fc73040b26E9bC8514fA028D998E73A254Fa76E',
      },
    },
  },
  'pharaoh-v3': {
    id: 'pharaoh-v3',
    name: 'Pharaoh V3',
    url: 'https://www.phar.gg',
    gauges: false,
    positionRewards: 'PHAR',
    chains: {
      // pool deployer 0x6a41…66f9 (factory 0xAE6E…7D0d), WETH9 WAVAX
      '43114': {
        positionManager: '0x0B4478e810D48B5882D4019D435A2f864Bab4F39',
        swapRouter: '0xc8B8fCbDb5C019D7802fFb0b39603395D7d3915c',
        quoter: '0xB7297301b7CC659BB96D51754643A0Df6eEA2138',
        rewardToken: '0x13A466998Ce03Db73aBc2d4DF3bBD845Ed1f28E7', // PHAR
      },
    },
  },
  'ramses-v3': {
    id: 'ramses-v3',
    name: 'Ramses V3',
    url: 'https://www.ramses.xyz',
    gauges: false,
    positionRewards: 'RAM',
    chains: {
      // pool deployer 0x4b37…Dca9 (factory 0xE0c4…54A8, voter 0), WETH9 0x0Bd7…AcAD73; the quoter is code the app
      // places in eth_call (src/swap-quoter.ts)
      '4663': {
        positionManager: '0x2eBd7B85a4E08D5B508b04BA147976C94afE6590',
        swapRouter: '0xFCBBe2Af83F94e7E2a9C35a535B3A04719aFD2Ae',
        quoter: SWAP_QUOTER_ADDRESS,
      },
      // HyperEVM: pool deployer 0x301d…4873 (factory 0x07E6…6b45, voter 0x9aab…D843), WETH9 WHYPE; the gauges pay
      // RAM to the positions (checked 17.12.2026: rate of the WHYPE/USDC CL5 gauge 0.73 RAM a second)
      '999': {
        positionManager: '0xB3F77C5134D643483253D22E0Ca24627aE42ED51',
        swapRouter: '0x76D91074B46fF76E04FE59a90526a40009943fd2',
        quoter: '0x403Bf94fe505cA0F0b1563C350B57dCeC8303ECd',
        rewardToken: '0x555570a286F15EbDFE42B66eDE2f724Aa1AB5555', // RAM
      },
    },
  },
  'nest-cl': {
    id: 'nest-cl',
    name: 'Nest',
    url: 'https://app.usenest.xyz',
    gauges: false,
    positionRewards: 'NEST',
    walletRewards: true,
    chains: {
      // Nest CL: factory 0xF77B…b1F3 (pool deployer 0x6012…3Fec, one pool per pair), WNativeToken WHYPE, voter
      // 0x566b…a901 (poolToGauge); the gauges hand their NEST to the GaugeRewarder, which pays the wallets against a
      // signature of Nest's server (src/nest.ts). Position manager, SwapRouter and QuoterV2 from
      // docs.usenest.xyz (7.4 Contracts), all three report the factory (checked on-chain 19.12.2026)
      '999': {
        positionManager: '0xEAF58788a405F3253814b4559391a22bE8616250',
        swapRouter: '0xaA26B8e5Cadd04430c32787eCC3AA325e99681e9',
        quoter: '0xBea20609A4772311c5b81F814Cd4f9ECaEF5DFAd',
        rewardToken: '0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035', // NEST
      },
    },
  },
  alandale: {
    id: 'alandale',
    name: 'Alandale',
    url: 'https://app.alandale.xyz',
    gauges: false,
    positionRewards: 'LUTE',
    walletRewards: true,
    chains: {
      // Alandale: factory 0x1649…82F8 (pool deployer 0x2FAd…FC5F, one pool per pair), WNativeToken WETH, voter
      // 0x4cF1…971C (pools, poolToGauge); the gauges hand their LUTE to the GaugeRewarder 0x8A76…799D, which pays the
      // wallets against a signature of Alandale's server (src/nest.ts). Position manager ("Alandale Positions
      // NFT-V2") from the Mint events, SwapRouter from the Swap events of its pools; both report the factory (checked
      // on-chain 19.12.2026). No quoter on the chain: the app's own (src/swap-quoter.ts, Algebra's callback).
      '4663': {
        positionManager: '0xe62a5F67516dBDBA2Aa28b1512C8Ff44E42cB5c3',
        swapRouter: '0x8971d5A8F950F021e97583855925B021bfaE2b35',
        quoter: SWAP_QUOTER_ADDRESS,
        rewardToken: '0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA', // LUTE
      },
    },
  },
  'blackhole-clmm': {
    id: 'blackhole-clmm',
    name: 'Blackhole',
    url: 'https://blackhole.xyz',
    gauges: true,
    farming: 'BLACK',
    chains: {
      // factory 0x512e…9E5F, pool deployer 0x9B24…bA1e, WNativeToken WAVAX; pools of custom deployers per tick spacing
      // (src/dex-adapter.ts), farming center 0xa47A…A449 (from the position manager)
      '43114': {
        positionManager: '0x3fED017EC0f5517Cdf2E8a9a4156c64d74252146',
        swapRouter: '0xaBfc48e8BED7b26762745f3139555F320119709d',
        quoter: '0x3e182bcf14Be6142b9217847ec1112e3c39Eb689',
        rewardToken: '0xcd94a87696FAC69Edae3a70fE5725307Ae1c43f6', // BLACK
        bonusRewardToken: '0xcd94a87696FAC69Edae3a70fE5725307Ae1c43f6',
      },
    },
  },
  'thena-integral': {
    id: 'thena-integral',
    name: 'Thena',
    url: 'https://thena.fi',
    gauges: true,
    farming: 'THE',
    chains: {
      // factory 0x3005…4A98, pool deployer 0x0685…8a17, WNativeToken WBNB; farms on the default pools (one per pair),
      // farming center 0x7aCb…D2BA (from the position manager)
      '56': {
        positionManager: '0x643B68Bf3f855B8475C0A700b6D1020bfc21d02e',
        swapRouter: '0x76689a9Be4759F9cEcb5a1d86d4f371b6DB4C7a6',
        quoter: '0x71af3B059B1dAa81eE65529bca82779EDfC3916d',
        rewardToken: '0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11', // THE
        bonusRewardToken: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB
      },
    },
  },
  hybra: {
    id: 'hybra',
    name: 'Hybra',
    url: 'https://www.hybra.finance',
    gauges: true,
    gaugeReward: 'HYBR',
    chains: {
      // Hybra (a fork of Blackhole's ve(3,3) with pools of the first Aerodrome Slipstream): CL factory 0x32b9…24c2 (tick
      // spacings 1, 5, 10, 50, 100, 150, 200, 2000; dynamic swap fee, unstakedFee 100 %: the fees go to the voters), a
      // gauge per pool (pool.gauge(), src/hybra.ts) paying rHYBR that the bot redeems for HYBR at once
      // (fixedConversionRate, 80 % in December 2026); router from the senders of the pools' swaps (factory() = the CL
      // factory), no quoter found (the app's own, the pools call uniswapV3SwapCallback). Checked on-chain 19.12.2026
      // against the sources of code-423n4/2025-10-hybra-finance
      '999': {
        positionManager: '0xcc9E3991360229Fd13694022b9456D371f1a2568',
        swapRouter: '0xbEc2Bf10B7172C8E5621569bD285E9adB1806426',
        quoter: SWAP_QUOTER_ADDRESS,
        rewardToken: '0x067b0C72aa4C6Bd3BFEFfF443c536DCd6a25a9C8', // HYBR
      },
    },
  },
  kittenswap: {
    id: 'kittenswap',
    name: 'KittenSwap',
    url: 'https://app.kittenswap.finance',
    gauges: true,
    farming: 'KITTEN',
    chains: {
      // factory 0x5f95…61A7, pool deployer 0x8881…0303, WNativeToken WHYPE; farms on the default pools (one per pair,
      // communityFee 1000), farming center 0x211B…e479 and eternal farming 0xf3b5…2D62 (incentiveKeys(pool) gives the
      // key: KITTEN, WHYPE, pool, nonce). KittenSwap's fee pools (fees for the LPs, without farm) come from the deployer
      // 0xBA7E…19e1 (dex-adapter.ts). Checked on-chain 19. and 22.12.2026
      '999': {
        positionManager: '0x9ea4459c8DefBF561495d95414b9CF1E2242a3E2',
        swapRouter: '0x4e73E421480a7E0C24fB3c11019254edE194f736',
        quoter: SWAP_QUOTER_ADDRESS,
        rewardToken: '0x618275F8EFE54c2afa87bfB9F210A52F0fF89364', // KITTEN
        bonusRewardToken: '0x5555555555555555555555555555555555555555', // WHYPE
      },
    },
  },
  'supernova-cl': {
    id: 'supernova-cl',
    name: 'Supernova',
    url: 'https://supernova.xyz',
    gauges: true,
    farming: 'NOVA',
    chains: {
      // factory 0x44B7…9c55, pool deployer 0x45bC…bA45, WNativeToken WETH; pools of custom deployers per tick spacing
      // (src/dex-adapter.ts), all swap fees of the farm pools to the voters; farming center 0x428E…91AF and eternal
      // farming 0x1e86…A337 (incentiveKeys(pool) gives the key: NOVA, NOVA, pool, nonce). Checked on-chain 19.12.2026
      '1': {
        positionManager: '0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa',
        swapRouter: '0x72D63A5B080e1B89cC93F9B9F50cbfA5e291c8ac',
        quoter: SWAP_QUOTER_ADDRESS,
        rewardToken: '0x00Da8466B296E382E5Da2Bf20962D0cB87200c78', // NOVA
        bonusRewardToken: '0x00Da8466B296E382E5Da2Bf20962D0cB87200c78',
      },
    },
  },
};

/** Algebra DEXes: one pool per pair (no fee tier or tick spacing), its fee changes with the volatility. */
export function onePoolPerPair(id: DexId | undefined): boolean {
  return id === 'quickswap-v3' || id === 'camelot-v3' || id === 'thena-integral' || id === 'nest-cl' || id === 'kittenswap' || id === 'alandale';
}

/** Key of an Algebra DEX's fee pool of a pair (dex-adapter.ts): the pool of its second deployer, next to the farm pool (key 0). */
export const FEE_POOL_KEY = 1;

/**
 * Thena and KittenSwap: next to the farm pools (the factory's default pools, all fees to the voters) a second pool of
 * some pairs from the DEX's own deployer: no farm, the fees go to the liquidity (communityFee 12 % and 7.5 %, read
 * 22.12.2026).
 */
export function hasFeePools(id: DexId | undefined): boolean {
  return id === 'thena-integral' || id === 'kittenswap';
}

const FIRST_SLIPSTREAM: ReadonlySet<DexId> = new Set<DexId>(['aerodrome', 'aerodrome-2', 'aerodrome-3', 'velodrome']);

/** The first Aerodrome and Velodrome Slipstream: Aero's pools before it, whose gauges pay nothing any more. */
export function firstSlipstream(id: DexId | undefined): boolean {
  return id !== undefined && FIRST_SLIPSTREAM.has(id);
}

/** Pools of the DEX are keyed by tick spacing (Aero, up., Hybra, Pharaoh, Ramses, Blackhole, Supernova), not by fee tier. */
export function keyedByTickSpacing(id: DexId | undefined): boolean {
  return (
    (id ?? 'aero') === 'aero' ||
    firstSlipstream(id) ||
    id === 'up' ||
    id === 'hybra' ||
    id === 'pharaoh-v3' ||
    id === 'ramses-v3' ||
    id === 'blackhole-clmm' ||
    id === 'supernova-cl'
  );
}

/** Staking is Algebra farming (Blackhole, Thena): the position stays in the wallet, see src/algebra-farming.ts. */
export function farmingDex(id: DexId | undefined): boolean {
  const info = dexInfo(id);
  return info.farming !== undefined && !info.masterChef;
}

/** Uniswap V4 and Fables: pools of the chain's PoolManager (src/uniswap-v4.ts reads, quotes and swaps them). */
export function v4Dex(id: DexId | undefined): boolean {
  return id === 'uniswap-v4' || id === 'fables';
}

/** Staking is a MasterChef farm (PancakeSwap V3: CAKE): the NFT lies in the MasterChef, see src/masterchef.ts. */
export function masterChefDex(id: DexId | undefined): boolean {
  return dexInfo(id).masterChef === true;
}

export function dexInfo(id: DexId | undefined): DexInfo {
  return DEXES[id ?? 'aero'] ?? DEXES.aero;
}

/** The DEX as the user sees it: for a further set of contracts the DEX it belongs to. */
export function shownDex(id: DexId): DexId {
  return DEXES[id].partOf ?? id;
}

/** The DEXes as the user sees them (tab "DEXe" of the app): each once, however many sets of contracts it has. */
export const SHOWN_DEX_IDS: readonly DexId[] = DEX_IDS.filter((id) => shownDex(id) === id);

/** All sets of contracts of the DEX the user sees, its first one first. */
export function setsOf(id: DexId): DexId[] {
  return DEX_IDS.filter((each) => shownDex(each) === shownDex(id));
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

/** The position manager the app itself names for this DEX on this chain: it is there, whatever a node says. */
export function isOwnManager(id: DexId, chainId: string, address: string): boolean {
  return dexContracts(id, chainId)?.positionManager.toLowerCase() === address.toLowerCase();
}
