// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, IPadPlugin, IPadHook} from "../PadTypes.sol";

/// @notice What a plugin can do with the balance the bank keeps for it.
interface IPluginBank {
    function ledger(address account, address asset) external view returns (uint256);
    function pay(address asset, address to, uint256 amount) external;
    function move(address asset, address to, uint256 amount) external;
    function deposit(address asset, uint256 amount) external;
    function route(PoolId id, uint8 kind, uint256 amount) external;
}

/// @title PluginBase
/// @notice A module that runs as its own contract. The hook calls it around
///         every swap of the pools that picked it; the bank credits it its
///         share of the hook pot. A plugin never holds tokens: its money sits
///         on the bank's ledger and it pays winners with `bank.pay`, never from
///         inside a swap.
abstract contract PluginBase is IPadPlugin {
    IPadHook public immutable hook;
    IPluginBank public immutable bank;

    error NotHook();
    error NotBank();

    modifier onlyHook() {
        if (msg.sender != address(hook)) revert NotHook();
        _;
    }

    modifier onlyBank() {
        if (msg.sender != address(bank)) revert NotBank();
        _;
    }

    constructor(IPadHook hook_, IPluginBank bank_) {
        hook = hook_;
        bank = bank_;
    }

    function onAttach(AttachCtx calldata, bytes calldata) external virtual onlyHook {}

    function beforeSwap(SwapCtx calldata) external virtual onlyHook returns (uint16) {
        return 0;
    }

    function afterSwap(SwapCtx calldata, AfterCtx calldata) external virtual onlyHook returns (uint16) {
        return 0;
    }

    function onFunds(PoolId, uint256) external virtual onlyBank {}
}
