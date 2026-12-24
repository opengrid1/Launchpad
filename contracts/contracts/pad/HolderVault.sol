// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IHolderTracker} from "./PadTypes.sol";

interface IBankPay {
    function pay(address asset, address to, uint256 amount) external;
}

/// @title HolderVault
/// @notice Holder Airdrop: a share of a coin's hook pot is paid to that coin's
///         holders, in the quote asset, pro-rata to what they hold.
///
///         The coin reports every transfer here, so shares are live balances.
///         Pools, the bank and the vaults hold no share. Rewards are released
///         on a time window (5 minutes by default) or kept locked until the
///         coin's FDV reaches a target, all at once or in steps. Holders claim,
///         or anyone pushes their share to them.
///
///         No owner, no admin, no withdraw.
contract HolderVault is IHolderTracker, ReentrancyGuard {
    uint256 private constant ACC = 1e36;
    uint256 public constant MIN_EPOCH = 60;
    uint256 public constant MAX_EPOCH = 7 days;
    uint256 public constant MIN_FDV_USD8 = 5_000_000e8;

    IBankPay public immutable bank;
    address public immutable deployer;
    address public factory;

    struct Pot {
        address quote;
        bool active;
        uint8 mode; // 0 time window, 1 until FDV
        uint32 epoch;
        uint40 lastRelease;
        uint256 received;
        uint256 released;
        uint256 acc;
        uint256 totalShares;
        uint256 fdvHigh;
        uint256[] rungFdv;
        uint16[] rungBps;
    }

    mapping(address coin => Pot) internal _pots;
    mapping(address coin => mapping(address => bool)) public excluded;
    mapping(address coin => mapping(address => uint256)) public shares;
    mapping(address coin => mapping(address => uint256)) internal _paidAcc;
    mapping(address coin => mapping(address => uint256)) internal _owed;
    mapping(address coin => mapping(address => uint256)) public claimed;

    error NotBank();
    error NotFactory();
    error BadConfig();

    event Registered(address indexed coin, uint8 mode, uint32 epoch);
    event Funded(address indexed coin, uint256 amount);
    event Released(address indexed coin, uint256 amount);
    event Claimed(address indexed coin, address indexed holder, uint256 amount);

    constructor(IBankPay bank_) {
        bank = bank_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @param config empty for the defaults (5 minute window), or
    ///        abi.encode(uint8 mode, uint32 epoch, uint256[] rungFdvUsd8, uint16[] rungBps)
    function register(address coin, address quote, address[] calldata noShare, bytes calldata config) external {
        if (msg.sender != factory) revert NotFactory();
        Pot storage p = _pots[coin];
        p.quote = quote;
        p.active = true;
        p.epoch = 300;
        p.lastRelease = uint40(block.timestamp);
        if (config.length != 0) {
            (uint8 mode, uint32 epoch, uint256[] memory fdv, uint16[] memory bps) =
                abi.decode(config, (uint8, uint32, uint256[], uint16[]));
            if (mode == 0) {
                if (epoch < MIN_EPOCH || epoch > MAX_EPOCH || fdv.length != 0) revert BadConfig();
                p.epoch = epoch;
            } else if (mode == 1) {
                if (fdv.length == 0 || fdv.length > 6 || fdv.length != bps.length) revert BadConfig();
                uint256 sum;
                for (uint256 i = 0; i < fdv.length; i++) {
                    if (fdv[i] < MIN_FDV_USD8 || (i > 0 && fdv[i] <= fdv[i - 1]) || bps[i] == 0) revert BadConfig();
                    sum += bps[i];
                }
                if (sum != 10_000) revert BadConfig();
                p.mode = 1;
                p.rungFdv = fdv;
                p.rungBps = bps;
            } else {
                revert BadConfig();
            }
        }
        for (uint256 i = 0; i < noShare.length; i++) {
            excluded[coin][noShare[i]] = true;
        }
        excluded[coin][address(this)] = true;
        excluded[coin][address(0)] = true;
        excluded[coin][0x000000000000000000000000000000000000dEaD] = true;
        emit Registered(coin, p.mode, p.epoch);
    }

    // ---------------------------------------------------------------------
    // Balances (reported by the coin on every transfer)
    // ---------------------------------------------------------------------

    function sync(address from, address to, uint256 amount) external override {
        address coin = msg.sender;
        Pot storage p = _pots[coin];
        if (!p.active || amount == 0) return;
        if (!excluded[coin][from]) {
            _settle(coin, p, from);
            shares[coin][from] -= amount;
            p.totalShares -= amount;
        }
        if (!excluded[coin][to]) {
            _settle(coin, p, to);
            shares[coin][to] += amount;
            p.totalShares += amount;
        }
    }

    function _settle(address coin, Pot storage p, address holder) private {
        uint256 s = shares[coin][holder];
        uint256 paid = _paidAcc[coin][holder];
        if (s != 0 && p.acc != paid) _owed[coin][holder] += (s * (p.acc - paid)) / ACC;
        _paidAcc[coin][holder] = p.acc;
    }

    // ---------------------------------------------------------------------
    // Funding and release
    // ---------------------------------------------------------------------

    function fund(address coin, uint256 amount) external {
        if (msg.sender != address(bank)) revert NotBank();
        Pot storage p = _pots[coin];
        p.received += amount;
        emit Funded(coin, amount);
        _release(coin, p);
    }

    function observe(address coin, uint256 fdvUsd8) external {
        if (msg.sender != address(bank)) revert NotBank();
        Pot storage p = _pots[coin];
        if (fdvUsd8 > p.fdvHigh) p.fdvHigh = fdvUsd8;
        _release(coin, p);
    }

    /// @notice Release what the window or the FDV target allows. Anyone can call it.
    function poke(address coin) external {
        _release(coin, _pots[coin]);
    }

    /// @notice Share of the pot the FDV reached so far unlocks, in bps (10_000 on a time window).
    function unlockedBps(address coin) public view returns (uint256 bps) {
        Pot storage p = _pots[coin];
        if (p.mode == 0) return 10_000;
        for (uint256 i = 0; i < p.rungFdv.length; i++) {
            if (p.fdvHigh >= p.rungFdv[i]) bps += p.rungBps[i];
        }
    }

    function _release(address coin, Pot storage p) private {
        if (p.totalShares == 0) return;
        uint256 unlocked = (p.received * unlockedBps(coin)) / 10_000;
        if (unlocked <= p.released) return;
        if (p.mode == 0 && block.timestamp < uint256(p.lastRelease) + p.epoch) return;
        uint256 amount = unlocked - p.released;
        p.released = unlocked;
        p.lastRelease = uint40(block.timestamp);
        p.acc += (amount * ACC) / p.totalShares;
        emit Released(coin, amount);
    }

    // ---------------------------------------------------------------------
    // Payout
    // ---------------------------------------------------------------------

    function pendingRewards(address coin, address holder) public view returns (uint256) {
        Pot storage p = _pots[coin];
        return _owed[coin][holder] + (shares[coin][holder] * (p.acc - _paidAcc[coin][holder])) / ACC;
    }

    function claim(address coin) external nonReentrant returns (uint256) {
        return _pay(coin, msg.sender);
    }

    /// @notice Pay each listed holder their unclaimed share, straight to their wallet.
    function push(address coin, address[] calldata holders) external nonReentrant {
        for (uint256 i = 0; i < holders.length; i++) {
            _pay(coin, holders[i]);
        }
    }

    function _pay(address coin, address holder) private returns (uint256 amount) {
        Pot storage p = _pots[coin];
        _release(coin, p);
        _settle(coin, p, holder);
        amount = _owed[coin][holder];
        if (amount == 0) return 0;
        _owed[coin][holder] = 0;
        claimed[coin][holder] += amount;
        bank.pay(p.quote, holder, amount);
        emit Claimed(coin, holder, amount);
    }

    function potOf(address coin)
        external
        view
        returns (address quote, uint8 mode, uint32 epoch, uint256 received, uint256 released, uint256 totalShares, uint256 fdvHigh)
    {
        Pot storage p = _pots[coin];
        return (p.quote, p.mode, p.epoch, p.received, p.released, p.totalShares, p.fdvHigh);
    }
}
