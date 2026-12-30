// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Test-only: pulls the real Uniswap v4 PoolManager into the build and gives the tests a
// CREATE2 deployer, because a v4 hook's address must carry its permission bits.
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";

contract Create2Deployer {
    function deploy(bytes32 salt, bytes calldata code) external returns (address a) {
        bytes memory c = code;
        assembly { a := create2(0, add(c, 0x20), mload(c), salt) }
        if (a == address(0)) {
            assembly { returndatacopy(0, 0, returndatasize()) revert(0, returndatasize()) }
        }
    }
}

import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

contract TickLens {
    function sqrtAt(int24 tick) external pure returns (uint160) { return TickMath.getSqrtPriceAtTick(tick); }
}
