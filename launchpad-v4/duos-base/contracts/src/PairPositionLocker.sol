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

/// @notice Permanent owner of V4 positions. Only the factory can migrate principal into another locked range.
contract PairPositionLocker is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    /// @notice Launch position NFTs are minted to this address, the standard mark of burnt liquidity.
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;
    // Uniswap v4 position manager actions: MINT_POSITION, SETTLE, SWEEP
    bytes private constant MINT_ACTIONS = hex"020b14";
    IPoolManager public immutable manager;
    address public immutable factory;
    IPositionMinter public immutable positions;
    mapping(bytes32 => uint128) public lockedLiquidity;
    struct Range { int24 lower; int24 upper; bool migrated; }
    mapping(bytes32 => Range) public ranges;
    /// @notice The launch position's NFT id in the position manager, owned by BURN.
    mapping(bytes32 => uint256) public positionId;
    bool public seeding;
    error Unauthorized();
    error Invalid();
    event PositionLocked(bytes32 indexed poolId, int24 lower, int24 upper, uint128 liquidity, uint256 tokensDeposited);
    event PositionBurned(bytes32 indexed poolId, uint256 indexed tokenId);

    constructor(IPoolManager manager_, address factory_, IPositionMinter positions_) {
        manager = manager_;
        factory = factory_;
        positions = positions_;
    }
    receive() external payable {}

    /// @notice Adds a launch's one-sided token position through the position manager. The position NFT goes straight
    /// to BURN, so nobody can ever withdraw it, and tokens the mint did not need stay in this contract for good.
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
            BURN,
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
        emit PositionBurned(id, tokenId);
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
