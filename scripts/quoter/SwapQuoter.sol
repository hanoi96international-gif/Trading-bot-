// SPDX-License-Identifier: MIT
pragma solidity 0.7.6;

/// Quotes an exact-input swap in one concentrated-liquidity pool with Uniswap V3's swap interface, for DEXes without
/// a quoter of their own (Ramses V3 on Robinhood Chain, Project X, HyperSwap V3 and KittenSwap on HyperEVM). The pool swaps and
/// calls back; the callback reverts with what would come out and the pool's price after the swap, so nothing changes.
/// HyperSwap's pools call `hyperswapV3SwapCallback` instead of `uniswapV3SwapCallback`; both answer the same. Pools of
/// Algebra (KittenSwap on HyperEVM) have the same swap function, call `algebraSwapCallback` and keep their price in
/// `globalState()` instead of `slot0()` (first word in both). PancakeSwap V3's pools (Robinhood Chain, no QuoterV2
/// there) call `pancakeV3SwapCallback`. The app places this code at an empty address only inside
/// eth_call (a state override): it is never deployed.
contract SwapQuoter {
    uint160 internal constant MIN_SQRT_RATIO = 4295128739;
    uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;

    function quote(address pool, bool zeroForOne, uint256 amountIn) external returns (uint256 amountOut, uint160 sqrtPriceX96After) {
        require(amountIn > 0 && amountIn < 2**255, 'amount');
        (bool ok, bytes memory reason) = pool.call(
            abi.encodeWithSignature(
                'swap(address,bool,int256,uint160,bytes)',
                address(this),
                zeroForOne,
                int256(amountIn),
                zeroForOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
                new bytes(0)
            )
        );
        // the callback always reverts: a pool that returns did not call it
        require(!ok, 'no callback');
        if (reason.length != 64) {
            assembly {
                revert(add(reason, 32), mload(reason))
            }
        }
        (amountOut, sqrtPriceX96After) = abi.decode(reason, (uint256, uint160));
    }

    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external view {
        answer(amount0Delta, amount1Delta, 'slot0()');
    }

    function hyperswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external view {
        answer(amount0Delta, amount1Delta, 'slot0()');
    }

    function pancakeV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external view {
        answer(amount0Delta, amount1Delta, 'slot0()');
    }

    function algebraSwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external view {
        answer(amount0Delta, amount1Delta, 'globalState()');
    }

    function answer(int256 amount0Delta, int256 amount1Delta, string memory priceGetter) internal view {
        require(amount0Delta > 0 || amount1Delta > 0, 'no liquidity');
        uint256 out = uint256(-(amount0Delta > 0 ? amount1Delta : amount0Delta));
        (bool ok, bytes memory state) = msg.sender.staticcall(abi.encodeWithSignature(priceGetter));
        require(ok && state.length >= 32, 'slot0');
        uint256 price;
        assembly {
            price := mload(add(state, 32))
        }
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, out)
            mstore(add(ptr, 0x20), price)
            revert(ptr, 64)
        }
    }
}
