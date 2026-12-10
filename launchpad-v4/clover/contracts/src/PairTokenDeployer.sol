// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {PairLaunchToken} from "./PairLaunchToken.sol";
import {PairHolderRewards} from "./PairHolderRewards.sol";

/// @notice Creates a launch's coin for the factory, at an address that can be worked out beforehand. It keeps the
/// coin's creation code out of the factory (which would otherwise be over the contract size limit) and holds the
/// launchpad's addresses every coin is built with.
contract PairTokenDeployer {
    address public immutable factory;
    address public immutable manager;
    address public immutable hook;
    address public immutable router;
    address public immutable vault;
    address public immutable locker;
    address public immutable positions;
    int24 public immutable spacing;

    error Unauthorized();
    error Invalid();

    constructor(
        address factory_,
        address manager_,
        address hook_,
        address router_,
        address vault_,
        address locker_,
        address positions_,
        int24 spacing_
    ) {
        if (
            factory_ == address(0) || manager_ == address(0) || hook_ == address(0) || router_ == address(0)
                || vault_ == address(0) || locker_ == address(0) || positions_ == address(0) || spacing_ <= 0
        ) revert Invalid();
        factory = factory_;
        manager = manager_;
        hook = hook_;
        router = router_;
        vault = vault_;
        locker = locker_;
        positions = positions_;
        spacing = spacing_;
    }

    function _shared() private view returns (PairHolderRewards.Shared memory) {
        return PairHolderRewards.Shared(factory, manager, hook, router, vault, locker, positions);
    }

    function predict(string calldata name, string calldata symbol, address quote, bytes32 salt)
        external
        view
        returns (address)
    {
        bytes32 initHash = keccak256(
            abi.encodePacked(type(PairLaunchToken).creationCode, abi.encode(name, symbol, quote, spacing, _shared()))
        );
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, initHash)))));
    }

    function deploy(string calldata name, string calldata symbol, address quote, bytes32 salt)
        external
        returns (address)
    {
        if (msg.sender != factory) revert Unauthorized();
        return address(new PairLaunchToken{salt: salt}(name, symbol, quote, spacing, _shared()));
    }
}
