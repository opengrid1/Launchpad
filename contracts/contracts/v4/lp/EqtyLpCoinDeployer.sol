// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {EqtyLpCoin} from "./EqtyLpCoin.sol";

/// @title EqtyLpCoinDeployer
/// @notice Creates LP coins for the Eqty LP hook (kept apart to keep the hook
///         under the contract size limit). Only the hook may call; the whole
///         supply goes to the hook.
contract EqtyLpCoinDeployer {
    address public immutable hook;

    error NotHook();

    constructor(address hook_) {
        hook = hook_;
    }

    function deploy(string calldata name_, string calldata symbol_, string calldata uri_, address creator, uint256 supply)
        external
        returns (address)
    {
        if (msg.sender != hook) revert NotHook();
        return address(new EqtyLpCoin(name_, symbol_, uri_, creator, supply, msg.sender));
    }
}
