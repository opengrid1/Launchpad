// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {PairLaunchToken} from "./PairLaunchToken.sol";

/// @notice Creates a launch's coin for the factory, at an address the factory can work out beforehand. It exists only
/// to keep the coin's creation code out of the factory, which would otherwise be over the contract size limit.
contract PairTokenDeployer {
    address public immutable factory;
    error Unauthorized();

    constructor(address factory_) {
        factory = factory_;
    }

    function predict(string calldata name, string calldata symbol, address liquidityOwner, address rewards, bytes32 salt)
        external
        view
        returns (address)
    {
        bytes32 initHash = keccak256(
            abi.encodePacked(type(PairLaunchToken).creationCode, abi.encode(name, symbol, liquidityOwner, rewards))
        );
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, initHash)))));
    }

    function deploy(string calldata name, string calldata symbol, address liquidityOwner, address rewards, bytes32 salt)
        external
        returns (address)
    {
        if (msg.sender != factory) revert Unauthorized();
        return address(new PairLaunchToken{salt: salt}(name, symbol, liquidityOwner, rewards));
    }
}
