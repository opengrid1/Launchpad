// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TransientStateLibrary} from "@uniswap/v4-core/src/libraries/TransientStateLibrary.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {PairToken} from "./PairToken.sol";
import {IPairPriceSource} from "./PairPriceSources.sol";

/// @notice Pair token market for an asset that lives on another chain, on Uniswap v4 (native ETH / pair token).
/// The pair token has a fixed supply, minted once to this hook, and the unsold part stays in the PoolManager as the
/// hook's claims. The hook owns all liquidity in two thin bands:
///   - the buy band, below the buy price: pair tokens from the unsold supply, for buyers (bounded, see below);
///   - the sell band, above the sell price: every wei of the ETH reserve, for sellers.
/// Prices come from an oracle and are made manipulation-resistant:
///   - buyers pay the higher of the oracle (plus its confidence band) and a slow moving average of the oracle;
///     sellers get the lower. A pump of the asset's real market only pays out after it has held for about an hour.
///     A new observation gains weight in the average only as real time passes (at most EMA_STEP seconds per update).
///   - pair tokens in circulation are capped: `capEth` worth, plus SURPLUS_MULTIPLE times whatever the reserve holds
///     above what it owes (fees and deposits), and new ones are limited per window (`windowCapEth`).
///   - a stale oracle stops trading.
/// The 1.5% pool fee is earned by the hook's positions and stays in the reserve until it is swept.
/// The treasury can take what the reserve holds above what holders are owed (see `sweep`): fees, deposits and the gain
/// when the asset falls against ETH. What holders are owed is valued at the worse of the live price and its average, and
/// `sweepCoverageBps` of it always stays.
/// No owner: nobody can issue tokens outside these rules, take the ETH holders are owed, add other liquidity or upgrade it.
contract PairPairHookV2 is IHooks, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using StateLibrary for IPoolManager;
    using TransientStateLibrary for IPoolManager;

    struct Config {
        IPairPriceSource assetSource; // asset / USD
        IPairPriceSource ethSource; // ETH / USD
        int24 bandTicks; // width of each band
        uint256 depthEth; // ETH value of pair tokens kept in the buy band
        uint256 emaSeconds; // time constant of the moving average
        uint256 capEth; // most pair tokens that may circulate, valued in ETH
        uint256 windowSeconds; // length of the issuance window
        uint256 windowCapEth; // most new pair tokens per window, valued in ETH
        uint256 supply; // fixed pair token supply (18 decimals), the hard ceiling on circulation
        address treasury; // the one address that can sweep, and where swept ETH goes
        uint256 sweepCoverageBps; // reserve that stays after a sweep, in basis points of what holders are owed
    }

    uint160 public constant PERMISSION_FLAGS = (1 << 13) | (1 << 11) | (1 << 9) | (1 << 7);
    uint24 public constant POOL_FEE = 15_000; // 1.5% in Uniswap fee pips
    int24 public constant TICK_SPACING = 1;
    uint256 public constant EMA_STEP = 60;
    // each ETH the reserve holds above what it owes lets this many ETH more circulate: that part stays fully covered
    // through a 50% rise of the asset against ETH
    uint256 public constant SURPLUS_MULTIPLE = 2;
    bytes32 private constant BUY_BAND = bytes32(uint256(1));
    bytes32 private constant SELL_BAND = bytes32(uint256(2));
    uint256 private constant DUST = 16;

    IPoolManager public immutable manager;
    PairToken public immutable pairToken;
    IPairPriceSource public immutable assetSource;
    IPairPriceSource public immutable ethSource;
    int24 public immutable bandTicks;
    uint256 public immutable depthEth;
    uint256 public immutable emaSeconds;
    uint256 public immutable capEth;
    uint256 public immutable windowSeconds;
    uint256 public immutable windowCapEth;
    address public immutable treasury;
    uint256 public immutable sweepCoverageBps;

    bool public initialized;
    int24 public buyTick;
    int24 public sellTick;
    uint128 public buyLiquidity;
    uint128 public sellLiquidity;
    uint256 public ethClaims;
    uint256 public pairClaims;
    // moving average of the oracle tick, in millionths of a tick
    int256 public emaE6;
    int24 public lastMid;
    uint64 public emaTime;
    // issuance window
    uint64 public windowStart;
    uint256 public windowBase;

    error Unauthorized();
    error Invalid();
    error TooLarge();

    event Recentred(int24 buyTick, int24 sellTick, int24 oracleTick, int256 emaE6, uint256 reserveEth, uint256 bandPair, uint256 outstanding);
    event Deposited(address indexed from, uint256 amount);
    event Swept(address indexed to, uint256 amount, uint256 reserveLeft, uint256 owed);

    constructor(IPoolManager manager_, Config memory c, string memory name_, string memory symbol_, string memory uri_) {
        if (
            address(manager_).code.length == 0 || c.bandTicks < 1 || c.bandTicks > 1000 || c.depthEth == 0 || c.emaSeconds == 0
                || c.capEth < c.depthEth || c.windowSeconds == 0 || c.windowCapEth == 0 || c.supply == 0
                || c.treasury == address(0) || c.sweepCoverageBps < 10_000
        ) revert Invalid();
        manager = manager_;
        assetSource = c.assetSource;
        ethSource = c.ethSource;
        bandTicks = c.bandTicks;
        depthEth = c.depthEth;
        emaSeconds = c.emaSeconds;
        capEth = c.capEth;
        windowSeconds = c.windowSeconds;
        windowCapEth = c.windowCapEth;
        treasury = c.treasury;
        sweepCoverageBps = c.sweepCoverageBps;
        pairToken = new PairToken(name_, symbol_, uri_, c.supply);
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeRemoveLiquidity = true;
        p.beforeSwap = true;
    }

    function poolKey() public view returns (PoolKey memory) {
        return PoolKey(CurrencyLibrary.ADDRESS_ZERO, Currency.wrap(address(pairToken)), POOL_FEE, TICK_SPACING, IHooks(address(this)));
    }

    function poolId() public view returns (bytes32) {
        return PoolId.unwrap(poolKey().toId());
    }

    // ---------------------------------------------------------------- prices

    /// @dev Tick of `num / den` (pair tokens per ETH), rounded down.
    function _tickOf(uint256 num, uint256 den) private view returns (int24) {
        uint256 root = Math.sqrt(FullMath.mulDiv(num, 1 << 192, den));
        if (root <= TickMath.MIN_SQRT_PRICE || root >= TickMath.MAX_SQRT_PRICE) revert Invalid();
        int24 t = TickMath.getTickAtSqrtPrice(uint160(root));
        int24 limit = TickMath.MAX_TICK - bandTicks - 2;
        if (t <= -limit || t >= limit) revert Invalid();
        return t;
    }

    /// @dev The moving average after observing `mid` now: the time since the last update counts at the last observed
    /// tick, except the most recent EMA_STEP seconds which count at `mid`.
    function _emaWith(int24 mid) private view returns (int256 e) {
        if (emaTime == 0) return int256(mid) * 1e6;
        uint256 dt = block.timestamp - emaTime;
        e = emaE6;
        uint256 recent = dt < EMA_STEP ? dt : EMA_STEP;
        uint256 old = dt - recent;
        if (old != 0) e += (int256(lastMid) * 1e6 - e) * int256(old) / int256(old + emaSeconds);
        if (recent != 0) e += (int256(mid) * 1e6 - e) * int256(recent) / int256(recent + emaSeconds);
    }

    /// @notice The current buy and sell ticks (pair tokens per ETH): buyers receive at `buy`, sellers pay at `sell`.
    /// `buy <= mid <= sell`; the gap widens with the oracle confidence band and with any lag of the average.
    function quoteTicks() public view returns (int24 buy, int24 sell, int24 mid, int256 ema, uint256 assetUsd, uint256 ethUsd) {
        uint256 ac;
        uint256 ec;
        (assetUsd, ac,) = assetSource.latest();
        (ethUsd, ec,) = ethSource.latest();
        mid = _tickOf(ethUsd, assetUsd);
        int24 low = _tickOf(ethUsd > ec ? ethUsd - ec : 1, assetUsd + ac);
        int24 high = _tickOf(ethUsd + ec, assetUsd > ac ? assetUsd - ac : 1) + 1;
        ema = _emaWith(mid);
        int24 emaTick = int24(ema / 1e6);
        buy = low < emaTick ? low : emaTick;
        sell = high > emaTick + 1 ? high : emaTick + 1;
    }

    // ---------------------------------------------------------------- views for the site and the backstop

    function _amounts(int24 lower, int24 upper, uint128 l, uint160 sp) private pure returns (uint256 a0, uint256 a1) {
        if (l == 0) return (0, 0);
        uint160 sl = TickMath.getSqrtPriceAtTick(lower);
        uint160 su = TickMath.getSqrtPriceAtTick(upper);
        if (sp <= sl) {
            a0 = SqrtPriceMath.getAmount0Delta(sl, su, l, false);
        } else if (sp >= su) {
            a1 = SqrtPriceMath.getAmount1Delta(sl, su, l, false);
        } else {
            a0 = SqrtPriceMath.getAmount0Delta(sp, su, l, false);
            a1 = SqrtPriceMath.getAmount1Delta(sl, sp, l, false);
        }
    }

    /// @notice ETH the hook's positions hold (the reserve), unsold pair tokens, and pair tokens in circulation.
    function position() public view returns (uint256 reserveEth, uint256 inventory, uint256 outstanding) {
        (uint160 sp,,,) = manager.getSlot0(PoolId.wrap(poolId()));
        (uint256 b0, uint256 b1) = _amounts(buyTick - bandTicks, buyTick, buyLiquidity, sp);
        (uint256 s0, uint256 s1) = _amounts(sellTick, sellTick + bandTicks, sellLiquidity, sp);
        reserveEth = b0 + s0 + ethClaims;
        inventory = b1 + s1 + pairClaims + pairToken.balanceOf(address(this));
        uint256 supply = pairToken.totalSupply();
        outstanding = supply > inventory ? supply - inventory : 0;
    }

    /// @notice ETH value of the pair tokens in circulation at the oracle price: what the reserve owes if all were sold.
    function liabilityEth() public view returns (uint256) {
        (,, uint256 outstanding) = position();
        if (outstanding == 0) return 0;
        (uint256 assetUsd,,) = assetSource.latest();
        (uint256 ethUsd,,) = ethSource.latest();
        return FullMath.mulDiv(outstanding, assetUsd, ethUsd);
    }

    /// @notice Reserve over liability in basis points (max when nothing circulates).
    function coverageBps() public view returns (uint256) {
        uint256 liability = liabilityEth();
        if (liability == 0) return type(uint256).max;
        (uint256 reserveEth,,) = position();
        return FullMath.mulDiv(reserveEth, 10_000, liability);
    }

    /// @dev The ETH to keep for `outstanding` pair tokens: their value at the `buy` tick, the highest price the asset has
    /// (the worse of the live price with its confidence band and the average), times the coverage. A price pushed down
    /// counts only after the average has followed it, about an hour later.
    function _keep(int24 buy, uint256 outstanding) private view returns (uint256 owed, uint256 keep) {
        if (outstanding == 0) return (0, 0);
        uint256 sp = TickMath.getSqrtPriceAtTick(buy);
        owed = FullMath.mulDivRoundingUp(FullMath.mulDivRoundingUp(outstanding, 1 << 96, sp), 1 << 96, sp);
        keep = FullMath.mulDivRoundingUp(owed, sweepCoverageBps, 10_000);
    }

    /// @notice ETH the treasury can sweep now. The sweep itself can be a little more: it also counts the fees still
    /// uncollected in the bands.
    function sweepable() external view returns (uint256) {
        (int24 buy,,,,,) = quoteTicks();
        (uint256 reserveEth,, uint256 outstanding) = position();
        (, uint256 keep) = _keep(buy, outstanding);
        return reserveEth > keep + DUST ? reserveEth - keep - DUST : 0;
    }

    // ---------------------------------------------------------------- lifecycle (anyone can call; nothing here is privileged)

    function initializePool() external {
        if (initialized) revert Invalid();
        initialized = true;
        (int24 buy,,,,,) = quoteTicks();
        // Uniswap skips a hook's own callbacks when the hook is the caller, so this initialize, the band moves and the
        // price moves in _recentre never reach the callbacks below; anything that does reach them came from outside.
        manager.initialize(poolKey(), TickMath.getSqrtPriceAtTick(buy));
        windowStart = uint64(block.timestamp);
        manager.unlock(abi.encode(uint256(0), uint256(0)));
    }

    /// @notice Adds ETH to the reserve (the treasury backstop). It leaves by someone selling pair tokens or, while it is
    /// above what holders are owed, by a sweep.
    function deposit() external payable {
        if (msg.value == 0 || !initialized) revert Invalid();
        manager.unlock(abi.encode(msg.value, uint256(0)));
        emit Deposited(msg.sender, msg.value);
    }

    /// @notice Sends the treasury up to `max` of the ETH above `sweepCoverageBps` of what holders are owed. It needs a
    /// live price, so a pool whose price has stopped can't be swept. It reverts when nothing can be taken.
    function sweep(uint256 max) external {
        if (msg.sender != treasury) revert Unauthorized();
        if (max == 0 || !initialized) revert Invalid();
        manager.unlock(abi.encode(uint256(0), max));
    }

    /// @notice Records an oracle observation in the moving average and re-centres if the prices moved. Any keeper may call.
    function poke() external {
        if (!initialized) revert Invalid();
        manager.unlock(abi.encode(uint256(0), uint256(0)));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(manager)) revert Unauthorized();
        (uint256 amount, uint256 sweepMax) = abi.decode(data, (uint256, uint256));
        if (amount != 0) manager.settle{value: amount}();
        _recentre(sweepMax);
        return "";
    }

    // ---------------------------------------------------------------- the bands

    function _modify(PoolKey memory key, int24 lower, int24 upper, int256 delta, bytes32 salt) private {
        manager.modifyLiquidity(key, IPoolManager.ModifyLiquidityParams(lower, upper, delta, salt), "");
    }

    function _recentre(uint256 sweepMax) private {
        PoolKey memory key = poolKey();
        Currency pair = key.currency1;
        (int24 buy, int24 sell, int24 mid, int256 ema, uint256 assetUsd, uint256 ethUsd) = quoteTicks();
        emaE6 = ema;
        lastMid = mid;
        emaTime = uint64(block.timestamp);
        int24 w = bandTicks;
        // 1. take both bands and held claims back as credit; pair tokens the hook holds as an ERC-20 balance (the
        //    whole supply on the first call) are paid into the PoolManager as credit too
        if (buyLiquidity != 0) {
            _modify(key, buyTick - w, buyTick, -int256(uint256(buyLiquidity)), BUY_BAND);
            buyLiquidity = 0;
        }
        if (sellLiquidity != 0) {
            _modify(key, sellTick, sellTick + w, -int256(uint256(sellLiquidity)), SELL_BAND);
            sellLiquidity = 0;
        }
        if (ethClaims != 0) {
            manager.burn(address(this), CurrencyLibrary.ADDRESS_ZERO.toId(), ethClaims);
            ethClaims = 0;
        }
        if (pairClaims != 0) {
            manager.burn(address(this), pair.toId(), pairClaims);
            pairClaims = 0;
        }
        uint256 loose = pairToken.balanceOf(address(this));
        if (loose != 0) {
            manager.sync(pair);
            pairToken.transfer(address(manager), loose);
            manager.settle();
        }
        // 2. the pool is empty now; move it to the buy tick (crossing empty ticks moves no tokens)
        uint160 at = TickMath.getSqrtPriceAtTick(buy);
        (uint160 current,,,) = manager.getSlot0(key.toId());
        if (current != at) manager.swap(key, IPoolManager.SwapParams(at < current, -1, at), "");
        buyTick = buy;
        sellTick = sell;
        // a sweep is sized here, while all the ETH and the unsold tokens are in hand, fees included, and paid last
        uint256 swept = sweepMax == 0 ? 0 : _sweepAmount(sweepMax, buy, pair);
        // 3. every wei of ETH the hook keeps goes into the sell band, above the sell tick
        int256 eth = manager.currencyDelta(address(this), CurrencyLibrary.ADDRESS_ZERO) - int256(swept);
        uint256 reserveEth;
        if (eth > int256(DUST)) {
            uint128 l = LiquidityAmounts.getLiquidityForAmount0(TickMath.getSqrtPriceAtTick(sell), TickMath.getSqrtPriceAtTick(sell + w), uint256(eth) - DUST);
            if (l != 0) {
                _modify(key, sell, sell + w, int256(uint256(l)), SELL_BAND);
                sellLiquidity = l;
                reserveEth = uint256(eth) - DUST;
            }
        }
        // 4. pair tokens for the buy band from the unsold supply, within the depth, the circulation cap and the window limit
        int256 held = manager.currencyDelta(address(this), pair);
        uint256 inventory = held > 0 ? uint256(held) : 0;
        uint256 supply = pairToken.totalSupply();
        uint256 outstanding = supply > inventory ? supply - inventory : 0;
        if (block.timestamp >= uint256(windowStart) + windowSeconds) {
            windowStart = uint64(block.timestamp);
            windowBase = outstanding;
        }
        uint256 liability = FullMath.mulDiv(outstanding, assetUsd, ethUsd);
        uint256 capNow = capEth + (reserveEth > liability ? (reserveEth - liability) * SURPLUS_MULTIPLE : 0);
        uint256 bandPair = FullMath.mulDiv(depthEth, ethUsd, assetUsd);
        uint256 capUnits = FullMath.mulDiv(capNow, ethUsd, assetUsd);
        uint256 windowUnits = FullMath.mulDiv(windowCapEth, ethUsd, assetUsd);
        uint256 room = outstanding < capUnits ? capUnits - outstanding : 0;
        uint256 allowance = outstanding < windowBase + windowUnits ? windowBase + windowUnits - outstanding : 0;
        if (room < bandPair) bandPair = room;
        if (allowance < bandPair) bandPair = allowance;
        if (inventory < bandPair) bandPair = inventory;
        uint128 lb = bandPair == 0 ? 0 : LiquidityAmounts.getLiquidityForAmount1(TickMath.getSqrtPriceAtTick(buy - w), at, bandPair);
        if (lb != 0) {
            _modify(key, buy - w, buy, int256(uint256(lb)), BUY_BAND);
            buyLiquidity = lb;
        }
        // 5. settle: spare ETH dust and the unsold pair tokens stay in the PoolManager as the hook's claims
        eth = manager.currencyDelta(address(this), CurrencyLibrary.ADDRESS_ZERO) - int256(swept);
        if (eth < 0) revert Invalid();
        if (eth > 0) {
            manager.mint(address(this), CurrencyLibrary.ADDRESS_ZERO.toId(), uint256(eth));
            ethClaims = uint256(eth);
        }
        int256 p = manager.currencyDelta(address(this), pair);
        if (p < 0) revert Invalid();
        if (p > 0) {
            manager.mint(address(this), pair.toId(), uint256(p));
            pairClaims = uint256(p);
        }
        emit Recentred(buy, sell, mid, ema, reserveEth, bandPair, outstanding);
        // the last step: the bands and every record are final before ETH leaves, so a treasury contract that calls back
        // finds a finished pool
        if (swept != 0) {
            emit Swept(treasury, swept, reserveEth, liability);
            manager.take(CurrencyLibrary.ADDRESS_ZERO, treasury, swept);
        }
    }

    /// @dev What a sweep may take: the ETH in hand above what must stay. It reverts when that is nothing.
    function _sweepAmount(uint256 sweepMax, int24 buy, Currency pair) private view returns (uint256 amount) {
        int256 credit = manager.currencyDelta(address(this), CurrencyLibrary.ADDRESS_ZERO);
        int256 held = manager.currencyDelta(address(this), pair);
        uint256 inventory = held > 0 ? uint256(held) : 0;
        uint256 supply = pairToken.totalSupply();
        (, uint256 keep) = _keep(buy, supply > inventory ? supply - inventory : 0);
        uint256 have = credit > 0 ? uint256(credit) : 0;
        uint256 room = have > keep + DUST ? have - keep - DUST : 0;
        amount = room < sweepMax ? room : sweepMax;
        if (amount == 0) revert TooLarge();
    }

    /// @dev Re-centre when the buy or sell tick moved, or trading pushed the price half a band past them.
    /// Reading the oracle here also stops trading on a stale price.
    function _needsRecentre(PoolKey calldata key) private view returns (bool) {
        (int24 buy, int24 sell,,,,) = quoteTicks();
        if (buy != buyTick || sell != sellTick) return true;
        (, int24 tick,,) = manager.getSlot0(key.toId());
        int24 half = bandTicks / 2 == 0 ? int24(1) : bandTicks / 2;
        return tick <= buyTick - half || tick >= sellTick + half;
    }

    // ---------------------------------------------------------------- hook callbacks

    /// @dev Only outside callers reach these (the hook's own calls skip them).
    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) {
        revert Unauthorized();
    }

    function beforeAddLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert Unauthorized();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert Unauthorized();
    }

    function beforeSwap(address sender, PoolKey calldata key, IPoolManager.SwapParams calldata params, bytes calldata)
        external
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (msg.sender != address(manager)) revert Unauthorized();
        if (PoolId.unwrap(key.toId()) != poolId()) revert Invalid();
        if (sender != address(this)) {
            // a swap the bands cannot fill re-centres first: a new window, a sale or a larger reserve may have made room
            if (_needsRecentre(key) || !_fits(params)) _recentre(0);
            if (!_fits(params)) revert TooLarge();
        }
        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    // ---------------------------------------------------------------- swap size

    /// @dev What one band can take from price `sp` onwards: the input (exactIn) or the output, before the fee.
    function _segment(uint160 sp, int24 lower, int24 upper, uint128 l, bool down, bool exactIn) private pure returns (uint256) {
        if (l == 0) return 0;
        uint160 a = TickMath.getSqrtPriceAtTick(lower);
        uint160 b = TickMath.getSqrtPriceAtTick(upper);
        if (down) {
            if (sp <= a) return 0;
            if (sp < b) b = sp;
        } else {
            if (sp >= b) return 0;
            if (sp > a) a = sp;
        }
        // the price falls as ETH (currency0) comes in and pair tokens go out, and rises the other way
        return down == exactIn ? SqrtPriceMath.getAmount0Delta(a, b, l, false) : SqrtPriceMath.getAmount1Delta(a, b, l, false);
    }

    /// @notice The largest swap the pool fills right now in one direction (input with the fee when exactIn, else output).
    /// The next swap may re-centre first and offer more.
    function maxSwap(bool zeroForOne, bool exactIn) public view returns (uint256 room) {
        (uint160 sp,,,) = manager.getSlot0(PoolId.wrap(poolId()));
        room = _segment(sp, buyTick - bandTicks, buyTick, buyLiquidity, zeroForOne, exactIn)
            + _segment(sp, sellTick, sellTick + bandTicks, sellLiquidity, zeroForOne, exactIn);
        // a 0.1% margin keeps rounding from stepping past the last band
        room = room * 999 / 1000;
        if (exactIn) room = FullMath.mulDiv(room, 1_000_000, 1_000_000 - POOL_FEE);
    }

    /// @dev Past the bands the pool has no liquidity, and a swap that ran on would carry the price to the end of the tick
    /// range: tens of millions of gas to cross, for that swap and for the next re-centre. A swap fits when the bands can
    /// fill it, or when its own price limit stops it inside them.
    function _fits(IPoolManager.SwapParams calldata p) private view returns (bool) {
        bool down = p.zeroForOne;
        uint160 edge = TickMath.getSqrtPriceAtTick(down ? buyTick - bandTicks : sellTick + bandTicks);
        if (down ? p.sqrtPriceLimitX96 >= edge : p.sqrtPriceLimitX96 <= edge) return true;
        bool exactIn = p.amountSpecified < 0;
        uint256 amount = exactIn ? uint256(-p.amountSpecified) : uint256(p.amountSpecified);
        return amount <= maxSwap(down, exactIn);
    }

    // ---------------------------------------------------------------- disabled callbacks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert Unauthorized();
    }

    function afterAddLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert Unauthorized();
    }

    function afterRemoveLiquidity(address, PoolKey calldata, IPoolManager.ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert Unauthorized();
    }

    function afterSwap(address, PoolKey calldata, IPoolManager.SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, int128)
    {
        revert Unauthorized();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert Unauthorized();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert Unauthorized();
    }
}
