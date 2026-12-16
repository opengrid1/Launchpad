// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

/// @dev Test helper: donates tokens to a pool's in-range liquidity, the way
///      any stranger can. Used to show that a donation cannot break a coin.
contract PoolDonor is IUnlockCallback {
    IPoolManager public immutable poolManager;

    constructor(IPoolManager pm) {
        poolManager = pm;
    }

    /// @notice Donate `amount0` / `amount1`, pulled from the caller.
    function donate(PoolKey calldata key, uint256 amount0, uint256 amount1) external {
        poolManager.unlock(abi.encode(key, amount0, amount1, msg.sender));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pool manager");
        (PoolKey memory key, uint256 amount0, uint256 amount1, address from) = abi.decode(data, (PoolKey, uint256, uint256, address));
        poolManager.donate(key, amount0, amount1, "");
        _pay(key.currency0, from, amount0);
        _pay(key.currency1, from, amount1);
        return "";
    }

    function _pay(Currency currency, address from, uint256 amount) private {
        if (amount == 0) return;
        poolManager.sync(currency);
        require(IERC20(Currency.unwrap(currency)).transferFrom(from, address(poolManager), amount), "pull");
        poolManager.settle();
    }
}
