// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TransientStateLibrary} from "@uniswap/v4-core/src/libraries/TransientStateLibrary.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev The three Uniswap v4 position manager actions the locker uses (MINT_POSITION, SETTLE from the manager's own
/// balance, SWEEP), with the same encodings and position keys. Fork tests use the real position manager.
contract MockPositionManager is IUnlockCallback {
    using BalanceDeltaLibrary for BalanceDelta;
    using TransientStateLibrary for IPoolManager;
    IPoolManager public immutable manager;
    uint256 public nextTokenId = 1;
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => PoolKey) private keyOf;
    mapping(uint256 => int24[2]) private rangeOf;
    bool private locked;
    address private caller;

    constructor(IPoolManager manager_) {
        manager = manager_;
    }

    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable {
        require(!locked && block.timestamp <= deadline, "locked or expired");
        locked = true;
        caller = msg.sender;
        manager.unlock(unlockData);
        caller = address(0);
        locked = false;
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager), "manager");
        (bytes memory actions, bytes[] memory params) = abi.decode(data, (bytes, bytes[]));
        for (uint256 i; i < actions.length; i++) {
            uint8 action = uint8(actions[i]);
            if (action == 0x02) _mint(params[i]);
            else if (action == 0x0b) _settle(params[i]);
            else if (action == 0x14) _sweep(params[i]);
            else if (action == 0x01) _decrease(params[i]);
            else if (action == 0x11) _takePair(params[i]);
            else revert("action");
        }
        return "";
    }

    function _mint(bytes memory p) private {
        (PoolKey memory key, int24 lower, int24 upper, uint256 liquidity, uint128 max0, uint128 max1, address owner,
            bytes memory hookData) = abi.decode(p, (PoolKey, int24, int24, uint256, uint128, uint128, address, bytes));
        uint256 id = nextTokenId++;
        ownerOf[id] = owner;
        keyOf[id] = key;
        rangeOf[id] = [lower, upper];
        (BalanceDelta d,) = manager.modifyLiquidity(
            key, IPoolManager.ModifyLiquidityParams(lower, upper, int256(liquidity), bytes32(id)), hookData
        );
        require(-int256(d.amount0()) <= int256(uint256(max0)) && -int256(d.amount1()) <= int256(uint256(max1)), "max in");
    }

    // the real position manager lets only a position's owner or approved operator decrease it
    function _decrease(bytes memory p) private {
        (uint256 id, uint256 liquidity,,,) = abi.decode(p, (uint256, uint256, uint128, uint128, bytes));
        require(ownerOf[id] == caller, "not approved");
        manager.modifyLiquidity(
            keyOf[id], IPoolManager.ModifyLiquidityParams(rangeOf[id][0], rangeOf[id][1], -int256(liquidity), bytes32(id)), ""
        );
    }

    function _takePair(bytes memory p) private {
        (Currency c0, Currency c1, address to) = abi.decode(p, (Currency, Currency, address));
        int256 d0 = manager.currencyDelta(address(this), c0);
        int256 d1 = manager.currencyDelta(address(this), c1);
        if (d0 > 0) manager.take(c0, to, uint256(d0));
        if (d1 > 0) manager.take(c1, to, uint256(d1));
    }

    function _settle(bytes memory p) private {
        (Currency currency, uint256 amount, bool payerIsUser) = abi.decode(p, (Currency, uint256, bool));
        require(!payerIsUser, "payer");
        if (amount == 0) amount = uint256(-manager.currencyDelta(address(this), currency));
        manager.sync(currency);
        IERC20(Currency.unwrap(currency)).transfer(address(manager), amount);
        manager.settle();
    }

    function _sweep(bytes memory p) private {
        (Currency currency, address to) = abi.decode(p, (Currency, address));
        IERC20 token = IERC20(Currency.unwrap(currency));
        token.transfer(to, token.balanceOf(address(this)));
    }
}
