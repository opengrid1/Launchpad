// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.26;

// Test-only: pulls the real PancakeSwap Infinity core into the build so the tests run against it.
import {Vault} from "infinity-core/src/Vault.sol";
import {CLPoolManager} from "infinity-core/src/pool-cl/CLPoolManager.sol";
import {ProtocolFeeController} from "infinity-core/src/ProtocolFeeController.sol";
import {TickMath} from "infinity-core/src/pool-cl/libraries/TickMath.sol";

contract TickLens {
    function sqrtAt(int24 tick) external pure returns (uint160) { return TickMath.getSqrtRatioAtTick(tick); }
}
