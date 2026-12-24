// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title VelocityFee
/// @notice Follows a slow average of the coin's price (half-life 4 hours). A
///         sell that takes the price well below that average pays a malus on
///         top of the coin's fee, into the hook pot. A buy made while the price
///         is below the average earns back the hook tax it paid on the part
///         below the average, from Velocity's own share of the pot, as
///         cashback the buyer claims. The deeper the dump the more it pays.
///         It never blocks a trade.
///
///           average     m <- m + (p - m) * (1 - 2^(-dt / 4h))   (ticks)
///           depth       d = m - p
///           malus at d  max * clamp((d - start) / span, 0, 1)
///           a sell pays the average of that malus over its price path; on an
///           exact-output sell, the malus at the price before the swap (a
///           lower bound), so nobody pays more than quoted.
///
///         Presets: Gentle (starts -14%), Balanced (starts -10%), Strong
///         (starts -5%); the span is 2000, 1000 or 500 ticks per 1% of malus.
///         The curve and the malus are fixed at launch. No owner, no admin.
contract VelocityFee is PluginBase {
    uint256 public constant HALF_LIFE = 4 hours;
    int256 private constant TICK_SCALE = 1e6;
    uint256 private constant ONE = 1e18;
    uint256 private constant LN2 = 693147180559945309;

    struct State {
        address quote;
        bool started;
        uint40 last;
        uint16 maxBps; // largest malus
        int24 start; // ticks below the average where the malus begins
        int24 span; // ticks from the start to the full malus
        int256 avgX; // average price tick, times 1e6
        uint256 reserve; // pays the buy cashback
    }

    mapping(PoolId => State) public states;
    mapping(PoolId => mapping(address => uint256)) public cashback;

    error BadConfig();

    event Malus(PoolId indexed id, address indexed seller, uint16 bps);
    event Cashback(PoolId indexed id, address indexed buyer, uint256 amount);
    event Claimed(PoolId indexed id, address indexed wallet, uint256 amount);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.BEFORE | PluginCaps.AFTER | PluginCaps.SINK;
    }

    /// @param data abi.encode(uint8 preset, uint16 maxMalusBps): preset 0 Gentle, 1 Balanced,
    ///             2 Strong; malus from 100 (1%) to 900 (9%)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        (uint8 preset, uint16 maxBps) = abi.decode(data, (uint8, uint16));
        if (maxBps < 100 || maxBps > 900 || uint256(100) + a.hookTaxBps + maxBps > 1_000) revert BadConfig();
        State storage s = states[a.id];
        s.quote = a.quote;
        s.maxBps = maxBps;
        int24 per1pct;
        if (preset == 0) (s.start, per1pct) = (1_508, 2_000);
        else if (preset == 1) (s.start, per1pct) = (1_054, 1_000);
        else if (preset == 2) (s.start, per1pct) = (513, 500);
        else revert BadConfig();
        s.span = int24((int256(per1pct) * int256(uint256(maxBps))) / 100);
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        states[id].reserve += amount;
    }

    // ---------------------------------------------------------------------
    // Swap
    // ---------------------------------------------------------------------

    function beforeSwap(SwapCtx calldata c) external override onlyHook returns (uint16) {
        State storage s = states[c.id];
        if (s.maxBps == 0) return 0;
        _roll(s, c.tickBefore);
        if (c.isBuy) return 0;
        return uint16(_malusAt(s, _depth(s, c.tickBefore)));
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16 bps) {
        State storage s = states[c.id];
        if (s.maxBps == 0 || !s.started) return 0;
        if (!c.isBuy) {
            bps = uint16(_malusOverPath(s, _depth(s, c.tickBefore), _depth(s, a.tickAfter)));
            if (bps > 0) emit Malus(c.id, c.trader, bps);
            return bps;
        }
        // a buy below the average: hook tax back on the part of its path under the average
        int256 avg = s.avgX / TICK_SCALE;
        if (a.taxBps == 0 || s.reserve == 0 || c.tickBefore >= avg || a.tickAfter <= c.tickBefore) return 0;
        int256 top = a.tickAfter < avg ? int256(a.tickAfter) : avg;
        uint256 below = uint256(top - c.tickBefore);
        uint256 path = uint256(int256(a.tickAfter) - c.tickBefore);
        uint256 back = (((a.grossQuote * a.taxBps) / 10_000) * below) / path;
        if (back > s.reserve) back = s.reserve;
        if (back == 0) return 0;
        s.reserve -= back;
        cashback[c.id][c.trader] += back;
        emit Cashback(c.id, c.trader, back);
    }

    function claim(PoolId id) external returns (uint256 amount) {
        amount = cashback[id][msg.sender];
        if (amount == 0) return 0;
        cashback[id][msg.sender] = 0;
        bank.pay(states[id].quote, msg.sender, amount);
        emit Claimed(id, msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice The average price tick, and the malus a sell would pay at `tick`.
    function quote(PoolId id, int24 tick) external view returns (int256 averageTick, uint256 malusBps) {
        State storage s = states[id];
        averageTick = s.avgX / TICK_SCALE;
        malusBps = _malusAt(s, _depth(s, tick));
    }

    // ---------------------------------------------------------------------
    // Math
    // ---------------------------------------------------------------------

    /// @dev Moves the average toward the price that held since the last swap.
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

    /// @dev How many ticks below the average `tick` is (negative when above).
    function _depth(State storage s, int24 tick) private view returns (int256) {
        return s.avgX / TICK_SCALE - tick;
    }

    function _malusAt(State storage s, int256 d) private view returns (uint256) {
        if (d <= s.start) return 0;
        int256 x = d - s.start;
        if (x >= s.span) return s.maxBps;
        return (uint256(x) * s.maxBps) / uint256(int256(s.span));
    }

    /// @dev Integral of the malus from depth 0 to d, in bps * ticks.
    function _area(State storage s, int256 d) private view returns (uint256) {
        if (d <= s.start) return 0;
        uint256 x = uint256(d - s.start);
        uint256 span = uint256(int256(s.span));
        if (x <= span) return (uint256(s.maxBps) * x * x) / (2 * span);
        return (uint256(s.maxBps) * span) / 2 + uint256(s.maxBps) * (x - span);
    }

    /// @dev Average malus over a sell's path, from depth d0 down to d1.
    function _malusOverPath(State storage s, int256 d0, int256 d1) private view returns (uint256) {
        if (d1 <= d0) return _malusAt(s, d0);
        return (_area(s, d1) - _area(s, d0)) / uint256(d1 - d0);
    }
}
