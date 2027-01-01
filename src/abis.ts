// Function signatures of the Aero (Metadex Slipstream) contracts, taken from the interfaces in
// https://github.com/dromos-labs/metadex-slipstream-public (version 1.1.0, deployed 2026-10-21).
// test/abi.test.ts checks every selector against the compiled interfaces.

export const POSITION_MANAGER_ABI = [
  'function factory() view returns (address)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function approve(address to, uint256 tokenId)',
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function mint((address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline, uint160 sqrtPriceX96) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

export const FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, int24 tickSpacing) view returns (address)',
  'function tickSpacings() view returns (int24[])',
] as const;

export const POOL_ABI = [
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, bool unlocked)',
  'function fee() view returns (uint24)',
  'function liquidity() view returns (uint128)',
  'function gauge() view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function rewardGrowthGlobalX128() view returns (uint256)',
  'function stakedLiquidity() view returns (uint128)',
  'function getRewardGrowthInside(int24 tickLower, int24 tickUpper, uint256 _rewardGrowthGlobalX128) view returns (uint256 rewardGrowthInside)',
] as const;

export const GAUGE_ABI = [
  'function deposit(uint256 _lp)',
  'function withdraw(uint256 _lp)',
  'function stakedContains(address _depositor, uint256 _tokenId) view returns (bool)',
  'function stakedValues(address _depositor) view returns (uint256[])',
  'function depositBlock(uint256 _tokenId) view returns (uint256)',
  'function gaugeFactory() view returns (address)',
  'function earned(address _account, uint256[] _tokenIds) view returns (uint256)',
  // pays the rewards of staked positions without unstaking them (the penalty applies inside the minimum stake time)
  'function claimEmissions(address _account, address _recipient, uint256[] _tokenIds)',
  // what earned() computes, read piece by piece: inside the minimum stake time earned() already takes the penalty off
  'function voter() view returns (address)',
  'function lastCumulativeRewardShare() view returns (uint256)',
  'function rewardGrowthInside(uint256) view returns (uint256)',
] as const;

export const GAUGE_FACTORY_ABI = [
  'function effectivePenaltyConfig(address _gauge) view returns ((uint256 minStakeBlocks, uint256 penaltyRate))',
  'function referralConfig(address _gauge) view returns (address _referral, uint256 _share)',
] as const;

/** Aero's LeafVoter (the gauge's voter() on every Aero chain): emissions not settled into the pool yet. */
export const LEAF_VOTER_ABI = [
  'function projectedCumulativeRewardShare(address _gauge) view returns (uint256 _cumulativeRewardShare)',
] as const;

/**
 * The first Slipstream (Aerodrome's CLGauge before Metadex, forked by up. on Robinhood Chain): earned() of one
 * position, the reward rate at the gauge, no minimum stake time. deposit, withdraw, stakedValues and stakedContains
 * are the same as in GAUGE_ABI. github.com/aerodrome-finance/slipstream contracts/gauge/CLGauge.sol.
 */
export const CLASSIC_GAUGE_ABI = [
  'function earned(address account, uint256 tokenId) view returns (uint256)',
  // pays the rewards of a staked position to its depositor, the position stays staked
  'function getReward(uint256 tokenId)',
  'function rewardRate() view returns (uint256)',
  'function periodFinish() view returns (uint256)',
  'function rewardToken() view returns (address)',
] as const;

/** QuoterV2 of the first Slipstream (pools by tick spacing; the price after the swap comes with it). */
export const SLIPSTREAM_QUOTER_ABI = [
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, int24 tickSpacing, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
] as const;

export const ROUTER_ABI = [
  'function factory() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
] as const;

export const QUOTER_ABI = [
  'function quoteExactInputSingleV3(address pool, address tokenIn, uint256 amountIn, uint160 sqrtPriceLimitX96) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed)',
] as const;

export const ERC20_ABI = [
  'function balanceOf(address account) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
] as const;

// Uniswap V3 (github.com/Uniswap/v3-core, v3-periphery and swap-router-contracts): the position manager has the
// same functions as Aero's except that pools are keyed by fee instead of tick spacing and mint takes no start
// price; the router (SwapRouter02) takes the fee and no deadline (a multicall with deadline wraps it), the quoter
// (QuoterV2) takes the fee. e2e/uniswap-test.ts checks every selector against the published artifacts.

export const UNISWAP_POSITION_MANAGER_ABI = [
  'function factory() view returns (address)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function approve(address to, uint256 tokenId)',
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

export const UNISWAP_FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)',
  'function feeAmountTickSpacing(uint24 fee) view returns (int24)',
] as const;

/** Only the functions both pool kinds have in the same form (Uniswap's slot0 has one more value at the end). */
export const COMMON_POOL_ABI = [
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick)',
  'function fee() view returns (uint24)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function feeGrowthGlobal0X128() view returns (uint256)',
  'function feeGrowthGlobal1X128() view returns (uint256)',
] as const;

export const UNISWAP_ROUTER_ABI = [
  'function factory() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[] results)',
] as const;

export const UNISWAP_QUOTER_ABI = [
  'function factory() view returns (address)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
] as const;

/** Fee tiers of Uniswap V3 (millionths), for price lookups. */
export const UNISWAP_FEE_TIERS = [100, 500, 3000, 10_000] as const;

// PancakeSwap V3 (github.com/pancakeswap/pancake-v3-contracts): a fork of Uniswap V3. Position manager, factory and
// QuoterV2 have Uniswap's functions; pools are created by a separate pool deployer (the factory still answers
// getPool). The plain V3 SwapRouter of its periphery takes the deadline inside the swap parameters (like Aero's
// router, but keyed by fee). e2e/uniswap-test.ts (E2E_DEX=pancake-v3) runs the bot against the compiled sources.

export const PANCAKE_ROUTER_ABI = [
  'function factory() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
] as const;

/** Fee tiers of PancakeSwap V3 (millionths): 0.01, 0.05, 0.25 and 1 %. */
export const PANCAKE_FEE_TIERS = [100, 500, 2500, 10_000] as const;

// Algebra (QuickSwap V3 on Polygon: Algebra 1.0, Camelot V3 on Arbitrum: Algebra 1.9): one pool per pair (factory
// poolByPair), a dynamic fee, the price in globalState instead of slot0 (Camelot has two fees there, by direction;
// both read the first three values alike), fee growth as totalFeeGrowth. Position manager, router and quoter like
// Uniswap's without the fee in their parameters; the router takes the deadline in them (like the first SwapRouter),
// the quoter gives no price after the swap. Checked on-chain (December 2026).

export const ALGEBRA_POSITION_MANAGER_ABI = [
  'function factory() view returns (address)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function approve(address to, uint256 tokenId)',
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function mint((address token0, address token1, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

export const ALGEBRA_FACTORY_ABI = ['function poolByPair(address tokenA, address tokenB) view returns (address)'] as const;

export const ALGEBRA_POOL_ABI = [
  'function globalState() view returns (uint160 price, int24 tick, uint16 fee)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function totalFeeGrowth0Token() view returns (uint256)',
  'function totalFeeGrowth1Token() view returns (uint256)',
] as const;

export const ALGEBRA_ROUTER_ABI = [
  'function factory() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 limitSqrtPrice) params) payable returns (uint256 amountOut)',
] as const;

export const ALGEBRA_QUOTER_ABI = [
  'function factory() view returns (address)',
  'function quoteExactInputSingle(address tokenIn, address tokenOut, uint256 amountIn, uint160 limitSqrtPrice) returns (uint256 amountOut, uint16 fee)',
] as const;

// Nest CL (HyperEVM, app.usenest.xyz): pools of Algebra Integral (globalState with community fee and plugin, fee()),
// but position manager and router of Algebra 1.x without the deployer (ALGEBRA_POSITION_MANAGER_ABI and
// ALGEBRA_ROUTER_ABI), one pool per pair (poolByPair). Its QuoterV2 takes a struct without the deployer and gives the
// price after the swap. Selectors checked against the deployed bytecode (19.12.2026): mint 0x9cc1a283, exactInputSingle
// 0xbc651188, quoteExactInputSingle 0x5e5e6e0f; a quote of 1 WHYPE gave 66.47 USDC with fee 1000.
export const NEST_QUOTER_ABI = [
  'function factory() view returns (address)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint160 limitSqrtPrice) params) returns (uint256 amountOut, uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate, uint16 fee)',
] as const;

/**
 * Nest's GaugeRewarder: pays the NEST the wallet earned (all its positions, counted by Nest's server) against a
 * signature of that server. totalAmount is what the wallet earned in all, claimed() what it has taken.
 */
export const NEST_REWARDER_ABI = [
  'function token() view returns (address)',
  'function claimed(address user) view returns (uint256)',
  'function claim(uint256 totalAmount, uint256 deadline, bytes32 identifier, bytes signature)',
] as const;

// Algebra Integral 1.2 (Blackhole CLMM on Avalanche, Thena Integral on BSC; github.com/cryptoalgebra/Algebra): pools
// come from the factory's default deployer (poolByPair) or from custom deployers (customPoolByPair), so positions,
// mint, router and quoter carry the deployer (address 0 = default pool). globalState has the community fee (1000 =
// all fees to the voters) and the plugin config, fee() the current dynamic fee. Selectors checked against the
// deployed bytecode (December 2026): mint 0xfe3f3be7, exactInputSingle 0x1679c792, quoteExactInputSingle 0xe94764c4.

export const INTEGRAL_POSITION_MANAGER_ABI = [
  'function factory() view returns (address)',
  'function poolDeployer() view returns (address)',
  'function WNativeToken() view returns (address)',
  'function farmingCenter() view returns (address)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function approve(address to, uint256 tokenId)',
  'function tokenFarmedIn(uint256 tokenId) view returns (address)',
  'function farmingApprovals(uint256 tokenId) view returns (address)',
  'function approveForFarming(uint256 tokenId, bool approve, address farmingAddress) payable',
  'function positions(uint256 tokenId) view returns (uint88 nonce, address operator, address token0, address token1, address deployer, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function mint((address token0, address token1, address deployer, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

export const INTEGRAL_FACTORY_ABI = [
  'function poolByPair(address tokenA, address tokenB) view returns (address)',
  'function customPoolByPair(address deployer, address tokenA, address tokenB) view returns (address)',
] as const;

export const INTEGRAL_POOL_ABI = [
  'function globalState() view returns (uint160 price, int24 tick, uint16 lastFee, uint8 pluginConfig, uint16 communityFee, bool unlocked)',
  'function fee() view returns (uint16)',
  'function plugin() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function tickSpacing() view returns (int24)',
  'function totalFeeGrowth0Token() view returns (uint256)',
  'function totalFeeGrowth1Token() view returns (uint256)',
] as const;

export const INTEGRAL_ROUTER_ABI = [
  'function factory() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, address deployer, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 limitSqrtPrice) params) payable returns (uint256 amountOut)',
] as const;

export const INTEGRAL_QUOTER_ABI = [
  'function factory() view returns (address)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, address deployer, uint256 amountIn, uint160 limitSqrtPrice) params) returns (uint256 amountOut, uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate, uint16 fee)',
] as const;

// Algebra Integral eternal farming: a position is farmed while it stays in the wallet (the position manager marks it,
// tokenFarmedIn). The farming center enters and leaves farms and is a multicall; the eternal farming holds the
// incentives and the rewards. A farm is the "virtual pool" the pool's plugin reports as its incentive.

/** An incentive key as a tuple: reward token, bonus reward token, pool, nonce. */
const INCENTIVE_KEY = '(address rewardToken, address bonusRewardToken, address pool, uint256 nonce)';

export const FARMING_CENTER_ABI = [
  'function eternalFarming() view returns (address)',
  'function deposits(uint256 tokenId) view returns (bytes32)',
  'function incentiveKeys(bytes32 incentiveId) view returns (address rewardToken, address bonusRewardToken, address pool, uint256 nonce)',
  `function enterFarming(${INCENTIVE_KEY} key, uint256 tokenId)`,
  `function exitFarming(${INCENTIVE_KEY} key, uint256 tokenId)`,
  `function collectRewards(${INCENTIVE_KEY} key, uint256 tokenId) returns (uint256 reward, uint256 bonusReward)`,
  'function claimReward(address rewardToken, address to, uint256 amountRequested) returns (uint256 reward)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

export const ETERNAL_FARMING_ABI = [
  'function numOfIncentives() view returns (uint256)',
  'function incentives(bytes32 incentiveId) view returns (uint128 totalReward, uint128 bonusReward, address virtualPoolAddress, uint24 minimalPositionWidth, bool deactivated, address pluginAddress)',
  `function getRewardInfo(${INCENTIVE_KEY} key, uint256 tokenId) view returns (uint256 reward, uint256 bonusReward)`,
  'function rewards(address owner, address rewardToken) view returns (uint256)',
] as const;

/** Blackhole's eternal farming also tells the incentive of a pool (Thena's does not). */
export const POOL_INCENTIVE_KEY_ABI = [
  'function incentiveKeys(address pool) view returns (address rewardToken, address bonusRewardToken, address pool, uint256 nonce)',
] as const;

export const FARMING_PLUGIN_ABI = ['function incentive() view returns (address)'] as const;

export const VIRTUAL_POOL_ABI = [
  'function rewardRates() view returns (uint128 rate0, uint128 rate1)',
  'function rewardReserves() view returns (uint128 reserve0, uint128 reserve1)',
  'function currentLiquidity() view returns (uint128)',
] as const;

// Pharaoh V3 (Avalanche, phar.gg): a fork of Ramses V3, itself a Uniswap V3 fork with pools keyed by tick spacing
// like Aero. The position manager has positions without nonce and operator, mint without a start price, deployer()
// instead of factory(), and pays the gauge's rewards of a position with getReward (no staking: the rewards accrue to
// the position in the wallet). Router and QuoterV2 take the tick spacing. Selectors checked against the deployed
// bytecode (December 2026), addresses from github.com/PharaohExchange/pharaoh-docs-main (contract-addresses).

export const PHARAOH_POSITION_MANAGER_ABI = [
  'function deployer() view returns (address)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function approve(address to, uint256 tokenId)',
  'function positions(uint256 tokenId) view returns (address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function mint((address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)',
  'function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)',
  'function getReward(uint256 tokenId, address[] tokens)',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
] as const;

/** The pool deployer (deployer() of position manager and router) knows its factory. */
export const PHARAOH_DEPLOYER_ABI = ['function RamsesV3Factory() view returns (address)'] as const;

export const PHARAOH_FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, int24 tickSpacing) view returns (address)',
  'function tickSpacingInitialFee(int24 tickSpacing) view returns (uint24)',
  'function voter() view returns (address)',
] as const;

/** Tick spacings a Pharaoh factory may know (tickSpacingInitialFee > 0 marks the enabled ones). */
export const PHARAOH_TICK_SPACINGS = [1, 5, 10, 50, 100, 200] as const;

export const PHARAOH_VOTER_ABI = ['function gaugeForPool(address pool) view returns (address)'] as const;

export const PHARAOH_GAUGE_ABI = [
  'function earned(address token, uint256 tokenId) view returns (uint256)',
  'function getRewardTokens() view returns (address[])',
  'function rewardRate(address token) view returns (uint256)',
] as const;

export const PHARAOH_ROUTER_ABI = [
  'function deployer() view returns (address)',
  'function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)',
] as const;

export const PHARAOH_QUOTER_ABI = [
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, int24 tickSpacing, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
] as const;

// Uniswap V4 (github.com/Uniswap/v4-core 1.0.2, v4-periphery 1.0.3, universal-router 2.0.0, permit2): one
// PoolManager holds all pools, keyed by their PoolKey; positions are NFTs of the PositionManager, changed with
// modifyLiquidities (a list of actions); StateView reads the pools, V4Quoter quotes, the UniversalRouter swaps
// (V4_SWAP command) and both pull tokens through Permit2. e2e/uniswap-v4-test.ts runs the bot against the published
// artifacts and checks every selector here.

/** A PoolKey as a tuple: currency 0 (address 0 = the chain's native coin), currency 1, fee, tick spacing, hooks. */
const POOL_KEY = '(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)';

export const V4_POSITION_MANAGER_ABI = [
  'function poolManager() view returns (address)',
  'function permit2() view returns (address)',
  'function WETH9() view returns (address)',
  'function nextTokenId() view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function getApproved(uint256 tokenId) view returns (address)',
  `function getPoolAndPositionInfo(uint256 tokenId) view returns (${POOL_KEY} poolKey, uint256 info)`,
  'function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)',
  `function poolKeys(bytes25 poolId) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)`,
  'function modifyLiquidities(bytes unlockData, uint256 deadline) payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
  // Permit2Forwarder: sets the Permit2 allowance from a signature (a failure is returned, not thrown)
  'function permit(address owner, ((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline) permitSingle, bytes signature) payable returns (bytes err)',
] as const;

export const V4_STATE_VIEW_ABI = [
  'function poolManager() view returns (address)',
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)',
  'function getFeeGrowthGlobals(bytes32 poolId) view returns (uint256 feeGrowthGlobal0, uint256 feeGrowthGlobal1)',
  'function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)',
  'function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
] as const;

export const V4_QUOTER_ABI = [
  'function poolManager() view returns (address)',
  `function quoteExactInputSingle((${POOL_KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)`,
  `function quoteExactOutputSingle((${POOL_KEY} poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountIn, uint256 gasEstimate)`,
] as const;

export const UNIVERSAL_ROUTER_ABI = [
  'function poolManager() view returns (address)',
  'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
] as const;

export const PERMIT2_ABI = [
  'function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
] as const;

/** Uniswap V4 pools need no standard fee tiers, but these are the usual pairs of fee and tick spacing. */
export const UNISWAP_V4_KEYS: readonly { fee: number; tickSpacing: number }[] = [
  { fee: 100, tickSpacing: 1 },
  { fee: 500, tickSpacing: 10 },
  { fee: 3000, tickSpacing: 60 },
  { fee: 10_000, tickSpacing: 200 },
];
