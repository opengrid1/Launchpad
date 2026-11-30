// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IBackstopped {
    function coverageBps() external view returns (uint256);
    function liabilityEth() external view returns (uint256);
    function position() external view returns (uint256 reserveEth, uint256 inventory, uint256 outstanding);
    function deposit() external payable;
}

/// @notice Shared backstop for Pair's pair pools. The treasury funds it; anyone can trigger a top-up of an approved pair
/// pool whose reserve covers less than `minCoverageBps` of its circulating pair tokens. Top-ups go one way into that
/// pool's reserve (where only sellers can take ETH out) and are limited per window. One pool's reserve is never moved
/// to another: each reserve backs its own holders. The owner can approve pools and take back ETH not yet committed.
contract PairBackstop {
    address public immutable owner;
    uint256 public immutable minCoverageBps;
    uint256 public immutable windowSeconds;
    uint256 public immutable windowCap;

    mapping(address => bool) public approved;
    uint256 public windowStart;
    uint256 public usedInWindow;

    error Unauthorized();
    error Invalid();
    error NotNeeded();

    event Approved(address indexed pool, bool on);
    event ToppedUp(address indexed pool, uint256 amount, uint256 coverageBefore);
    event Withdrawn(address indexed to, uint256 amount);

    constructor(address owner_, uint256 minCoverageBps_, uint256 windowSeconds_, uint256 windowCap_) {
        if (owner_ == address(0) || minCoverageBps_ == 0 || windowSeconds_ == 0 || windowCap_ == 0) revert Invalid();
        owner = owner_;
        minCoverageBps = minCoverageBps_;
        windowSeconds = windowSeconds_;
        windowCap = windowCap_;
    }

    receive() external payable {}

    function approve(address pool, bool on) external {
        if (msg.sender != owner) revert Unauthorized();
        approved[pool] = on;
        emit Approved(pool, on);
    }

    /// @notice ETH the pool needs to reach `minCoverageBps`, capped by the window allowance and this vault's balance.
    function needed(address pool) public view returns (uint256 amount, uint256 coverage) {
        coverage = IBackstopped(pool).coverageBps();
        if (coverage >= minCoverageBps) return (0, coverage);
        (uint256 reserveEth,,) = IBackstopped(pool).position();
        uint256 target = (IBackstopped(pool).liabilityEth() * minCoverageBps) / 10_000;
        amount = target > reserveEth ? target - reserveEth : 0;
        uint256 left = block.timestamp >= windowStart + windowSeconds ? windowCap : windowCap - usedInWindow;
        if (amount > left) amount = left;
        if (amount > address(this).balance) amount = address(this).balance;
    }

    function topUp(address pool) external {
        if (!approved[pool]) revert Unauthorized();
        (uint256 amount, uint256 coverage) = needed(pool);
        if (amount == 0) revert NotNeeded();
        if (block.timestamp >= windowStart + windowSeconds) {
            windowStart = block.timestamp;
            usedInWindow = 0;
        }
        usedInWindow += amount;
        IBackstopped(pool).deposit{value: amount}();
        emit ToppedUp(pool, amount, coverage);
    }

    function withdraw(uint256 amount, address to) external {
        if (msg.sender != owner || to == address(0)) revert Unauthorized();
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert Invalid();
        emit Withdrawn(to, amount);
    }
}
