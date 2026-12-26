// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PadFactoryBase} from "./PadFactory.sol";

/// @title PadFactoryPermanent
/// @notice The factory whose launch liquidity stays where it is put. A launch places the whole supply
///         in the coin's Uniswap v4 pool as a position this contract holds, and this contract has no
///         function that takes liquidity out: not for the platform admin, not for the creator, not
///         for anyone. There is no lock to run out and no locker to trust; the position cannot move
///         because nothing here can move it.
///
///         What the platform admin can still do is in PadFactoryBase: pause and resume new launches,
///         set where the platform's fee share is sent, approve or retire a pair asset, switch a faulty
///         plugin off, and switch a coin's pool-only rule off. None of these touches liquidity.
contract PadFactoryPermanent is PadFactoryBase {
    constructor(
        address owner_,
        address admin_,
        Deps memory d,
        address feeRecipient_,
        uint256 startMcapUsd8_,
        uint256 launchFee_,
        uint32[] memory pluginModules,
        address[] memory pluginAddrs
    ) PadFactoryBase(owner_, admin_, d, feeRecipient_, startMcapUsd8_, launchFee_, pluginModules, pluginAddrs) {
        // no locker and no lock: neither means anything where liquidity cannot be taken out
        require(d.lp == address(0) && d.minLpLock == 0, "permanent");
    }
}
