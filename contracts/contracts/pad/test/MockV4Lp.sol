// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @dev Test-only: adds liquidity to any v4 pool, paying from the caller. Used to
///      try to seed a copycat pool with a pool-only coin.
contract MockV4Lp is IUnlockCallback {
    IPoolManager public immutable poolManager;

    constructor(IPoolManager pm) {
        poolManager = pm;
    }

    function seed(PoolKey calldata key, int24 lower, int24 upper, int256 liquidity) external {
        poolManager.unlock(abi.encode(msg.sender, key, lower, upper, liquidity));
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pm");
        (address payer, PoolKey memory key, int24 lower, int24 upper, int256 liquidity) =
            abi.decode(raw, (address, PoolKey, int24, int24, int256));
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams({tickLower: lower, tickUpper: upper, liquidityDelta: liquidity, salt: bytes32(0)}), ""
        );
        _pay(key.currency0, d.amount0(), payer);
        _pay(key.currency1, d.amount1(), payer);
        return "";
    }

    function _pay(Currency c, int128 amount, address payer) private {
        if (amount >= 0) return;
        poolManager.sync(c);
        IERC20(Currency.unwrap(c)).transferFrom(payer, address(poolManager), uint256(uint128(-amount)));
        poolManager.settle();
    }
}
