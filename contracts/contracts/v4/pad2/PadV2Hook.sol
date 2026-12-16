// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@uniswap/v4-periphery/src/utils/BaseHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IERC20Minimal} from "@uniswap/v4-core/src/interfaces/external/IERC20Minimal.sol";

interface IPadV2Coin {
    function accrue(uint256 fee, uint256 extra, uint256 burnSpent, uint256 coinsBurned, uint256 lpSpent) external;
    function burn(uint256 amount) external;
}

/// @title PadV2Hook
/// @notice Fee engine for the mainnet stockpad's Uniswap V4 pools. Every swap
///         pays `taxBps` of the PAIR side (ETH or a tokenized stock), whichever
///         way the trade goes:
///
///           - pair is the specified currency (exact-input buy, exact-output
///             sell): the fee is returned from beforeSwap as a specified delta
///             and taken here in afterSwap;
///           - pair is the unspecified currency (exact-input sell, exact-output
///             buy): the fee is returned from afterSwap as an unspecified delta.
///
///         The fee goes straight to the coin contract, which credits creator /
///         holders / platform on the spot. No harvest.
///
///         Delivery: afterSwap runs before the trader's input has been paid
///         in, so the PoolManager may not physically hold the pair yet (a
///         stock with no other V4 pool). When it does not, the fee is kept as
///         an ERC-6909 claim owned by this hook and delivered to the coin on
///         the next swap, or by {flush} (the coin calls it before paying out).
///         The coin's own accounting is credited immediately either way.
///
///         Anti-snipe: for SNIPE_SECONDS after launch the fee starts at
///         SNIPE_START_BPS and decays linearly to `taxBps`; the surcharge is
///         platform-only. The factory's own dev buy pays the base fee.
///
///         Ownership is renounced at deploy; the immutable `admin` keeps the
///         one setter (wiring the factory).
contract PadV2Hook is BaseHook, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;

    uint16 internal constant BPS = 10_000;
    /// @notice Limits every pool is registered within (also checked by the factory).
    uint16 public constant MIN_TAX_BPS = 100;
    uint16 public constant MAX_TAX_BPS = 300;
    uint16 public constant MIN_MAX_TX_BPS = 50;
    uint16 public constant MAX_MAX_TX_BPS = 250;
    uint16 public constant SNIPE_START_BPS = 9_900;
    uint256 public constant SNIPE_SECONDS = 20;

    address public immutable admin;
    /// @notice The deployer may wire the factory once, so the admin wallet
    ///         never has to sign during deployment.
    address public immutable deployer;
    address public factory;

    struct PoolConfig {
        address token;
        address pair;
        uint16 taxBps;
        /// @dev Share of the base fee, bps, spent buying the coin back and burning it.
        uint16 burnBps;
        /// @dev Share of the base fee, bps, added to the pool as liquidity.
        uint16 lpBps;
        /// @dev Largest swap, bps of the 1B supply (0 = no cap).
        uint16 maxTxBps;
        /// @dev Refuse a wallet's buy and sell of this coin in the same block.
        bool antiMev;
        bool pairIsCurrency0;
        uint64 launchTime;
        bool registered;
    }

    /// @notice What a coin's creator chose at launch, as the factory hands it over.
    struct Mods {
        uint16 taxBps;
        uint16 burnBps;
        uint16 lpBps;
        uint16 maxTxBps;
        bool antiMev;
    }

    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    /// @dev Width, in tick spacings, of the band next to the price where the Deepen LP share is placed.
    int24 internal constant LP_BAND = 10;

    mapping(PoolId => PoolConfig) internal _config;
    /// @dev Anti-MEV: the block and side (1 buy, 2 sell) of each wallet's last swap in a pool.
    mapping(PoolId => mapping(address => uint256)) internal _lastSwap;
    /// @dev Deepen LP: counts a pool's liquidity adds; each one is its own position.
    mapping(PoolId => uint256) internal _lpAdds;
    /// @notice Pair asset of each coin registered here.
    mapping(address => address) public pairOf;
    /// @notice Fees credited to a coin but still held here as V4 claims,
    ///         waiting for the PoolManager to hold the pair. Delivered by the
    ///         next swap or by {flush}.
    mapping(address => uint256) public owed;
    /// @notice Coins a buyback bought but could not take out and burn yet,
    ///         held here as V4 claims. The next buyback that can, burns them.
    mapping(address => uint256) public unburned;

    event PoolRegistered(address indexed token, address indexed pair, PoolId indexed id, Mods mods);
    event Deepened(address indexed token, uint256 pairAdded, uint128 liquidity);
    event BoughtBack(address indexed token, uint256 pairSpent, uint256 coinsBurned);
    event FeeTaken(address indexed token, uint256 fee, uint256 extra);
    event FactorySet(address indexed factory);
    event FeeHeld(address indexed token, uint256 amount);
    event FeeDelivered(address indexed token, uint256 amount);

    error BadMods();
    error NotAdmin();
    error NotFactory();
    error AlreadySet();
    error ZeroAddress();
    /// @notice Anti-MEV coins: the same wallet may not buy and sell in one block.
    error SameBlockReversal();
    /// @notice The swap is larger than the coin's cap per trade.
    error MaxTx();

    constructor(IPoolManager pm, address admin_) BaseHook(pm) {
        if (admin_ == address(0)) revert ZeroAddress();
        admin = admin_;
        deployer = tx.origin;
    }

    /// @notice One-time wiring of the factory (the only address that registers pools).
    function setFactory(address factory_) external {
        if (msg.sender != admin && msg.sender != deployer) revert NotAdmin();
        if (factory != address(0)) revert AlreadySet();
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    function registerPool(PoolKey calldata key, address token, address pair, Mods calldata m) external {
        if (msg.sender != factory) revert NotFactory();
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (c.registered) revert AlreadySet();
        // The hook holds its own limits, whatever calls it: a trade fee of 1 to
        // 3%, burn and liquidity shares that fit in the fee, and either no
        // swap cap or one of 0.5% to 2.5% of supply.
        if (m.taxBps < MIN_TAX_BPS || m.taxBps > MAX_TAX_BPS) revert BadMods();
        if (uint256(m.burnBps) + m.lpBps > BPS) revert BadMods();
        if (m.maxTxBps != 0 && (m.maxTxBps < MIN_MAX_TX_BPS || m.maxTxBps > MAX_MAX_TX_BPS)) revert BadMods();
        c.token = token;
        c.pair = pair;
        c.taxBps = m.taxBps;
        c.burnBps = m.burnBps;
        c.lpBps = m.lpBps;
        c.maxTxBps = m.maxTxBps;
        c.antiMev = m.antiMev;
        c.pairIsCurrency0 = Currency.unwrap(key.currency0) == pair;
        c.launchTime = uint64(block.timestamp);
        c.registered = true;
        pairOf[token] = pair;
        emit PoolRegistered(token, pair, id, m);
    }

    /// @notice Deliver fees still held here as claims to `token`. Anyone may
    ///         call; the coin does before every payout.
    function flush(address token) external returns (uint256 amount) {
        amount = owed[token];
        if (amount == 0) return 0;
        poolManager.unlock(abi.encode(token, amount));
    }

    /// @dev {flush} only: burn the held claims and move the pair to the coin.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (address token, uint256 amount) = abi.decode(data, (address, uint256));
        Currency cur = Currency.wrap(pairOf[token]);
        owed[token] = 0;
        poolManager.burn(address(this), cur.toId(), amount);
        poolManager.take(cur, token, amount);
        emit FeeDelivered(token, amount);
        return "";
    }

    function config(PoolId id) external view returns (PoolConfig memory) {
        return _config[id];
    }

    /// @notice Total fee bps a swap by `sender` pays right now (base plus the
    ///         decaying anti-snipe surcharge), and the base alone.
    function feeBpsNow(PoolId id, address sender) public view returns (uint16 total, uint16 base) {
        PoolConfig storage c = _config[id];
        base = c.taxBps;
        total = base;
        if (sender == factory) return (total, base);
        uint256 elapsed = block.timestamp - c.launchTime;
        if (elapsed >= SNIPE_SECONDS) return (total, base);
        // Linear decay from SNIPE_START_BPS at t=0 to base at t=SNIPE_SECONDS.
        uint256 span = uint256(SNIPE_START_BPS) - base;
        total = uint16(base + span - (span * elapsed) / SNIPE_SECONDS);
    }

    /// @dev The fee is `total` bps of what the trader pays (a buy) or of what
    ///      the pool pays out (a sell), however the swap is worded. An
    ///      exact-input swap names that gross amount, so the fee is a plain
    ///      share of it. An exact-output swap names the net amount and the fee
    ///      is added on top, so it is grossed up: net * total / (BPS - total).
    ///      `total` is at most SNIPE_START_BPS, so the divisor is at least 100.
    function _feeOf(uint256 amount, uint16 total, bool exactOutput) internal pure returns (uint256) {
        return exactOutput ? (amount * total) / (BPS - total) : (amount * total) / BPS;
    }

    // ---------------------------------------------------------------------
    // Specified side is the pair: return the fee from beforeSwap.
    // ---------------------------------------------------------------------

    function _beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (!c.registered || c.taxBps == 0) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        if (c.antiMev) {
            // The wallet that signed the transaction, so a router or a bot's contract does not hide who trades.
            // A buy puts the pair in. Opposite sides in one block by one wallet is the sandwich pattern.
            uint256 side = params.zeroForOne == c.pairIsCurrency0 ? 1 : 2;
            uint256 last = _lastSwap[id][tx.origin];
            if (last >> 8 == block.number && (last & 0xff) != side) revert SameBlockReversal();
            _lastSwap[id][tx.origin] = (block.number << 8) | side;
        }
        if (!_specifiedIsPair(c, params)) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        (uint16 total,) = feeBpsNow(id, sender);
        uint256 amount = params.amountSpecified < 0 ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
        uint256 fee = _feeOf(amount, total, params.amountSpecified > 0);
        return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(int128(int256(fee)), 0), 0);
    }

    // ---------------------------------------------------------------------
    // afterSwap: take the fee to the coin and credit it.
    // ---------------------------------------------------------------------

    function _afterSwap(address sender, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (!c.registered || c.taxBps == 0) return (BaseHook.afterSwap.selector, 0);
        if (c.maxTxBps != 0) {
            // The coins this swap moved, whichever way it was worded.
            int128 moved = c.pairIsCurrency0 ? delta.amount1() : delta.amount0();
            if (uint256(uint128(moved < 0 ? -moved : moved)) > (SUPPLY * c.maxTxBps) / BPS) revert MaxTx();
        }
        (uint16 total, uint16 base) = feeBpsNow(id, sender);
        Currency pairCurrency = c.pairIsCurrency0 ? key.currency0 : key.currency1;

        uint256 fee;
        int128 ret;
        if (_specifiedIsPair(c, params)) {
            // Already returned from beforeSwap as a specified delta; realise it.
            uint256 amount = params.amountSpecified < 0 ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
            fee = _feeOf(amount, total, params.amountSpecified > 0);
        } else {
            int128 unspecified = c.pairIsCurrency0 ? delta.amount0() : delta.amount1();
            uint256 amount = unspecified < 0 ? uint256(uint128(-unspecified)) : uint256(uint128(unspecified));
            fee = _feeOf(amount, total, params.amountSpecified > 0);
            ret = int128(int256(fee));
        }
        if (fee == 0) return (BaseHook.afterSwap.selector, ret);

        uint256 baseFee = (fee * base) / total;
        // Buyback and burn: part of the base fee buys the coin from this same
        // pool, right after the trade, and the coins bought are destroyed.
        uint256 spent;
        uint256 burned;
        uint256 burnTarget = (baseFee * c.burnBps) / BPS;
        if (burnTarget != 0) (spent, burned) = _buyback(key, c, burnTarget);
        // Deepen LP: part of the base fee becomes liquidity next to the price, for good.
        uint256 lpUsed;
        uint256 lpTarget = (baseFee * c.lpBps) / BPS;
        if (lpTarget != 0) lpUsed = _deepen(key, c, lpTarget);
        _deliver(pairCurrency, c.token, fee - spent - lpUsed);
        IPadV2Coin(c.token).accrue(baseFee, fee - baseFee, spent, burned, lpUsed);
        emit FeeTaken(c.token, baseFee, fee - baseFee);
        return (BaseHook.afterSwap.selector, ret);
    }

    /// @dev Swap `amount` of the pair for the coin in the coin's own pool and
    ///      burn what comes out. The PoolManager does not call a hook for a
    ///      swap the hook itself makes, so this swap pays no fee and cannot
    ///      loop. Returns what was really spent (less than `amount` if the
    ///      pool could not take it all) and the coins burned in this call
    ///      (which may include coins an earlier buyback had to leave as a claim).
    function _buyback(PoolKey calldata key, PoolConfig storage c, uint256 amount) internal returns (uint256 spent, uint256 burned) {
        bool zeroForOne = c.pairIsCurrency0;
        uint160 limit = zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        // A pool with nothing left to buy has its price at the limit already,
        // and a swap from there would revert. Then nothing is bought and the
        // share stays with the rest of the fee.
        (uint160 px,,,) = StateLibrary.getSlot0(poolManager, key.toId());
        if (zeroForOne ? px <= limit : px >= limit) return (0, 0);
        BalanceDelta d = poolManager.swap(key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amount), sqrtPriceLimitX96: limit}), "");
        (int128 dPair, int128 dCoin) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        if (dPair < 0) spent = uint256(uint128(-dPair));
        if (dCoin > 0) {
            // The PoolManager may not hold the coins yet: on a sell the seller's
            // coins arrive after the swap, and once the launch position is gone
            // there may be nothing else. Then the coins are kept as a claim
            // and burned by a later buyback, so the trade is never held up.
            Currency coin = zeroForOne ? key.currency1 : key.currency0;
            uint256 bought = uint256(uint128(dCoin));
            uint256 held = unburned[c.token];
            if (IERC20Minimal(c.token).balanceOf(address(poolManager)) >= held + bought) {
                if (held != 0) {
                    unburned[c.token] = 0;
                    poolManager.burn(address(this), coin.toId(), held);
                }
                burned = held + bought;
                poolManager.take(coin, address(this), burned);
                IPadV2Coin(c.token).burn(burned);
            } else {
                poolManager.mint(address(this), coin.toId(), bought);
                unburned[c.token] = held + bought;
            }
        }
        if (spent != 0 || burned != 0) emit BoughtBack(c.token, spent, burned);
    }

    /// @dev Add `amount` of the pair to the pool as liquidity in a band right
    ///      next to the current price, on the side that holds only the pair
    ///      (bids under the price). The position belongs to this hook, which
    ///      has no way to remove it. Returns what was really added.
    ///
    ///      Every add is a new position (its own salt). Adding to an existing
    ///      one would also collect whatever fees it had earned, including
    ///      anything a stranger donated to the pool, and hand this hook a
    ///      credit it does not settle, which would revert the trader's swap.
    ///      A new position has earned nothing, so the result is the amount
    ///      put in and nothing else.
    function _deepen(PoolKey calldata key, PoolConfig storage c, uint256 amount) internal returns (uint256 used) {
        PoolId id = key.toId();
        (, int24 tick,,) = StateLibrary.getSlot0(poolManager, id);
        int24 sp = key.tickSpacing;
        int24 floorTick = (tick / sp) * sp;
        if (tick < 0 && tick % sp != 0) floorTick -= sp;
        int24 lower;
        int24 upper;
        if (c.pairIsCurrency0) {
            // The pair is currency0: a range above the price holds only currency0.
            lower = floorTick + sp;
            upper = lower + sp * LP_BAND;
        } else {
            // The pair is currency1: a range at or below the price holds only currency1.
            upper = floorTick;
            lower = upper - sp * LP_BAND;
        }
        if (lower < TickMath.minUsableTick(sp) || upper > TickMath.maxUsableTick(sp)) return 0;
        uint160 a = TickMath.getSqrtPriceAtTick(lower);
        uint160 b = TickMath.getSqrtPriceAtTick(upper);
        uint128 liq = c.pairIsCurrency0 ? LiquidityAmounts.getLiquidityForAmount0(a, b, amount) : LiquidityAmounts.getLiquidityForAmount1(a, b, amount);
        if (liq == 0) return 0;
        (BalanceDelta d,) = poolManager.modifyLiquidity(key, ModifyLiquidityParams({tickLower: lower, tickUpper: upper, liquidityDelta: int256(uint256(liq)), salt: bytes32(++_lpAdds[id])}), "");
        int128 dPair = c.pairIsCurrency0 ? d.amount0() : d.amount1();
        if (dPair < 0) used = uint256(uint128(-dPair));
        emit Deepened(c.token, used, liq);
    }

    /// @dev Move `fee` (plus anything held from earlier swaps) to the coin when
    ///      the PoolManager physically holds enough of the pair; otherwise keep
    ///      it as a claim on this hook until it does.
    function _deliver(Currency cur, address token, uint256 fee) internal {
        uint256 held = owed[token];
        uint256 due = held + fee;
        if (IERC20Minimal(Currency.unwrap(cur)).balanceOf(address(poolManager)) >= due) {
            if (held != 0) {
                owed[token] = 0;
                poolManager.burn(address(this), cur.toId(), held);
                emit FeeDelivered(token, held);
            }
            poolManager.take(cur, token, due);
        } else {
            poolManager.mint(address(this), cur.toId(), fee);
            owed[token] = due;
            emit FeeHeld(token, fee);
        }
    }

    /// @dev Exact input: specified = input currency. Exact output: specified = output.
    function _specifiedIsPair(PoolConfig storage c, SwapParams calldata params) internal view returns (bool) {
        bool exactInput = params.amountSpecified < 0;
        bool specifiedIsCurrency0 = exactInput ? params.zeroForOne : !params.zeroForOne;
        return specifiedIsCurrency0 == c.pairIsCurrency0;
    }
}
