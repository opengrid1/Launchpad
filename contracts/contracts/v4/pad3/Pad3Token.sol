// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPairConverter {
    /// @dev Convert `amount` of `pair` (pulled from the caller by allowance)
    ///      into native ETH along `route` and send it to `to`.
    function pairToEth(address pair, uint256 amount, address to, uint256 minOut, bytes calldata route) external returns (uint256 ethOut);
}

interface IFeeRecipientSource {
    function feeRecipient() external view returns (address);
}

interface IPairPriceSource {
    function weth() external view returns (address);
    /// @dev USD per whole pair token, 8 decimals.
    function pairUsdPrice(address pair) external view returns (uint256);
    /// @dev Rotation limits per swap and the smallest reward it sends (USD, 8 decimals).
    function payoutLimits() external view returns (uint16 visits, uint16 sends, uint64 minSendUsd8);
}

interface IWrappedEther {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

interface IPad3Hook {
    /// @dev Deliver fees the hook still holds for `token` as V4 claims.
    function flush(address token) external returns (uint256);
}

/// @title Pad3Token
/// @notice A coin of the modular launchpad. Fixed 1B supply, no owner, no
///         mint, no pause, metadata on-chain. Every swap in the coin's Uniswap
///         V4 pool pays a fee in the PAIR asset (ETH or a tokenized stock).
///         The pool hook works out who gets what (the 1% base fee between the
///         creator and the platform, the optional hook tax between the
///         modules the creator switched on), hands this contract the parts
///         owed to the creator, the holders and the platform, and calls
///         {accrue}, which books them on the spot (MasterChef accumulator).
///         No harvest step. The parts spent on buyback-and-burn and on
///         liquidity never arrive here: the hook spends them itself.
///
///         Creator vesting: with `vestSeconds` set at launch, what the creator
///         has earned unlocks in a straight line over that time from launch.
///
///         Holder rewards are sent to the holder's wallet without a claim:
///         whenever a holder's own balance moves (buy, sell, transfer) what
///         they have earned is paid in the same transaction, and every swap
///         also pays the next few holders in rotation. An ETH-paired coin
///         pays native ETH to plain wallets and wrapped ETH to contracts; a
///         stock-paired coin pays the stock. A payment
///         that cannot be made on the spot (the pool hook still holds the
///         fee, or the wallet cannot receive it) stays claimable, and the
///         claim functions remain for that.
///
///         Anti-snipe is the pool hook's decaying fee in the first seconds
///         after launch; the coin itself never refuses a transfer. No call it
///         makes while paying rewards can make a transfer or a swap fail.
contract Pad3Token is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 private constant ACC_PRECISION = 1e24;
    /// @dev Ceiling on the reward-per-share counter. Balances are below 2^90,
    ///      so balance x counter stays below 2^250 and no holder's books can
    ///      overflow, whatever amounts are ever reported to {accrue}. A share
    ///      that would take the counter past it goes to the creator or the
    ///      platform instead. Real fees stay many orders of magnitude below it.
    uint256 private constant ACC_CAP = 1 << 160;
    /// @dev Largest fee one {accrue} call takes: far above any real fee.
    uint256 private constant MAX_ACCRUE = 1 << 128;
    uint16 internal constant BPS = 10_000;

    /// @dev Rotation limits when the factory names none: 8 holders looked at
    ///      and 3 paid per swap, rewards sent from $0.10. A factory on a chain
    ///      with cheap gas sets them higher (see {autoVisits}).
    uint256 private constant DEFAULT_VISITS = 8;
    uint256 private constant DEFAULT_SENDS = 3;
    /// @dev Ceiling on what a factory may ask for, so one swap's work stays bounded.
    uint256 private constant MAX_VISITS = 200;
    /// @dev Gas a payout may give the pair asset's balanceOf, transfer or WETH
    ///      withdraw (a stock or cbBTC transfer uses about 45k). However the
    ///      pair token behaves, a payout cannot use up the gas of the transfer
    ///      or swap it rides on: it fails softly and the reward waits.
    uint256 private constant PAIR_CALL_GAS = 150_000;
    /// @dev A reward is sent once it is worth this much (USD, 8 decimals),
    ///      priced when the coin is launched, unless the factory names another.
    uint256 private constant DEFAULT_MIN_SEND_USD8 = 10_000_000; // $0.10
    /// @dev Marks a wallet whose payment failed: left out of the rotation
    ///      until it claims by hand.
    uint256 private constant ROTATION_OFF = type(uint256).max;

    // Every coin's settings live in storage, written once by the constructor
    // and never again: no coin has immutables, so every coin has the same
    // runtime bytecode and one published source covers them all.

    /// @notice Wallet credited as the coin's creator, fixed at launch.
    address public creator;
    /// @notice True when the creator earns from this coin's fees. False only
    ///         when the creator sent their whole share to the modules.
    bool public creatorEarns;
    /// @notice True when a share of the hook tax is paid to holders.
    bool public holdersEarn;
    /// @notice Creator vesting: seconds from launch over which the creator's
    ///         earnings unlock in a straight line. 0 = no vesting.
    uint32 public vestSeconds;
    /// @notice True when the pair is wrapped ETH: rewards go out as native ETH.
    bool public paysEth;
    /// @notice The coin's pair asset. Fees and rewards are paid in this.
    address public pairAsset;
    /// @notice Rotation limits per swap: holders looked at, and holders paid.
    ///         Set by the factory when the coin is launched.
    uint16 public autoVisits;
    uint16 public autoSends;
    /// @notice The V4 PoolManager: coins arriving from it are buys.
    address public poolManager;
    address private _factory;
    /// @notice Smallest reward the rotation sends, in the pair asset.
    uint128 public minAutoSend;
    /// @notice A wallet is in the rotation while it holds at least this much
    ///         (0.001% of supply), which bounds the list and keeps dust
    ///         wallets from slowing it down. Smaller holders are still paid
    ///         on their own moves and can claim.
    uint128 public minRotationBalance;
    /// @notice Pair asset spent on buybacks so far, and the coins burned with it.
    uint256 public totalBurnSpent;
    uint256 public totalBurned;
    /// @notice Pair asset added to the pool that way so far.
    uint256 public totalLpAdded;

    /// @notice The pool hook that skims fees; set once by the factory.
    address public hook;
    /// @notice The router that converts pair fees to ETH on request; set once.
    address public converter;

    uint256 private accRewardPerShare;
    /// @notice Holders' share of fees taken in `heldBlock`, handed out from the
    ///         next block on. It is shared by balances as they stand before
    ///         anything moves in that later block, so coins a trader holds only
    ///         for the length of its own transaction (taken out of the
    ///         PoolManager and put back) never earn any of it.
    uint256 public heldForHolders;
    uint64 public heldBlock;
    /// @dev Coins that arrived in a block earn nothing of the fees taken in that
    ///      block: a wallet's weight for block N is its balance at the end of N
    ///      less what it received in N (net of what it sent), the smaller of its
    ///      balances before and after N. `_freshSupply` is that inflow summed over
    ///      wallets for `_freshBlock`; `_releasedAcc[N]` is what releasing block N
    ///      added to accRewardPerShare, taken back from each wallet's new coins.
    struct Inflow { uint64 blk; int192 net; }
    mapping(address => Inflow) private _inflow;
    uint64 private _freshBlock;
    uint192 private _freshSupply;
    mapping(uint64 => uint256) private _releasedAcc;
    /// @notice Supply eligible for rewards (excludes pool/system holders).
    uint256 public eligibleSupply;
    mapping(address => uint256) private rewardDebt;
    /// @notice Settled-but-unclaimed holder rewards, in the pair asset.
    mapping(address => uint256) public claimable;
    /// @notice Addresses that do not earn rewards (pool, factory, hook...).
    mapping(address => bool) public excluded;

    /// @dev Wallets in the payment rotation, and each one's position + 1
    ///      (0: not listed, ROTATION_OFF: left out after a failed payment).
    address[] private _holders;
    mapping(address => uint256) private _holderSlot;
    uint256 private _cursor;

    /// @notice Lifetime pair-asset credited to holders / creator / platform.
    uint256 public totalHolderRewards;
    uint256 public totalCreatorFees;
    uint256 public totalPlatformFees;
    /// @notice Accrued and not yet claimed, in the pair asset.
    uint256 public creatorFees;
    uint256 public platformFees;

    // Anti-snipe launch protection.
    uint256 public launchBlock;
    uint256 public launchTime;

    string private _metadataURI;

    event FeesAccrued(uint256 holderAmount, uint256 creatorAmount, uint256 platformAmount);
    /// @notice The hook bought `coinsBurned` back from the pool with `pairSpent` of the fee and burned them.
    event BoughtBack(uint256 pairSpent, uint256 coinsBurned);
    /// @notice The hook added `pairAdded` of the fee to the pool as liquidity.
    event LiquidityDeepened(uint256 pairAdded);
    event RewardsClaimed(address indexed holder, uint256 amount, bool asEth);
    /// @notice A reward sent to a holder without a claim.
    event RewardsSent(address indexed holder, uint256 amount, bool asEth);
    event CreatorFeesClaimed(address indexed creator, uint256 amount, bool asEth);
    event PlatformFeesClaimed(address indexed recipient, uint256 amount);
    event ExcludedSet(address indexed account, bool excluded);
    event HookSet(address indexed hook, address indexed converter);

    error OnlyFactory();
    error OnlyHook();
    error BadAccrue();
    error OnlyCreator();
    error AlreadyInit();
    error NoConverter();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        uint256 supply_,
        address creator_,
        address factory_,
        address pairAsset_,
        address poolManager_,
        bool creatorEarns_,
        bool holdersEarn_,
        uint32 vestSeconds_
    ) ERC20(name_, symbol_) {
        creator = creator_;
        pairAsset = pairAsset_;
        poolManager = poolManager_;
        creatorEarns = creatorEarns_;
        holdersEarn = holdersEarn_;
        vestSeconds = vestSeconds_;
        _factory = factory_;
        _metadataURI = metadataURI_;

        excluded[address(0)] = true;
        excluded[address(this)] = true;
        excluded[factory_] = true;
        excluded[poolManager_] = true;

        bool eth;
        uint256 visits = DEFAULT_VISITS;
        uint256 sends = DEFAULT_SENDS;
        uint256 minUsd8 = DEFAULT_MIN_SEND_USD8;
        try IPairPriceSource(factory_).payoutLimits() returns (uint16 v, uint16 n, uint64 m) {
            if (v != 0 && n != 0) {
                visits = v > MAX_VISITS ? MAX_VISITS : v;
                sends = n > visits ? visits : n;
            }
            if (m != 0) minUsd8 = m;
        } catch {}
        // One whole pair token in raw units (WETH 18 decimals, cbBTC and stocks 8).
        uint256 unit = 1e18;
        (bool okDec, bytes memory dec) = pairAsset_.staticcall(abi.encodeWithSignature("decimals()"));
        if (okDec && dec.length >= 32) {
            uint256 d = abi.decode(dec, (uint256));
            if (d >= 6 && d <= 18) unit = 10 ** d;
        }
        uint256 minSend = unit / 10_000;
        try IPairPriceSource(factory_).weth() returns (address w) { eth = w == pairAsset_; } catch {}
        try IPairPriceSource(factory_).pairUsdPrice(pairAsset_) returns (uint256 usd8) {
            if (usd8 > 0) minSend = (minUsd8 * unit) / usd8;
        } catch {}
        // visits and sends are at most MAX_VISITS; the amounts are far below 2^128.
        autoVisits = uint16(visits);
        autoSends = uint16(sends);
        paysEth = eth;
        minAutoSend = minSend > type(uint128).max ? type(uint128).max : uint128(minSend);
        minRotationBalance = uint128(supply_ / 100_000);

        _mint(factory_, supply_);
    }

    /// @dev Native ETH arrives only from unwrapping the pair (wrapped ETH).
    receive() external payable {
        require(msg.sender == pairAsset);
    }

    /// @notice Wallets currently in the payment rotation.
    function holderCount() external view returns (uint256) {
        return _holders.length;
    }

    function metadataURI() external view returns (string memory) {
        return _metadataURI;
    }

    /// @notice Interface parity with the other launchpad coins: never owned.
    function owner() external pure returns (address) {
        return address(0);
    }

    /// @notice The asset rewards are paid in.
    function rewardToken() external view returns (address) {
        return pairAsset;
    }

    /// @notice One-time wiring by the factory in the launch transaction.
    function initHook(address hook_, address converter_, address[] calldata excludedAddrs) external {
        if (msg.sender != _factory) revert OnlyFactory();
        if (hook != address(0)) revert AlreadyInit();
        hook = hook_;
        converter = converter_;
        emit HookSet(hook_, converter_);
        _setExcluded(hook_, true);
        if (converter_ != address(0)) _setExcluded(converter_, true);
        for (uint256 i; i < excludedAddrs.length; ++i) _setExcluded(excludedAddrs[i], true);
        launchBlock = block.number;
        launchTime = block.timestamp;
    }

    // ------------------------------------------------------------------
    // Fee accrual (hook-driven, automatic)
    // ------------------------------------------------------------------

    /// @notice Called by the pool hook after a swap, which has already
    ///         divided the fee: `creatorFee`, `holderFee` and `platformFee`
    ///         are the parts it moved into this contract (or still holds for
    ///         it as a claim). `burnSpent` bought back and burned
    ///         `coinsBurned`, and `lpSpent` was added to the pool as
    ///         liquidity; those two never arrive here and are only recorded.
    function accrue(uint256 creatorFee, uint256 holderFee, uint256 platformFee, uint256 burnSpent, uint256 coinsBurned, uint256 lpSpent) external {
        if (msg.sender != hook) revert OnlyHook();
        // Amounts no real trade can produce are refused; that stops the swap
        // reporting them, never a transfer.
        if (creatorFee > MAX_ACCRUE || holderFee > MAX_ACCRUE || platformFee > MAX_ACCRUE || coinsBurned > MAX_ACCRUE) revert BadAccrue();
        _release();
        if (lpSpent != 0) {
            totalLpAdded += lpSpent;
            emit LiquidityDeepened(lpSpent);
        }
        if (burnSpent != 0 || coinsBurned != 0) {
            totalBurnSpent += burnSpent;
            totalBurned += coinsBurned;
            emit BoughtBack(burnSpent, coinsBurned);
        }
        if (creatorFee == 0 && holderFee == 0 && platformFee == 0) return;

        if (holderFee > 0) {
            if (eligibleSupply > 0) {
                heldForHolders += holderFee;
                heldBlock = uint64(block.number);
                totalHolderRewards += holderFee;
            } else {
                // Nobody holds yet: the share goes to the creator, or to the
                // platform on a coin whose creator earns nothing.
                if (creatorEarns) creatorFee += holderFee;
                else platformFee += holderFee;
                holderFee = 0;
            }
        }
        creatorFees += creatorFee;
        platformFees += platformFee;
        totalCreatorFees += creatorFee;
        totalPlatformFees += platformFee;
        emit FeesAccrued(holderFee, creatorFee, platformFee);
        // A coin that pays its holders nothing has nobody to send to.
        if (holdersEarn) _payRotation();
    }

    // ------------------------------------------------------------------
    // Views + claims
    // ------------------------------------------------------------------

    /// @notice Pending holder rewards for `holder`, in the pair asset.
    function pendingRewards(address holder) public view returns (uint256) {
        if (excluded[holder]) return claimable[holder];
        uint256 acc = accRewardPerShare;
        uint256 pendingAcc; // what releasing the held share would add, if it is due
        if (heldForHolders != 0 && block.number > heldBlock) {
            pendingAcc = _releaseAcc(heldForHolders);
            acc += pendingAcc;
        }
        uint256 accrued = (balanceOf(holder) * acc) / ACC_PRECISION;
        uint256 debt = rewardDebt[holder];
        Inflow memory f = _inflow[holder];
        if (f.blk != 0 && f.blk < block.number && f.net > 0) {
            uint256 d = (f.blk == heldBlock && heldForHolders != 0) ? pendingAcc : _releasedAcc[f.blk];
            debt += _cut(uint256(int256(f.net)), d);
        }
        return claimable[holder] + (accrued > debt ? accrued - debt : 0);
    }

    /// @notice Claim holder rewards in the pair asset.
    function claimRewards() external nonReentrant returns (uint256 amount) {
        return _claimTo(msg.sender, false, 0, "");
    }

    /// @notice Claim holder rewards as native ETH, swapped by the router along
    ///         `route` (empty when the pair is WETH).
    function claimRewardsAsEth(uint256 minEthOut, bytes calldata route) external nonReentrant returns (uint256 amount) {
        return _claimTo(msg.sender, true, minEthOut, route);
    }

    /// @notice Anyone may push a holder's rewards to them, in the pair asset.
    function claimFor(address holder) external nonReentrant returns (uint256 amount) {
        return _claimTo(holder, false, 0, "");
    }

    /// @notice What the creator can claim right now. Without vesting, all of
    ///         `creatorFees`. With vesting, the share of everything the creator
    ///         has ever earned that matches the time passed since launch, less
    ///         what was already claimed; all of it once the vesting time is over.
    function creatorClaimable() public view returns (uint256) {
        uint256 unclaimed = creatorFees;
        uint256 v = vestSeconds;
        if (v == 0) return unclaimed;
        uint256 elapsed = block.timestamp - launchTime;
        if (elapsed >= v) return unclaimed;
        uint256 earned = totalCreatorFees;
        uint256 unlocked = (earned * elapsed) / v;
        uint256 claimed = earned - unclaimed;
        return unlocked > claimed ? unlocked - claimed : 0;
    }

    /// @notice Creator-only: claim the unlocked creator fees, in the pair or as ETH.
    function claimCreatorFees(bool asEth, uint256 minEthOut, bytes calldata route) external nonReentrant returns (uint256 amount) {
        if (msg.sender != creator) revert OnlyCreator();
        amount = creatorClaimable();
        if (amount == 0) return 0;
        creatorFees -= amount;
        _payout(creator, amount, asEth, minEthOut, route);
        emit CreatorFeesClaimed(creator, amount, asEth);
    }

    /// @notice Push accrued platform fees to the factory's fee recipient. Anyone.
    function claimPlatformFees() external nonReentrant returns (uint256 amount) {
        address to = IFeeRecipientSource(_factory).feeRecipient();
        amount = platformFees;
        if (amount == 0) return 0;
        platformFees = 0;
        _ensure(amount);
        IERC20(pairAsset).safeTransfer(to, amount);
        emit PlatformFeesClaimed(to, amount);
    }

    /// @notice Burn coins held by the caller.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _claimTo(address holder, bool asEth, uint256 minEthOut, bytes memory route) private returns (uint256 amount) {
        _release();
        _settle(holder);
        amount = claimable[holder];
        if (amount == 0) return 0;
        claimable[holder] = 0;
        _payout(holder, amount, asEth, minEthOut, route);
        emit RewardsClaimed(holder, amount, asEth);
        // A claim by hand puts a wallet that had been left out back in the rotation.
        if (_holderSlot[holder] == ROTATION_OFF) _holderSlot[holder] = 0;
        _syncHolder(holder);
    }

    // ------------------------------------------------------------------
    // Automatic payment
    // ------------------------------------------------------------------

    /// @dev Pay the next holders in rotation what they have earned. Runs on
    ///      every swap, inside the pool hook's call, so it never reverts and
    ///      never asks the hook for fees it still holds: a holder who cannot
    ///      be paid right now is simply met again on a later swap.
    function _payRotation() private {
        uint256 len = _holders.length;
        if (len == 0) return;
        uint256 i = _cursor;
        uint256 visits = len < autoVisits ? len : autoVisits;
        uint256 maxSends = autoSends;
        uint256 sent;
        for (uint256 v; v < visits && sent < maxSends; ++v) {
            len = _holders.length;
            if (len == 0) break;
            if (i >= len) i = 0;
            address h = _holders[i];
            uint256 due = pendingRewards(h);
            if (due != 0 && (due >= minAutoSend || balanceOf(h) == 0) && _held() >= due) {
                _settle(h);
                if (_send(h, due)) ++sent;
                _syncHolder(h);
                // Dropped from the list: another wallet now sits at this position.
                if (_holderSlot[h] == 0 || _holderSlot[h] == ROTATION_OFF) continue;
            }
            ++i;
        }
        _cursor = i;
    }

    /// @dev Pay `account` on a move of its own balance. Small amounts wait
    ///      for the rotation unless the wallet has just emptied.
    function _payOnMove(address account) private {
        uint256 due = claimable[account];
        if (due != 0 && (due >= minAutoSend || balanceOf(account) == 0) && _held() >= due) {
            _send(account, due);
        }
        _syncHolder(account);
    }

    /// @dev Send `amount` of settled rewards to `to`. An ETH-paired coin pays
    ///      native ETH to a plain wallet and wrapped ETH to any account that
    ///      has code; a stock-paired coin pays the stock. Rewards go out
    ///      inside swaps, while the Uniswap V4 PoolManager is unlocked, so no
    ///      holder's code may run here: a contract handed ETH at that moment
    ///      could leave an unsettled balance in the PoolManager and make the
    ///      whole swap revert. An account without code runs nothing.
    ///      Never reverts; on failure the amount stays claimable and the
    ///      wallet leaves the rotation until it is paid or claims.
    /// @dev The pair asset held here; zero if it cannot be read, so a payout is skipped rather than failed.
    function _held() private view returns (uint256 amount) {
        (bool ok, bytes memory ret) = pairAsset.staticcall{gas: PAIR_CALL_GAS}(abi.encodeCall(IERC20.balanceOf, (address(this))));
        if (ok && ret.length >= 32) amount = abi.decode(ret, (uint256));
    }

    function _send(address to, uint256 amount) private returns (bool ok) {
        claimable[to] = 0;
        bool asEth;
        if (paysEth && to.code.length == 0) {
            // Every step is a call whose failure is handled here: nothing in a
            // payout can undo the transfer or the swap it rides on.
            (bool unwrapped,) = pairAsset.call{gas: PAIR_CALL_GAS}(abi.encodeCall(IWrappedEther.withdraw, (amount)));
            if (unwrapped) {
                (ok,) = to.call{value: amount, gas: 0}("");
                if (ok) {
                    asEth = true;
                } else {
                    (bool rewrapped,) = pairAsset.call{value: amount}(abi.encodeCall(IWrappedEther.deposit, ()));
                    rewrapped;
                }
            }
        }
        if (!ok) {
            bytes memory ret;
            (ok, ret) = pairAsset.call{gas: PAIR_CALL_GAS}(abi.encodeCall(IERC20.transfer, (to, amount)));
            ok = ok && (ret.length == 0 || (ret.length >= 32 && uint256(bytes32(ret)) == 1));
        }
        if (ok) {
            emit RewardsSent(to, amount, asEth);
            // A wallet that had been left out and can be paid again rejoins.
            if (_holderSlot[to] == ROTATION_OFF) _holderSlot[to] = 0;
        } else {
            claimable[to] = amount;
            _dropHolder(to);
            _holderSlot[to] = ROTATION_OFF;
        }
    }

    /// @dev Keep the rotation list in step with `account`.
    function _syncHolder(address account) private {
        uint256 slot = _holderSlot[account];
        if (slot == ROTATION_OFF) return;
        uint256 bal = balanceOf(account);
        // Listed while it holds enough, or has left while still owed a reward.
        bool wanted = account != address(0) && !excluded[account] && (bal >= minRotationBalance || (bal == 0 && claimable[account] != 0));
        if (wanted && slot == 0) {
            _holders.push(account);
            _holderSlot[account] = _holders.length;
        } else if (!wanted && slot != 0) {
            _dropHolder(account);
        }
    }

    function _dropHolder(address account) private {
        uint256 slot = _holderSlot[account];
        if (slot == 0 || slot == ROTATION_OFF) return;
        uint256 last = _holders.length;
        if (slot != last) {
            address moved = _holders[last - 1];
            _holders[slot - 1] = moved;
            _holderSlot[moved] = slot;
        }
        _holders.pop();
        _holderSlot[account] = 0;
    }

    /// @dev Fees are credited the moment a swap happens, but the hook may still
    ///      be holding the pair as a V4 claim (see Pad3Hook). Pull it in
    ///      before paying out.
    function _ensure(uint256 amount) private {
        if (IERC20(pairAsset).balanceOf(address(this)) < amount && hook != address(0)) IPad3Hook(hook).flush(address(this));
    }

    function _payout(address to, uint256 amount, bool asEth, uint256 minEthOut, bytes memory route) private {
        _ensure(amount);
        if (!asEth) {
            IERC20(pairAsset).safeTransfer(to, amount);
            return;
        }
        address c = converter;
        if (c == address(0)) revert NoConverter();
        IERC20(pairAsset).forceApprove(c, amount);
        IPairConverter(c).pairToEth(pairAsset, amount, to, minEthOut, route);
    }

    /// @dev Hand out the holders' share held from an earlier block, by the
    ///      balances of this moment. Runs before any balance changes in a
    ///      call, so it always sees balances from before this block's moves.
    function _release() private {
        uint256 amount = heldForHolders;
        if (amount == 0 || block.number <= heldBlock) return;
        heldForHolders = 0;
        uint256 d = _releaseAcc(amount);
        if (d == 0) {
            // Nobody held through that block (or the share could not be booked
            // safely): it goes where it goes when nobody holds at all, to the
            // creator, or to the platform on a coin whose creator earns nothing.
            totalHolderRewards -= amount;
            if (creatorEarns) {
                creatorFees += amount;
                totalCreatorFees += amount;
            } else {
                platformFees += amount;
                totalPlatformFees += amount;
            }
            return;
        }
        accRewardPerShare += d;
        _releasedAcc[heldBlock] = d;
    }

    /// @dev What releasing `amount` adds to the reward-per-share counter: 0 when
    ///      nobody held through the block, or when it would pass ACC_CAP.
    function _releaseAcc(uint256 amount) private view returns (uint256 d) {
        uint256 weight = eligibleSupply - (_freshBlock == heldBlock ? _freshSupply : 0);
        if (weight == 0) return 0;
        d = (amount * ACC_PRECISION) / weight;
        if (d > ACC_CAP - accRewardPerShare) return 0;
    }

    /// @dev What `amount` of new coins would have earned from `d`, rounded up.
    function _cut(uint256 amount, uint256 d) private pure returns (uint256) {
        return (amount * d + ACC_PRECISION - 1) / ACC_PRECISION;
    }

    /// @dev Record that `account` received (`delta` > 0) or sent coins in this block.
    function _flow(address account, int256 delta) private {
        uint64 b = uint64(block.number);
        Inflow memory f = _inflow[account];
        if (f.blk != b) {
            f.blk = b;
            f.net = 0;
        }
        int256 before = f.net;
        int256 next = before + delta;
        f.net = int192(next);
        _inflow[account] = f;
        uint256 fresh = _freshBlock == b ? _freshSupply : 0;
        fresh = fresh + (next > 0 ? uint256(next) : 0) - (before > 0 ? uint256(before) : 0);
        _freshBlock = b;
        _freshSupply = uint192(fresh);
    }

    function _settle(address account) private {
        if (account == address(0) || excluded[account]) return;
        uint256 accrued = (balanceOf(account) * accRewardPerShare) / ACC_PRECISION;
        uint256 debt = rewardDebt[account];
        Inflow memory f = _inflow[account];
        if (f.blk != 0 && f.blk < block.number) {
            // That block has been released by now: its new coins earned nothing of it.
            if (f.net > 0) debt += _cut(uint256(int256(f.net)), _releasedAcc[f.blk]);
            delete _inflow[account];
        }
        if (accrued > debt) claimable[account] += accrued - debt;
        rewardDebt[account] = accrued;
    }

    function _resetDebt(address account) private {
        rewardDebt[account] = (balanceOf(account) * accRewardPerShare) / ACC_PRECISION;
    }

    function _setExcluded(address account, bool value) private {
        if (excluded[account] == value) return;
        _release();
        uint256 bal = balanceOf(account);
        if (value) {
            _settle(account);
            if (bal != 0) eligibleSupply -= bal;
        } else {
            if (bal != 0) eligibleSupply += bal;
            _resetDebt(account);
        }
        excluded[account] = value;
        emit ExcludedSet(account, value);
        _syncHolder(account);
    }

    function _update(address from, address to, uint256 value) internal override {
        bool fromEligible = from != address(0) && !excluded[from];
        bool toEligible = to != address(0) && !excluded[to];

        _release();
        if (fromEligible) _settle(from);
        if (toEligible) _settle(to);

        super._update(from, to, value);

        if (fromEligible && !toEligible) eligibleSupply -= value;
        else if (!fromEligible && toEligible) eligibleSupply += value;
        if (fromEligible) _flow(from, -int256(value));
        if (toEligible) _flow(to, int256(value));

        if (fromEligible) _resetDebt(from);
        if (toEligible) _resetDebt(to);

        // Rewards go out with the holder's own move, once the books are settled.
        if (fromEligible) _payOnMove(from);
        if (toEligible && to != from) _payOnMove(to);
    }
}
