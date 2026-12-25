// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook, Mods} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title JeetTax
/// @notice A wallet that sells below what it paid pays extra, and the extra
///         goes into the hook pot, which on these coins pays the holders.
///
///         The plugin keeps, for every wallet, the average price of the coins
///         it bought on this pool (in price ticks, weighted by coins). A sell
///         compares its own price with that average:
///
///           loss        d = average buy tick - sell tick
///           tax at d    max * clamp((d - GRACE) / span, 0, 1)
///
///         Coins a wallet did not buy here (sent to it by another wallet) have
///         no buy price of their own: they count as bought at the pool's slow
///         average price (half-life 4 hours), so moving coins to a fresh
///         wallet before a dump does not make the loss disappear.
///
///         The tax is only ever added to sells. It never blocks a trade, and
///         the hook keeps the whole fee of a sell inside its 10% cap.
///         The curve is fixed at launch. No owner, no admin.
contract JeetTax is PluginBase {
    uint256 public constant HALF_LIFE = 4 hours;
    /// @notice Ticks below the buy price a sale may be before it counts as a loss (about 1%).
    int256 public constant GRACE = 100;
    int256 private constant TICK_SCALE = 1e6;
    uint256 private constant ONE = 1e18;
    uint256 private constant LN2 = 693147180559945309;

    struct State {
        bool started;
        uint40 last;
        uint16 maxBps; // the tax on the deepest loss
        int24 span; // ticks of loss, past the grace, at which the tax is full
        int256 avgX; // slow average price tick, times 1e6
    }

    /// @dev What a wallet bought here and still holds, by this plugin's count.
    struct Bag {
        uint128 coins;
        int256 tickSum; // sum over its buys of coins * price tick
    }

    mapping(PoolId => State) public states;
    mapping(PoolId => mapping(address => Bag)) public bags;

    error BadConfig();

    event Jeet(PoolId indexed id, address indexed seller, uint16 bps, int256 lossTicks);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.BEFORE | PluginCaps.AFTER;
    }

    /// @param data abi.encode(uint16 maxBps, uint24 fullTicks): the tax on the deepest loss, from
    ///             100 (1%) to 900 (9%), and the loss at which it is reached, in ticks, from 500
    ///             (about 5%) to 7000 (about 50%)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        (uint16 maxBps, uint24 fullTicks) = abi.decode(data, (uint16, uint24));
        if (maxBps < 100 || maxBps > 900 || uint256(100) + a.hookTaxBps + maxBps > 1_000) revert BadConfig();
        if (fullTicks < 500 || fullTicks > 7_000) revert BadConfig();
        // the tax is meant for the holders: the coin must pay them from its pot
        if (a.modules & Mods.HOLDER_AIRDROP == 0) revert BadConfig();
        State storage s = states[a.id];
        s.maxBps = maxBps;
        s.span = int24(fullTicks);
    }

    // ---------------------------------------------------------------------
    // Swap
    // ---------------------------------------------------------------------

    /// @dev The tax at the price before the swap: the least this sell can owe.
    function beforeSwap(SwapCtx calldata c) external override onlyHook returns (uint16) {
        State storage s = states[c.id];
        if (s.maxBps == 0) return 0;
        _roll(s, c.tickBefore);
        if (c.isBuy) return 0;
        Bag storage b = bags[c.id][c.trader];
        int256 basis = b.coins > 0 ? b.tickSum / int256(uint256(b.coins)) : s.avgX / TICK_SCALE;
        return uint16(_taxAt(s, basis - c.tickBefore));
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16 bps) {
        State storage s = states[c.id];
        if (s.maxBps == 0 || a.coinAmount == 0) return 0;
        // the price this trade got, as the middle of the path it moved the pool along
        int256 mid = (int256(c.tickBefore) + int256(a.tickAfter)) / 2;
        Bag storage b = bags[c.id][c.trader];

        if (c.isBuy) {
            b.coins += uint128(a.coinAmount);
            b.tickSum += int256(a.coinAmount) * mid;
            return 0;
        }

        // coins the wallet bought here leave at their own average; the rest at the pool's slow average
        uint256 sold = a.coinAmount;
        uint256 own = sold < b.coins ? sold : b.coins;
        int256 basisSum;
        if (own > 0) {
            basisSum = (b.tickSum * int256(own)) / int256(uint256(b.coins));
            b.tickSum -= basisSum;
            b.coins -= uint128(own);
        }
        if (sold > own) {
            int256 slow = s.started ? s.avgX / TICK_SCALE : int256(c.tickBefore);
            basisSum += int256(sold - own) * slow;
        }
        int256 loss = basisSum / int256(sold) - mid;
        bps = uint16(_taxAt(s, loss));
        if (bps > 0) emit Jeet(c.id, c.trader, bps, loss);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice What `wallet` would pay on top of the coin's fee if it sold at price tick `tick`.
    /// @return basisTick the average price tick its coins count as bought at
    /// @return taxBps the extra fee
    /// @return coins the coins it bought here and still holds, by this plugin's count
    function quote(PoolId id, address wallet, int24 tick) external view returns (int256 basisTick, uint256 taxBps, uint256 coins) {
        State storage s = states[id];
        Bag storage b = bags[id][wallet];
        coins = b.coins;
        basisTick = coins > 0 ? b.tickSum / int256(coins) : s.avgX / TICK_SCALE;
        taxBps = s.maxBps == 0 ? 0 : _taxAt(s, basisTick - tick);
    }

    /// @notice The pool's slow average price tick, which coins without a buy price count as bought at.
    function slowTick(PoolId id) external view returns (int256) {
        return states[id].avgX / TICK_SCALE;
    }

    // ---------------------------------------------------------------------
    // Math
    // ---------------------------------------------------------------------

    function _taxAt(State storage s, int256 loss) private view returns (uint256) {
        if (loss <= GRACE) return 0;
        int256 x = loss - GRACE;
        if (x >= s.span) return s.maxBps;
        return (uint256(x) * s.maxBps) / uint256(int256(s.span));
    }

    /// @dev Moves the slow average toward the price that held since the last swap.
    function _roll(State storage s, int24 tick) private {
        int256 p = int256(tick) * TICK_SCALE;
        if (!s.started) {
            s.started = true;
            s.avgX = p;
        } else {
            uint256 dt = block.timestamp - s.last;
            if (dt > 0) {
                int256 keep = int256(_decay(dt));
                s.avgX = p + ((s.avgX - p) * keep) / int256(ONE);
            }
        }
        s.last = uint40(block.timestamp);
    }

    /// @dev 2^(-dt / HALF_LIFE), scaled by 1e18.
    function _decay(uint256 dt) private pure returns (uint256) {
        uint256 halvings = dt / HALF_LIFE;
        if (halvings >= 60) return 0;
        // e^(-y) with y = ln2 * frac, frac in [0, 1): alternating series, error under 2e-5
        uint256 y = (LN2 * (dt % HALF_LIFE)) / HALF_LIFE;
        uint256 term = ONE;
        uint256 pos = ONE;
        uint256 neg;
        for (uint256 i = 1; i <= 9; i++) {
            term = (term * y) / (ONE * i);
            if (i % 2 == 1) neg += term;
            else pos += term;
        }
        return (pos - neg) >> halvings;
    }
}
