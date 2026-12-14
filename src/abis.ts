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
] as const;

export const GAUGE_ABI = [
  'function deposit(uint256 _lp)',
  'function withdraw(uint256 _lp)',
  'function stakedContains(address _depositor, uint256 _tokenId) view returns (bool)',
  'function stakedValues(address _depositor) view returns (uint256[])',
  'function depositBlock(uint256 _tokenId) view returns (uint256)',
  'function gaugeFactory() view returns (address)',
  'function earned(address _account, uint256[] _tokenIds) view returns (uint256)',
] as const;

export const GAUGE_FACTORY_ABI = [
  'function effectivePenaltyConfig(address _gauge) view returns ((uint256 minStakeBlocks, uint256 penaltyRate))',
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
