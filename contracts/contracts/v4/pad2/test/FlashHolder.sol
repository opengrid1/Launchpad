// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

/// @dev Test helper: buys a coin with the pair while holding `borrow` coins
///      taken out of the PoolManager for the length of the swap, then puts
///      them back. Shows whether a trader can earn the holders' share of its
///      own fee by holding coins it does not own.
contract FlashHolder is IUnlockCallback {
    IPoolManager public immutable poolManager;

    constructor(IPoolManager pm) {
        poolManager = pm;
    }

    /// @notice Buy the coin with `amountIn` of the pair (pulled from the caller), holding `borrow` coins meanwhile.
    function buy(PoolKey calldata key, bool pairIs0, uint256 amountIn, uint256 borrow) external {
        poolManager.unlock(abi.encode(key, pairIs0, amountIn, borrow, msg.sender));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pool manager");
        (PoolKey memory key, bool pairIs0, uint256 amountIn, uint256 borrow, address from) = abi.decode(data, (PoolKey, bool, uint256, uint256, address));
        (Currency pair, Currency coin) = pairIs0 ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        if (borrow != 0) poolManager.take(coin, address(this), borrow);
        BalanceDelta d = poolManager.swap(key, SwapParams({zeroForOne: pairIs0, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: pairIs0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1}), "");
        int128 out = pairIs0 ? d.amount1() : d.amount0();
        int128 paid = pairIs0 ? d.amount0() : d.amount1();
        poolManager.sync(pair);
        require(IERC20(Currency.unwrap(pair)).transferFrom(from, address(poolManager), uint256(uint128(-paid))), "pull");
        poolManager.settle();
        if (borrow != 0) {
            poolManager.sync(coin);
            require(IERC20(Currency.unwrap(coin)).transfer(address(poolManager), borrow), "repay");
            poolManager.settle();
        }
        if (out > 0) poolManager.take(coin, from, uint256(uint128(out)));
        return "";
    }
}
