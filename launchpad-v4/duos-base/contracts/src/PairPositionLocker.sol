// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

/// @notice Uniswap v4 position manager: the actions the locker uses to mint a position NFT.
interface IPositionMinter {
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
}

/// @notice Owner of every launch's V4 position. Only the factory can migrate principal into another locked range.
/// @dev Base fork: the Elysium original minted each launch position to 0x…dEaD, so nobody could ever withdraw it. Here
/// the locker holds the position NFT itself, and its owner keeps `collect`, as on Kinex: it takes a share (up to all)
/// of a launch's liquidity out of the pool and sends both sides to a recipient. Every call emits `Collected`. Nobody
/// else can act on a position this contract owns. The site says so on every coin page.
contract PairPositionLocker is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    // Uniswap v4 position manager actions: MINT_POSITION, SETTLE, SWEEP
    bytes private constant MINT_ACTIONS = hex"020b14";
    // and DECREASE_LIQUIDITY, TAKE_PAIR, for `collect`
    bytes private constant COLLECT_ACTIONS = hex"0111";
    IPoolManager public immutable manager;
    address public immutable factory;
    IPositionMinter public immutable positions;
    mapping(bytes32 => uint128) public lockedLiquidity;
    struct Range { int24 lower; int24 upper; bool migrated; }
    mapping(bytes32 => Range) public ranges;
    /// @notice The launch position's NFT id in the position manager, owned by this locker.
    mapping(bytes32 => uint256) public positionId;
    /// @notice The pool key of each launch position, for `collect`.
    mapping(bytes32 => PoolKey) public keys;
    bool public seeding;
    address public owner;
    address public pendingOwner;
    error Unauthorized();
    error Invalid();
    event PositionLocked(bytes32 indexed poolId, int24 lower, int24 upper, uint128 liquidity, uint256 tokensDeposited);
    event PositionHeld(bytes32 indexed poolId, uint256 indexed tokenId);
    event Collected(bytes32 indexed poolId, uint16 bps, uint128 liquidity, address indexed recipient);
    event OwnershipOffered(address indexed to);
    event OwnershipAccepted(address indexed owner);

    constructor(IPoolManager manager_, address factory_, IPositionMinter positions_, address owner_) {
        if (owner_ == address(0)) revert Invalid();
        manager = manager_;
        factory = factory_;
        positions = positions_;
        owner = owner_;
    }

    function transferOwnership(address to) external {
        if (msg.sender != owner) revert Unauthorized();
        pendingOwner = to;
        emit OwnershipOffered(to);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner || msg.sender == address(0)) revert Unauthorized();
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipAccepted(msg.sender);
    }

    /// @notice Owner only. Removes `bps` (1 to 10,000; 10,000 is all of it) of a launch position's liquidity and sends
    /// what comes out, the coin and its pair, to `recipient`. 10,000 empties the pool; less leaves it thinner.
    function collect(bytes32 id, uint16 bps, address recipient) external returns (uint128 removed) {
        if (msg.sender != owner) revert Unauthorized();
        uint256 tokenId = positionId[id];
        PoolKey memory key = keys[id];
        if (bps == 0 || bps > 10_000 || recipient == address(0) || address(key.hooks) == address(0)) revert Invalid();
        Range memory r = ranges[id];
        bytes32 position = keccak256(abi.encodePacked(address(positions), r.lower, r.upper, bytes32(tokenId)));
        uint128 liquidity = manager.getPositionLiquidity(PoolId.wrap(id), position);
        removed = uint128((uint256(liquidity) * bps) / 10_000);
        if (removed == 0) revert Invalid();
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, uint256(removed), uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1, recipient);
        positions.modifyLiquidities(abi.encode(COLLECT_ACTIONS, params), block.timestamp);
        lockedLiquidity[id] = liquidity - removed;
        emit Collected(id, bps, removed, recipient);
    }
    receive() external payable {}

    /// @notice Adds a launch's one-sided token position through the position manager. The position NFT is minted to
    /// this locker, and tokens the mint did not need stay in this contract for good.
    function seed(PoolKey calldata key, address token, int24 lower, int24 upper, uint128 liquidity, uint256 supply)
        external
        returns (uint256 used)
    {
        if (msg.sender != factory || seeding) revert Unauthorized();
        bytes32 id = PoolId.unwrap(PoolIdLibrary.toId(key));
        if (lockedLiquidity[id] != 0 || liquidity == 0 || supply == 0 || supply > type(uint128).max) revert Invalid();
        seeding = true;
        lockedLiquidity[id] = liquidity;
        ranges[id] = Range(lower, upper, false);
        uint256 tokenId = positions.nextTokenId();
        positionId[id] = tokenId;
        keys[id] = key;
        uint256 held = IERC20(token).balanceOf(address(this));
        // The manager pays the token side from the supply sent to it (SETTLE from its own balance) and sweeps the rest
        // back. The quote side's maximum is zero, so the mint fails rather than take any quote.
        IERC20(token).safeTransfer(address(positions), supply);
        bool token0 = Currency.unwrap(key.currency0) == token;
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            key,
            lower,
            upper,
            uint256(liquidity),
            token0 ? uint128(supply) : uint128(0),
            token0 ? uint128(0) : uint128(supply),
            address(this),
            bytes("")
        );
        params[1] = abi.encode(Currency.wrap(token), uint256(0), false);
        params[2] = abi.encode(Currency.wrap(token), address(this));
        positions.modifyLiquidities(abi.encode(MINT_ACTIONS, params), block.timestamp);
        used = held - IERC20(token).balanceOf(address(this));
        bytes32 position = keccak256(abi.encodePacked(address(positions), lower, upper, bytes32(tokenId)));
        if (used == 0 || used > supply || manager.getPositionLiquidity(PoolId.wrap(id), position) != liquidity) {
            revert Invalid();
        }
        seeding = false;
        emit PositionLocked(id, lower, upper, liquidity, used);
        emit PositionHeld(id, tokenId);
    }

    function seedFunded(
        PoolKey calldata key,
        address token,
        int24 lower,
        int24 upper,
        uint128 liquidity,
        uint256 tokenAmount,
        uint256 quoteAmount
    ) external returns (uint256 used) {
        if (msg.sender != factory || seeding) revert Unauthorized();
        bytes32 id = PoolId.unwrap(PoolIdLibrary.toId(key));
        if (lockedLiquidity[id] != 0 || liquidity == 0 || quoteAmount == 0) revert Invalid();
        seeding = true;
        lockedLiquidity[id] = liquidity;
        ranges[id] = Range(lower, upper, false);
        used = abi.decode(
            manager.unlock(abi.encode(key, token, lower, upper, liquidity, tokenAmount, quoteAmount)), (uint256)
        );
        seeding = false;
        emit PositionLocked(id, lower, upper, liquidity, used);
    }

    /// @notice Replaces the launch position at the current price inside the triggering swap's unlock.
    /// All released principal stays in the replacement position or permanently in this locker.
    function graduateUnlocked(PoolKey calldata key, address token)
        external returns (uint128 liquidity, uint256 quoteReleased, uint256 tokensLocked, uint256 tokensDeposited)
    {
        if (msg.sender != factory || seeding) revert Unauthorized();
        bytes32 id = PoolId.unwrap(key.toId());
        Range storage r = ranges[id];
        uint128 old = lockedLiquidity[id];
        if (old == 0 || r.migrated) revert Invalid();
        r.migrated = true;
        (BalanceDelta released,) = manager.modifyLiquidity(
            key, IPoolManager.ModifyLiquidityParams(r.lower, r.upper, -int256(uint256(old)), bytes32(0)), ""
        );
        if (released.amount0() <= 0 || released.amount1() <= 0) revert Invalid();
        (uint160 price,,,) = manager.getSlot0(key.toId());
        int24 lower = (TickMath.MIN_TICK / key.tickSpacing) * key.tickSpacing;
        int24 upper = (TickMath.MAX_TICK / key.tickSpacing) * key.tickSpacing;
        liquidity = LiquidityAmounts.getLiquidityForAmounts(
            price, TickMath.getSqrtPriceAtTick(lower), TickMath.getSqrtPriceAtTick(upper),
            uint128(released.amount0()), uint128(released.amount1())
        );
        if (liquidity == 0) revert Invalid();
        (BalanceDelta deposited,) = manager.modifyLiquidity(
            key, IPoolManager.ModifyLiquidityParams(lower, upper, int256(uint256(liquidity)), bytes32(0)), ""
        );
        BalanceDelta remainder = released + deposited;
        if (remainder.amount0() < 0 || remainder.amount1() < 0) revert Invalid();
        bool token0 = Currency.unwrap(key.currency0) == token;
        quoteReleased = uint128(token0 ? released.amount1() : released.amount0());
        tokensLocked = uint128(token0 ? remainder.amount0() : remainder.amount1());
        tokensDeposited = uint128(token0 ? released.amount0() : released.amount1()) - tokensLocked;
        if (tokensLocked != 0) manager.take(Currency.wrap(token), address(this), tokensLocked);
        uint256 quoteDust = uint128(token0 ? remainder.amount1() : remainder.amount0());
        // The triggering buyer has not settled yet. Claims avoid withdrawing their quote prematurely.
        if (quoteDust != 0) {
            Currency quote = token0 ? key.currency1 : key.currency0;
            manager.mint(address(this), uint256(uint160(Currency.unwrap(quote))), quoteDust);
        }
        lockedLiquidity[id] = liquidity;
        r.lower = lower;
        r.upper = upper;
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        if (msg.sender != address(manager) || !seeding) revert Unauthorized();
        (
            PoolKey memory key,
            address token,
            int24 lower,
            int24 upper,
            uint128 liquidity,
            uint256 supply,
            uint256 quoteMaximum
        ) = abi.decode(raw, (PoolKey, address, int24, int24, uint128, uint256, uint256));
        (BalanceDelta delta,) = manager.modifyLiquidity(
            key, IPoolManager.ModifyLiquidityParams(lower, upper, int256(uint256(liquidity)), bytes32(0)), ""
        );
        bool token0 = Currency.unwrap(key.currency0) == token;
        int128 tokenDelta = token0 ? delta.amount0() : delta.amount1();
        int128 quoteDelta = token0 ? delta.amount1() : delta.amount0();
        if (quoteDelta > 0 || tokenDelta >= 0) revert Invalid();
        uint256 quoteUsed = uint256(-int256(quoteDelta));
        if (quoteUsed > quoteMaximum) revert Invalid();
        uint256 used = uint256(-int256(tokenDelta));
        if (used > supply) revert Invalid();
        manager.sync(Currency.wrap(token));
        IERC20(token).safeTransfer(address(manager), used);
        if (manager.settle() != used) revert Invalid();
        if (quoteUsed != 0) {
            Currency quoteCurrency = token0 ? key.currency1 : key.currency0;
            address asset = Currency.unwrap(quoteCurrency);
            if (asset == address(0)) {
                manager.sync(quoteCurrency);
                manager.settle{value: quoteUsed}();
            } else {
                manager.sync(quoteCurrency);
                IERC20(asset).safeTransfer(address(manager), quoteUsed);
                if (manager.settle() != quoteUsed) revert Invalid();
            }
        }
        return abi.encode(used);
    }
}
