// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Fees are backed by V4 claims in the quote currency, never unswapped launch tokens.
contract PairFeeVault is IUnlockCallback, ReentrancyGuard {
    IPoolManager public immutable manager;
    address public immutable factory;
    address public immutable hook;
    address public immutable platformRecipient;
    mapping(bytes32 => bool) public registered;
    mapping(bytes32 => address) public quote;
    mapping(bytes32 => address) public creatorRecipient;
    mapping(bytes32 => address) public curve;
    mapping(bytes32 => mapping(address => uint256)) public claimable;
    mapping(address => uint256) public liabilities;
    bool private claiming;
    error Unauthorized();
    error Invalid();
    error UnsupportedTransfer();
    event FeesAccrued(
        bytes32 indexed poolId,
        address indexed quoteAsset,
        address indexed creator,
        uint256 platformAmount,
        uint256 creatorAmount,
        uint256 antiSnipeAmount
    );
    event Claimed(
        bytes32 indexed poolId, address indexed owner, address indexed recipient, address quoteAsset, uint256 amount
    );

    constructor(IPoolManager manager_, address factory_, address hook_, address platform_) {
        if (address(manager_) == address(0) || factory_ == address(0) || hook_ == address(0) || platform_ == address(0))
        {
            revert Invalid();
        }
        manager = manager_;
        factory = factory_;
        hook = hook_;
        platformRecipient = platform_;
    }

    function register(bytes32 id, address asset, address recipient) external {
        if (msg.sender != factory) revert Unauthorized();
        if (registered[id] || recipient == address(0)) revert Invalid();
        registered[id] = true;
        quote[id] = asset;
        creatorRecipient[id] = recipient;
    }

    function credit(bytes32 id, uint256 platform, uint256 creator, uint256 bonus) external {
        if (msg.sender != hook) revert Unauthorized();
        _credit(id, platform, creator, bonus);
    }

    function registerCurve(bytes32 id, address curve_) external {
        if (msg.sender != factory) revert Unauthorized();
        if (!registered[id] || curve[id] != address(0) || curve_ == address(0)) revert Invalid();
        curve[id] = curve_;
    }

    function depositCurveFees(bytes32 id, uint256 platform, uint256 creator, uint256 bonus)
        external
        payable
        nonReentrant
    {
        if (msg.sender != curve[id] || !registered[id]) revert Unauthorized();
        uint256 amount = platform + creator;
        address asset = quote[id];
        if (amount == 0 || msg.value != (asset == address(0) ? amount : 0)) revert Invalid();
        claiming = true;
        manager.unlock(abi.encode(uint8(1), asset, address(this), amount, msg.sender));
        claiming = false;
        _credit(id, platform, creator, bonus);
    }

    function _credit(bytes32 id, uint256 platform, uint256 creator, uint256 bonus) private {
        if (!registered[id]) revert Invalid();
        address asset = quote[id];
        uint256 total = platform + creator;
        uint256 next = liabilities[asset] + total;
        if (manager.balanceOf(address(this), uint256(uint160(asset))) < next) revert Invalid();
        liabilities[asset] = next;
        claimable[id][platformRecipient] += platform;
        claimable[id][creatorRecipient[id]] += creator;
        emit FeesAccrued(id, asset, creatorRecipient[id], platform, creator, bonus);
    }

    function claim(bytes32 id, address recipient) external nonReentrant returns (uint256 amount) {
        if (recipient == address(0) || !registered[id]) revert Invalid();
        amount = claimable[id][msg.sender];
        if (amount == 0) revert Invalid();
        claimable[id][msg.sender] = 0;
        liabilities[quote[id]] -= amount;
        claiming = true;
        manager.unlock(abi.encode(uint8(0), quote[id], recipient, amount, address(0)));
        claiming = false;
        emit Claimed(id, msg.sender, recipient, quote[id], amount);
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        if (msg.sender != address(manager) || !claiming) revert Unauthorized();
        (uint8 operation, address asset, address recipient, uint256 amount, address payer) =
            abi.decode(raw, (uint8, address, address, uint256, address));
        if (operation == 1) {
            if (asset == address(0)) {
                manager.sync(Currency.wrap(address(0)));
                manager.settle{value: amount}();
            } else {
                manager.sync(Currency.wrap(asset));
                (bool ok, bytes memory result) =
                    asset.call(abi.encodeCall(IERC20.transferFrom, (payer, address(manager), amount)));
                if (!ok || (result.length != 0 && !abi.decode(result, (bool)))) revert UnsupportedTransfer();
                if (manager.settle() != amount) revert UnsupportedTransfer();
            }
            manager.mint(address(this), uint256(uint160(asset)), amount);
            return "";
        }
        if (operation != 0) revert Invalid();
        uint256 beforeBalance = asset == address(0) ? 0 : IERC20(asset).balanceOf(recipient);
        manager.burn(address(this), uint256(uint160(asset)), amount);
        manager.take(Currency.wrap(asset), recipient, amount);
        if (asset != address(0) && IERC20(asset).balanceOf(recipient) != beforeBalance + amount) {
            revert UnsupportedTransfer();
        }
        return "";
    }
}
