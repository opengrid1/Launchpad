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

interface IPad3Coin {
    function accrue(uint256 creatorFee, uint256 holderFee, uint256 platformFee, uint256 burnSpent, uint256 coinsBurned, uint256 lpSpent) external;
    function burn(uint256 amount) external;
}

/// @title Pad3Hook
/// @notice Fee engine of the modular launchpad's Uniswap V4 pools. One hook
///         serves every coin; each pool keeps the settings its creator chose
///         at launch, and nothing can change them afterwards.
///
///         Every swap pays, in the PAIR asset (ETH or a tokenized stock) and
///         never in the coin:
///
///           - the base fee, BASE_BPS (1%), divided between the creator and
///             the platform (`platformBps` of it, fixed for the factory);
///           - an optional hook tax, 0 to MAX_TAX_BPS, which fills the pool's
///             pot. The pot is divided between the modules the creator
///             switched on, by shares that add up to 100%: buyback-and-burn,
///             Deepen LP, holders, and the creator;
///           - on buys only, for the first seconds after launch, an optional
///             anti-snipe surcharge that falls in a straight line to zero.
///             It is divided like the base fee.
///
///         "Creator to pot" sends the creator's part of the base fee into the
///         pot as well, so a coin can run its modules with no hook tax.
///
///         How the fee is taken: when the pair is the specified currency
///         (exact-input buy, exact-output sell) it is returned from beforeSwap
///         as a specified delta and taken in afterSwap; otherwise it is
///         returned from afterSwap as an unspecified delta.
///
///         Burn and Deepen LP run right after the trade, in the same
///         transaction. Whatever part of them cannot be spent on the spot is
///         kept here as a V4 claim for that coin and tried again on its next
///         swap; it is never given to anyone else.
///
///         Delivery: afterSwap runs before the trader's input has been paid
///         in, so the PoolManager may not physically hold the pair yet. When
///         it does not, the parts owed to the coin are kept as a claim and
///         delivered on the next swap, or by {flush}.
///
///         Other modules: Max Tx (largest swap, share of supply) and Anti-MEV
///         (one wallet cannot buy and sell the coin in the same block).
///
///         No owner. The one setter wires the factory, once.
contract Pad3Hook is BaseHook, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;

    uint16 internal constant BPS = 10_000;
    /// @notice The base fee every swap pays, bps of the pair side.
    uint16 public constant BASE_BPS = 100;
    /// @notice Largest hook tax a creator may add on top of the base fee.
    uint16 public constant MAX_TAX_BPS = 900;
    /// @notice The platform's share of the base fee is fixed per factory, within these.
    uint16 public constant MIN_PLATFORM_BPS = 1_000;
    uint16 public constant MAX_PLATFORM_BPS = 5_000;
    /// @notice Max Tx: no cap, or 0.1% to 2.5% of supply.
    uint16 public constant MIN_MAX_TX_BPS = 10;
    uint16 public constant MAX_MAX_TX_BPS = 250;
    /// @notice Anti-snipe: the surcharge a buy pays at the first second, and how long it takes to reach zero.
    uint16 public constant MIN_SNIPE_BPS = 100;
    uint16 public constant MAX_SNIPE_BPS = 9_800;
    uint16 public constant MAX_SNIPE_SECONDS = 600;
    /// @notice No swap ever pays more than this, whatever is switched on.
    uint16 public constant MAX_TOTAL_BPS = 9_900;

    address public immutable admin;
    /// @notice The deployer may wire the factory once, so the admin wallet
    ///         never has to sign during deployment.
    address public immutable deployer;
    address public factory;

    struct PoolConfig {
        address token;
        address pair;
        /// @dev Hook tax, bps of the pair side, on top of BASE_BPS. Fills the pot.
        uint16 taxBps;
        /// @dev Shares of the pot, bps; they add up to 10,000 when the pot is fed.
        uint16 burnBps;
        uint16 lpBps;
        uint16 holderBps;
        uint16 creatorBps;
        /// @dev The platform's share of the base fee and of the anti-snipe surcharge.
        uint16 platformBps;
        /// @dev Largest swap, bps of the 1B supply (0 = no cap).
        uint16 maxTxBps;
        /// @dev Anti-snipe surcharge on buys at launch, bps, and the seconds it takes to reach zero.
        uint16 snipeBps;
        uint16 snipeSeconds;
        /// @dev The creator's part of the base fee goes into the pot.
        bool creatorToPot;
        /// @dev Refuse a wallet's buy and sell of this coin in the same block.
        bool antiMev;
        bool pairIsCurrency0;
        bool registered;
        uint64 launchTime;
    }

    /// @notice What a coin's creator chose at launch, as the factory hands it over.
    struct Mods {
        uint16 taxBps;
        uint16 burnBps;
        uint16 lpBps;
        uint16 holderBps;
        uint16 creatorBps;
        bool creatorToPot;
        uint16 maxTxBps;
        bool antiMev;
        uint16 snipeBps;
        uint16 snipeSeconds;
    }

    /// @dev Pair asset set aside for a coin's burn and Deepen LP that could
    ///      not be spent yet, held here as V4 claims.
    struct Queued {
        uint128 burn;
        uint128 lp;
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
    /// @notice Burn and Deepen LP amounts waiting for a coin's next swap.
    mapping(address => Queued) public queued;

    event PoolRegistered(address indexed token, address indexed pair, PoolId indexed id, Mods mods, uint16 platformBps);
    event Deepened(address indexed token, uint256 pairAdded, uint128 liquidity);
    event BoughtBack(address indexed token, uint256 pairSpent, uint256 coinsBurned);
    /// @notice A swap's fee: all of it, and the part of it that went into the pot.
    event FeeTaken(address indexed token, uint256 fee, uint256 pot);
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

    /// @notice Check a set of modules against the hook's limits. Reverts with
    ///         BadMods when it could not be launched.
    function checkMods(Mods calldata m, uint16 platformBps) public pure {
        if (platformBps < MIN_PLATFORM_BPS || platformBps > MAX_PLATFORM_BPS) revert BadMods();
        if (m.taxBps > MAX_TAX_BPS) revert BadMods();
        uint256 shares = uint256(m.burnBps) + m.lpBps + m.holderBps + m.creatorBps;
        // A pot that is fed must be given away in full; one that is not has no shares.
        if (m.taxBps != 0 || m.creatorToPot) {
            if (shares != BPS) revert BadMods();
        } else if (shares != 0) {
            revert BadMods();
        }
        // Sending the creator's base fee into the pot only to pay it back out
        // to the creator would be the same as not sending it.
        if (m.creatorToPot && m.creatorBps != 0) revert BadMods();
        if (m.maxTxBps != 0 && (m.maxTxBps < MIN_MAX_TX_BPS || m.maxTxBps > MAX_MAX_TX_BPS)) revert BadMods();
        if (m.snipeBps == 0) {
            if (m.snipeSeconds != 0) revert BadMods();
        } else if (m.snipeBps < MIN_SNIPE_BPS || m.snipeBps > MAX_SNIPE_BPS || m.snipeSeconds == 0 || m.snipeSeconds > MAX_SNIPE_SECONDS) {
            revert BadMods();
        }
    }

    function registerPool(PoolKey calldata key, address token, address pair, Mods calldata m, uint16 platformBps) external {
        if (msg.sender != factory) revert NotFactory();
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (c.registered) revert AlreadySet();
        // The hook holds its own limits, whatever calls it.
        checkMods(m, platformBps);
        c.token = token;
        c.pair = pair;
        c.taxBps = m.taxBps;
        c.burnBps = m.burnBps;
        c.lpBps = m.lpBps;
        c.holderBps = m.holderBps;
        c.creatorBps = m.creatorBps;
        c.platformBps = platformBps;
        c.maxTxBps = m.maxTxBps;
        c.snipeBps = m.snipeBps;
        c.snipeSeconds = m.snipeSeconds;
        c.creatorToPot = m.creatorToPot;
        c.antiMev = m.antiMev;
        c.pairIsCurrency0 = Currency.unwrap(key.currency0) == pair;
        c.launchTime = uint64(block.timestamp);
        c.registered = true;
        pairOf[token] = pair;
        emit PoolRegistered(token, pair, id, m, platformBps);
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

    /// @notice What a swap by `sender` pays right now, in bps of the pair
    ///         side: `total`, and the hook tax inside it. The rest of `total`
    ///         is the base fee plus, on a buy in the first seconds, the
    ///         anti-snipe surcharge. The factory's own first buy for the
    ///         creator pays no surcharge.
    function feeBpsNow(PoolId id, address sender, bool buy) public view returns (uint16 total, uint16 tax) {
        PoolConfig storage c = _config[id];
        tax = c.taxBps;
        uint256 t = uint256(BASE_BPS) + tax;
        if (buy && c.snipeBps != 0 && sender != factory) {
            uint256 elapsed = block.timestamp - c.launchTime;
            if (elapsed < c.snipeSeconds) {
                // Straight line from snipeBps at launch to zero at snipeSeconds.
                t += uint256(c.snipeBps) - (uint256(c.snipeBps) * elapsed) / c.snipeSeconds;
                if (t > MAX_TOTAL_BPS) t = MAX_TOTAL_BPS;
            }
        }
        total = uint16(t);
    }

    /// @dev The fee is `total` bps of what the trader pays (a buy) or of what
    ///      the pool pays out (a sell), however the swap is worded. An
    ///      exact-input swap names that gross amount, so the fee is a plain
    ///      share of it. An exact-output swap names the net amount and the fee
    ///      is added on top, so it is grossed up: net * total / (BPS - total).
    ///      `total` is at most MAX_TOTAL_BPS, so the divisor is at least 100.
    function _feeOf(uint256 amount, uint16 total, bool exactOutput) internal pure returns (uint256) {
        return exactOutput ? (amount * total) / (BPS - total) : (amount * total) / BPS;
    }

    /// @dev A buy puts the pair in.
    function _isBuy(PoolConfig storage c, SwapParams calldata params) internal view returns (bool) {
        return params.zeroForOne == c.pairIsCurrency0;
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
        if (!c.registered) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        bool buy = _isBuy(c, params);
        if (c.antiMev) {
            // The wallet that signed the transaction, so a router or a bot's contract does not hide who trades.
            // Opposite sides in one block by one wallet is the sandwich pattern.
            uint256 side = buy ? 1 : 2;
            uint256 last = _lastSwap[id][tx.origin];
            if (last >> 8 == block.number && (last & 0xff) != side) revert SameBlockReversal();
            _lastSwap[id][tx.origin] = (block.number << 8) | side;
        }
        if (!_specifiedIsPair(c, params)) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        (uint16 total,) = feeBpsNow(id, sender, buy);
        uint256 amount = params.amountSpecified < 0 ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
        uint256 fee = _feeOf(amount, total, params.amountSpecified > 0);
        return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(int128(int256(fee)), 0), 0);
    }

    // ---------------------------------------------------------------------
    // afterSwap: take the fee, divide it, run the modules.
    // ---------------------------------------------------------------------

    function _afterSwap(address sender, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        PoolConfig storage c = _config[id];
        if (!c.registered) return (BaseHook.afterSwap.selector, 0);
        if (c.maxTxBps != 0) {
            // The coins this swap moved, whichever way it was worded.
            int128 moved = c.pairIsCurrency0 ? delta.amount1() : delta.amount0();
            if (uint256(uint128(moved < 0 ? -moved : moved)) > (SUPPLY * c.maxTxBps) / BPS) revert MaxTx();
        }
        (uint16 total, uint16 tax) = feeBpsNow(id, sender, _isBuy(c, params));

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
        _divide(key, c, fee, (fee * tax) / total);
        return (BaseHook.afterSwap.selector, ret);
    }

    /// @dev Divide one swap's `fee`, of which `taxFee` is the hook tax.
    ///
    ///      The rest (base fee, plus any anti-snipe surcharge) goes to the
    ///      platform and the creator. The hook tax fills the pot, together
    ///      with the creator's part when the coin sends it there. The pot goes
    ///      to burn, Deepen LP, holders and the creator by the coin's shares;
    ///      what rounding leaves over goes to the creator when they have a
    ///      share of the pot and to the platform otherwise.
    ///
    ///      Every unit of `fee` ends up in exactly one place: spent on the
    ///      buyback, added as liquidity, queued here for the next swap, or
    ///      handed to the coin for the creator, the holders or the platform.
    function _divide(PoolKey calldata key, PoolConfig storage c, uint256 fee, uint256 taxFee) internal {
        Currency pairCurrency = c.pairIsCurrency0 ? key.currency0 : key.currency1;
        uint256 platformFee = ((fee - taxFee) * c.platformBps) / BPS;
        uint256 creatorFee = fee - taxFee - platformFee;
        uint256 pot = taxFee;
        if (c.creatorToPot) {
            pot += creatorFee;
            creatorFee = 0;
        }
        uint256 burnTarget = (pot * c.burnBps) / BPS;
        uint256 lpTarget = (pot * c.lpBps) / BPS;
        uint256 holderFee = (pot * c.holderBps) / BPS;
        {
            uint256 rest = pot - burnTarget - lpTarget - holderFee;
            if (c.creatorBps != 0) creatorFee += rest;
            else platformFee += rest;
        }

        // Burn and Deepen LP, with whatever an earlier swap could not spend.
        Queued memory q = queued[c.token];
        if (q.burn != 0 || q.lp != 0) {
            poolManager.burn(address(this), pairCurrency.toId(), uint256(q.burn) + q.lp);
            burnTarget += q.burn;
            lpTarget += q.lp;
        }
        uint256 spent;
        uint256 burned;
        uint256 lpUsed;
        if (burnTarget != 0) (spent, burned) = _buyback(key, c, burnTarget);
        if (lpTarget != 0) lpUsed = _deepen(key, c, lpTarget);
        uint256 leftBurn = burnTarget - spent;
        uint256 leftLp = lpTarget - lpUsed;
        if (leftBurn != 0 || leftLp != 0) poolManager.mint(address(this), pairCurrency.toId(), leftBurn + leftLp);
        if (leftBurn != q.burn || leftLp != q.lp) queued[c.token] = Queued({burn: uint128(leftBurn), lp: uint128(leftLp)});

        _deliver(pairCurrency, c.token, creatorFee + holderFee + platformFee);
        IPad3Coin(c.token).accrue(creatorFee, holderFee, platformFee, spent, burned, lpUsed);
        emit FeeTaken(c.token, fee, pot);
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
                IPad3Coin(c.token).burn(burned);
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
        if (due == 0) return;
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
