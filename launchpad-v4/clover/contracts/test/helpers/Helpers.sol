// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Test stand-ins, as in the Launchport suite: a quote token with chosen decimals and a third-party router.
contract QuoteToken is ERC20 {
    uint8 private d;
    bool public taxed;

    constructor(uint8 decimals_) ERC20("Quote", "Q") {
        d = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return d;
    }

    function mint(address who, uint256 amount) external {
        _mint(who, amount);
    }

    function setTaxed(bool yes) external {
        taxed = yes;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (taxed && from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0), fee);
            value -= fee;
        }
        super._update(from, to, value);
    }
}

contract ForeignRouter is IUnlockCallback {
    using BalanceDeltaLibrary for BalanceDelta;
    IPoolManager public manager;

    constructor(IPoolManager m) {
        manager = m;
    }

    function swap(PoolKey memory key, IPoolManager.SwapParams memory params, bytes memory data)
        external
        payable
        returns (BalanceDelta)
    {
        BalanceDelta d = abi.decode(manager.unlock(abi.encode(msg.sender, key, params, data)), (BalanceDelta));
        if (address(this).balance > 0) {
            (bool ok,) = msg.sender.call{value: address(this).balance}("");
            require(ok);
        }
        return d;
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        require(msg.sender == address(manager));
        (address payer, PoolKey memory key, IPoolManager.SwapParams memory p, bytes memory data) =
            abi.decode(raw, (address, PoolKey, IPoolManager.SwapParams, bytes));
        BalanceDelta d = manager.swap(key, p, data);
        _settle(key.currency0, d.amount0(), payer);
        _settle(key.currency1, d.amount1(), payer);
        return abi.encode(d);
    }

    function _settle(Currency c, int128 amount, address payer) private {
        if (amount > 0) {
            manager.take(c, payer, uint256(uint128(amount)));
        } else if (amount < 0) {
            uint256 owed = uint256(-int256(amount));
            if (Currency.unwrap(c) == address(0)) {
                manager.settle{value: owed}();
            } else {
                manager.sync(c);
                IERC20(Currency.unwrap(c)).transferFrom(payer, address(manager), owed);
                manager.settle();
            }
        }
    }
    receive() external payable {}
}
