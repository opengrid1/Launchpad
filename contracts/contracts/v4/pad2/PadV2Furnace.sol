// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IFurnaceRouter {
    function factory() external view returns (address);
    function buy(address coin, bytes calldata route, uint256 minCoinOut) external payable returns (uint256 coinOut);
    function pairToEth(address pair, uint256 amount, address to, uint256 minOut, bytes calldata route) external returns (uint256 ethOut);
}

interface IFurnaceFactory {
    function listings(address coin)
        external
        view
        returns (address creator, address pair, uint16 taxBps, uint64 createdAt, bytes32 poolId);
    function pairUsdPrice(address pair) external view returns (uint256);
}

interface IFurnaceWeth {
    function withdraw(uint256) external;
}

interface IFurnaceCoin {
    function burn(uint256 amount) external;
}

/// @title PadV2Furnace
/// @notice The launchpad's flywheel. Set as the factory's fee recipient, it
///         receives the platform's share of every coin's fee (WETH, or the
///         stock a coin is paired with). The keeper turns stocks into ETH
///         along routes the admin set, and spends the ETH buying the
///         platform's coin in its pool; every coin it holds is then burned.
///
///         Nobody can withdraw ETH, WETH or coins: money only leaves as a
///         buyback, or as a stock-to-ETH swap that must return at least
///         `floorBps` of the factory's reference price. A burn is capped at
///         `maxPerBurn` ETH (never above 0.05 ETH) and runs at most once
///         every `minInterval` (never under 5 minutes). The keeper must be a
///         plain wallet, so it cannot wrap a burn in its own contract.
///
///         The admin can point the furnace at a new launchpad router and coin
///         (`setTarget`), so it keeps working when the launchpad is
///         redeployed. That is a trust in the admin: a router chosen by the
///         admin decides what the furnace's ETH buys.
contract PadV2Furnace is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_PER_BURN_CEIL = 0.05 ether;
    uint256 public constant MIN_INTERVAL_FLOOR = 5 minutes;
    uint256 public constant MAX_INTERVAL = 1 days;
    uint16 public constant MIN_FLOOR_BPS = 5_000;
    uint16 public constant MAX_FLOOR_BPS = 9_900;

    address public immutable weth;
    address public immutable admin;

    /// @notice The launchpad router used to swap; its factory lists `coin`.
    IFurnaceRouter public router;
    /// @notice The platform's coin (an ETH-paired coin of `router`'s factory): bought back and burned.
    address public coin;
    address public keeper;
    uint256 public maxPerBurn;
    uint256 public minInterval;
    uint256 public lastBurn;
    /// @notice A stock-to-ETH swap must return at least this share (bps) of the factory's reference price.
    uint16 public floorBps;
    /// @notice The admin-set route each stock is swapped to ETH along.
    mapping(address => bytes) public routeOf;

    uint256 public totalEthSpent;
    uint256 public totalBurned;
    uint256 public burns;

    event TargetSet(address indexed router, address indexed coin);
    event RouteSet(address indexed pair, bytes route);
    event KeeperSet(address keeper);
    event LimitsSet(uint256 maxPerBurn, uint256 minInterval);
    event FloorSet(uint16 floorBps);
    event Converted(address indexed pair, uint256 amountIn, uint256 ethOut);
    event Burned(uint256 ethSpent, uint256 coinsBought, uint256 coinsBurned);

    error NotAdmin();
    error NotKeeper();
    error ZeroAddress();
    error NoCoin();
    error NotPlatformCoin();
    error Nothing();
    error TooSoon();
    error BadPair();
    error NoRoute();
    error BadLimits();
    error BadMin();

    /// @param router_ Optional: the router and `coin_` to start with (zero for none).
    /// @param pairs Optional: stocks and the routes they are swapped to ETH along.
    constructor(
        address weth_,
        address admin_,
        address keeper_,
        uint256 maxPerBurn_,
        uint256 minInterval_,
        IFurnaceRouter router_,
        address coin_,
        address[] memory pairs,
        bytes[] memory routes
    ) {
        if (weth_ == address(0) || admin_ == address(0)) revert ZeroAddress();
        _checkLimits(maxPerBurn_, minInterval_);
        weth = weth_;
        admin = admin_;
        keeper = keeper_;
        maxPerBurn = maxPerBurn_;
        minInterval = minInterval_;
        floorBps = 9_000;
        if (address(router_) != address(0)) _setTarget(router_, coin_);
        if (pairs.length != routes.length) revert BadPair();
        for (uint256 i; i < pairs.length; ++i) _setRoute(pairs[i], routes[i]);
    }

    receive() external payable {}

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// @dev The admin, or the keeper acting from its own wallet (not from a contract).
    modifier onlyKeeper() {
        if (msg.sender != admin && (msg.sender != keeper || msg.sender != tx.origin)) revert NotKeeper();
        _;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice The router to swap through and the coin to buy back, which must
    ///         be an ETH-paired coin launched by that router's factory.
    function setTarget(IFurnaceRouter router_, address coin_) external onlyAdmin {
        _setTarget(router_, coin_);
    }

    /// @notice The route a stock is swapped to ETH along (empty to stop converting it).
    function setRoute(address pair, bytes calldata route) external onlyAdmin {
        _setRoute(pair, route);
    }

    function setKeeper(address keeper_) external onlyAdmin {
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    /// @notice Burn size and pace, within the fixed bounds.
    function setLimits(uint256 maxPerBurn_, uint256 minInterval_) external onlyAdmin {
        _checkLimits(maxPerBurn_, minInterval_);
        maxPerBurn = maxPerBurn_;
        minInterval = minInterval_;
        emit LimitsSet(maxPerBurn_, minInterval_);
    }

    /// @notice How close to the reference price a stock-to-ETH swap must come (50% to 99%).
    function setFloor(uint16 floorBps_) external onlyAdmin {
        if (floorBps_ < MIN_FLOOR_BPS || floorBps_ > MAX_FLOOR_BPS) revert BadLimits();
        floorBps = floorBps_;
        emit FloorSet(floorBps_);
    }

    // ---------------------------------------------------------------------
    // Keeper
    // ---------------------------------------------------------------------

    /// @notice Turn `amount` of a stock received as fees into ETH held here,
    ///         along the admin-set route. Must return at least `minEthOut` and
    ///         at least `floorBps` of the factory's reference value.
    function convert(address pair, uint256 amount, uint256 minEthOut) external onlyKeeper nonReentrant returns (uint256 ethOut) {
        if (pair == address(0) || pair == weth || pair == coin) revert BadPair();
        if (amount == 0) revert Nothing();
        bytes memory route = routeOf[pair];
        if (route.length == 0) revert NoRoute();
        IFurnaceRouter r = router;
        if (address(r) == address(0)) revert NoCoin();
        uint256 floor = (referenceEth(pair, amount) * floorBps) / 10_000;
        if (floor == 0) revert Nothing();
        if (minEthOut < floor) minEthOut = floor;
        IERC20(pair).forceApprove(address(r), amount);
        ethOut = r.pairToEth(pair, amount, address(this), minEthOut, route);
        IERC20(pair).forceApprove(address(r), 0);
        emit Converted(pair, amount, ethOut);
    }

    /// @notice Buy the coin with up to `ethAmount` (0 = all; capped at
    ///         `maxPerBurn`) and burn every coin the furnace holds. Refused if
    ///         fewer than `minCoinsOut` (which must be set) are bought.
    function burn(uint256 ethAmount, uint256 minCoinsOut) external onlyKeeper nonReentrant returns (uint256 burned) {
        address c = coin;
        if (c == address(0)) revert NoCoin();
        if (minCoinsOut == 0) revert BadMin();
        if (lastBurn != 0 && block.timestamp < lastBurn + minInterval) revert TooSoon();
        uint256 w = IERC20(weth).balanceOf(address(this));
        if (w != 0) IFurnaceWeth(weth).withdraw(w);
        uint256 bal = address(this).balance;
        uint256 amount = ethAmount == 0 || ethAmount > bal ? bal : ethAmount;
        if (amount > maxPerBurn) amount = maxPerBurn;
        if (amount == 0) revert Nothing();
        lastBurn = block.timestamp;
        uint256 bought = router.buy{value: amount}(c, "", minCoinsOut);
        burned = IERC20(c).balanceOf(address(this));
        IFurnaceCoin(c).burn(burned);
        totalEthSpent += amount;
        totalBurned += burned;
        burns += 1;
        emit Burned(amount, bought, burned);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice ETH (and WETH) waiting for the next burn.
    function pending() external view returns (uint256) {
        return address(this).balance + IERC20(weth).balanceOf(address(this));
    }

    /// @notice What `amount` of `pair` is worth in ETH at the factory's prices.
    function referenceEth(address pair, uint256 amount) public view returns (uint256) {
        IFurnaceFactory f = IFurnaceFactory(router.factory());
        uint256 pairUsd8 = f.pairUsdPrice(pair);
        uint256 ethUsd8 = f.pairUsdPrice(weth);
        uint256 unit = 10 ** IERC20Metadata(pair).decimals();
        return Math.mulDiv(amount, pairUsd8 * 1e18, unit * ethUsd8);
    }

    function _setTarget(IFurnaceRouter router_, address coin_) internal {
        if (address(router_) == address(0) || coin_ == address(0)) revert ZeroAddress();
        (, address pair,, uint64 createdAt,) = IFurnaceFactory(router_.factory()).listings(coin_);
        if (pair != weth || createdAt == 0) revert NotPlatformCoin();
        router = router_;
        coin = coin_;
        emit TargetSet(address(router_), coin_);
    }

    function _setRoute(address pair, bytes memory route) internal {
        if (pair == address(0) || pair == weth || pair == coin) revert BadPair();
        routeOf[pair] = route;
        emit RouteSet(pair, route);
    }

    function _checkLimits(uint256 maxPerBurn_, uint256 minInterval_) internal pure {
        if (maxPerBurn_ == 0 || maxPerBurn_ > MAX_PER_BURN_CEIL) revert BadLimits();
        if (minInterval_ < MIN_INTERVAL_FLOOR || minInterval_ > MAX_INTERVAL) revert BadLimits();
    }
}
