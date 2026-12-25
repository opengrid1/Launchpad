// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PadCoin} from "./PadCoin.sol";
import {PadCoinPlus} from "./PadCoinPlus.sol";

/// @notice Deploys coins for the factory, so the factory does not carry the
///         coins' creation code. Each kind of coin lives in a file of its own:
///         the plain coin's source holds nothing but the plain coin.
contract PadCoinDeployer {
    address public factory;
    address public immutable deployer;

    constructor() {
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @dev A launch with neither holder rewards nor pool only gets the plain coin.
    function deploy(PadCoinPlus.Init calldata i) external returns (address) {
        require(msg.sender == factory && i.factory == msg.sender, "not factory");
        return i.tracker == address(0) && !i.poolOnly
            ? address(new PadCoin(i.name, i.symbol, i.uri, i.factory))
            : address(new PadCoinPlus(i));
    }
}
