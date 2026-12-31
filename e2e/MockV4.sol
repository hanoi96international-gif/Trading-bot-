// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;
pragma abicoder v2;

import './Mocks.sol';

/// A token that keeps a part of what is transferred (burned), and one nobody can sell: what lands in the pool manager
/// is refused. Spared are whoever sets the pools up.
contract TaxToken is TestToken {
  mapping(address => bool) public spared;
  uint256 public taxBps;
  address public noSaleTo;

  constructor(string memory name, string memory symbol, uint256 taxBps_) TestToken(name, symbol, 18) {
    taxBps = taxBps_;
  }

  function spare(address who) external {
    spared[who] = true;
  }

  function setNoSaleTo(address manager) external {
    noSaleTo = manager;
  }

  function _transfer(address from, address to, uint256 amount) internal override {
    bool free = spared[from] || spared[to];
    require(free || to != noSaleTo, 'Sales are closed');
    uint256 tax = free ? 0 : (amount * taxBps) / 10000;
    if (tax > 0) _burn(from, tax);
    super._transfer(from, to, amount - tax);
  }
}

interface ITakes {
  function take(address currency, address to, uint256 amount) external;
}

/// A Uniswap V4 hook for an address with the right bits (anvil_setCode). It wants nothing, until it is told to take a
/// share of what a swap brings, to turn a caller away (the quoter), to let nobody swap, or nobody sell a token.
contract MockHook {
  bytes4 private constant BEFORE_SWAP =
    bytes4(keccak256('beforeSwap(address,(address,address,uint24,int24,address),(bool,int256,uint160),bytes)'));
  bytes4 private constant AFTER_SWAP =
    bytes4(keccak256('afterSwap(address,(address,address,uint24,int24,address),(bool,int256,uint160),int256,bytes)'));

  uint256 public takeBps;
  address public barred;
  bool public shut;
  address public onlyBuys;

  function setOnlyBuys(address token) external {
    onlyBuys = token;
  }

  function set(uint256 takeBps_, address barred_, bool shut_) external {
    takeBps = takeBps_;
    barred = barred_;
    shut = shut_;
  }

  /// Every call of the pool manager. The words after the selector: who swaps, the key of the pool (5), the swap (3).
  fallback() external {
    bytes4 selector = msg.sig;
    int256 taken;
    if (selector == BEFORE_SWAP || selector == AFTER_SWAP) {
      require(!shut, 'Trading not open');
      require(barred == address(0) || address(word(0)) != barred, 'No quotes here');
      require(onlyBuys == address(0) || address(word(word(6) != 0 ? 1 : 2)) != onlyBuys, 'Only buys here');
    }
    if (selector == AFTER_SWAP && takeBps > 0) {
      // (an exact amount in: the share is taken from the token that comes out, the upper half of the delta is currency0)
      bool zeroForOne = word(6) != 0;
      int256 delta = int256(word(9));
      int256 out = zeroForOne ? int256(int128(delta)) : delta >> 128;
      taken = (out * int256(takeBps)) / 10000;
      ITakes(msg.sender).take(address(word(zeroForOne ? 2 : 1)), address(this), uint256(taken));
    }
    // beforeSwap answers with three words, one that may change amounts with exactly two
    uint256 size = selector == AFTER_SWAP ? 64 : 96;
    assembly {
      mstore(0, selector)
      mstore(32, taken)
      mstore(64, 0)
      return(0, size)
    }
  }

  function word(uint256 index) private pure returns (uint256 value) {
    assembly {
      value := calldataload(add(4, mul(index, 32)))
    }
  }
}
