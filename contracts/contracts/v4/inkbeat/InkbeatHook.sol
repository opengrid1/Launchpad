// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@uniswap/v4-periphery/src/utils/BaseHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IERC20Minimal} from "@uniswap/v4-core/src/interfaces/external/IERC20Minimal.sol";

interface IInkbeatCoin {
    /// @dev `fee` is the trade fee, `extra` the anti-snipe surcharge, `kept` the part of `fee` the hook kept for the coin's reserve.
    function accrue(uint256 fee, uint256 extra, uint256 kept) external;
    function burn(uint256 amount) external;
}

interface IInkbeatPrices {
    /// @dev USD per whole pair token, 8 decimals. The zero address is native ETH.
    function pairUsdPrice(address pair) external view returns (uint256);
}

interface IDecimals {
    function decimals() external view returns (uint8);
}

/// @title InkbeatHook
/// @notice The fee engine and the reserve of every Inkbeat coin, in one Uniswap V4 hook.
///
///         Every swap by a person pays the coin's trade fee in the PAIR (native ETH, which is
///         the zero address in a pool key, or a tokenized stock), taken as the Octink hook
///         takes it (PadV2Hook). RESERVE_BPS of
///         that fee stays here as the coin's reserve; the rest goes to the coin contract,
///         which credits the creator and the platform.
///
///         A reserve trades its own coin, in the coin's own pool, by fixed rules:
///
///           tick     small trades, both ways, that keep the coin trading. Anyone may send
///                    one with {tick}, no sooner than the pace allows; the pace follows
///                    how much people trade. The caller chooses nothing: the size and
///                    the side come from the reserve's state.
///           catch    sales that drop the price by CATCH_TRIGGER_BPS within CATCH_WINDOW
///                    seconds: the reserve buys part of them back, inside the sale.
///           burn     BURN_SHARE_BPS of the reserve's income, and idle money above what it
///                    keeps, wait in a burn budget. It rides on the reserve's buys, as
///                    much again at most, and what it buys is destroyed.
///           release  a buy that lifts the price, or is large enough, while most of the
///                    reserve sits in the coin: the reserve sells part of that buy from
///                    its own stock, inside the buy.
///
///         A trader can set a pool's price for the length of one transaction, so the reserve
///         never takes the price of the moment as its guide. Each coin keeps two slow reference
///         prices of its own (see REF_SLOW): the reserve buys only at or under the lower one
///         and sells only at or over the higher one, a catch never lifts the price above
///         where the sales began, and a coin is caught once in CATCH_WINDOW seconds at most.
///         Only the factory can start a pool with this hook or add liquidity to one, so a
///         pool's depth is its launch position and nothing a trader can put in or take out.
///
///         The PoolManager does not call a hook for a swap the hook itself makes, so a
///         reserve's trades pay no fee and cannot loop. A reserve's money never leaves
///         this contract except into its coin's pool, into burned coins, and as the
///         small refund of a tick's gas: there is no function that pays it to anyone.
///         It is held as ERC-6909 claims on the PoolManager.
///
///         The rules and their numbers are constants. Ownership is renounced at deploy;
///         the immutable `admin` keeps one setter (wiring the factory, once).
contract InkbeatHook is BaseHook, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant Q96 = 1 << 96;
    uint256 internal constant WAD = 1e18;

    // -- the fee ------------------------------------------------------------------------
    uint16 public constant MIN_TAX_BPS = 100;
    uint16 public constant MAX_TAX_BPS = 300;
    uint16 public constant SNIPE_START_BPS = 9_900;
    uint256 public constant SNIPE_SECONDS = 20;
    /// @notice Share of every trade fee that stays with the coin's reserve.
    uint256 public constant RESERVE_BPS = 7_500;

    // -- catch --------------------------------------------------------------------------
    uint256 public constant CATCH_TRIGGER_BPS = 150;
    uint256 public constant CATCH_WINDOW = 15;
    /// @notice The reserve buys back up to this share of what was sold,
    uint256 public constant CATCH_SHARE_BPS = 5_000;
    /// @notice spending at most this share of its pair,
    uint256 public constant CATCH_MAX_CASH_BPS = 6_000;
    /// @notice and never holding more than this share of itself in the coin.
    uint256 public constant MAX_COIN_SHARE_BPS = 7_000;
    /// @notice After a catch the reserve mostly buys: this many seconds for every 1% the price fell, up to the cap.
    uint256 public constant BUY_WINDOW_PER_PCT = 10;
    uint256 public constant BUY_WINDOW_MAX = 120;
    uint256 public constant BUY_WINDOW_BUYS_BPS = 8_000;

    // -- reference prices ---------------------------------------------------------------
    /// @notice Each coin has a low and a high reference price. Once a second at most, each moves toward the
    ///         price that stood until then: the low one falls with a time constant of REF_FAST seconds and
    ///         rises with REF_SLOW; the high one the other way round. What a trader does to the price inside
    ///         one transaction moves neither, and a price held for a minute moves the slow side a tenth of the way.
    uint256 public constant REF_SLOW = 600;
    uint256 public constant REF_FAST = 60;
    /// @notice Ticks and burn trades buy up to this far above the low reference, and ticks sell down to this far
    ///         under the high one. It is no more than the smallest trade fee, so trading ahead of them does not pay.
    uint256 public constant REF_BAND_BPS = 100;

    // -- burn ---------------------------------------------------------------------------
    /// @notice Share of the reserve's fee income set aside to burn.
    uint256 public constant BURN_SHARE_BPS = 2_000;
    /// @notice Idle money is the least the reserve held over this many seconds; after a move it waits as long again.
    uint256 public constant IDLE_EVERY = 1_800;
    /// @notice A budget no catch has carried for this long rides on tick buys and is burned in trades of its own,
    uint256 public constant BURN_WAIT = 600;
    /// @notice which move the price by at most this much, come this far apart, and wait for this much quiet.
    uint256 public constant BURN_TRADE_MOVE_BPS = 100;
    uint256 public constant BURN_GAP_MIN = 30;
    uint256 public constant BURN_GAP_MAX = 300;
    uint256 public constant BURN_QUIET = 30;

    // -- release ------------------------------------------------------------------------
    uint256 public constant RELEASE_TRIGGER_BPS = 150;
    uint256 public constant RELEASE_SHARE_BPS = 5_000;
    uint256 public constant RELEASE_MIN_COIN_SHARE_BPS = 5_000;

    // -- tick ---------------------------------------------------------------------------
    /// @notice Seconds between ticks while people trade in ACTIVE_SECONDS or more of the last 60 seconds,
    uint256 public constant TICK_ACTIVE = 1;
    uint256 public constant ACTIVE_SECONDS = 3;
    /// @notice while they traded in the last minute, in the last hour, and after that.
    uint256 public constant TICK_RECENT = 5;
    uint256 public constant TICK_HOUR = 30;
    uint256 public constant TICK_IDLE = 1_800;
    /// @notice At the every-second pace, ticks that reach this share of people's volume of the last 10 minutes slow to TICK_SLOWED.
    uint256 public constant TICK_VOLUME_CAP_BPS = 3_500;
    uint256 public constant TICK_SLOWED = 5;
    /// @notice A tick's size as a share of the reserve (least, most) and the most it moves the price.
    uint256 public constant TICK_SIZE_MIN_BPS = 40;
    uint256 public constant TICK_SIZE_MAX_BPS = 160;
    uint256 public constant TICK_MOVE_BPS = 40;
    /// @notice Quiet sizes, when nobody has traded for QUIET_AFTER seconds or the reserve is small.
    uint256 public constant QUIET_AFTER = 30;
    uint256 public constant QUIET_SIZE_MIN_BPS = 10;
    uint256 public constant QUIET_SIZE_MAX_BPS = 100;
    uint256 public constant QUIET_MOVE_BPS = 10;

    // -- amounts, in ETH; a coin paired with a stock gets the same worth in the stock, priced at launch ----
    /// @notice What a reserve keeps for trading before idle money counts (2 SOL when written), plus 48 hours of its tick refunds.
    uint256 public constant IDLE_KEEP_ETH = 0.08 ether;
    /// @notice The most one burn trade spends (0.5 SOL).
    uint256 public constant BURN_TRADE_MAX_ETH = 0.02 ether;
    /// @notice A buy this large is sold into whatever it does to the price (0.1 SOL).
    uint256 public constant RELEASE_MIN_BUY_ETH = 0.004 ether;
    /// @notice A reserve under this always ticks at quiet sizes (0.3 SOL).
    uint256 public constant QUIET_RESERVE_ETH = 0.012 ether;
    /// @notice The most one tick repays its caller, and the gas it counts; never more than 0.5% of the reserve's pair.
    uint256 public constant REFUND_MAX_ETH = 0.000002 ether;
    uint256 public constant REFUND_GAS = 200_000;
    /// @notice The refund counts the block's base fee and a tip of this much at most, whatever the caller bid.
    uint256 public constant REFUND_TIP_MAX = 0.01 gwei;

    address public immutable admin;
    /// @notice The deployer may wire the factory once, so the admin wallet never has to sign during deployment.
    address public immutable deployer;
    address public factory;

    struct PoolConfig {
        address token;
        address pair;
        uint16 taxBps;
        bool pairIsCurrency0;
        uint64 launchTime;
        bool registered;
        /// @dev The pool's sqrt price at launch. The coin cannot trade under it: there is no liquidity there.
        uint160 launchSqrtPrice;
    }

    /// @dev The ETH amounts above in units of the coin's pair, fixed at launch. `perEth` is pair units per 1 ETH.
    struct Limits {
        uint128 idleKeep;
        uint128 burnTradeMax;
        uint128 releaseMinBuy;
        uint128 quietReserve;
        uint128 refundMax;
        uint128 perEth;
    }

    struct Reserve {
        /// @dev The pair and the coins the reserve holds, as claims on the PoolManager.
        uint128 cash;
        uint128 coins;
        /// @dev Pair waiting to buy coins that will be burned, and the least `cash` since `lastIdleMove`.
        uint128 burnBudget;
        uint128 idleMin;
        uint64 lastTick;
        uint64 lastPeople;
        uint64 buyWindowUntil;
        /// @dev When a catch last carried the budget (or the coin launched).
        uint64 lastCarry;
        uint64 nextBurnTrade;
        uint64 lastIdleMove;
        /// @dev The run of sales being measured for a catch: when it began, the price before it, the pair sold in it.
        uint64 dropAt;
        uint64 seenAt;
        uint160 dropSqrtPrice;
        /// @dev One bit per second of the last 60 in which people traded; bit 0 is `seenAt`.
        uint64 seen;
        uint32 ticks;
        uint128 dropSold;
        /// @dev Coins bought to burn that could not be taken out yet, held as claims; the next burn takes them too.
        uint128 unburned;
        /// @dev Tick refunds in the current six hours and the six before, for the 48 hours of costs the reserve keeps.
        uint64 spendAt;
        uint96 spendNow;
        uint96 spendBefore;
        /// @dev The pool's sqrt price before the swap now running, written by beforeSwap for afterSwap. (The
        ///      build targets an EVM without transient storage.)
        uint160 preSqrtPrice;
        /// @dev The reference prices (sqrt, Q96) and when they last moved; when a catch last fired.
        uint160 refLo;
        uint160 refHi;
        uint64 refAt;
        uint64 caughtAt;
    }

    mapping(PoolId => PoolConfig) internal _config;
    mapping(PoolId => Limits) internal _limits;
    mapping(PoolId => Reserve) internal _reserve;
    /// @dev Ten one-minute buckets of volume: the minute (32 bits), people's pair volume and the ticks' (112 bits each).
    mapping(PoolId => uint256[10]) internal _volume;
    mapping(address => PoolKey) internal _keyOf;
    /// @notice Pair asset of each coin registered here; zero for native ETH.
    mapping(address => address) public pairOf;
    /// @notice Fees credited to a coin but still held here as V4 claims, waiting for the PoolManager to hold the
    ///         pair. Delivered by the next swap or by {flush}.
    mapping(address => uint256) public owed;

    event PoolRegistered(address indexed token, address indexed pair, PoolId indexed id, uint16 taxBps);
    event FactorySet(address indexed factory);
    event FeeTaken(address indexed token, uint256 fee, uint256 extra, uint256 toReserve, uint256 toBurnBudget);
    event FeeHeld(address indexed token, uint256 amount);
    event FeeDelivered(address indexed token, uint256 amount);
    /// @notice A tick: the reserve bought (`buy`) or sold `coinAmount` of the coin for `pairAmount` of the pair.
    event Ticked(address indexed token, bool buy, uint256 pairAmount, uint256 coinAmount);
    /// @notice A catch: after the price fell `fellBps`, the reserve bought `coinsBought` for `pairSpent`.
    event Caught(address indexed token, uint256 pairSpent, uint256 coinsBought, uint256 fellBps);
    /// @notice `pairSpent` of the burn budget bought `coinsBought`, to be destroyed. `burned` is what was destroyed in this call.
    event Burned(address indexed token, uint256 pairSpent, uint256 coinsBought, uint256 burned);
    /// @notice A release: the reserve sold `coinsSold` into a buy for `pairReceived`.
    event Released(address indexed token, uint256 coinsSold, uint256 pairReceived);
    /// @notice Idle pair moved from the reserve to its burn budget.
    event IdleMoved(address indexed token, uint256 amount);
    event TickRefunded(address indexed token, address indexed to, uint256 amount);

    error BadTax();
    error NotAdmin();
    error NotFactory();
    error AlreadySet();
    error ZeroAddress();
    error NotRegistered();
    /// @notice The reserve's next tick is not due yet.
    error NotDue();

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
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    /// @dev Only the factory starts a pool with this hook,
    function _beforeInitialize(address sender, PoolKey calldata, uint160) internal view override returns (bytes4) {
        if (sender != factory) revert NotFactory();
        return BaseHook.beforeInitialize.selector;
    }

    /// @dev and only the factory adds liquidity to one: the launch position, and nothing after it.
    function _beforeAddLiquidity(address sender, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        internal
        view
        override
        returns (bytes4)
    {
        if (sender != factory) revert NotFactory();
        return BaseHook.beforeAddLiquidity.selector;
    }

    function registerPool(PoolKey calldata key, address token, address pair, uint16 taxBps) external {
        if (msg.sender != factory) revert NotFactory();
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (c.registered) revert AlreadySet();
        if (taxBps < MIN_TAX_BPS || taxBps > MAX_TAX_BPS) revert BadTax();
        c.token = token;
        c.pair = pair;
        c.taxBps = taxBps;
        c.pairIsCurrency0 = Currency.unwrap(key.currency0) == pair;
        c.launchTime = uint64(block.timestamp);
        c.registered = true;
        pairOf[token] = pair;
        _keyOf[token] = key;

        // The ETH amounts in the coin's pair: one for one when the pair is ether, otherwise by the
        // factory's prices of ether and of the pair at this moment.
        uint256 perEth = WAD;
        if (pair != address(0)) {
            uint256 ethUsd = IInkbeatPrices(msg.sender).pairUsdPrice(address(0));
            perEth = (ethUsd * 10 ** uint256(IDecimals(pair).decimals())) / IInkbeatPrices(msg.sender).pairUsdPrice(pair);
        }
        _limits[id] = Limits({
            idleKeep: uint128((IDLE_KEEP_ETH * perEth) / WAD),
            burnTradeMax: uint128((BURN_TRADE_MAX_ETH * perEth) / WAD),
            releaseMinBuy: uint128((RELEASE_MIN_BUY_ETH * perEth) / WAD),
            quietReserve: uint128((QUIET_RESERVE_ETH * perEth) / WAD),
            refundMax: uint128((REFUND_MAX_ETH * perEth) / WAD),
            perEth: uint128(perEth)
        });
        Reserve storage r = _reserve[id];
        r.lastTick = r.lastCarry = r.lastIdleMove = r.spendAt = r.refAt = uint64(block.timestamp);
        c.launchSqrtPrice = r.refLo = r.refHi = _sqrtPrice(id);
        emit PoolRegistered(token, pair, id, taxBps);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function config(PoolId id) external view returns (PoolConfig memory) {
        return _config[id];
    }

    function limitsOf(address token) external view returns (Limits memory) {
        return _limits[_keyOf[token].toId()];
    }

    /// @notice A coin's reserve as it stands, and its holding of the coin valued in the pair at the pool's price.
    function reserveOf(address token) external view returns (Reserve memory r, uint256 coinValue) {
        PoolId id = _keyOf[token].toId();
        r = _reserve[id];
        coinValue = _value(_config[id].pairIsCurrency0, r.coins, _sqrtPrice(id));
    }

    /// @notice The sqrt price of a coin's pool (currency1 per currency0, Q96) and whether the pair is currency0.
    function sqrtPriceOf(address token) external view returns (uint160 sqrtPriceX96, bool pairIsCurrency0) {
        PoolId id = _keyOf[token].toId();
        return (_sqrtPrice(id), _config[id].pairIsCurrency0);
    }

    /// @notice When a coin's next tick is due and how many seconds apart its ticks are now.
    function nextTick(address token) external view returns (uint256 due, uint256 secondsApart) {
        PoolId id = _keyOf[token].toId();
        Reserve storage r = _reserve[id];
        secondsApart = _pace(id, r);
        due = uint256(r.lastTick) + secondsApart;
    }

    /// @notice Total fee bps a swap by `sender` pays right now (base plus the decaying anti-snipe surcharge), and the base alone.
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

    // ---------------------------------------------------------------------
    // The fee, as PadV2Hook takes it
    // ---------------------------------------------------------------------

    /// @dev The fee is `total` bps of what the trader pays (a buy) or of what the pool pays out (a sell),
    ///      however the swap is worded. An exact-output swap names the net amount, so the fee is grossed up.
    function _feeOf(uint256 amount, uint16 total, bool exactOutput) internal pure returns (uint256) {
        return exactOutput ? (amount * total) / (BPS - total) : (amount * total) / BPS;
    }

    /// @dev Exact input: specified = input currency. Exact output: specified = output.
    function _specifiedIsPair(PoolConfig storage c, SwapParams calldata params) internal view returns (bool) {
        bool exactInput = params.amountSpecified < 0;
        bool specifiedIsCurrency0 = exactInput ? params.zeroForOne : !params.zeroForOne;
        return specifiedIsCurrency0 == c.pairIsCurrency0;
    }

    function _beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (!c.registered) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        // The price before this trade, for what the reserve does after it. It stood since the last trade,
        // so it is also what the reference prices learn from.
        uint160 pre = _sqrtPrice(id);
        _reserve[id].preSqrtPrice = pre;
        _observe(c, _reserve[id], pre);
        if (!_specifiedIsPair(c, params)) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        (uint16 total,) = feeBpsNow(id, sender);
        uint256 amount = params.amountSpecified < 0 ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
        uint256 fee = _feeOf(amount, total, params.amountSpecified > 0);
        return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(int128(int256(fee)), 0), 0);
    }

    function _afterSwap(address sender, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (!c.registered) return (BaseHook.afterSwap.selector, 0);
        (uint16 total, uint16 base) = feeBpsNow(id, sender);
        Currency pairCurrency = c.pairIsCurrency0 ? key.currency0 : key.currency1;
        // What the pool moved of the pair: negative when the trader paid it in (a buy).
        int128 dPair = c.pairIsCurrency0 ? delta.amount0() : delta.amount1();

        uint256 fee;
        int128 ret;
        if (_specifiedIsPair(c, params)) {
            // Already returned from beforeSwap as a specified delta; realise it.
            uint256 amount = params.amountSpecified < 0 ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
            fee = _feeOf(amount, total, params.amountSpecified > 0);
        } else {
            uint256 amount = dPair < 0 ? uint256(uint128(-dPair)) : uint256(uint128(dPair));
            fee = _feeOf(amount, total, params.amountSpecified > 0);
            ret = int128(int256(fee));
        }

        Reserve storage r = _reserve[id];
        if (fee != 0) {
            uint256 baseFee = (fee * base) / total;
            uint256 kept = (baseFee * RESERVE_BPS) / BPS;
            uint256 toBurn = (kept * BURN_SHARE_BPS) / BPS;
            if (kept != 0) {
                poolManager.mint(address(this), pairCurrency.toId(), kept);
                r.cash += uint128(kept - toBurn);
                r.burnBudget += uint128(toBurn);
            }
            _deliver(pairCurrency, c.token, fee - kept);
            IInkbeatCoin(c.token).accrue(baseFee, fee - baseFee, kept);
            emit FeeTaken(c.token, baseFee, fee - baseFee, kept - toBurn, toBurn);
        }

        // The reserve's answer to this trade. The factory's own first buy is part of the launch, not a trade.
        if (sender != factory && dPair != 0) {
            bool buy = dPair < 0;
            uint256 pairAmount = uint256(uint128(buy ? -dPair : dPair)) + (buy ? fee : 0);
            uint160 pre = r.preSqrtPrice;
            uint160 post = _sqrtPrice(id);
            _seen(r);
            _addVolume(id, pairAmount, false);
            PoolKey memory k = key;
            if (buy) {
                uint256 ratio = _priceRatio(c.pairIsCurrency0, pre, post);
                _release(k, c, r, id, pairAmount, ratio > WAD ? ((ratio - WAD) * BPS) / WAD : 0, pre);
            } else {
                if (block.timestamp - r.dropAt > CATCH_WINDOW) {
                    r.dropAt = uint64(block.timestamp);
                    r.dropSqrtPrice = pre;
                    r.dropSold = 0;
                }
                r.dropSold += uint128(pairAmount);
                // The fall is measured from the lower of the price before these sales and the low reference:
                // selling off a price that was only just pushed up is not a fall.
                uint160 from = _lower(c.pairIsCurrency0, r.dropSqrtPrice, r.refLo);
                uint256 ratio = _priceRatio(c.pairIsCurrency0, from, post);
                uint256 fell = ratio < WAD ? ((WAD - ratio) * BPS) / WAD : 0;
                if (fell >= CATCH_TRIGGER_BPS && block.timestamp - r.caughtAt >= CATCH_WINDOW) {
                    uint256 sold = r.dropSold;
                    r.caughtAt = uint64(block.timestamp);
                    _catch(k, c, r, sold, fell, from);
                    // Sales until the next catch may fire are measured from where this one left the price.
                    r.dropAt = uint64(block.timestamp);
                    r.dropSqrtPrice = _sqrtPrice(id);
                    r.dropSold = 0;
                }
            }
        }
        return (BaseHook.afterSwap.selector, ret);
    }

    /// @dev Move `fee` (plus anything held from earlier swaps) to the coin when the PoolManager physically
    ///      holds enough of the pair; otherwise keep it as a claim on this hook until it does.
    function _deliver(Currency cur, address token, uint256 fee) internal {
        uint256 held = owed[token];
        uint256 due = held + fee;
        if (due == 0) return;
        if (cur.balanceOf(address(poolManager)) >= due) {
            if (held != 0) {
                owed[token] = 0;
                poolManager.burn(address(this), cur.toId(), held);
                emit FeeDelivered(token, held);
            }
            poolManager.take(cur, token, due);
        } else if (fee != 0) {
            poolManager.mint(address(this), cur.toId(), fee);
            owed[token] = due;
            emit FeeHeld(token, fee);
        }
    }

    /// @notice Deliver fees still held here as claims to `token`. Anyone may call; the coin does before every payout.
    function flush(address token) external returns (uint256 amount) {
        amount = owed[token];
        if (amount == 0) return 0;
        poolManager.unlock(abi.encode(uint8(0), token, address(0)));
    }

    // ---------------------------------------------------------------------
    // Tick
    // ---------------------------------------------------------------------

    /// @notice Make `token`'s reserve tick. Anyone may call, once the tick is due (see {nextTick}); the reserve
    ///         repays the caller a small, capped share of the gas in the pair.
    function tick(address token) external {
        if (address(_keyOf[token].hooks) == address(0)) revert NotRegistered();
        poolManager.unlock(abi.encode(uint8(1), token, msg.sender));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (uint8 action, address token, address caller) = abi.decode(data, (uint8, address, address));
        if (action == 0) {
            // {flush}: burn the held claims and move the pair to the coin.
            Currency cur = Currency.wrap(pairOf[token]);
            uint256 amount = owed[token];
            owed[token] = 0;
            poolManager.burn(address(this), cur.toId(), amount);
            poolManager.take(cur, token, amount);
            emit FeeDelivered(token, amount);
        } else {
            _tick(token, caller);
        }
        return "";
    }

    function _tick(address token, address caller) internal {
        PoolKey memory key = _keyOf[token];
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        Reserve storage r = _reserve[id];
        Limits storage l = _limits[id];
        if (block.timestamp < uint256(r.lastTick) + _pace(id, r)) revert NotDue();

        uint160 px = _sqrtPrice(id);
        _observe(c, r, px);
        uint256 cash = r.cash;
        uint256 coinValue = _value(c.pairIsCurrency0, r.coins, px);
        uint256 money = cash + coinValue;
        // Where the reserve stops buying, and where it stops selling.
        uint160 buyCap = _limitFrom(r.refLo, c.pairIsCurrency0, REF_BAND_BPS);
        uint160 sellFloor = _limitFrom(r.refHi, !c.pairIsCurrency0, REF_BAND_BPS);
        // The caller picks the block, not the trade: the size and the side come from the reserve and this number.
        uint256 rnd = uint256(keccak256(abi.encode(block.prevrandao, id, r.ticks, block.timestamp)));
        if (money != 0) {
            bool quiet = block.timestamp - r.lastPeople > QUIET_AFTER || money < l.quietReserve;
            uint256 lo = quiet ? QUIET_SIZE_MIN_BPS : TICK_SIZE_MIN_BPS;
            uint256 hi = quiet ? QUIET_SIZE_MAX_BPS : TICK_SIZE_MAX_BPS;
            uint256 amount = (money * (lo + (rnd % (hi - lo + 1)))) / BPS;
            uint256 buyOdds = block.timestamp < r.buyWindowUntil
                ? BUY_WINDOW_BUYS_BPS
                : coinValue * BPS < 3_000 * money ? 7_200 : coinValue * BPS > 5_000 * money ? 2_800 : 5_000;
            bool buy = ((rnd >> 128) % BPS) < buyOdds;
            bool canBuy = cash >= amount && (coinValue + amount) * BPS <= MAX_COIN_SHARE_BPS * money && _cheaper(c.pairIsCurrency0, px, buyCap);
            bool canSell = coinValue >= amount && _cheaper(c.pairIsCurrency0, sellFloor, px);
            if (buy && !canBuy) buy = false;
            if (!buy && !canSell) {
                if (canBuy) buy = true;
                else amount = 0;
            }
            if (amount != 0) {
                uint256 move = quiet ? QUIET_MOVE_BPS : TICK_MOVE_BPS;
                if (buy) {
                    // A budget no catch has carried for a while rides on this buy, as much again at most.
                    uint256 ride = block.timestamp - r.lastCarry > BURN_WAIT ? _min(r.burnBudget, amount) : 0;
                    (uint256 spent, uint256 kept) =
                        _buy(key, c, r, amount, ride, _lower(c.pairIsCurrency0, _limitFrom(px, c.pairIsCurrency0, move), buyCap));
                    if (spent != 0) {
                        _addVolume(id, spent, true);
                        emit Ticked(token, true, spent, kept);
                    }
                } else {
                    uint256 coinsIn = FullMath.mulDiv(r.coins, amount, coinValue);
                    (uint256 sold, uint256 got) =
                        _sell(key, c, r, coinsIn, _higher(c.pairIsCurrency0, _limitFrom(px, !c.pairIsCurrency0, move), sellFloor));
                    if (sold != 0) {
                        _addVolume(id, got, true);
                        emit Ticked(token, false, got, sold);
                    }
                }
            }
        }
        r.lastTick = uint64(block.timestamp);
        unchecked {
            r.ticks++;
        }

        // Idle money: the least the reserve held since the last look, above what it keeps for trading.
        if (r.cash < r.idleMin) r.idleMin = r.cash;
        if (block.timestamp - r.lastIdleMove >= IDLE_EVERY) {
            uint256 keep = uint256(l.idleKeep) + 8 * uint256(r.spendNow > r.spendBefore ? r.spendNow : r.spendBefore);
            uint256 idle = _min(r.idleMin, r.cash);
            if (idle > keep) {
                r.cash -= uint128(idle - keep);
                r.burnBudget += uint128(idle - keep);
                emit IdleMoved(token, idle - keep);
            }
            r.lastIdleMove = uint64(block.timestamp);
            r.idleMin = r.cash;
        }

        // A burn trade of its own, for a budget that has waited, when nobody is trading.
        if (
            r.burnBudget != 0 && block.timestamp - r.lastCarry > BURN_WAIT && block.timestamp - r.lastPeople >= BURN_QUIET
                && block.timestamp >= r.nextBurnTrade
        ) {
            _buy(
                key, c, r, 0, _min(r.burnBudget, l.burnTradeMax),
                _lower(c.pairIsCurrency0, _limitFrom(_sqrtPrice(id), c.pairIsCurrency0, BURN_TRADE_MOVE_BPS), buyCap)
            );
            r.nextBurnTrade = uint64(block.timestamp + BURN_GAP_MIN + ((rnd >> 64) % (BURN_GAP_MAX - BURN_GAP_MIN + 1)));
        }

        _refund(c, r, l, caller);
    }

    /// @dev Repay the tick's caller: REFUND_GAS at this transaction's gas price, in the pair, capped.
    function _refund(PoolConfig storage c, Reserve storage r, Limits storage l, address caller) internal {
        uint256 gasPrice = _min(tx.gasprice, block.basefee + REFUND_TIP_MAX);
        uint256 amount = _min(_min((REFUND_GAS * gasPrice * l.perEth) / WAD, l.refundMax), r.cash / 200);
        Currency cur = Currency.wrap(c.pair);
        if (amount == 0 || cur.balanceOf(address(poolManager)) < amount) return;
        r.cash -= uint128(amount);
        poolManager.burn(address(this), cur.toId(), amount);
        poolManager.take(cur, caller, amount);
        if (block.timestamp - r.spendAt >= 6 hours) {
            r.spendBefore = block.timestamp - r.spendAt >= 12 hours ? 0 : r.spendNow;
            r.spendNow = 0;
            r.spendAt = uint64(block.timestamp);
        }
        r.spendNow += uint96(amount);
        emit TickRefunded(c.token, caller, amount);
    }

    // ---------------------------------------------------------------------
    // Catch and release
    // ---------------------------------------------------------------------

    /// @dev `from` is the price the fall was measured from; the catch does not lift the price above it.
    function _catch(PoolKey memory key, PoolConfig storage c, Reserve storage r, uint256 sold, uint256 fellBps, uint160 from) internal {
        r.buyWindowUntil = uint64(block.timestamp + _min(BUY_WINDOW_MAX, (fellBps * BUY_WINDOW_PER_PCT) / 100));
        uint256 cash = r.cash;
        uint256 coinValue = _value(c.pairIsCurrency0, r.coins, _sqrtPrice(key.toId()));
        uint256 cap = (MAX_COIN_SHARE_BPS * (cash + coinValue)) / BPS;
        uint256 spend = _min(_min((sold * CATCH_SHARE_BPS) / BPS, (cash * CATCH_MAX_CASH_BPS) / BPS), cap > coinValue ? cap - coinValue : 0);
        if (spend == 0) return;
        // The budget rides on the catch, as much again at most: together they never buy back more than was sold.
        uint256 ride = _min(r.burnBudget, spend);
        (uint256 spent, uint256 kept) = _buy(key, c, r, spend, ride, from);
        if (ride != 0) r.lastCarry = uint64(block.timestamp);
        if (r.cash < r.idleMin) r.idleMin = r.cash;
        if (spent != 0) emit Caught(c.token, spent, kept, fellBps);
    }

    /// @dev `pre` is the price before the buy. The release sells neither under it nor under the high reference.
    function _release(PoolKey memory key, PoolConfig storage c, Reserve storage r, PoolId id, uint256 bought, uint256 roseBps, uint160 pre)
        internal
    {
        if (block.timestamp < r.buyWindowUntil || r.coins == 0) return;
        if (roseBps < RELEASE_TRIGGER_BPS && bought < _limits[id].releaseMinBuy) return;
        uint256 coinValue = _value(c.pairIsCurrency0, r.coins, _sqrtPrice(id));
        if (coinValue * BPS <= RELEASE_MIN_COIN_SHARE_BPS * (uint256(r.cash) + coinValue)) return;
        uint256 worth = _min(coinValue, (bought * RELEASE_SHARE_BPS) / BPS);
        (uint256 sold, uint256 got) = _sell(key, c, r, FullMath.mulDiv(r.coins, worth, coinValue), _higher(c.pairIsCurrency0, pre, r.refHi));
        if (sold != 0) emit Released(c.token, sold, got);
    }

    // ---------------------------------------------------------------------
    // The reserve's own swaps
    // ---------------------------------------------------------------------

    /// @dev Buy the coin with `forReserve` of the reserve's pair and `forBurn` of its burn budget, in one swap, not
    ///      past `limit` (0 for none). The coins are divided as the pair was: the reserve keeps its part as a
    ///      claim, the budget's part is destroyed. Returns the reserve's own part: pair spent and coins kept.
    function _buy(PoolKey memory key, PoolConfig storage c, Reserve storage r, uint256 forReserve, uint256 forBurn, uint160 limit)
        internal
        returns (uint256 spent, uint256 kept)
    {
        uint256 total = forReserve + forBurn;
        if (total == 0) return (0, 0);
        (uint256 used, uint256 out) = _swap(key, c.pairIsCurrency0, total, limit);
        if (used == 0) return (0, 0);
        (Currency pairCur, Currency coinCur) = c.pairIsCurrency0 ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        poolManager.burn(address(this), pairCur.toId(), used);
        uint256 burnSpent = (used * forBurn) / total;
        uint256 burnCoins = (out * forBurn) / total;
        spent = used - burnSpent;
        kept = out - burnCoins;
        r.cash -= uint128(spent);
        r.burnBudget -= uint128(burnSpent);
        if (kept != 0) {
            poolManager.mint(address(this), coinCur.toId(), kept);
            r.coins += uint128(kept);
        }
        if (burnCoins != 0) {
            // The PoolManager may not hold the coins yet: on a sale the seller's coins arrive after the swap.
            // Then they are kept as a claim and destroyed by a later burn, so the trade is never held up.
            uint256 held = r.unburned;
            uint256 burned;
            if (IERC20Minimal(c.token).balanceOf(address(poolManager)) >= uint256(r.coins) + held + burnCoins) {
                if (held != 0) {
                    r.unburned = 0;
                    poolManager.burn(address(this), coinCur.toId(), held);
                }
                burned = held + burnCoins;
                poolManager.take(coinCur, address(this), burned);
                IInkbeatCoin(c.token).burn(burned);
            } else {
                poolManager.mint(address(this), coinCur.toId(), burnCoins);
                r.unburned = uint128(held + burnCoins);
            }
            emit Burned(c.token, burnSpent, burnCoins, burned);
        }
    }

    /// @dev Sell `coinsIn` of the reserve's coins for the pair, not past `limit` (0 for none).
    function _sell(PoolKey memory key, PoolConfig storage c, Reserve storage r, uint256 coinsIn, uint160 limit)
        internal
        returns (uint256 sold, uint256 got)
    {
        if (coinsIn == 0) return (0, 0);
        (sold, got) = _swap(key, !c.pairIsCurrency0, coinsIn, limit);
        if (sold == 0) return (0, 0);
        (Currency pairCur, Currency coinCur) = c.pairIsCurrency0 ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        poolManager.burn(address(this), coinCur.toId(), sold);
        r.coins -= uint128(sold);
        if (got != 0) {
            poolManager.mint(address(this), pairCur.toId(), got);
            r.cash += uint128(got);
        }
    }

    /// @dev Swap exactly `amountIn` of currency0 (`zeroForOne`) or currency1 in the coin's pool, stopping at
    ///      `limit` (0 for none). Returns what went in and what came out; both are left as this hook's deltas.
    function _swap(PoolKey memory key, bool zeroForOne, uint256 amountIn, uint160 limit) internal returns (uint256 used, uint256 out) {
        uint160 edge = zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        if (limit == 0 || (zeroForOne ? limit < edge : limit > edge)) limit = edge;
        // A pool with nothing left on that side has its price at the limit already, and a swap from there would revert.
        uint160 px = _sqrtPrice(key.toId());
        if (zeroForOne ? px <= limit : px >= limit) return (0, 0);
        BalanceDelta d = poolManager.swap(key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: limit}), "");
        (int128 dIn, int128 dOut) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        if (dIn < 0) used = uint256(uint128(-dIn));
        if (dOut > 0) out = uint256(uint128(dOut));
    }

    // ---------------------------------------------------------------------
    // Pace
    // ---------------------------------------------------------------------

    /// @dev Mark this second as one people traded in.
    function _seen(Reserve storage r) internal {
        uint256 gap = block.timestamp - r.seenAt;
        r.seen = uint64((gap >= 60 ? 0 : (uint256(r.seen) << gap) & ((1 << 60) - 1)) | 1);
        r.seenAt = uint64(block.timestamp);
        r.lastPeople = uint64(block.timestamp);
    }

    function _addVolume(PoolId id, uint256 amount, bool mine) internal {
        uint256 minute = block.timestamp / 60;
        uint256 slot = _volume[id][minute % 10];
        uint256 people;
        uint256 ticks;
        if (slot >> 224 == uint32(minute)) {
            people = (slot >> 112) & ((1 << 112) - 1);
            ticks = slot & ((1 << 112) - 1);
        }
        if (mine) ticks = _min(ticks + amount, (1 << 112) - 1);
        else people = _min(people + amount, (1 << 112) - 1);
        _volume[id][minute % 10] = (uint256(uint32(minute)) << 224) | (people << 112) | ticks;
    }

    /// @dev Seconds between ticks now: by how many of the last 60 seconds people traded in, how long ago they
    ///      last did, and at the fastest pace, the ticks' share of people's volume of the last 10 minutes.
    function _pace(PoolId id, Reserve storage r) internal view returns (uint256) {
        uint256 gap = block.timestamp - r.seenAt;
        uint256 bits = gap >= 60 ? 0 : (uint256(r.seen) << gap) & ((1 << 60) - 1);
        uint256 active;
        while (bits != 0) {
            bits &= bits - 1;
            ++active;
        }
        if (active >= ACTIVE_SECONDS) {
            uint256 minute = block.timestamp / 60;
            uint256 people;
            uint256 ticks;
            for (uint256 i; i < 10; ++i) {
                uint256 slot = _volume[id][i];
                if (minute - (slot >> 224) < 10) {
                    people += (slot >> 112) & ((1 << 112) - 1);
                    ticks += slot & ((1 << 112) - 1);
                }
            }
            return ticks != 0 && ticks * BPS >= people * TICK_VOLUME_CAP_BPS ? TICK_SLOWED : TICK_ACTIVE;
        }
        uint256 since = block.timestamp - r.lastPeople;
        if (since <= 60) return TICK_RECENT;
        if (since <= 3_600) return TICK_HOUR;
        return TICK_IDLE;
    }

    // ---------------------------------------------------------------------
    // Prices
    // ---------------------------------------------------------------------

    /// @dev Move the reference prices toward `px`, the price that stood until this second. Nothing moves
    ///      twice in one second, so nothing a transaction does to the price can move them.
    function _observe(PoolConfig storage c, Reserve storage r, uint160 px) internal {
        uint256 dt = block.timestamp - r.refAt;
        if (dt == 0) return;
        // A pool with no pair left in range can be pushed under its launch price for nothing; that is not a price.
        if (_cheaper(c.pairIsCurrency0, px, c.launchSqrtPrice)) px = c.launchSqrtPrice;
        r.refLo = _toward(r.refLo, px, dt, _cheaper(c.pairIsCurrency0, px, r.refLo) ? REF_FAST : REF_SLOW);
        r.refHi = _toward(r.refHi, px, dt, _cheaper(c.pairIsCurrency0, px, r.refHi) ? REF_SLOW : REF_FAST);
        r.refAt = uint64(block.timestamp);
    }

    /// @dev `ref` after `dt` seconds of `px`, with time constant `tau`: the gap shrinks by 1 / (1 + x + x²/2), x = dt / tau.
    function _toward(uint160 ref, uint160 px, uint256 dt, uint256 tau) internal pure returns (uint160) {
        if (dt > 64 * tau) return px;
        uint256 num = 2 * tau * tau;
        uint256 den = num + 2 * tau * dt + dt * dt;
        return px > ref ? px - uint160((uint256(px - ref) * num) / den) : px + uint160((uint256(ref - px) * num) / den);
    }

    /// @dev Whether the coin is cheaper at sqrt price `a` than at `b`.
    function _cheaper(bool pairIsCurrency0, uint160 a, uint160 b) internal pure returns (bool) {
        return pairIsCurrency0 ? a > b : a < b;
    }

    /// @dev Of two sqrt prices, the one at which the coin is cheaper, and the one at which it is dearer.
    function _lower(bool pairIsCurrency0, uint160 a, uint160 b) internal pure returns (uint160) {
        return _cheaper(pairIsCurrency0, a, b) ? a : b;
    }

    function _higher(bool pairIsCurrency0, uint160 a, uint160 b) internal pure returns (uint160) {
        return _cheaper(pairIsCurrency0, a, b) ? b : a;
    }

    function _sqrtPrice(PoolId id) internal view returns (uint160 px) {
        (px,,,) = StateLibrary.getSlot0(poolManager, id);
    }

    /// @dev `coins` valued in the pair at sqrt price `px` (currency1 per currency0, Q96).
    function _value(bool pairIsCurrency0, uint256 coins, uint160 px) internal pure returns (uint256) {
        if (coins == 0 || px == 0) return 0;
        return pairIsCurrency0 ? FullMath.mulDiv(FullMath.mulDiv(coins, Q96, px), Q96, px) : FullMath.mulDiv(FullMath.mulDiv(coins, px, Q96), px, Q96);
    }

    /// @dev The coin's price at `to` over its price at `from`, in WAD: above WAD, it rose.
    function _priceRatio(bool pairIsCurrency0, uint160 from, uint160 to) internal pure returns (uint256) {
        if (from == 0 || to == 0) return WAD;
        uint256 root = pairIsCurrency0 ? FullMath.mulDiv(from, WAD, to) : FullMath.mulDiv(to, WAD, from);
        // A ratio past any real one (a pool emptied of its liquidity) is capped, so that it cannot overflow.
        if (root > 1e30) root = 1e30;
        return (root * root) / WAD;
    }

    /// @dev The sqrt price a swap of currency0 in (`zeroForOne`) or currency1 in may reach, `moveBps` of price away from `px`.
    function _limitFrom(uint160 px, bool zeroForOne, uint256 moveBps) internal pure returns (uint160) {
        // A price move of m is a sqrt price move of about m / 2.
        return uint160(zeroForOne ? (uint256(px) * (2 * BPS - moveBps)) / (2 * BPS) : (uint256(px) * (2 * BPS + moveBps)) / (2 * BPS));
    }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
