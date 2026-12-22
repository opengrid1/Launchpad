// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPairConverter {
    /// @dev Convert `amount` of `pair` (pulled from the caller by allowance) into native ETH along `route` and send it to `to`.
    function pairToEth(address pair, uint256 amount, address to, uint256 minOut, bytes calldata route) external returns (uint256 ethOut);
}

interface IFeeRecipientSource {
    function feeRecipient() external view returns (address);
}

interface IInkbeatHookFlush {
    /// @dev Deliver fees the hook still holds for `token` as V4 claims.
    function flush(address token) external returns (uint256);
}

/// @title InkbeatToken
/// @notice An Inkbeat coin. Fixed 1B supply, no owner, no mint, no pause, metadata on-chain, and nothing
///         that refuses a transfer.
///
///         Every swap in the coin's Uniswap V4 pool pays a fee in the PAIR asset: native ETH (`pairAsset` is
///         the zero address) or a tokenized stock.
///         The pool hook keeps most of it as the coin's reserve, which trades the coin by fixed rules (see
///         InkbeatHook), and hands the rest to this contract with {accrue}: CREATOR_BPS of the fee is the
///         creator's and what is left is the platform's. Both are claimed, in the pair or as ETH.
///
///         Anti-snipe is the pool hook's decaying fee in the first seconds after launch.
contract InkbeatToken is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint16 internal constant BPS = 10_000;
    /// @notice The creator's share of every trade fee.
    uint16 public constant CREATOR_BPS = 500;
    /// @dev Largest fee one {accrue} call takes: far above any real fee.
    uint256 private constant MAX_ACCRUE = 1 << 128;

    // Every coin's settings live in storage, written once and never again: no coin has immutables, so
    // every coin has the same runtime bytecode and one published source covers them all.

    /// @notice Wallet credited as the coin's creator, fixed at launch.
    address public creator;
    /// @notice The coin's pair asset, zero for native ETH. Fees are paid in this.
    address public pairAsset;
    /// @notice The pool hook: the only caller of {accrue}.
    address public hook;
    /// @notice The launchpad router, for claims as ETH.
    address public converter;
    address private _factory;
    string private _metadataURI;

    /// @notice Fees waiting to be claimed.
    uint256 public creatorFees;
    uint256 public platformFees;
    /// @notice Everything ever credited to the creator, to the platform, and kept by the hook for the reserve.
    uint256 public totalCreatorFees;
    uint256 public totalPlatformFees;
    uint256 public totalReserveFees;

    event FeesAccrued(uint256 reserveAmount, uint256 creatorAmount, uint256 platformAmount);
    event CreatorFeesClaimed(address indexed creator, uint256 amount, bool asEth);
    event PlatformFeesClaimed(address indexed recipient, uint256 amount);
    event HookSet(address indexed hook, address indexed converter);

    error OnlyFactory();
    error OnlyHook();
    error BadAccrue();
    error OnlyCreator();
    error AlreadyInit();
    error NoConverter();
    error EthNotSent();

    constructor(string memory name_, string memory symbol_, string memory metadataURI_, uint256 supply_, address creator_, address factory_, address pairAsset_)
        ERC20(name_, symbol_)
    {
        creator = creator_;
        pairAsset = pairAsset_;
        _factory = factory_;
        _metadataURI = metadataURI_;
        _mint(factory_, supply_);
    }

    /// @dev The fees of a coin paired with ETH arrive here as ETH, from the PoolManager.
    receive() external payable {}

    function metadataURI() external view returns (string memory) {
        return _metadataURI;
    }

    /// @notice Interface parity with the other launchpad coins: never owned.
    function owner() external pure returns (address) {
        return address(0);
    }

    /// @notice One-time wiring by the factory in the launch transaction.
    function initHook(address hook_, address converter_) external {
        if (msg.sender != _factory) revert OnlyFactory();
        if (hook != address(0)) revert AlreadyInit();
        hook = hook_;
        converter = converter_;
        emit HookSet(hook_, converter_);
    }

    /// @notice Called by the pool hook after a swap. `fee` is the trade fee and `extra` the anti-snipe surcharge,
    ///         which is the platform's. The hook kept `kept` of the fee for the coin's reserve and moved the
    ///         rest, `fee + extra - kept`, into this contract.
    function accrue(uint256 fee, uint256 extra, uint256 kept) external {
        if (msg.sender != hook) revert OnlyHook();
        // Amounts no real trade can produce are refused; that stops the swap reporting them, never a transfer.
        if (fee > MAX_ACCRUE || extra > MAX_ACCRUE || kept > fee) revert BadAccrue();
        uint256 creatorFee = (fee * CREATOR_BPS) / BPS;
        if (creatorFee > fee - kept) creatorFee = fee - kept;
        uint256 platformFee = fee - kept - creatorFee + extra;
        creatorFees += creatorFee;
        platformFees += platformFee;
        totalCreatorFees += creatorFee;
        totalPlatformFees += platformFee;
        totalReserveFees += kept;
        emit FeesAccrued(kept, creatorFee, platformFee);
    }

    /// @notice Creator-only: claim accrued creator fees, in the pair or as ETH.
    function claimCreatorFees(bool asEth, uint256 minEthOut, bytes calldata route) external nonReentrant returns (uint256 amount) {
        if (msg.sender != creator) revert OnlyCreator();
        amount = creatorFees;
        if (amount == 0) return 0;
        creatorFees = 0;
        _ensure(amount);
        if (pairAsset == address(0)) {
            asEth = true;
            _sendEth(creator, amount);
        } else if (asEth) {
            address c = converter;
            if (c == address(0)) revert NoConverter();
            IERC20(pairAsset).forceApprove(c, amount);
            IPairConverter(c).pairToEth(pairAsset, amount, creator, minEthOut, route);
        } else {
            IERC20(pairAsset).safeTransfer(creator, amount);
        }
        emit CreatorFeesClaimed(creator, amount, asEth);
    }

    /// @notice Push accrued platform fees to the factory's fee recipient. Anyone.
    function claimPlatformFees() external nonReentrant returns (uint256 amount) {
        address to = IFeeRecipientSource(_factory).feeRecipient();
        amount = platformFees;
        if (amount == 0) return 0;
        platformFees = 0;
        _ensure(amount);
        if (pairAsset == address(0)) _sendEth(to, amount);
        else IERC20(pairAsset).safeTransfer(to, amount);
        emit PlatformFeesClaimed(to, amount);
    }

    /// @notice Burn coins held by the caller.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @dev Fees are credited the moment a swap happens, but the hook may still be holding the pair as a V4 claim
    ///      (see InkbeatHook). Pull it in before paying out.
    function _ensure(uint256 amount) private {
        uint256 held = pairAsset == address(0) ? address(this).balance : IERC20(pairAsset).balanceOf(address(this));
        if (held < amount && hook != address(0)) IInkbeatHookFlush(hook).flush(address(this));
    }

    function _sendEth(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthNotSent();
    }
}
