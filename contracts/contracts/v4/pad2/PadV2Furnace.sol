// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IFurnaceRouter {
    function buy(address coin, bytes calldata route, uint256 minCoinOut) external payable returns (uint256 coinOut);
    function pairToEth(address pair, uint256 amount, address to, uint256 minOut, bytes calldata route) external returns (uint256 ethOut);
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
///         stock a coin is paired with). The keeper turns stocks into ETH and
///         spends the ETH buying the platform's own coin in its pool; every
///         coin bought is burned, so the coin's supply only goes down.
///
///         What it cannot do: nobody, the admin included, can take ETH or
///         coins out of it. Its money only ever leaves as a buyback. A burn is
///         capped at `maxPerBurn` ETH and at most one runs every
///         `minInterval` seconds, so even a keeper that went wrong could
///         move only a small amount at a time, and the admin can replace it.
contract PadV2Furnace is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IFurnaceRouter public immutable router;
    address public immutable weth;
    address public immutable admin;

    /// @notice The platform's coin: bought back and burned. Set once.
    address public coin;
    address public keeper;
    uint256 public maxPerBurn;
    uint256 public minInterval;
    uint256 public lastBurn;

    uint256 public totalEthSpent;
    uint256 public totalBurned;
    uint256 public burns;

    event CoinSet(address coin);
    event KeeperSet(address keeper);
    event LimitsSet(uint256 maxPerBurn, uint256 minInterval);
    event Converted(address indexed pair, uint256 amountIn, uint256 ethOut);
    event Burned(uint256 ethSpent, uint256 coinsBurned);

    error NotAdmin();
    error NotKeeper();
    error AlreadySet();
    error ZeroAddress();
    error NoCoin();
    error Nothing();
    error TooSoon();
    error BadPair();
    error BadLimits();

    constructor(IFurnaceRouter router_, address weth_, address admin_, address keeper_, uint256 maxPerBurn_, uint256 minInterval_) {
        if (address(router_) == address(0) || weth_ == address(0) || admin_ == address(0)) revert ZeroAddress();
        if (maxPerBurn_ == 0 || minInterval_ > 1 days) revert BadLimits();
        router = router_;
        weth = weth_;
        admin = admin_;
        keeper = keeper_;
        maxPerBurn = maxPerBurn_;
        minInterval = minInterval_;
    }

    receive() external payable {}

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier onlyKeeper() {
        if (msg.sender != keeper && msg.sender != admin) revert NotKeeper();
        _;
    }

    /// @notice One-time: the coin the furnace buys back and burns.
    function setCoin(address coin_) external onlyAdmin {
        if (coin != address(0)) revert AlreadySet();
        if (coin_ == address(0)) revert ZeroAddress();
        coin = coin_;
        emit CoinSet(coin_);
    }

    function setKeeper(address keeper_) external onlyAdmin {
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    /// @notice Burn size and pace: at most `maxPerBurn_` ETH per burn, one burn
    ///         per `minInterval_` seconds (up to a day).
    function setLimits(uint256 maxPerBurn_, uint256 minInterval_) external onlyAdmin {
        if (maxPerBurn_ == 0 || minInterval_ > 1 days) revert BadLimits();
        maxPerBurn = maxPerBurn_;
        minInterval = minInterval_;
        emit LimitsSet(maxPerBurn_, minInterval_);
    }

    /// @notice Turn `amount` of a stock received as fees into ETH held here.
    function convert(address pair, uint256 amount, uint256 minEthOut, bytes calldata route)
        external
        onlyKeeper
        nonReentrant
        returns (uint256 ethOut)
    {
        if (pair == weth || pair == coin || pair == address(0)) revert BadPair();
        if (amount == 0) revert Nothing();
        IERC20(pair).forceApprove(address(router), amount);
        ethOut = router.pairToEth(pair, amount, address(this), minEthOut, route);
        IERC20(pair).forceApprove(address(router), 0);
        emit Converted(pair, amount, ethOut);
    }

    /// @notice Buy the coin with up to `ethAmount` (0 = all, both capped at
    ///         `maxPerBurn`) and burn every coin bought. Refused if fewer than
    ///         `minCoinsOut` come out.
    function burn(uint256 ethAmount, uint256 minCoinsOut) external onlyKeeper nonReentrant returns (uint256 burned) {
        if (coin == address(0)) revert NoCoin();
        if (lastBurn != 0 && block.timestamp < lastBurn + minInterval) revert TooSoon();
        uint256 w = IERC20(weth).balanceOf(address(this));
        if (w != 0) IFurnaceWeth(weth).withdraw(w);
        uint256 bal = address(this).balance;
        uint256 amount = ethAmount == 0 || ethAmount > bal ? bal : ethAmount;
        if (amount > maxPerBurn) amount = maxPerBurn;
        if (amount == 0) revert Nothing();
        lastBurn = block.timestamp;
        burned = router.buy{value: amount}(coin, "", minCoinsOut);
        IFurnaceCoin(coin).burn(burned);
        totalEthSpent += amount;
        totalBurned += burned;
        burns += 1;
        emit Burned(amount, burned);
    }

    /// @notice ETH (and WETH) waiting for the next burn.
    function pending() external view returns (uint256) {
        return address(this).balance + IERC20(weth).balanceOf(address(this));
    }
}
