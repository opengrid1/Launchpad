// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Test-only. Used with eth_call and a state override to see what a `sync` would collect right
// now, without sending anything: it runs sync and reports the fee tallies before and after.
interface IPadPeek {
    struct Pool {
        address creator; uint48 createdAt; uint16 rung;
        uint48 synced; uint48 markAt; uint160 mark;
        int24 vaultTick; uint128 vaultL; uint128 wallL;
        uint128 curveL; uint64 unlockAt;
        uint256 vault; uint256 idle; uint256 feeTokens; uint256 creatorFunds;
    }
    function sync(address token) external;
    function fees() external view returns (uint256);
    function state(address token) external view returns (Pool memory p, uint160 sqrtPrice);
}

contract PeekSync {
    function peek(IPadPeek pad, address token) external returns (uint256 platformBefore, uint256 platformAfter, uint256 creatorBefore, uint256 creatorAfter, uint256 idleBefore, uint256 idleAfter, uint256 feeTokensAfter, uint16 rungAfter) {
        (IPadPeek.Pool memory a,) = pad.state(token);
        platformBefore = pad.fees(); creatorBefore = a.creatorFunds; idleBefore = a.idle;
        pad.sync(token);
        (IPadPeek.Pool memory b,) = pad.state(token);
        platformAfter = pad.fees(); creatorAfter = b.creatorFunds; idleAfter = b.idle; feeTokensAfter = b.feeTokens; rungAfter = b.rung;
    }
}
