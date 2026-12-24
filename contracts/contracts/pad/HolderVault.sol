// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IHolderTracker} from "./PadTypes.sol";

interface IBankPay {
    function pay(address asset, address to, uint256 amount) external;
}

/// @title HolderVault
/// @notice Holder Airdrop: a share of a coin's hook pot is paid to that coin's
///         holders, in the pair asset, pro-rata to what they hold. A coin
///         launched on several pairs pays in each of them.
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

    struct Coin {
        bool active;
        uint8 mode; // 0 time window, 1 until FDV
        uint32 epoch;
        uint256 totalShares;
        uint256 fdvHigh;
        address[] quotes;
        uint256[] rungFdv;
        uint16[] rungBps;
    }

    struct Pot {
        uint40 lastRelease;
        uint256 received;
        uint256 released;
        uint256 acc;
    }

    mapping(address coin => Coin) internal _coins;
    mapping(address coin => mapping(address quote => Pot)) internal _pots;
    mapping(address coin => mapping(address => bool)) public excluded;
    mapping(address coin => mapping(address => uint256)) public shares;
    mapping(address coin => mapping(address quote => mapping(address => uint256))) internal _paidAcc;
    mapping(address coin => mapping(address quote => mapping(address => uint256))) internal _owed;
    mapping(address coin => mapping(address quote => mapping(address => uint256))) public claimedIn;

    error NotBank();
    error NotFactory();
    error BadConfig();

    event Registered(address indexed coin, uint8 mode, uint32 epoch, uint256 quotes);
    event Funded(address indexed coin, address indexed quote, uint256 amount);
    event Released(address indexed coin, address indexed quote, uint256 amount);
    event Claimed(address indexed coin, address indexed quote, address indexed holder, uint256 amount);

    constructor(IBankPay bank_) {
        bank = bank_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @param quotes the coin's pair assets (one per market)
    /// @param config empty for the defaults (5 minute window), or
    ///        abi.encode(uint8 mode, uint32 epoch, uint256[] rungFdvUsd8, uint16[] rungBps)
    function register(address coin, address[] calldata quotes, address[] calldata noShare, bytes calldata config) external {
        if (msg.sender != factory) revert NotFactory();
        Coin storage c = _coins[coin];
        c.active = true;
        c.epoch = 300;
        c.quotes = quotes;
        for (uint256 i = 0; i < quotes.length; i++) {
            _pots[coin][quotes[i]].lastRelease = uint40(block.timestamp);
        }
        if (config.length != 0) {
            (uint8 mode, uint32 epoch, uint256[] memory fdv, uint16[] memory bps) =
                abi.decode(config, (uint8, uint32, uint256[], uint16[]));
            if (mode == 0) {
                if (epoch < MIN_EPOCH || epoch > MAX_EPOCH || fdv.length != 0) revert BadConfig();
                c.epoch = epoch;
            } else if (mode == 1) {
                if (fdv.length == 0 || fdv.length > 6 || fdv.length != bps.length) revert BadConfig();
                uint256 sum;
                for (uint256 i = 0; i < fdv.length; i++) {
                    if (fdv[i] < MIN_FDV_USD8 || (i > 0 && fdv[i] <= fdv[i - 1]) || bps[i] == 0) revert BadConfig();
                    sum += bps[i];
                }
                if (sum != 10_000) revert BadConfig();
                c.mode = 1;
                c.rungFdv = fdv;
                c.rungBps = bps;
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
        emit Registered(coin, c.mode, c.epoch, quotes.length);
    }

    // ---------------------------------------------------------------------
    // Balances (reported by the coin on every transfer)
    // ---------------------------------------------------------------------

    function sync(address from, address to, uint256 amount) external override {
        address coin = msg.sender;
        Coin storage c = _coins[coin];
        if (!c.active || amount == 0) return;
        if (!excluded[coin][from]) {
            _settle(coin, c, from);
            shares[coin][from] -= amount;
            c.totalShares -= amount;
        }
        if (!excluded[coin][to]) {
            _settle(coin, c, to);
            shares[coin][to] += amount;
            c.totalShares += amount;
        }
    }

    /// @dev Books what a holder earned so far, in every pair asset, before its share changes.
    function _settle(address coin, Coin storage c, address holder) private {
        uint256 s = shares[coin][holder];
        for (uint256 i = 0; i < c.quotes.length; i++) {
            address q = c.quotes[i];
            uint256 acc = _pots[coin][q].acc;
            uint256 paid = _paidAcc[coin][q][holder];
            if (acc == paid) continue;
            if (s != 0) _owed[coin][q][holder] += (s * (acc - paid)) / ACC;
            _paidAcc[coin][q][holder] = acc;
        }
    }

    // ---------------------------------------------------------------------
    // Funding and release
    // ---------------------------------------------------------------------

    function fund(address coin, address quote, uint256 amount) external {
        if (msg.sender != address(bank)) revert NotBank();
        _pots[coin][quote].received += amount;
        emit Funded(coin, quote, amount);
        _release(coin, _coins[coin], quote);
    }

    function observe(address coin, uint256 fdvUsd8) external {
        if (msg.sender != address(bank)) revert NotBank();
        Coin storage c = _coins[coin];
        if (fdvUsd8 > c.fdvHigh) c.fdvHigh = fdvUsd8;
        _releaseAll(coin, c);
    }

    /// @notice Release what the window or the FDV target allows. Anyone can call it.
    function poke(address coin) external {
        _releaseAll(coin, _coins[coin]);
    }

    /// @notice Share of the pot the FDV reached so far unlocks, in bps (10_000 on a time window).
    function unlockedBps(address coin) public view returns (uint256 bps) {
        Coin storage c = _coins[coin];
        if (c.mode == 0) return 10_000;
        for (uint256 i = 0; i < c.rungFdv.length; i++) {
            if (c.fdvHigh >= c.rungFdv[i]) bps += c.rungBps[i];
        }
    }

    function _releaseAll(address coin, Coin storage c) private {
        for (uint256 i = 0; i < c.quotes.length; i++) {
            _release(coin, c, c.quotes[i]);
        }
    }

    function _release(address coin, Coin storage c, address quote) private {
        if (c.totalShares == 0) return;
        Pot storage p = _pots[coin][quote];
        uint256 unlocked = (p.received * unlockedBps(coin)) / 10_000;
        if (unlocked <= p.released) return;
        if (c.mode == 0 && block.timestamp < uint256(p.lastRelease) + c.epoch) return;
        uint256 amount = unlocked - p.released;
        p.released = unlocked;
        p.lastRelease = uint40(block.timestamp);
        p.acc += (amount * ACC) / c.totalShares;
        emit Released(coin, quote, amount);
    }

    // ---------------------------------------------------------------------
    // Payout
    // ---------------------------------------------------------------------

    /// @notice A holder's unclaimed share in one pair asset.
    function pendingRewardsIn(address coin, address quote, address holder) public view returns (uint256) {
        return _owed[coin][quote][holder]
            + (shares[coin][holder] * (_pots[coin][quote].acc - _paidAcc[coin][quote][holder])) / ACC;
    }

    /// @notice A holder's unclaimed share in the coin's first pair asset.
    function pendingRewards(address coin, address holder) external view returns (uint256) {
        address[] storage q = _coins[coin].quotes;
        return q.length == 0 ? 0 : pendingRewardsIn(coin, q[0], holder);
    }

    /// @notice Claim in every pair asset the coin pays in.
    function claim(address coin) external nonReentrant {
        _pay(coin, msg.sender);
    }

    /// @notice Pay each listed holder their unclaimed share, straight to their wallet.
    function push(address coin, address[] calldata holders) external nonReentrant {
        for (uint256 i = 0; i < holders.length; i++) {
            _pay(coin, holders[i]);
        }
    }

    function _pay(address coin, address holder) private {
        Coin storage c = _coins[coin];
        _releaseAll(coin, c);
        _settle(coin, c, holder);
        for (uint256 i = 0; i < c.quotes.length; i++) {
            address q = c.quotes[i];
            uint256 amount = _owed[coin][q][holder];
            if (amount == 0) continue;
            _owed[coin][q][holder] = 0;
            claimedIn[coin][q][holder] += amount;
            bank.pay(q, holder, amount);
            emit Claimed(coin, q, holder, amount);
        }
    }

    function quotesOf(address coin) external view returns (address[] memory) {
        return _coins[coin].quotes;
    }

    function coinOf(address coin) external view returns (uint8 mode, uint32 epoch, uint256 totalShares, uint256 fdvHigh) {
        Coin storage c = _coins[coin];
        return (c.mode, c.epoch, c.totalShares, c.fdvHigh);
    }

    function potOf(address coin, address quote) external view returns (uint256 received, uint256 released, uint40 lastRelease) {
        Pot storage p = _pots[coin][quote];
        return (p.received, p.released, p.lastRelease);
    }
}
