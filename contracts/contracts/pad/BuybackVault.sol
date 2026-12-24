// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";

interface IBankPayV {
    function pay(address asset, address to, uint256 amount) external;
}

/// @title BuybackVault
/// @notice Buyback Vesting: the creator's cut of the base fee, and the
///         Hook -> Creator share of the hook pot, wait here instead of being
///         claimable at once. They unlock on a clock (7 days to 5 years,
///         linear) or when the coin's FDV reaches a target, all at the cliff
///         or step by step. The FDV is a high-water mark: a dump after an
///         unlock does not relock anything.
///
///         No owner, no admin. Only the creator claims, only what is unlocked.
contract BuybackVault is ReentrancyGuard {
    uint256 public constant MIN_DURATION = 7 days;
    uint256 public constant MAX_DURATION = 5 * 365 days;
    uint256 public constant MIN_FDV_USD8 = 10_000_000e8;

    IBankPayV public immutable bank;
    address public immutable deployer;
    address public factory;

    struct Vest {
        address quote;
        address creator;
        uint8 mode; // 0 time, 1 until FDV
        uint40 start;
        uint32 duration;
        uint256 deposited;
        uint256 claimed;
        uint256 fdvHigh;
        uint256[] rungFdv;
        uint16[] rungBps;
    }

    mapping(PoolId => Vest) internal _vests;

    error NotBank();
    error NotFactory();
    error NotCreator();
    error BadConfig();

    event Registered(PoolId indexed id, address indexed creator, uint8 mode, uint32 duration);
    event Deposited(PoolId indexed id, uint256 amount);
    event Claimed(PoolId indexed id, address indexed creator, uint256 amount);

    constructor(IBankPayV bank_) {
        bank = bank_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @param config abi.encode(uint8 mode, uint32 duration, uint256[] rungFdvUsd8, uint16[] rungBps)
    function register(PoolId id, address quote, address creator, bytes calldata config) external {
        if (msg.sender != factory) revert NotFactory();
        (uint8 mode, uint32 duration, uint256[] memory fdv, uint16[] memory bps) =
            abi.decode(config, (uint8, uint32, uint256[], uint16[]));
        Vest storage v = _vests[id];
        v.quote = quote;
        v.creator = creator;
        v.start = uint40(block.timestamp);
        if (mode == 0) {
            if (duration < MIN_DURATION || duration > MAX_DURATION || fdv.length != 0) revert BadConfig();
            v.duration = duration;
        } else if (mode == 1) {
            if (fdv.length == 0 || fdv.length > 6 || fdv.length != bps.length) revert BadConfig();
            uint256 sum;
            for (uint256 i = 0; i < fdv.length; i++) {
                if (fdv[i] < MIN_FDV_USD8 || (i > 0 && fdv[i] <= fdv[i - 1]) || bps[i] == 0) revert BadConfig();
                sum += bps[i];
            }
            if (sum != 10_000) revert BadConfig();
            v.mode = 1;
            v.rungFdv = fdv;
            v.rungBps = bps;
        } else {
            revert BadConfig();
        }
        emit Registered(id, creator, mode, duration);
    }

    function deposit(PoolId id, uint256 amount) external {
        if (msg.sender != address(bank)) revert NotBank();
        _vests[id].deposited += amount;
        emit Deposited(id, amount);
    }

    function observe(PoolId id, uint256 fdvUsd8) external {
        if (msg.sender != address(bank)) revert NotBank();
        Vest storage v = _vests[id];
        if (fdvUsd8 > v.fdvHigh) v.fdvHigh = fdvUsd8;
    }

    function unlockedBps(PoolId id) public view returns (uint256 bps) {
        Vest storage v = _vests[id];
        if (v.mode == 0) {
            if (v.duration == 0) return 0;
            uint256 elapsed = block.timestamp - v.start;
            return elapsed >= v.duration ? 10_000 : (elapsed * 10_000) / v.duration;
        }
        for (uint256 i = 0; i < v.rungFdv.length; i++) {
            if (v.fdvHigh >= v.rungFdv[i]) bps += v.rungBps[i];
        }
    }

    function claimable(PoolId id) public view returns (uint256) {
        Vest storage v = _vests[id];
        uint256 unlocked = (v.deposited * unlockedBps(id)) / 10_000;
        return unlocked > v.claimed ? unlocked - v.claimed : 0;
    }

    function claim(PoolId id) external nonReentrant returns (uint256 amount) {
        Vest storage v = _vests[id];
        if (msg.sender != v.creator) revert NotCreator();
        amount = claimable(id);
        if (amount == 0) return 0;
        v.claimed += amount;
        bank.pay(v.quote, msg.sender, amount);
        emit Claimed(id, msg.sender, amount);
    }

    function vestOf(PoolId id)
        external
        view
        returns (address quote, address creator, uint8 mode, uint40 start, uint32 duration, uint256 deposited, uint256 claimed, uint256 fdvHigh)
    {
        Vest storage v = _vests[id];
        return (v.quote, v.creator, v.mode, v.start, v.duration, v.deposited, v.claimed, v.fdvHigh);
    }
}
