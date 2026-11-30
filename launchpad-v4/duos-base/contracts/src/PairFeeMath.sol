// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";

library PairFeeMath {
    uint16 internal constant PLATFORM_BPS = 50;
    uint16 internal constant CREATOR_BASE_BPS = 50;
    uint16 internal constant MAX_CREATOR_EXTRA_BPS = 900;
    uint16 internal constant MAX_TOTAL_BPS = 9900;
    error InvalidCreatorTax();

    function rates(uint16 extra, uint256 elapsed, bool buy, bool exempt)
        internal
        pure
        returns (uint16 normal, uint16 bonus, uint16 total)
    {
        if (extra > MAX_CREATOR_EXTRA_BPS) revert InvalidCreatorTax();
        // Duos has no launch-time anti-snipe fee: every buy and sell pays the same rate from the first block.
        (elapsed, buy, exempt);
        normal = 100 + extra;
        total = normal + bonus;
    }

    function fromGross(uint256 gross, uint16 rate) internal pure returns (uint256) {
        return FullMath.mulDiv(gross, rate, 10_000);
    }

    function onTop(uint256 net, uint16 rate) internal pure returns (uint256) {
        return FullMath.mulDivRoundingUp(net, rate, 10_000 - rate);
    }

    function split(uint256 fee, uint16 extra, uint16 bonus)
        internal
        pure
        returns (uint256 platform, uint256 creator, uint256 antiSnipe)
    {
        uint256 normal = 100 + extra;
        antiSnipe = FullMath.mulDiv(fee, bonus, normal + bonus);
        uint256 ordinary = fee - antiSnipe;
        platform = FullMath.mulDiv(ordinary, PLATFORM_BPS, normal) + antiSnipe / 2;
        creator = fee - platform; // All integer dust remains assigned; bonus split differs by at most one unit.
    }
}
