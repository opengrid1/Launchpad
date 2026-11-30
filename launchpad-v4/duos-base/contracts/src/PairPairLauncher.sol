// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IPairPool {
    function initializePool() external;
    function pairToken() external view returns (address);
    function poolId() external view returns (bytes32);
}

/// @notice Deploys a pair pool hook and opens its pool in one transaction, so the pair token, its Uniswap pool and the
/// pool's first liquidity appear together in one block. Records every pair it launched, so its list is Pair's list of
/// pair tokens: only the owner launches. Holds nothing and has no say over a pool once it is launched.
contract PairPairLauncher {
    address public immutable owner;
    address[] public pools;

    event Launched(address indexed hook, address indexed pairToken, bytes32 poolId);

    error DeployFailed();
    error Unauthorized();

    constructor(address owner_) {
        owner = owner_;
    }

    function launch(bytes32 salt, bytes calldata initCode) external returns (address hook) {
        if (msg.sender != owner) revert Unauthorized();
        bytes memory code = initCode;
        assembly ("memory-safe") {
            hook := create2(0, add(code, 32), mload(code), salt)
        }
        if (hook == address(0)) revert DeployFailed();
        IPairPool(hook).initializePool();
        pools.push(hook);
        emit Launched(hook, IPairPool(hook).pairToken(), IPairPool(hook).poolId());
    }

    function poolCount() external view returns (uint256) {
        return pools.length;
    }
}
