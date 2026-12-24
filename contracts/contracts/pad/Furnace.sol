// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IFurnaceRouter {
    function buyOn(address coin, address quote, uint256 quoteIn, uint256 minOut, address to) external returns (uint256 out);
    function toWeth(address asset, uint256 amountIn, bytes calldata route, uint256 minOut, address to) external returns (uint256 out);
    function factory() external view returns (address);
}

/// @dev A Uniswap v4 pool key, declared here only to read how many hops a route has.
struct RouteHop {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

interface IFurnacePrices {
    function quoteUsd8(address asset) external view returns (uint256);
}

interface IV3SwapRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

interface IBurnable {
    function burn(uint256 amount) external;
}

interface IWrap {
    function deposit() external payable;
}

/// @title Furnace
/// @notice The flywheel. It is the factory's fee recipient: the platform share
///         of every coin lands here, in ETH (WETH) or in the pair asset the
///         coin trades against. The keeper swaps pair assets to ETH along the
///         route the admin set, then buys the platform coin and burns it, at a
///         pace capped on chain.
///
///         Keeper: can only run `convert` and `burn`, inside the limits. It
///         cannot withdraw anything.
///         Admin: setKeeper, setTarget, setLimits, setFloor, setRoute. There is
///         no withdraw function for the admin either.
contract Furnace is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_PER_BURN_CAP = 0.05 ether;
    uint256 public constant MIN_INTERVAL_FLOOR = 5 minutes;
    uint256 public constant MIN_INTERVAL_CEIL = 1 days;
    address private constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address public immutable admin;
    address public immutable weth;
    /// @notice Uniswap V3 style router used to turn pair assets into ETH (may be zero).
    address public immutable swapRouter;

    address public keeper;
    address public router;
    address public coin;
    uint256 public maxPerBurn;
    uint256 public minInterval;
    uint16 public floorBps;
    uint256 public lastBurn;

    uint256 public burned; // coins
    uint256 public spent; // ETH
    uint256 public burns;

    mapping(address stock => bytes) public routeOf;

    error NotAdmin();
    error NotKeeper();
    error BadLimits();
    error NoRoute();
    error BelowFloor();
    error TooSoon();
    error NothingToBurn();

    event KeeperSet(address indexed keeper);
    event TargetSet(address indexed router, address indexed coin);
    event LimitsSet(uint256 maxPerBurn, uint256 minInterval);
    event FloorSet(uint16 floorBps);
    event RouteSet(address indexed stock, bytes route);
    event Converted(address indexed stock, uint256 amountIn, uint256 ethOut);
    event Burned(address indexed coin, uint256 ethSpent, uint256 coinsBurned);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper) revert NotKeeper();
        _;
    }

    constructor(address admin_, address weth_, address swapRouter_, address router_, address coin_) {
        require(admin_ != address(0) && weth_ != address(0), "zero");
        admin = admin_;
        weth = weth_;
        swapRouter = swapRouter_;
        router = router_;
        coin = coin_;
        maxPerBurn = 0.005 ether;
        minInterval = 10 minutes;
        floorBps = 9_000;
    }

    /// @notice ETH sent here (launch fees) is wrapped and joins the buyback.
    receive() external payable {
        IWrap(weth).deposit{value: msg.value}();
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setKeeper(address keeper_) external onlyAdmin {
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    /// @notice Point the flywheel at a launchpad router and the coin to buy back.
    function setTarget(address router_, address coin_) external onlyAdmin {
        require(router_ != address(0) && coin_ != address(0), "zero");
        router = router_;
        coin = coin_;
        emit TargetSet(router_, coin_);
    }

    function setLimits(uint256 maxPerBurn_, uint256 minInterval_) external onlyAdmin {
        if (maxPerBurn_ == 0 || maxPerBurn_ > MAX_PER_BURN_CAP) revert BadLimits();
        if (minInterval_ < MIN_INTERVAL_FLOOR || minInterval_ > MIN_INTERVAL_CEIL) revert BadLimits();
        maxPerBurn = maxPerBurn_;
        minInterval = minInterval_;
        emit LimitsSet(maxPerBurn_, minInterval_);
    }

    /// @notice Lowest share of the reference price a pair-asset swap may return.
    function setFloor(uint16 floorBps_) external onlyAdmin {
        if (floorBps_ < 5_000 || floorBps_ > 10_000) revert BadLimits();
        floorBps = floorBps_;
        emit FloorSet(floorBps_);
    }

    /// @notice The swap path from a pair asset to WETH, as
    ///         abi.encode(bytes v3Path, address[] unused, PoolKey[] hops): either
    ///         Uniswap v4 pools listed from WETH to the asset, swapped through the
    ///         launchpad router, or, with no hops, a Uniswap V3 path for the V3
    ///         router. Empty bytes remove the route.
    function setRoute(address stock, bytes calldata route) external onlyAdmin {
        routeOf[stock] = route;
        emit RouteSet(stock, route);
    }

    // ---------------------------------------------------------------------
    // Keeper
    // ---------------------------------------------------------------------

    /// @notice ETH waiting to buy back and burn.
    function pending() public view returns (uint256) {
        return IERC20(weth).balanceOf(address(this));
    }

    /// @notice What `amount` of a pair asset is worth in ETH at the prices on file.
    function referenceEth(address stock, uint256 amount) public view returns (uint256) {
        IFurnacePrices prices = IFurnacePrices(IFurnaceRouter(router).factory());
        uint256 stockUsd = prices.quoteUsd8(stock);
        uint256 ethUsd = prices.quoteUsd8(weth);
        if (stockUsd == 0 || ethUsd == 0) return 0;
        return (amount * stockUsd * 1e18) / (ethUsd * 10 ** IERC20Metadata(stock).decimals());
    }

    /// @notice Swap a pair asset the Furnace holds to ETH along its route.
    function convert(address stock, uint256 amount, uint256 minOut) external onlyKeeper nonReentrant returns (uint256 out) {
        bytes memory route = routeOf[stock];
        if (route.length == 0 || stock == weth || stock == coin) revert NoRoute();
        (bytes memory v3Path,, RouteHop[] memory hops) = abi.decode(route, (bytes, address[], RouteHop[]));
        uint256 floor_ = (referenceEth(stock, amount) * floorBps) / 10_000;
        if (minOut < floor_) minOut = floor_;
        if (minOut == 0) revert BelowFloor();
        uint256 before = IERC20(weth).balanceOf(address(this));
        if (hops.length != 0) {
            IERC20(stock).forceApprove(router, amount);
            IFurnaceRouter(router).toWeth(stock, amount, route, minOut, address(this));
        } else {
            if (swapRouter == address(0) || v3Path.length == 0) revert NoRoute();
            IERC20(stock).forceApprove(swapRouter, amount);
            IV3SwapRouter(swapRouter).exactInput(
                IV3SwapRouter.ExactInputParams({path: v3Path, recipient: address(this), amountIn: amount, amountOutMinimum: minOut})
            );
        }
        out = IERC20(weth).balanceOf(address(this)) - before;
        if (out < minOut) revert BelowFloor();
        emit Converted(stock, amount, out);
    }

    /// @notice Buy the platform coin with up to `maxPerBurn` ETH and burn it,
    ///         along with any of the coin already sitting here.
    /// @param amount ETH to spend, 0 for as much as the pace allows
    /// @param minOut least coins the buy must return
    /// @return total coins burned
    function burn(uint256 amount, uint256 minOut) external onlyKeeper nonReentrant returns (uint256 total) {
        if (lastBurn != 0 && block.timestamp < lastBurn + minInterval) revert TooSoon();
        uint256 spend = pending();
        if (spend > maxPerBurn) spend = maxPerBurn;
        if (amount != 0 && amount < spend) spend = amount;

        uint256 bought;
        if (spend > 0) {
            IERC20(weth).forceApprove(router, spend);
            bought = IFurnaceRouter(router).buyOn(coin, weth, spend, minOut, address(this));
        }
        total = IERC20(coin).balanceOf(address(this));
        if (total == 0) revert NothingToBurn();
        try IBurnable(coin).burn(total) {}
        catch {
            IERC20(coin).safeTransfer(DEAD, total);
        }
        lastBurn = block.timestamp;
        burned += total;
        spent += spend;
        burns += 1;
        emit Burned(coin, spend, total);
    }
}
