// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Pad3Token} from "./Pad3Token.sol";

/// @title Pad3TokenDeployer
/// @notice Deploys the modular launchpad's coins on the factory's behalf, so
///         the factory itself stays under the contract size limit. Only the
///         factory may call {deploy}; the factory is wired once by whoever
///         deployed this.
contract Pad3TokenDeployer {
    address public immutable deployer;
    address public factory;

    struct Args {
        string name;
        string symbol;
        string metadataURI;
        uint256 supply;
        address creator;
        address pair;
        address poolManager;
        bool creatorEarns;
        bool holdersEarn;
        uint32 vestSeconds;
    }

    event FactorySet(address indexed factory);

    error NotFactory();
    error AlreadySet();
    error ZeroAddress();

    constructor() {
        deployer = msg.sender;
    }

    /// @notice One-time wiring of the factory.
    function setFactory(address factory_) external {
        if (msg.sender != deployer) revert NotFactory();
        if (factory != address(0)) revert AlreadySet();
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    /// @notice Create a coin with CREATE2. The whole supply is minted to the factory.
    function deploy(bytes32 salt, Args calldata a) external returns (address token) {
        if (msg.sender != factory) revert NotFactory();
        token = address(
            new Pad3Token{salt: salt}(a.name, a.symbol, a.metadataURI, a.supply, a.creator, factory, a.pair, a.poolManager, a.creatorEarns, a.holdersEarn, a.vestSeconds)
        );
    }
}
