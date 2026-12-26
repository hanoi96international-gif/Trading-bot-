// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;
pragma abicoder v2;

import '@openzeppelin/contracts/token/ERC20/ERC20.sol';

contract TestToken is ERC20 {
  constructor(string memory name, string memory symbol, uint8 decimals_) ERC20(name, symbol) {
    _setupDecimals(decimals_);
  }

  function mint(address to, uint256 amount) external {
    _mint(to, amount);
  }
}

/// Minimal stand-in for Aero's FactoryRegistry (only what pools, gauges and the Metaquoter read).
contract MockFactoryRegistry {
  mapping(address => address) public targetToFactory;
  mapping(address => address) public targetFactoryToGaugeFactory;
  mapping(address => address) public targetToGauge;

  function registerFactories(address gaugeFactory, address targetFactory) external {
    targetFactoryToGaugeFactory[targetFactory] = gaugeFactory;
  }

  function registerTarget(address target) external {
    targetToFactory[target] = msg.sender;
  }

  function setGauge(address target, address gauge) external {
    targetToGauge[target] = gauge;
  }

  function isTargetFactoryApproved(address) external pure returns (bool) {
    return true;
  }

  function emissionCap(address) external pure returns (uint128) {
    return type(uint128).max;
  }
}

/// Minimal stand-in for Aero's LeafVoter: emissions grow linearly with time and are paid in a test token.
contract MockLeafVoter {
  TestToken public immutable rewardToken;
  uint256 public immutable ratePerSecond;
  uint256 public immutable start;

  constructor(TestToken _rewardToken, uint256 _ratePerSecond) {
    rewardToken = _rewardToken;
    ratePerSecond = _ratePerSecond;
    start = block.timestamp;
  }

  function settleGauge(address) external view returns (uint256) {
    return (block.timestamp - start) * ratePerSecond;
  }

  function projectedCumulativeRewardShare(address) external view returns (uint256) {
    return (block.timestamp - start) * ratePerSecond;
  }

  function mintEmissions(address[] calldata recipients, uint128[] calldata amounts) external {
    for (uint256 i = 0; i < recipients.length; i++) rewardToken.mint(recipients[i], amounts[i]);
  }

  function forfeitEmissions(uint128) external {}

  function isActivated(address) external pure returns (bool) {
    return true;
  }

  function hasRole(bytes32, address) external pure returns (bool) {
    return false;
  }
}

contract MockVotingRewardsFactory {
  function createRewards(address, address[] memory) external view returns (address) {
    return address(this);
  }
}

/// Stand-in for Aero's pool tape, whose source is not public: fee accumulators that grow at a rate the test sets.
/// Same observation layout as ICLPoolTape. Before the first rate is set a pool has no history (zeroed observations).
contract MockPoolTape {
  struct Observation {
    uint160 secondsPerStakedLiquidityCumulativeX128;
    uint40 blockTimestamp;
    uint32 swapCount;
    int24 closeTick;
    uint160 secondsPerLiquidityCumulativeX128;
    uint48 volatilityCorrob;
    uint120 cumulativeVolume0;
    uint120 cumulativeVolume1;
    uint120 cumulativeFee0;
    uint120 cumulativeFee1;
    uint120 cumulativeMevVolume0;
    uint120 cumulativeMevVolume1;
    uint120 cumulativeMevFee0;
    uint120 cumulativeMevFee1;
  }

  struct Rate {
    uint120 fee0PerSecond;
    uint120 fee1PerSecond;
    uint40 since;
  }

  mapping(address => Rate) public rates;

  function setFeeRate(address pool, uint120 fee0PerSecond, uint120 fee1PerSecond) external {
    rates[pool] = Rate(fee0PerSecond, fee1PerSecond, uint40(block.timestamp));
  }

  function observe(address pool, uint48[] calldata secondsAgo) external view returns (Observation[] memory result) {
    Rate memory rate = rates[pool];
    result = new Observation[](secondsAgo.length);
    if (rate.since == 0) return result;
    for (uint256 i = 0; i < secondsAgo.length; i++) {
      // a lookback past the first record clamps to it, like the gauge tape
      uint256 at = block.timestamp - secondsAgo[i];
      if (at < rate.since) at = rate.since;
      uint256 elapsed = at - rate.since;
      result[i].blockTimestamp = uint40(at);
      result[i].cumulativeFee0 = uint120(elapsed * rate.fee0PerSecond);
      result[i].cumulativeFee1 = uint120(elapsed * rate.fee1PerSecond);
    }
  }
}

interface IZapPositionManager {
  struct MintParams {
    address token0;
    address token1;
    int24 tickSpacing;
    int24 tickLower;
    int24 tickUpper;
    uint256 amount0Desired;
    uint256 amount1Desired;
    uint256 amount0Min;
    uint256 amount1Min;
    address recipient;
    uint256 deadline;
    uint160 sqrtPriceX96;
  }

  function mint(MintParams calldata params)
    external
    payable
    returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);

  function approve(address to, uint256 tokenId) external;
}

interface IZapGauge {
  function depositFor(uint256 tokenId, address owner) external;
}

/// Like the helper aero.xyz uses for "deposit and stake": mints the position to itself and stakes it for the
/// caller in the same transaction, so the position never reaches the caller's wallet.
contract MockZap {
  IZapPositionManager public immutable nft;

  constructor(IZapPositionManager _nft) {
    nft = _nft;
  }

  function mintAndStake(IZapPositionManager.MintParams memory params, address gauge) external returns (uint256 tokenId) {
    IERC20(params.token0).transferFrom(msg.sender, address(this), params.amount0Desired);
    IERC20(params.token1).transferFrom(msg.sender, address(this), params.amount1Desired);
    IERC20(params.token0).approve(address(nft), params.amount0Desired);
    IERC20(params.token1).approve(address(nft), params.amount1Desired);
    params.recipient = address(this);
    (tokenId,,,) = nft.mint(params);
    nft.approve(gauge, tokenId);
    IZapGauge(gauge).depositFor(tokenId, msg.sender);
    IERC20(params.token0).transfer(msg.sender, IERC20(params.token0).balanceOf(address(this)));
    IERC20(params.token1).transfer(msg.sender, IERC20(params.token1).balanceOf(address(this)));
  }

  function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
    return this.onERC721Received.selector;
  }
}

/// Minimal ERC-4626 vault for the app test (the vault finder's deposit and withdrawal): its assets are the token
/// balance, a transfer of the token into the vault is its yield.
contract MockVault is ERC20 {
  IERC20 public immutable token;
  /** Redemption delay after a deposit (IPOR Fusion, Harvest Autopilot): 0 for none. */
  uint256 public lockSeconds;
  mapping(address => uint256) public lockedUntil;

  function setLock(uint256 seconds_) external {
    lockSeconds = seconds_;
  }

  /** What the vault keeps of a deposit and of a withdrawal (hundredths of a percent), as some vaults of IPOR Fusion do. */
  uint256 public feeIn;
  uint256 public feeOut;

  function setFees(uint256 in_, uint256 out_) external {
    feeIn = in_;
    feeOut = out_;
  }

  /** Like IPOR Fusion: the access manager names the delay; here the vault is its own. */
  function authority() external view returns (address) {
    return address(this);
  }

  function REDEMPTION_DELAY_IN_SECONDS() external view returns (uint256) {
    return lockSeconds;
  }

  /** Reverts with AccountIsLocked(uint256 until) as IPOR Fusion does (no custom errors in solc 0.7). */
  function checkLock(address owner) internal view {
    uint256 until = lockedUntil[owner];
    if (block.timestamp < until) {
      bytes memory data = abi.encodeWithSelector(bytes4(0xa592703b), until);
      assembly {
        revert(add(data, 32), mload(data))
      }
    }
  }

  constructor(IERC20 token_, string memory name, string memory symbol, uint8 decimals_) ERC20(name, symbol) {
    token = token_;
    _setupDecimals(decimals_);
  }

  function asset() external view returns (address) {
    return address(token);
  }

  function totalAssets() public view returns (uint256) {
    return token.balanceOf(address(this));
  }

  function convertToShares(uint256 assets) public view returns (uint256) {
    uint256 supply = totalSupply();
    return supply == 0 ? assets : (assets * supply) / totalAssets();
  }

  function convertToAssets(uint256 shares) public view returns (uint256) {
    uint256 supply = totalSupply();
    return supply == 0 ? shares : (shares * totalAssets()) / supply;
  }

  function previewDeposit(uint256 assets) public view returns (uint256) {
    return (convertToShares(assets) * (10000 - feeIn)) / 10000;
  }

  function previewRedeem(uint256 shares) public view returns (uint256) {
    return (convertToAssets(shares) * (10000 - feeOut)) / 10000;
  }

  function maxDeposit(address) external pure returns (uint256) {
    return uint256(-1);
  }

  function maxRedeem(address owner) external view returns (uint256) {
    return balanceOf(owner);
  }

  function maxWithdraw(address owner) external view returns (uint256) {
    return previewRedeem(balanceOf(owner));
  }

  function deposit(uint256 assets, address receiver) external returns (uint256 shares) {
    shares = previewDeposit(assets);
    require(token.transferFrom(msg.sender, address(this), assets), 'transfer');
    _mint(receiver, shares);
    if (lockSeconds > 0) lockedUntil[receiver] = block.timestamp + lockSeconds;
  }

  function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets) {
    require(owner == msg.sender, 'owner');
    checkLock(owner);
    assets = previewRedeem(shares);
    _burn(owner, shares);
    require(token.transfer(receiver, assets), 'transfer');
  }

  function withdraw(uint256 assets, address receiver, address owner) external returns (uint256 shares) {
    require(owner == msg.sender, 'owner');
    checkLock(owner);
    shares = (((assets * totalSupply() + totalAssets() - 1) / totalAssets()) * 10000 + 9999 - feeOut) / (10000 - feeOut);
    _burn(owner, shares);
    require(token.transfer(receiver, assets), 'transfer');
  }
}

/// Merkl's Distributor for the app test (the harvest bot): the same claim, proof check and `claimed` as the real
/// one (github.com/AngleProtocol/merkl-contracts, Distributor.sol), the root set by the test.
contract MockMerklDistributor {
  struct Claim {
    uint208 amount;
    uint48 timestamp;
    bytes32 merkleRoot;
  }

  bytes32 public root;
  mapping(address => mapping(address => Claim)) public claimed;

  function setRoot(bytes32 root_) external {
    root = root_;
  }

  function getMerkleRoot() public view returns (bytes32) {
    return root;
  }

  function claim(address[] calldata users, address[] calldata tokens, uint256[] calldata amounts, bytes32[][] calldata proofs) external {
    uint256 count = users.length;
    require(count != 0 && count == tokens.length && count == amounts.length && count == proofs.length, 'InvalidLengths');
    for (uint256 i; i < count; i++) {
      address user = users[i];
      address token = tokens[i];
      uint256 amount = amounts[i];
      require(msg.sender == user || tx.origin == user, 'NotWhitelisted');
      bytes32 leaf = keccak256(abi.encode(user, token, amount));
      require(verifyProof(leaf, proofs[i]), 'InvalidProof');
      uint256 toSend = amount - claimed[user][token].amount;
      claimed[user][token] = Claim(uint208(amount), uint48(block.timestamp), root);
      require(IERC20(token).transfer(user, toSend), 'transfer');
    }
  }

  function verifyProof(bytes32 leaf, bytes32[] calldata proof) internal view returns (bool) {
    bytes32 current = leaf;
    for (uint256 i; i < proof.length; i++) {
      current = current < proof[i] ? keccak256(abi.encode(current, proof[i])) : keccak256(abi.encode(proof[i], current));
    }
    require(root != bytes32(0), 'InvalidUninitializedRoot');
    return current == root;
  }
}
