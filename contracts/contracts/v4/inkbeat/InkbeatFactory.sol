// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

import {InkbeatToken} from "./InkbeatToken.sol";
import {InkbeatTokenDeployer} from "./InkbeatTokenDeployer.sol";
import {InkbeatHook} from "./InkbeatHook.sol";

/// @dev The launchpad router: turns ETH into a pair asset along a caller-
///      supplied route (Uniswap V3 path and/or a V4 pool) and back.
interface IPairRouter {
    function ethToPair(address pair, bytes calldata route, address to, uint256 minOut) external payable returns (uint256 pairOut);
}

interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @title InkbeatFactory
/// @notice One-transaction launcher on Uniswap V4, the Octink factory (PadV2Factory)
///         with Inkbeat's fee: a coin pairs against native ETH or any approved tokenized
///         stock; the whole 1B supply seeds a single-sided, factory-held V4 position
///         at a $3,000 start cap, priced from the pair's Chainlink feed when one is
///         set and from the admin's USD price otherwise. Trading starts in the same
///         block; the InkbeatHook takes the fee on every swap and runs the coin's
///         reserve.
///
///         The creator's optional first buy is paid in plain ETH whatever the
///         pair: the router turns it into the stock along the supplied route
///         and the factory swaps that into the fresh V4 pool.
///
///         The creator chooses the trade fee (1%, 2% or 3%). How it is divided is
///         the same for every coin and fixed: 75% to the coin's reserve, 20% to the
///         platform, 5% to the creator.
///
///         The launch position is held by this contract, not by the creator.
///         The immutable `admin` can remove it with {collect}. Ownership is
///         renounced after deploy; the admin keeps pause, pair curation, the
///         fee recipient and liquidity recovery.
contract InkbeatFactory is ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 public constant TOTAL_SUPPLY_WHOLE = 1_000_000_000;
    uint256 public constant INITIAL_MARKET_CAP_USD_8 = 3_000 * 1e8;
    int24 public constant TICK_SPACING = 60;
    uint24 public constant LP_FEE = 0;
    /// @notice How every trade fee is divided, bps: the coin's reserve (kept by the
    ///         hook), the creator (credited by the coin), and the platform, which
    ///         gets what is left.
    uint16 public constant RESERVE_BPS = 7_500;
    uint16 public constant CREATOR_BPS = 500;
    uint16 public constant PLATFORM_BPS = 2_000;
    /// @notice The trade fee a creator may choose, bps of the pair side: 1%, 2% or 3%.
    uint16 public constant MIN_TAX_BPS = 100;
    uint16 public constant MAX_TAX_BPS = 300;
    /// @notice A Chainlink answer older than this falls back to the admin price.
    uint256 public constant FEED_MAX_AGE = 7 days;

    IPoolManager public immutable poolManager;
    InkbeatHook public immutable hook;
    address public immutable admin;
    /// @notice Creates the coins, so this contract stays under the size limit.
    InkbeatTokenDeployer public immutable tokenDeployer;

    /// @notice The launchpad router: ETH <-> pair routing for first buys and
    ///         for claimants who want ETH; set once.
    address public converter;
    /// @notice Where each coin's platform share is paid on claim.
    address public feeRecipient;
    bool public launchesPaused;

    /// @notice An approved pair asset. `feed` (Chainlink, USD) wins over
    ///         `usdPrice8` when set and fresh.
    struct QuoteAsset {
        bool approved;
        uint64 usdPrice8;
        address feed;
    }
    mapping(address => QuoteAsset) public quoteAssets;
    address[] public quoteList;

    struct Listing {
        address creator;
        address pair;
        uint16 taxBps;
        uint64 createdAt;
        bytes32 poolId;
    }
    mapping(address token => Listing) public listings;
    address[] public allTokens;
    /// @notice Deployer, for setup only; zero once renounced.
    address public owner;

    struct Position {
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
    }
    mapping(address token => Position) public positions;

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        /// @dev The pair: zero for native ETH, or an approved stock.
        address pair;
        /// @dev Trade fee, bps: 100, 200 or 300.
        uint16 taxBps;
    }

    event Launched(address indexed token, address indexed creator, address indexed pair, uint16 taxBps, bytes32 poolId, uint256 pairUsdPrice8);
    event DevBought(address indexed token, address indexed creator, uint256 ethIn, uint256 pairIn, uint256 coinOut);
    event QuoteAssetSet(address indexed pair, bool approved, uint64 usdPrice8, address feed);
    event LaunchesPausedSet(bool paused);
    event FeeRecipientSet(address indexed recipient);
    event ConverterSet(address indexed converter);
    event OwnershipRenounced();
    event Collected(address indexed token, uint128 liquidity, uint256 tokenAmount, uint256 pairAmount, address indexed to);

    error LaunchesPaused();
    error InvalidParams();
    error NotAdmin();
    error QuoteNotApproved();
    error NoPrice();
    error ZeroAddress();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// @dev Setup calls: the deployer (owner, until renounced) or the admin.
    modifier onlyAdminOrOwner() {
        if (msg.sender != admin && msg.sender != owner) revert NotAdmin();
        _;
    }

    constructor(
        address owner_,
        address admin_,
        IPoolManager poolManager_,
        InkbeatHook hook_,
        InkbeatTokenDeployer tokenDeployer_,
        uint64 ethUsd8_
    ) {
        tokenDeployer = tokenDeployer_;
        owner = owner_;
        if (admin_ == address(0)) revert ZeroAddress();
        if (ethUsd8_ == 0) revert InvalidParams();
        admin = admin_;
        feeRecipient = admin_;
        poolManager = poolManager_;
        hook = hook_;
        // Native ETH is the zero address, here and in every pool key.
        quoteAssets[address(0)] = QuoteAsset({approved: true, usdPrice8: ethUsd8_, feed: address(0)});
        quoteList.push(address(0));
        emit QuoteAssetSet(address(0), true, ethUsd8_, address(0));
    }

    // ---------------------------------------------------------------------
    // Admin (survives renounce)
    // ---------------------------------------------------------------------

    function pause() external onlyAdmin {
        launchesPaused = true;
        emit LaunchesPausedSet(true);
    }

    function resume() external onlyAdmin {
        launchesPaused = false;
        emit LaunchesPausedSet(false);
    }

    function setFeeRecipient(address recipient) external onlyAdmin {
        if (recipient == address(0)) revert ZeroAddress();
        feeRecipient = recipient;
        emit FeeRecipientSet(recipient);
    }

    /// @notice One-time: the launchpad router (ETH <-> pair routing).
    function setConverter(address converter_) external onlyAdminOrOwner {
        if (converter != address(0) || converter_ == address(0)) revert InvalidParams();
        converter = converter_;
        emit ConverterSet(converter_);
    }

    /// @notice Approve, re-price, or retire a pair asset. `usdPrice8` is USD
    ///         per whole token (8 dp); `feed` an optional 8-decimal Chainlink USD feed.
    ///         The zero address is native ETH, which can be re-priced but not retired. Other
    ///         pair assets may have 6 to 18 decimals.
    function setQuoteAsset(address pair, bool approved, uint64 usdPrice8, address feed) external onlyAdminOrOwner {
        if (approved && usdPrice8 == 0 && feed == address(0)) revert InvalidParams();
        if (pair != address(0) && approved) {
            uint8 d = IERC20Metadata(pair).decimals();
            if (d < 6 || d > 18) revert InvalidParams();
        }
        if (feed != address(0) && IAggregatorV3(feed).decimals() != 8) revert InvalidParams();
        if (pair == address(0) && !approved) revert InvalidParams();
        if (!quoteAssets[pair].approved && quoteAssets[pair].usdPrice8 == 0 && quoteAssets[pair].feed == address(0)) quoteList.push(pair);
        quoteAssets[pair] = QuoteAsset({approved: approved, usdPrice8: usdPrice8, feed: feed});
        emit QuoteAssetSet(pair, approved, usdPrice8, feed);
    }

    /// @notice Give up the deployer's setup rights; the admin keeps its own.
    function renounceOwnership() external {
        if (msg.sender != owner) revert NotAdmin();
        owner = address(0);
        emit OwnershipRenounced();
    }

    // ---------------------------------------------------------------------
    // Launch
    // ---------------------------------------------------------------------

    /// @notice Launch a coin against `p.pair`, seeded single-sided. Any ETH sent
    ///         is the creator's first buy: for a stock pair the router turns it
    ///         into the stock along `route`; it is swapped in the fresh pool, and
    ///         the coins go to the creator.
    function launch(LaunchParams calldata p, bytes32 salt, bytes calldata route) external payable nonReentrant returns (address token, bytes32 poolId) {
        PoolKey memory key;
        bool tokenIsCurrency0;
        address pair;
        (token, poolId, key, tokenIsCurrency0, pair) = _launch(p, salt);
        if (msg.value > 0) {
            uint256 pairIn = msg.value;
            if (pair != address(0)) {
                if (converter == address(0)) revert InvalidParams();
                pairIn = IPairRouter(converter).ethToPair{value: msg.value}(pair, route, address(this), 0);
            }
            bytes memory res = poolManager.unlock(abi.encode(uint8(1), abi.encode(key, tokenIsCurrency0, pairIn, msg.sender)));
            emit DevBought(token, msg.sender, msg.value, pairIn, abi.decode(res, (uint256)));
        }
    }

    function _launch(LaunchParams calldata p, bytes32 salt)
        internal
        returns (address token, bytes32 poolId, PoolKey memory key, bool tokenIsCurrency0, address pair)
    {
        if (launchesPaused) revert LaunchesPaused();
        if (bytes(p.name).length == 0 || bytes(p.symbol).length == 0) revert InvalidParams();
        if (p.taxBps < MIN_TAX_BPS || p.taxBps > MAX_TAX_BPS || p.taxBps % 100 != 0) revert InvalidParams();
        pair = p.pair;
        QuoteAsset memory q = quoteAssets[pair];
        if (!q.approved) revert QuoteNotApproved();
        uint256 pairUsd8 = pairUsdPrice(pair);

        token = tokenDeployer.deploy(salt, p.name, p.symbol, p.metadataURI, TOTAL_SUPPLY, msg.sender, pair);
        InkbeatToken t = InkbeatToken(payable(token));

        (key, tokenIsCurrency0) = _key(token, pair);

        t.initHook(address(hook), converter);

        uint256 pairUnit = 10 ** (pair == address(0) ? 18 : uint256(IERC20Metadata(pair).decimals()));
        (uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper) = _initialPosition(tokenIsCurrency0, _launchSqrtPrice(tokenIsCurrency0, pairUsd8, pairUnit));
        poolManager.initialize(key, sqrtPriceX96);

        uint128 liquidity = tokenIsCurrency0
            ? LiquidityAmounts.getLiquidityForAmount0(TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), TOTAL_SUPPLY)
            : LiquidityAmounts.getLiquidityForAmount1(TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), TOTAL_SUPPLY);
        positions[token] = Position({tickLower: tickLower, tickUpper: tickUpper, liquidity: liquidity});
        poolManager.unlock(abi.encode(uint8(0), abi.encode(key, tickLower, tickUpper, liquidity, address(0), tokenIsCurrency0)));

        poolId = PoolId.unwrap(key.toId());
        hook.registerPool(key, token, pair, p.taxBps);

        listings[token] = Listing({creator: msg.sender, pair: pair, taxBps: p.taxBps, createdAt: uint64(block.timestamp), poolId: poolId});
        allTokens.push(token);

        emit Launched(token, msg.sender, pair, p.taxBps, poolId, pairUsd8);
    }

    // ---------------------------------------------------------------------
    // PoolManager callbacks: seed liquidity (0), dev buy (1), admin collect (2)
    // ---------------------------------------------------------------------

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotAdmin();
        (uint8 action, bytes memory payload) = abi.decode(data, (uint8, bytes));

        if (action != 1) {
            // 0: seed the launch position; 2: admin pulls part of it out.
            (PoolKey memory key, int24 tickLower, int24 tickUpper, uint128 liquidity, address to, bool tokenIsCurrency0) =
                abi.decode(payload, (PoolKey, int24, int24, uint128, address, bool));
            int256 ld = int256(uint256(liquidity));
            (BalanceDelta delta,) = poolManager.modifyLiquidity(
                key, ModifyLiquidityParams({tickLower: tickLower, tickUpper: tickUpper, liquidityDelta: action == 0 ? ld : -ld, salt: bytes32(0)}), ""
            );
            if (action == 0) {
                if ((tokenIsCurrency0 ? delta.amount1() : delta.amount0()) < 0) revert InvalidParams();
                _pay(key.currency0, delta.amount0());
                _pay(key.currency1, delta.amount1());
                return "";
            }
            uint256 a0 = _takePositive(key.currency0, delta.amount0(), to);
            uint256 a1 = _takePositive(key.currency1, delta.amount1(), to);
            return abi.encode(tokenIsCurrency0 ? a0 : a1, tokenIsCurrency0 ? a1 : a0);
        }

        // Dev buy: spend the pair the factory holds, coins go to the creator.
        (PoolKey memory key, bool tokenIsCurrency0, uint256 pairIn, address to) = abi.decode(payload, (PoolKey, bool, uint256, address));
        bool zeroForOne = !tokenIsCurrency0;
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(pairIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        _pay(key.currency0, d.amount0());
        _pay(key.currency1, d.amount1());
        uint256 coinOut = _takePositive(tokenIsCurrency0 ? key.currency0 : key.currency1, tokenIsCurrency0 ? d.amount0() : d.amount1(), to);
        return abi.encode(coinOut);
    }

    function _key(address token, address pair) internal view returns (PoolKey memory key, bool tokenIsCurrency0) {
        tokenIsCurrency0 = token < pair;
        key = PoolKey({
            currency0: Currency.wrap(tokenIsCurrency0 ? token : pair),
            currency1: Currency.wrap(tokenIsCurrency0 ? pair : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    function _takePositive(Currency currency, int128 amount, address to) internal returns (uint256 value) {
        if (amount <= 0) return 0;
        value = uint256(uint128(amount));
        poolManager.take(currency, to, value);
    }

    function _pay(Currency currency, int128 amount) internal {
        if (amount >= 0) return;
        uint256 owed = uint256(uint128(-amount));
        poolManager.sync(currency);
        if (Currency.unwrap(currency) == address(0)) {
            poolManager.settle{value: owed}();
        } else {
            IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), owed);
            poolManager.settle();
        }
    }

    // ---------------------------------------------------------------------
    // Pricing (pairs of 6 to 18 decimals; the coin has 18)
    // ---------------------------------------------------------------------

    /// @notice USD per whole pair token, 8 dp: the Chainlink feed when set and
    ///         fresh, else the admin price.
    function pairUsdPrice(address pair) public view returns (uint256) {
        QuoteAsset memory q = quoteAssets[pair];
        if (q.feed != address(0)) {
            try IAggregatorV3(q.feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
                if (answer > 0 && updatedAt + FEED_MAX_AGE >= block.timestamp) return uint256(answer);
            } catch {}
        }
        if (q.usdPrice8 == 0) revert NoPrice();
        return q.usdPrice8;
    }

    /// @dev The pool's starting sqrt price for a $3,000 market cap. In raw
    ///      units the price is (pair per coin) = cap * pairUnit /
    ///      (supply * pairUsd * 1e18); its sqrt is taken in Q96. The ratio is
    ///      formed with full-width mulDiv so an 8-decimal pair worth $100,000
    ///      (cbBTC) is as exact as an 18-decimal one.
    function _launchSqrtPrice(bool tokenIsCurrency0, uint256 pairUsd8, uint256 pairUnit) internal pure returns (uint160) {
        uint256 num = INITIAL_MARKET_CAP_USD_8 * pairUnit;
        uint256 den = TOTAL_SUPPLY_WHOLE * pairUsd8 * 1e18;
        return tokenIsCurrency0 ? _sqrtRatioX96(num, den) : _sqrtRatioX96(den, num);
    }

    /// @dev sqrt(a / b) in Q96. Uses a/b * 2^192 when that fits in 256 bits,
    ///      else sqrt(a/b * 2^96) * 2^48.
    function _sqrtRatioX96(uint256 a, uint256 b) internal pure returns (uint160 r) {
        uint256 q96 = Math.mulDiv(a, 1 << 96, b);
        uint256 x = q96 < (1 << 160) ? Math.sqrt(Math.mulDiv(a, 1 << 192, b)) : Math.sqrt(q96) << 48;
        if (x <= TickMath.MIN_SQRT_PRICE || x >= TickMath.MAX_SQRT_PRICE) revert InvalidParams();
        r = uint160(x);
    }

    function _initialPosition(bool tokenIsCurrency0, uint160 target)
        internal
        pure
        returns (uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper)
    {
        int24 tick = TickMath.getTickAtSqrtPrice(target);
        int24 aligned = (tick / TICK_SPACING) * TICK_SPACING;
        if (tick < 0 && tick % TICK_SPACING != 0) aligned -= TICK_SPACING;

        int24 minTick = (TickMath.MIN_TICK / TICK_SPACING) * TICK_SPACING;
        int24 maxTick = (TickMath.MAX_TICK / TICK_SPACING) * TICK_SPACING;
        if (tokenIsCurrency0) {
            sqrtPriceX96 = TickMath.getSqrtPriceAtTick(aligned);
            tickLower = aligned + TICK_SPACING;
            tickUpper = maxTick;
        } else {
            sqrtPriceX96 = TickMath.getSqrtPriceAtTick(aligned + TICK_SPACING);
            tickLower = minTick;
            tickUpper = aligned + TICK_SPACING;
        }
    }

    // ---------------------------------------------------------------------
    // Liquidity (admin)
    // ---------------------------------------------------------------------

    /// @notice Admin-only: pull `liquidityBps` of a coin's launch position
    ///         (coins and pair) out of the pool to `recipient`. Not reversible.
    function collect(address token, uint16 liquidityBps, address recipient)
        external
        onlyAdmin
        nonReentrant
        returns (uint256 tokenAmount, uint256 pairAmount)
    {
        if (liquidityBps == 0 || liquidityBps > 10_000 || recipient == address(0)) revert InvalidParams();
        Position storage pos = positions[token];
        uint128 held = pos.liquidity;
        uint128 removed = uint128((uint256(held) * liquidityBps) / 10_000);
        if (removed == 0) revert InvalidParams();
        pos.liquidity = held - removed;
        (PoolKey memory key, bool tokenIsCurrency0) = _key(token, listings[token].pair);
        bytes memory res = poolManager.unlock(abi.encode(uint8(2), abi.encode(key, pos.tickLower, pos.tickUpper, removed, recipient, tokenIsCurrency0)));
        (tokenAmount, pairAmount) = abi.decode(res, (uint256, uint256));
        emit Collected(token, removed, tokenAmount, pairAmount, recipient);
    }

    // ---------------------------------------------------------------------
    // Platform fees
    // ---------------------------------------------------------------------

    /// @notice Push the platform share waiting in each coin to `feeRecipient`
    ///         in one transaction. Anyone may call; the destination is fixed.
    function pushPlatformFees(address[] calldata tokens) external {
        for (uint256 i = 0; i < tokens.length; i++) {
            if (listings[tokens[i]].createdAt == 0) revert InvalidParams();
            InkbeatToken(payable(tokens[i])).claimPlatformFees();
        }
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function totalTokens() external view returns (uint256) {
        return allTokens.length;
    }

    function quoteCount() external view returns (uint256) {
        return quoteList.length;
    }

    /// @notice The pool key of a launched coin (for routers and indexers).
    function poolKeyOf(address token) external view returns (PoolKey memory key) {
        address pair = listings[token].pair;
        bool tokenIsCurrency0 = token < pair;
        key = PoolKey({
            currency0: Currency.wrap(tokenIsCurrency0 ? token : pair),
            currency1: Currency.wrap(tokenIsCurrency0 ? pair : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    receive() external payable {}
}
