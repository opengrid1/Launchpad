// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";

library PadMath {
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    uint256 internal constant Q96 = 1 << 96;

    /// @dev Largest multiple of `spacing` that is <= tick.
    function alignDown(int24 tick, int24 spacing) internal pure returns (int24 aligned) {
        aligned = (tick / spacing) * spacing;
        if (tick < 0 && tick % spacing != 0) aligned -= spacing;
    }

    /// @notice Value of the whole 1B supply at the pool price, in raw quote units.
    function fdvQuote(uint160 sqrtPriceX96, bool coinIs0) internal pure returns (uint256) {
        uint256 priceX96 = Math.mulDiv(sqrtPriceX96, sqrtPriceX96, Q96); // currency1 per currency0
        if (coinIs0) return Math.mulDiv(priceX96, SUPPLY, Q96);
        if (priceX96 == 0) return type(uint256).max;
        return Math.mulDiv(SUPPLY, Q96, priceX96);
    }

    /// @notice FDV in USD with 8 decimals, from the quote's USD price (8 decimals).
    function fdvUsd8(uint160 sqrtPriceX96, bool coinIs0, uint256 quoteUsd8, uint8 quoteDecimals)
        internal
        pure
        returns (uint256)
    {
        uint256 q = fdvQuote(sqrtPriceX96, coinIs0);
        if (q > type(uint128).max) q = type(uint128).max;
        return Math.mulDiv(q, quoteUsd8, 10 ** quoteDecimals);
    }

    /// @notice Quote held by a position of `liquidity` over [lower, upper] at the given price.
    function quoteReserve(uint160 sqrtPriceX96, int24 lower, int24 upper, uint128 liquidity, bool coinIs0)
        internal
        pure
        returns (uint256)
    {
        if (liquidity == 0) return 0;
        uint160 a = TickMath.getSqrtPriceAtTick(lower);
        uint160 b = TickMath.getSqrtPriceAtTick(upper);
        if (coinIs0) {
            // quote is currency1: it fills the part of the range below the price
            if (sqrtPriceX96 <= a) return 0;
            return SqrtPriceMath.getAmount1Delta(a, sqrtPriceX96 < b ? sqrtPriceX96 : b, liquidity, false);
        }
        // quote is currency0: it fills the part of the range above the price
        if (sqrtPriceX96 >= b) return 0;
        return SqrtPriceMath.getAmount0Delta(sqrtPriceX96 > a ? sqrtPriceX96 : a, b, liquidity, false);
    }
}
