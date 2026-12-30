// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseHook} from "@uniswap/v4-periphery/src/utils/BaseHook.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {ReservoCoinDeployer} from "./ReservoCoinDeployer.sol";
import {ReservoPositions} from "./ReservoPositions.sol";

interface IEthUsdFeed {
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @title ReservoHook
/// @dev    This is EqtyLpHook under Reservo's name, unchanged in what it does. Where the text and the names below say
///         "ETH" they mean the chain's native asset: on X Layer that is OKB, which buyers pay and are paid in, and
///         the price feed is that asset's price in USD.
/// @notice Launchpad and Uniswap V4 hook for "LP coins": buying a coin gives
///         the buyer a liquidity position in the coin's ETH pool, not the coin.
///
///         Launch: a plain ERC-20 with a fixed supply is created and all of it
///         is seeded one-sided into the pool from the launch price down to the
///         lowest tick. That launch liquidity is held by this contract; only
///         the admin can remove it ({collect}).
///
///         Buy through {buy}: part of the ETH buys the coin in the pool
///         and the rest is paired with the coins bought as full-range
///         liquidity. The split is worked out on chain so that almost nothing
///         is left over; leftover ETH is refunded and leftover coins (dust) go
///         to the buyer. The position is an NFT (ReservoPositions).
///         Any other app can also buy or sell in the pool, paying the same
///         fee; a buy made that way gets the coin, not a position.
///
///         Fee: FEE_BPS (3%) of the ETH side of every buy and sell: LP_FEE_BPS
///         (1%) goes to the LP positions of that coin in proportion to their
///         liquidity, the rest (2%) to the platform. For SNIPE_SECONDS after
///         launch the fee starts at SNIPE_START_BPS and falls linearly to 3%;
///         the extra goes to the platform. The creator's buy made in the
///         launch transaction pays the plain 3%.
///
///         Exit: the position's liquidity is removed and the holder gets the
///         ETH and coins in it (or all of it as ETH, the coins being sold in
///         the same transaction), plus its unclaimed rewards. No exit fee
///         beyond the trade fee on coins sold.
///
///         Admin (immutable): fee recipient, launch pause, fallback ETH price,
///         and {collect}: it can pull a coin's launch liquidity out of the
///         pool, as on the launchpad's other coins: the ETH that has come
///         into it goes to the admin's recipient, its coins are burned. It has
///         no access to buyers' positions or their rewards.
contract ReservoHook is BaseHook, IUnlockCallback, ReentrancyGuard {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint16 internal constant BPS = 10_000;
    uint16 public constant FEE_BPS = 300;
    uint16 public constant LP_FEE_BPS = 100;
    uint16 public constant SNIPE_START_BPS = 9_900;
    uint256 public constant SNIPE_SECONDS = 20;
    uint256 public constant SUPPLY = 1_000_000_000 ether;
    uint256 internal constant SUPPLY_WHOLE = 1_000_000_000;
    uint256 public constant START_MCAP_USD_8 = 3_000 * 1e8;
    uint256 public constant MIN_BUY = 0.0001 ether;
    uint256 public constant FEED_MAX_AGE = 7 days;
    int24 public constant TICK_SPACING = 60;
    int24 public constant MIN_TICK = -887_220;
    int24 public constant MAX_TICK = 887_220;
    uint256 internal constant ACC = 1e36;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    uint8 internal constant SEED = 0;
    uint8 internal constant BUY = 1;
    uint8 internal constant SELL = 2;
    uint8 internal constant EXIT = 3;
    uint8 internal constant COLLECT = 4;

    struct Coin {
        address creator;
        int24 startTick;
        uint64 launchTime;
        /// Set by {collect}: with its launch liquidity gone the pool can be too thin for a position, so no new ones.
        bool closed;
        uint128 launchLiquidity;
        uint128 buyerLiquidity;
        uint256 accPerLiquidity;
    }

    struct Position {
        address coin;
        uint128 liquidity;
        uint256 debt;
    }

    address public immutable admin;
    address public immutable deployer;
    address public immutable ethUsdFeed;

    ReservoPositions public positions;
    ReservoCoinDeployer public coinDeployer;
    address public feeRecipient;
    uint64 public ethUsdFallback8;
    bool public launchesPaused;
    uint256 public platformFees;

    mapping(address => Coin) public coins;
    address[] public allCoins;
    mapping(uint256 => Position) public positionOf;

    event Launched(address indexed coin, address indexed creator, bytes32 poolId, int24 startTick, uint256 ethUsd8, string name, string symbol, string metadataURI);
    event Bought(uint256 indexed id, address indexed buyer, address indexed to, address coin, uint256 ethIn, uint256 ethSwapped, uint128 liquidity, uint256 refund);
    event Sold(address indexed coin, address indexed seller, address to, uint256 coinsIn, uint256 ethOut);
    event Exited(uint256 indexed id, address indexed owner, address coin, uint256 ethOut, uint256 coinsOut, uint256 reward);
    event Claimed(uint256 indexed id, address indexed owner, uint256 amount);
    event FeeTaken(address indexed coin, uint256 fee, uint256 toPositions);
    event PlatformFeesCollected(address indexed to, uint256 amount);
    event Wired(address positions, address coinDeployer);
    event FeeRecipientSet(address recipient);
    event LaunchesPaused(bool paused);
    event EthUsdFallbackSet(uint64 price8);
    event LaunchLiquidityCollected(address indexed coin, uint128 liquidity, uint256 eth, uint256 coinsBurned, address to);

    error NotAdmin();
    error AlreadySet();
    error ZeroAddress();
    error LaunchesArePaused();
    error BadParams();
    error UnknownCoin();
    error BuyTooSmall();
    error CoinClosed();
    error Expired();
    error Slippage();
    error NotOwner();
    error NoPrice();
    error NoOutsideLiquidity();
    error NoOutsidePools();
    error PayFailed();

    constructor(IPoolManager pm, address admin_, address feeRecipient_, address ethUsdFeed_, uint64 ethUsdFallback8_) BaseHook(pm) {
        if (admin_ == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        admin = admin_;
        // The wallet that sent the deploy (the hook is created through a CREATE2 deployer, so not msg.sender).
        deployer = tx.origin;
        feeRecipient = feeRecipient_;
        ethUsdFeed = ethUsdFeed_;
        ethUsdFallback8 = ethUsdFallback8_;
    }

    receive() external payable {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice One-time wiring of the position NFT and the coin deployer (both built for this hook).
    function wire(address positions_, address coinDeployer_) external {
        if (msg.sender != admin && msg.sender != deployer) revert NotAdmin();
        if (address(positions) != address(0)) revert AlreadySet();
        if (ReservoPositions(positions_).hook() != address(this) || ReservoCoinDeployer(coinDeployer_).hook() != address(this)) revert BadParams();
        positions = ReservoPositions(positions_);
        coinDeployer = ReservoCoinDeployer(coinDeployer_);
        emit Wired(positions_, coinDeployer_);
    }

    function setFeeRecipient(address recipient) external {
        if (msg.sender != admin) revert NotAdmin();
        if (recipient == address(0)) revert ZeroAddress();
        feeRecipient = recipient;
        emit FeeRecipientSet(recipient);
    }

    function setLaunchesPaused(bool paused) external {
        if (msg.sender != admin) revert NotAdmin();
        launchesPaused = paused;
        emit LaunchesPaused(paused);
    }

    function setEthUsdFallback(uint64 price8) external {
        if (msg.sender != admin) revert NotAdmin();
        ethUsdFallback8 = price8;
        emit EthUsdFallbackSet(price8);
    }

    /// @notice Admin only: remove `liquidityBps` of a coin's launch liquidity
    ///         (the range seeded at launch). Its ETH goes to `recipient`; its
    ///         coins are burned (sent to 0x…dEaD), so they can never be sold
    ///         into buyers' positions. Positions are separate and untouched.
    ///         The coin is then closed to new positions (a pool without its
    ///         launch liquidity can be too thin for one); exits, claims and
    ///         trades go on. Not reversible.
    function collect(address coin, uint16 liquidityBps, address recipient)
        external
        nonReentrant
        returns (uint256 eth, uint256 coinAmount)
    {
        if (msg.sender != admin) revert NotAdmin();
        Coin storage c = coins[coin];
        if (c.launchTime == 0) revert UnknownCoin();
        if (liquidityBps == 0 || liquidityBps > BPS || recipient == address(0)) revert BadParams();
        uint128 removed = uint128((uint256(c.launchLiquidity) * liquidityBps) / BPS);
        if (removed == 0) revert BadParams();
        c.launchLiquidity -= removed;
        c.closed = true;
        bytes memory r = poolManager.unlock(abi.encode(COLLECT, abi.encode(_key(coin), c.startTick, removed, recipient)));
        (eth, coinAmount) = abi.decode(r, (uint256, uint256));
        emit LaunchLiquidityCollected(coin, removed, eth, coinAmount, recipient);
    }

    /// @notice Send the platform's share of fees to the fee recipient. Anyone may call.
    function collectPlatformFees() external nonReentrant returns (uint256 amount) {
        amount = platformFees;
        if (amount == 0) return 0;
        platformFees = 0;
        _pay(feeRecipient, amount);
        emit PlatformFeesCollected(feeRecipient, amount);
    }

    // ---------------------------------------------------------------------
    // Launch, buy, sell, exit, claim
    // ---------------------------------------------------------------------

    /// @notice Launch a coin. ETH sent is the creator's first buy (a position
    ///         NFT to the creator, at the plain 3% fee).
    function launch(string calldata name_, string calldata symbol_, string calldata uri_, uint256 minLiquidity)
        external
        payable
        nonReentrant
        returns (address coin, uint256 id)
    {
        if (launchesPaused) revert LaunchesArePaused();
        if (address(positions) == address(0)) revert BadParams();
        if (bytes(name_).length == 0 || bytes(name_).length > 64 || bytes(symbol_).length == 0 || bytes(symbol_).length > 16) revert BadParams();

        coin = coinDeployer.deploy(name_, symbol_, uri_, msg.sender, SUPPLY);
        uint256 ethUsd8 = ethUsdPrice();
        int24 startTick = _startTick(ethUsd8);
        PoolKey memory key = _key(coin);
        poolManager.initialize(key, TickMath.getSqrtPriceAtTick(startTick));
        uint128 liq = LiquidityAmounts.getLiquidityForAmount1(TickMath.getSqrtPriceAtTick(MIN_TICK), TickMath.getSqrtPriceAtTick(startTick), SUPPLY);
        poolManager.unlock(abi.encode(SEED, abi.encode(key, startTick, liq)));

        coins[coin] = Coin({creator: msg.sender, startTick: startTick, launchTime: uint64(block.timestamp), closed: false, launchLiquidity: liq, buyerLiquidity: 0, accPerLiquidity: 0});
        allCoins.push(coin);
        emit Launched(coin, msg.sender, PoolId.unwrap(key.toId()), startTick, ethUsd8, name_, symbol_, uri_);

        if (msg.value > 0) (id,) = _buy(coin, msg.sender, msg.value, FEE_BPS, minLiquidity);
    }

    /// @notice Buy an LP position in `coin` with the ETH sent; the NFT goes to `to`.
    function buy(address coin, address to, uint256 minLiquidity, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256 id, uint128 liquidity)
    {
        if (block.timestamp > deadline) revert Expired();
        if (coins[coin].launchTime == 0) revert UnknownCoin();
        (uint16 total,) = feeBpsNow(coin);
        (id, liquidity) = _buy(coin, to == address(0) ? msg.sender : to, msg.value, total, minLiquidity);
    }

    /// @notice Sell `amountIn` coins (approved to this contract) for ETH, sent to `to`.
    function sell(address coin, uint256 amountIn, uint256 minEthOut, address to, uint256 deadline)
        external
        nonReentrant
        returns (uint256 ethOut)
    {
        if (block.timestamp > deadline) revert Expired();
        Coin storage c = coins[coin];
        if (c.launchTime == 0) revert UnknownCoin();
        if (amountIn == 0) revert BadParams();
        if (!IERC20(coin).transferFrom(msg.sender, address(this), amountIn)) revert PayFailed();
        bytes memory r = poolManager.unlock(abi.encode(SELL, abi.encode(_key(coin), amountIn)));
        uint256 gross = abi.decode(r, (uint256));
        (uint16 total,) = feeBpsNow(coin);
        uint256 fee = (gross * total) / BPS;
        _credit(coin, c, fee, total);
        ethOut = gross - fee;
        if (ethOut < minEthOut) revert Slippage();
        address recipient = to == address(0) ? msg.sender : to;
        _pay(recipient, ethOut);
        emit Sold(coin, msg.sender, recipient, amountIn, ethOut);
    }

    /// @notice Close position `id`: its ETH, its coins (or, with `toEth`,
    ///         their value in ETH) and its unclaimed rewards go to the owner.
    function exit(uint256 id, bool toEth, uint256 minEth, uint256 minCoins, uint256 deadline)
        external
        nonReentrant
        returns (uint256 ethOut, uint256 coinsOut, uint256 reward)
    {
        if (block.timestamp > deadline) revert Expired();
        if (positions.ownerOf(id) != msg.sender) revert NotOwner();
        Position memory p = positionOf[id];
        Coin storage c = coins[p.coin];
        reward = _pending(p, c);
        delete positionOf[id];
        c.buyerLiquidity -= p.liquidity;
        positions.burn(id);

        bytes memory r = poolManager.unlock(abi.encode(EXIT, abi.encode(_key(p.coin), id, p.liquidity, toEth, msg.sender)));
        uint256 sold;
        (ethOut, coinsOut, sold) = abi.decode(r, (uint256, uint256, uint256));
        if (sold != 0) {
            (uint16 total,) = feeBpsNow(p.coin);
            uint256 fee = (sold * total) / BPS;
            _credit(p.coin, c, fee, total);
            ethOut += sold - fee;
        }
        if (ethOut < minEth || coinsOut < minCoins) revert Slippage();
        _pay(msg.sender, ethOut + reward);
        emit Exited(id, msg.sender, p.coin, ethOut, coinsOut, reward);
    }

    /// @notice Pay position `id`'s rewards to its owner.
    function claim(uint256 id) external nonReentrant returns (uint256 amount) {
        if (positions.ownerOf(id) != msg.sender) revert NotOwner();
        Position storage p = positionOf[id];
        Coin storage c = coins[p.coin];
        amount = _pending(p, c);
        p.debt = Math.mulDiv(p.liquidity, c.accPerLiquidity, ACC, Math.Rounding.Ceil);
        if (amount != 0) _pay(msg.sender, amount);
        emit Claimed(id, msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function coinCount() external view returns (uint256) {
        return allCoins.length;
    }

    function poolKeyOf(address coin) external view returns (PoolKey memory) {
        return _key(coin);
    }

    function pendingReward(uint256 id) external view returns (uint256) {
        Position memory p = positionOf[id];
        return _pending(p, coins[p.coin]);
    }

    /// @notice What position `id` holds at the current price, and its unclaimed rewards.
    function positionValue(uint256 id) external view returns (address coin, uint128 liquidity, uint256 eth, uint256 coinAmount, uint256 reward) {
        Position memory p = positionOf[id];
        coin = p.coin;
        liquidity = p.liquidity;
        if (coin == address(0)) return (coin, 0, 0, 0, 0);
        (uint160 sqrtP,,,) = poolManager.getSlot0(_key(coin).toId());
        eth = SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(MAX_TICK), liquidity, false);
        coinAmount = SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(MIN_TICK), sqrtP, liquidity, false);
        reward = _pending(p, coins[coin]);
    }

    /// @notice USD per ETH, 8 dp: the Chainlink feed when set and fresh, else the admin fallback.
    function ethUsdPrice() public view returns (uint256) {
        if (ethUsdFeed != address(0)) {
            try IEthUsdFeed(ethUsdFeed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
                if (answer > 0 && updatedAt + FEED_MAX_AGE >= block.timestamp) return uint256(answer);
            } catch {}
        }
        if (ethUsdFallback8 == 0) revert NoPrice();
        return ethUsdFallback8;
    }

    /// @notice Fee bps a trade in `coin` pays now (3% plus the decaying anti-snipe surcharge), and the base 3%.
    function feeBpsNow(address coin) public view returns (uint16 total, uint16 base) {
        base = FEE_BPS;
        total = base;
        uint256 elapsed = block.timestamp - coins[coin].launchTime;
        if (elapsed >= SNIPE_SECONDS) return (total, base);
        uint256 span = uint256(SNIPE_START_BPS) - base;
        total = uint16(base + span - (span * elapsed) / SNIPE_SECONDS);
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _key(address coin) internal view returns (PoolKey memory) {
        return PoolKey({currency0: Currency.wrap(address(0)), currency1: Currency.wrap(coin), fee: 0, tickSpacing: TICK_SPACING, hooks: IHooks(address(this))});
    }

    /// @dev Earned is rounded down and the entry point (debt) up, so the
    ///      positions of a coin are never owed more than was credited to them.
    function _pending(Position memory p, Coin storage c) internal view returns (uint256) {
        if (p.liquidity == 0) return 0;
        uint256 earned = Math.mulDiv(p.liquidity, c.accPerLiquidity, ACC);
        return earned > p.debt ? earned - p.debt : 0;
    }

    /// @dev Split a trade fee: LP_FEE_BPS of the trade (a third of the base fee)
    ///      to the coin's positions, the rest to the platform. With no
    ///      positions yet, the positions' share goes to the platform too.
    function _credit(address coin, Coin storage c, uint256 fee, uint16 total) internal {
        if (fee == 0) return;
        uint256 base = (fee * FEE_BPS) / total;
        uint256 toPositions = c.buyerLiquidity == 0 ? 0 : (base * LP_FEE_BPS) / FEE_BPS;
        if (toPositions != 0) c.accPerLiquidity += Math.mulDiv(toPositions, ACC, c.buyerLiquidity);
        platformFees += fee - toPositions;
        emit FeeTaken(coin, fee, toPositions);
    }

    function _buy(address coin, address to, uint256 value, uint16 total, uint256 minLiquidity) internal returns (uint256 id, uint128 liq) {
        if (value < MIN_BUY) revert BuyTooSmall();
        Coin storage c = coins[coin];
        if (c.closed) revert CoinClosed();
        PoolKey memory key = _key(coin);
        PoolId pid = key.toId();
        (uint160 sqrtP,,,) = poolManager.getSlot0(pid);
        uint256 gross = _swapAmount(poolManager.getLiquidity(pid), sqrtP, value, total);
        uint256 fee = (gross * total) / BPS;
        // The buyer's own fee goes to the positions that exist before it.
        _credit(coin, c, fee, total);
        id = positions.mint(to);
        bytes memory r = poolManager.unlock(abi.encode(BUY, abi.encode(key, gross - fee, value - gross, id, to)));
        uint256 ethSpent;
        (liq, ethSpent) = abi.decode(r, (uint128, uint256));
        if (liq == 0 || liq < minLiquidity) revert Slippage();
        positionOf[id] = Position({coin: coin, liquidity: liq, debt: Math.mulDiv(liq, c.accPerLiquidity, ACC, Math.Rounding.Ceil)});
        c.buyerLiquidity += liq;
        uint256 refund = value - fee - ethSpent;
        if (refund != 0) _pay(msg.sender, refund);
        emit Bought(id, msg.sender, to, coin, value, gross, liq, refund);
    }

    /// @dev The share of `value` ETH to swap (fee included) so that the ETH
    ///      left and the coins bought fill a full-range position at the new
    ///      price. With a = sqrt price before, b after, k = 1 - fee and L the
    ///      active liquidity (taken as constant over the swap), b solves
    ///        (v + L/(a k)) b^2 - (L f / k) b - L a = 0
    ///      and the gross ETH swapped is s = L (a - b) / (a b k). When the
    ///      swap crosses a tick the split is only close, and the rest is refunded.
    function _swapAmount(uint128 liquidity, uint160 sqrtP, uint256 value, uint16 total) internal pure returns (uint256 s) {
        uint256 half = value / 2;
        if (liquidity == 0 || sqrtP == 0) return half;
        uint256 L = liquidity;
        uint256 kb = BPS - total;
        uint256 q96 = 1 << 96;
        uint256 A = value + Math.mulDiv(L * BPS, q96, uint256(sqrtP) * kb);
        uint256 Bq = (L * total) / kb;
        uint256 fourALa = Math.mulDiv(4 * A * L, sqrtP, q96);
        uint256 root = Math.sqrt(Bq * Bq + fourALa);
        uint256 b96 = Math.mulDiv(Bq + root, q96, 2 * A);
        if (b96 == 0 || b96 >= sqrtP) return half;
        uint256 t = Math.mulDiv(L, uint256(sqrtP) - b96, b96);
        s = Math.mulDiv(Math.mulDiv(t, q96, sqrtP), BPS, kb);
        if (s == 0 || s >= value) return half;
    }

    /// @dev The launch tick for a START_MCAP_USD_8 market cap: the price is
    ///      coins per ETH (both 18 dp) = supply * ethUsd / cap, rounded down to
    ///      the tick spacing (a slightly higher starting price).
    function _startTick(uint256 ethUsd8) internal pure returns (int24) {
        uint256 x = Math.sqrt(Math.mulDiv(SUPPLY_WHOLE * ethUsd8, 1 << 192, START_MCAP_USD_8));
        if (x <= TickMath.MIN_SQRT_PRICE || x >= TickMath.MAX_SQRT_PRICE) revert BadParams();
        int24 tick = TickMath.getTickAtSqrtPrice(uint160(x));
        int24 aligned = (tick / TICK_SPACING) * TICK_SPACING;
        if (tick < 0 && tick % TICK_SPACING != 0) aligned -= TICK_SPACING;
        if (aligned <= MIN_TICK || aligned > MAX_TICK) revert BadParams();
        return aligned;
    }

    function _pay(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert PayFailed();
    }

    // ---------------------------------------------------------------------
    // PoolManager callback: seed, buy, sell, exit
    // ---------------------------------------------------------------------

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (uint8 action, bytes memory payload) = abi.decode(data, (uint8, bytes));
        if (action == SEED) return _seedCb(payload);
        if (action == BUY) return _buyCb(payload);
        if (action == COLLECT) return _collectCb(payload);
        if (action == SELL) {
            (PoolKey memory key, uint256 amountIn) = abi.decode(payload, (PoolKey, uint256));
            return abi.encode(_sellIn(key, amountIn));
        }
        return _exitCb(payload);
    }

    /// @dev The whole supply, one-sided from the launch tick down to the lowest tick.
    function _seedCb(bytes memory payload) internal returns (bytes memory) {
        (PoolKey memory key, int24 startTick, uint128 liq) = abi.decode(payload, (PoolKey, int24, uint128));
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams({tickLower: MIN_TICK, tickUpper: startTick, liquidityDelta: int256(uint256(liq)), salt: bytes32(0)}), ""
        );
        _payCoin(key.currency1, uint256(uint128(-d.amount1())));
        return "";
    }

    /// @dev Swap `ethNet` for coins, then add full-range liquidity (salt = the
    ///      position id) with those coins and `ethForLiq`. Pays the ETH owed;
    ///      coins left over (dust) go to `to`.
    function _buyCb(bytes memory payload) internal returns (bytes memory) {
        (PoolKey memory key, uint256 ethNet, uint256 ethForLiq, uint256 id, address to) = abi.decode(payload, (PoolKey, uint256, uint256, uint256, address));
        BalanceDelta sd = poolManager.swap(
            key, SwapParams({zeroForOne: true, amountSpecified: -int256(ethNet), sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}), ""
        );
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(MIN_TICK), TickMath.getSqrtPriceAtTick(MAX_TICK), ethForLiq, uint256(uint128(sd.amount1()))
        );
        BalanceDelta ld;
        if (liq != 0) {
            (ld,) = poolManager.modifyLiquidity(
                key, ModifyLiquidityParams({tickLower: MIN_TICK, tickUpper: MAX_TICK, liquidityDelta: int256(uint256(liq)), salt: bytes32(id)}), ""
            );
        }
        int256 eth = int256(sd.amount0()) + ld.amount0();
        int256 coin = int256(sd.amount1()) + ld.amount1();
        if (eth > 0 || coin < 0) revert BadParams();
        uint256 ethSpent = uint256(-eth);
        if (ethSpent > ethNet + ethForLiq) revert BadParams();
        poolManager.settle{value: ethSpent}();
        if (coin > 0) poolManager.take(key.currency1, to, uint256(coin));
        return abi.encode(liq, ethSpent);
    }

    /// @dev Remove launch liquidity (salt 0) and send both sides to `to`.
    function _collectCb(bytes memory payload) internal returns (bytes memory) {
        (PoolKey memory key, int24 startTick, uint128 liq, address to) = abi.decode(payload, (PoolKey, int24, uint128, address));
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams({tickLower: MIN_TICK, tickUpper: startTick, liquidityDelta: -int256(uint256(liq)), salt: bytes32(0)}), ""
        );
        uint256 eth = uint256(uint128(d.amount0()));
        uint256 coinAmount = uint256(uint128(d.amount1()));
        if (eth != 0) poolManager.take(key.currency0, to, eth);
        // The coins are burned, never handed out: sold into the pool they would land on buyers' positions.
        if (coinAmount != 0) poolManager.take(key.currency1, DEAD, coinAmount);
        return abi.encode(eth, coinAmount);
    }

    /// @dev Remove position `id`. ETH is taken here; coins go to the owner, or
    ///      with `toEth` are sold in the pool and the ETH taken here as well.
    function _exitCb(bytes memory payload) internal returns (bytes memory) {
        (PoolKey memory key, uint256 id, uint128 liq, bool toEth, address owner) = abi.decode(payload, (PoolKey, uint256, uint128, bool, address));
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams({tickLower: MIN_TICK, tickUpper: MAX_TICK, liquidityDelta: -int256(uint256(liq)), salt: bytes32(id)}), ""
        );
        uint256 ethOut = uint256(uint128(d.amount0()));
        uint256 coinsOut = uint256(uint128(d.amount1()));
        if (ethOut != 0) poolManager.take(key.currency0, address(this), ethOut);
        if (!toEth) {
            if (coinsOut != 0) poolManager.take(key.currency1, owner, coinsOut);
            return abi.encode(ethOut, coinsOut, uint256(0));
        }
        uint256 sold;
        uint256 unsold;
        if (coinsOut != 0) {
            BalanceDelta sd = poolManager.swap(
                key, SwapParams({zeroForOne: false, amountSpecified: -int256(coinsOut), sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1}), ""
            );
            // A pool too thin to take every coin (its launch liquidity removed) sells what it can;
            // the rest goes back to the owner as coins.
            uint256 spent = uint256(uint128(-sd.amount1()));
            if (spent > coinsOut) revert BadParams();
            unsold = coinsOut - spent;
            if (unsold != 0) poolManager.take(key.currency1, owner, unsold);
            sold = uint256(uint128(sd.amount0()));
            if (sold != 0) poolManager.take(key.currency0, address(this), sold);
        }
        return abi.encode(ethOut, unsold, sold);
    }

    /// @dev Swap `amountIn` coins this contract holds for ETH, taken here.
    function _sellIn(PoolKey memory key, uint256 amountIn) internal returns (uint256 ethOut) {
        BalanceDelta sd = poolManager.swap(
            key, SwapParams({zeroForOne: false, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1}), ""
        );
        if (-int256(sd.amount1()) != int256(amountIn)) revert BadParams();
        _payCoin(key.currency1, amountIn);
        ethOut = uint256(uint128(sd.amount0()));
        poolManager.take(key.currency0, address(this), ethOut);
    }

    function _payCoin(Currency coin, uint256 amount) internal {
        poolManager.sync(coin);
        if (!IERC20(Currency.unwrap(coin)).transfer(address(poolManager), amount)) revert PayFailed();
        poolManager.settle();
    }

    // ---------------------------------------------------------------------
    // Hook callbacks (never run for this contract's own calls)
    // ---------------------------------------------------------------------

    function getHookPermissions() public pure override returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    /// @dev Only this contract creates pools with this hook.
    function _beforeInitialize(address, PoolKey calldata, uint160) internal pure override returns (bytes4) {
        revert NoOutsidePools();
    }

    /// @dev Only this contract adds liquidity to its pools (launch and positions).
    function _beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        internal
        pure
        override
        returns (bytes4)
    {
        revert NoOutsideLiquidity();
    }

    /// @dev Outside swaps (any router, aggregator or bot) pay the fee on the
    ///      ETH side, buys and sells alike; a buy made this way gets the coin,
    ///      not a position. When the swap names the ETH amount (exact-input
    ///      buy, exact-output sell) the fee is returned here as a specified
    ///      delta: a share of the ETH paid in, or grossed up on top of the ETH
    ///      paid out. Otherwise afterSwap charges it. A swap that names the ETH
    ///      and stops early at its own price limit still pays on the amount named.
    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        internal
        view
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (!_specifiedIsEth(params)) return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        (uint16 total,) = feeBpsNow(Currency.unwrap(key.currency1));
        uint256 fee = _feeOf(params.amountSpecified, total);
        return (BaseHook.beforeSwap.selector, toBeforeSwapDelta(int128(int256(fee)), 0), 0);
    }

    /// @dev Take the fee in ETH. Specified ETH: the amount set in beforeSwap.
    ///      Unspecified ETH (exact-input sell, exact-output buy): a share of the
    ///      ETH paid out, or grossed up on the ETH paid in, returned as an
    ///      unspecified delta.
    function _afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        address coin = Currency.unwrap(key.currency1);
        (uint16 total,) = feeBpsNow(coin);
        uint256 fee;
        int128 ret;
        if (_specifiedIsEth(params)) {
            fee = _feeOf(params.amountSpecified, total);
        } else {
            int128 eth = delta.amount0();
            uint256 amount = uint256(uint128(eth < 0 ? -eth : eth));
            fee = params.amountSpecified > 0 ? (amount * total) / (BPS - total) : (amount * total) / BPS;
            ret = int128(int256(fee));
        }
        if (fee != 0) {
            poolManager.take(key.currency0, address(this), fee);
            _credit(coin, coins[coin], fee, total);
        }
        return (BaseHook.afterSwap.selector, ret);
    }

    /// @dev Exact input names the input currency, exact output the output; ETH is currency0.
    function _specifiedIsEth(SwapParams calldata params) internal pure returns (bool) {
        return params.amountSpecified < 0 ? params.zeroForOne : !params.zeroForOne;
    }

    /// @dev `total` bps of the ETH named: a share of it (exact input) or on top of it (exact output).
    function _feeOf(int256 amountSpecified, uint16 total) internal pure returns (uint256) {
        return amountSpecified < 0 ? (uint256(-amountSpecified) * total) / BPS : (uint256(amountSpecified) * total) / (BPS - total);
    }
}
