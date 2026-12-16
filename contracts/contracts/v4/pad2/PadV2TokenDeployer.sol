// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PadV2Token} from "./PadV2Token.sol";

/// @title PadV2TokenDeployer
/// @notice Deploys PadV2 coins on the factory's behalf, so the factory
///         itself stays under the contract size limit. Only the factory may
///         call {deploy}; the factory is wired once by whoever deployed this.
contract PadV2TokenDeployer {
    address public immutable deployer;
    address public factory;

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
    function deploy(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        uint256 supply,
        address creator,
        address pair,
        address poolManager,
        uint16 creatorBps,
        uint16 holderBps,
        uint16 burnBps,
        uint16 lpBps
    ) external returns (address token) {
        if (msg.sender != factory) revert NotFactory();
        token = address(new PadV2Token{salt: salt}(name, symbol, metadataURI, supply, creator, factory, pair, poolManager, creatorBps, holderBps, burnBps, lpBps));
    }
}
