// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";

/// @notice Cloverpad's fee terms. Every trade pays 1% of its quote side; a coin's first minute adds an anti-snipe
/// fee on top, on buys and sells alike, that opens at 80% in all and falls in a straight line to the plain 1% at
/// sixty seconds. Three quarters of every fee, anti-snipe part included, go to the coin's holders (through the coin's
/// rewards distributor) and a quarter to the platform. There is no creator fee.
library PairFeeMath {
    uint16 internal constant FEE_BPS = 100;
    uint16 internal constant HOLDER_SHARE_BPS = 7500;
    uint16 internal constant SNIPE_START_BPS = 8000;
    uint256 internal constant SNIPE_SECONDS = 60;
    error InvalidCreatorTax();

    /// @param exempt the launcher's own first buy, in the launch transaction: it pays the plain fee.
    function rates(uint16 extra, uint256 elapsed, bool buy, bool exempt)
        internal
        pure
        returns (uint16 normal, uint16 bonus, uint16 total)
    {
        if (extra != 0) revert InvalidCreatorTax();
        buy; // the same rate both ways: a sniper pays it buying and selling
        normal = FEE_BPS;
        if (!exempt && elapsed < SNIPE_SECONDS) {
            bonus = uint16((uint256(SNIPE_START_BPS - FEE_BPS) * (SNIPE_SECONDS - elapsed)) / SNIPE_SECONDS);
        }
        total = normal + bonus;
    }

    function fromGross(uint256 gross, uint16 rate) internal pure returns (uint256) {
        return FullMath.mulDiv(gross, rate, 10_000);
    }

    function onTop(uint256 net, uint16 rate) internal pure returns (uint256) {
        return FullMath.mulDivRoundingUp(net, rate, 10_000 - rate);
    }

    /// @return platform the platform's quarter
    /// @return creator the holders' three quarters, credited in the vault to the coin's rewards distributor (the
    /// vault's "creator recipient" slot, kept from the stack this is built on)
    /// @return antiSnipe the part of the fee that was the anti-snipe addition, for the record only
    function split(uint256 fee, uint16 extra, uint16 bonus)
        internal
        pure
        returns (uint256 platform, uint256 creator, uint256 antiSnipe)
    {
        extra;
        antiSnipe = FullMath.mulDiv(fee, bonus, uint256(FEE_BPS) + bonus);
        creator = FullMath.mulDiv(fee, HOLDER_SHARE_BPS, 10_000);
        platform = fee - creator; // integer dust stays with the platform's share
    }
}
