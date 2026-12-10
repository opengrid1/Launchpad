// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";

interface IRewardsFeeVault {
    function claimable(bytes32 poolId, address owner) external view returns (uint256);
    function claim(bytes32 poolId, address recipient) external returns (uint256);
}

/// @title Hold-to-earn rewards, built into every Cloverpad coin.
/// @notice Three quarters of every trading fee of the coin are credited to the coin's own contract in the fee vault,
/// in the coin's pair asset (ETH, or the token it is paired with). `pull` brings them in and pays them out to the
/// coin's holders as a stream over 24 hours, pro rata to wallet balance second by second: nothing to stake, and a
/// holder earns for exactly the time they hold.
///
/// This is part of the coin itself, not a separate contract: a transfer settles the two wallets' rewards with a few
/// storage writes and calls no other contract, so nothing outside the coin can stop or tax a transfer. Only `pull`
/// and the claim functions talk to the fee vault and send payments.
///
/// Balances that are not holders earn nothing and are left out of the supply the stream is divided by: the pool
/// manager (the coin's own pool), the launchpad's contracts, the burn addresses and the coin's own contract. That
/// list is fixed in the coin's code at deployment. No owner and no switches.
abstract contract PairHolderRewards {
    /// @notice The addresses shared by every coin of one launchpad deployment.
    struct Shared {
        address factory;
        address manager;
        address hook;
        address router;
        address vault;
        address locker;
        address positions;
    }

    /// @notice The length of a stream.
    uint256 public constant DURATION = 1 days;
    /// @notice A running stream is restarted for new fees only once they are worth this share of what it still has
    /// to pay (in basis points), so calling `pull` over and over cannot stretch a stream out for ever.
    uint256 public constant RESTART_BPS = 1000;
    uint256 internal constant PRECISION = 1e36;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address public immutable factory;
    address public immutable manager;
    address public immutable hook;
    address public immutable router;
    address public immutable vault;
    address public immutable locker;
    address public immutable positions;
    /// @notice The coin's Uniswap v4 pool, which its fees are credited under in the vault.
    bytes32 public immutable poolId;
    /// @notice The asset rewards are paid in: the coin's pair. Zero is the chain's native coin.
    address public immutable quote;

    /// @notice The supply held by holders: the whole supply less the balances that earn nothing.
    uint256 public eligibleSupply;
    uint256 public rewardRate;
    uint64 public periodFinish;
    uint64 public lastUpdate;
    uint256 public rewardPerTokenStored;
    /// @notice Received and not streaming yet: under one unit a second, under the restart share, or streamed while
    /// nobody held the coin.
    uint256 public queued;
    /// @notice Every unit of the pair asset counted in and not yet paid out.
    uint256 public tracked;
    uint256 public totalReceived;
    uint256 public totalClaimed;
    mapping(address => uint256) public paidPerToken;
    mapping(address => uint256) public settled;
    uint256 private entered;

    error InvalidRewardsSetup();
    error Reentrant();
    error NotAHolder();
    error NothingToClaim();
    error PayoutFailed();
    event Received(uint256 amount);
    event StreamStarted(uint256 amount, uint256 rewardRate, uint256 periodFinish);
    event Claimed(address indexed account, address indexed caller, uint256 amount);

    /// @param spacing the tick spacing of the launchpad's pools: with the hook and the pair it gives the pool's id
    constructor(Shared memory s, address quote_, int24 spacing) {
        if (
            s.factory == address(0) || s.manager == address(0) || s.hook == address(0) || s.router == address(0)
                || s.vault == address(0) || s.locker == address(0) || s.positions == address(0) || quote_ == address(this)
        ) revert InvalidRewardsSetup();
        factory = s.factory;
        manager = s.manager;
        hook = s.hook;
        router = s.router;
        vault = s.vault;
        locker = s.locker;
        positions = s.positions;
        quote = quote_;
        // The id of the pool (coin, pair, no static fee, the launchpad's tick spacing, the launch hook): the hash of
        // its key, as the pool manager computes it.
        (address c0, address c1) = address(this) < quote_ ? (address(this), quote_) : (quote_, address(this));
        poolId = keccak256(abi.encode(c0, c1, uint24(0), spacing, s.hook));
    }

    modifier lock() {
        if (entered == 1) revert Reentrant();
        entered = 1;
        _;
        entered = 0;
    }

    /// @dev The coin's balance of an account.
    function _holderBalance(address account) internal view virtual returns (uint256);

    receive() external payable {}

    /// @notice Whether a balance at `account` earns rewards. Everything does except the addresses that are not
    /// holders: the zero and burn addresses, the coin's own contract, the pool manager and the launchpad's contracts.
    function earnsRewards(address account) public view returns (bool) {
        return !(
            account == address(0) || account == DEAD || account == address(this) || account == manager
                || account == locker || account == positions || account == router || account == factory
                || account == vault || account == hook
        );
    }

    /// @notice Brings the fees waiting in the vault here and starts or restarts the stream when there is enough.
    /// Anyone may call it; claims call it first.
    function pull() external lock {
        _accrue();
        _pull();
    }

    /// @notice Pays the caller what the coin has earned them.
    function claim() external lock returns (uint256 amount) {
        _accrue();
        _pull();
        amount = _claim(msg.sender, true);
    }

    /// @notice Pays `account` what the coin has earned it. Anyone may call it; the payment goes to the account.
    function claimFor(address account) external lock returns (uint256 amount) {
        _accrue();
        _pull();
        amount = _claim(account, true);
    }

    /// @notice claimFor for each account, skipping any with nothing to claim or that refuses its payment.
    function claimForMany(address[] calldata accounts) external lock returns (uint256 paid) {
        _accrue();
        _pull();
        for (uint256 i; i < accounts.length; i++) {
            paid += _claim(accounts[i], false);
        }
    }

    /// @notice What `account` could claim now.
    function earned(address account) external view returns (uint256) {
        if (!earnsRewards(account)) return 0;
        return settled[account]
            + FullMath.mulDiv(_holderBalance(account), _rewardPerToken() - paidPerToken[account], PRECISION);
    }

    /// @notice What the running stream still has to pay.
    function remainingStream() public view returns (uint256) {
        return block.timestamp < periodFinish ? (uint256(periodFinish) - block.timestamp) * rewardRate : 0;
    }

    /// @notice The fees waiting in the vault for this coin's holders, not pulled yet.
    function pendingInVault() external view returns (uint256) {
        return IRewardsFeeVault(vault).claimable(poolId, address(this));
    }

    /// @dev Before a balance change: the stream is moved forward and both wallets are settled at the balances they
    /// still have. Storage only; it calls no other contract.
    function _settleTransfer(address from, address to) internal returns (bool fromEarns, bool toEarns) {
        _accrue();
        fromEarns = earnsRewards(from);
        toEarns = earnsRewards(to);
        if (fromEarns) _settle(from, _holderBalance(from));
        if (toEarns && to != from) _settle(to, _holderBalance(to));
    }

    /// @dev After a balance change: the supply held by holders follows coins that moved between a holder and an
    /// address that is not one.
    function _moveEligible(bool fromEarns, bool toEarns, uint256 value) internal {
        if (fromEarns == toEarns) return;
        if (toEarns) eligibleSupply += value;
        else eligibleSupply -= value;
    }

    function _rewardPerToken() private view returns (uint256 perToken) {
        perToken = rewardPerTokenStored;
        uint256 until = block.timestamp < periodFinish ? block.timestamp : periodFinish;
        if (until > lastUpdate && eligibleSupply != 0) {
            perToken += FullMath.mulDiv((until - lastUpdate) * rewardRate, PRECISION, eligibleSupply);
        }
    }

    /// @dev Moves the stream forward to now. Time that passed with no holder goes back to the queue.
    function _accrue() private {
        uint256 until = block.timestamp < periodFinish ? block.timestamp : periodFinish;
        if (until <= lastUpdate) return;
        uint256 amount = (until - lastUpdate) * rewardRate;
        if (eligibleSupply == 0) queued += amount;
        else rewardPerTokenStored += FullMath.mulDiv(amount, PRECISION, eligibleSupply);
        lastUpdate = uint64(until);
    }

    function _settle(address account, uint256 balance) private {
        uint256 perToken = rewardPerTokenStored;
        uint256 since = paidPerToken[account];
        if (perToken == since) return;
        if (balance != 0) settled[account] += FullMath.mulDiv(balance, perToken - since, PRECISION);
        paidPerToken[account] = perToken;
    }

    function _balance() private view returns (uint256) {
        return quote == address(0) ? address(this).balance : IERC20(quote).balanceOf(address(this));
    }

    /// @dev The vault's part is wrapped so that a vault that cannot pay never blocks a claim. Whatever arrived, from
    /// the vault or sent here directly, joins the queue; the queue joins the stream when it is large enough.
    function _pull() private {
        if (IRewardsFeeVault(vault).claimable(poolId, address(this)) != 0) {
            try IRewardsFeeVault(vault).claim(poolId, address(this)) {} catch {}
        }
        uint256 balance = _balance();
        if (balance > tracked) {
            uint256 fresh = balance - tracked;
            tracked = balance;
            queued += fresh;
            totalReceived += fresh;
            emit Received(fresh);
        }
        uint256 waiting = queued;
        if (waiting == 0) return;
        uint256 left = remainingStream();
        if (left != 0 && waiting * 10_000 < left * RESTART_BPS) return;
        uint256 total = waiting + left;
        uint256 rate = total / DURATION;
        if (rate == 0) return;
        queued = total - rate * DURATION;
        rewardRate = rate;
        lastUpdate = uint64(block.timestamp);
        periodFinish = uint64(block.timestamp + DURATION);
        emit StreamStarted(waiting, rate, periodFinish);
    }

    function _claim(address account, bool strict) private returns (uint256 amount) {
        if (!earnsRewards(account)) {
            if (strict) revert NotAHolder();
            return 0;
        }
        _settle(account, _holderBalance(account));
        amount = settled[account];
        if (amount == 0) {
            if (strict) revert NothingToClaim();
            return 0;
        }
        settled[account] = 0;
        tracked -= amount;
        totalClaimed += amount;
        if (!_pay(account, amount)) {
            if (strict) revert PayoutFailed();
            settled[account] = amount;
            tracked += amount;
            totalClaimed -= amount;
            return 0;
        }
        emit Claimed(account, msg.sender, amount);
    }

    function _pay(address to, uint256 amount) private returns (bool) {
        if (quote == address(0)) {
            (bool sent,) = to.call{value: amount}("");
            return sent;
        }
        (bool ok, bytes memory result) = quote.call(abi.encodeCall(IERC20.transfer, (to, amount)));
        return ok && (result.length == 0 || abi.decode(result, (bool)));
    }
}
