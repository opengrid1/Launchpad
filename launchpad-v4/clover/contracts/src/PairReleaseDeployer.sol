// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice One-release deployment helper. Never holds protocol assets or controls deployed contracts.
contract PairReleaseDeployer {
    address public immutable authority;
    bool public deploymentSealed;
    error Unauthorized();
    error DeploymentFailed();
    event Deployed(address indexed deployment, bytes32 initCodeHash);

    constructor(address owner) {
        authority = owner;
    }

    function deploy(bytes memory code, bytes32 salt, bool deterministic) external returns (address result) {
        if (msg.sender != authority || deploymentSealed) revert Unauthorized();
        if (deterministic) {
            assembly ("memory-safe") {
                result := create2(0, add(code, 32), mload(code), salt)
            }
        } else {
            assembly ("memory-safe") { result := create(0, add(code, 32), mload(code)) }
        }
        if (result == address(0)) revert DeploymentFailed();
        emit Deployed(result, keccak256(code));
    }

    function seal() external {
        if (msg.sender != authority) revert Unauthorized();
        deploymentSealed = true;
    }
}
