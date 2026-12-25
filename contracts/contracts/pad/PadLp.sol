// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

interface IPositionManagerLite {
    function nextTokenId() external view returns (uint256);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128);
    function approve(address spender, uint256 tokenId) external;
    function ownerOf(uint256 tokenId) external view returns (address);
}

interface IPermit2Lite {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @notice A liquidity locker for Uniswap v4 position NFTs: it takes the NFT until a time set at
///         locking, and gives it back to whoever locked it only after that time.
interface ILpLocker {
    function lockNFTPosition(uint256 tokenId, uint256 unlockTime, address collector, string calldata feeName)
        external
        payable
        returns (uint256 lockId);
    function unlockLiquidity(uint256 lockId) external;
    function isLocked(uint256 lockId) external view returns (bool);
}

/// @title PadLp
/// @notice Keeps the launch liquidity of coins for the factory, as standard Uniswap v4 position
///         NFTs, and puts each one in a third-party locker until the time the factory gives it.
///
///         Nothing here can shorten a lock. While a position is in the locker this contract does
///         not hold it and cannot move it; after the unlock time the factory, and only the
///         factory, can have it taken back and liquidity removed from it.
///
///         If the locker refuses a position (it can refuse hooks, and its owner sets its terms),
///         the launch still goes through: the NFT stays here, and the factory's own clock is then
///         the only lock on it. `lockOf` says which case a position is in.
contract PadLp {
    using SafeERC20 for IERC20;

    uint8 private constant DECREASE_LIQUIDITY = 0x01;
    uint8 private constant MINT_POSITION = 0x02;
    uint8 private constant SETTLE_PAIR = 0x0d;
    uint8 private constant TAKE_PAIR = 0x11;

    address public immutable deployer;
    IPositionManagerLite public immutable positionManager;
    IPermit2Lite public immutable permit2;
    ILpLocker public immutable locker;
    /// @notice The locker's fee plan the positions are locked under.
    string public feePlan;
    address public factory;

    /// @notice The locker's lock id plus one for a position held in the locker; zero when it is not.
    mapping(uint256 tokenId => uint256) public lockOf;

    event Seeded(uint256 indexed tokenId, uint128 liquidity, uint256 unlockAt, bool inLocker);
    event LockRefused(uint256 indexed tokenId, bytes reason);
    event Removed(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);

    error NotFactory();

    constructor(address positionManager_, address permit2_, address locker_, string memory feePlan_) {
        deployer = msg.sender;
        positionManager = IPositionManagerLite(positionManager_);
        permit2 = IPermit2Lite(permit2_);
        locker = ILpLocker(locker_);
        feePlan = feePlan_;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    modifier onlyFactory() {
        if (msg.sender != factory) revert NotFactory();
        _;
    }

    /// @notice The owner the PoolManager records for these positions.
    function positionOwner() external view returns (address) {
        return address(positionManager);
    }

    /// @notice Mint a coin-only position from `amount` coins this contract was just sent, and lock
    ///         it until `unlockAt`. Returns the NFT and the liquidity left in it after the locker's fee.
    function seed(
        PoolKey calldata key,
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        address coin,
        uint256 amount,
        uint256 unlockAt
    ) external onlyFactory returns (uint256 tokenId, uint128 left) {
        IERC20(coin).forceApprove(address(permit2), amount);
        permit2.approve(coin, address(positionManager), uint160(amount), uint48(block.timestamp));

        bool coinIs0 = Currency.unwrap(key.currency0) == coin;
        tokenId = positionManager.nextTokenId();
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            key, tickLower, tickUpper, uint256(liquidity), coinIs0 ? uint128(amount) : 0, coinIs0 ? 0 : uint128(amount), address(this), bytes("")
        );
        params[1] = abi.encode(key.currency0, key.currency1);
        positionManager.modifyLiquidities(abi.encode(abi.encodePacked(MINT_POSITION, SETTLE_PAIR), params), block.timestamp);

        // rounding can leave a few wei of the coin: they go back where they came from
        uint256 dust = IERC20(coin).balanceOf(address(this));
        if (dust != 0) IERC20(coin).safeTransfer(msg.sender, dust);

        bool inLocker;
        if (address(locker) != address(0)) {
            positionManager.approve(address(locker), tokenId);
            try locker.lockNFTPosition(tokenId, unlockAt, msg.sender, feePlan) returns (uint256 lockId) {
                lockOf[tokenId] = lockId + 1;
                inLocker = true;
            } catch (bytes memory reason) {
                positionManager.approve(address(0), tokenId);
                emit LockRefused(tokenId, reason);
            }
        }
        left = positionManager.getPositionLiquidity(tokenId);
        emit Seeded(tokenId, left, unlockAt, inLocker);
    }

    /// @notice Remove `liquidity` from a position and send both sides to the factory. A position
    ///         still in the locker is taken back first, which the locker refuses before its time.
    function remove(PoolKey calldata key, uint256 tokenId, uint128 liquidity)
        external
        onlyFactory
        returns (uint256 amount0, uint256 amount1)
    {
        uint256 lock = lockOf[tokenId];
        if (lock != 0) {
            lockOf[tokenId] = 0;
            locker.unlockLiquidity(lock - 1);
        }
        IERC20 t0 = IERC20(Currency.unwrap(key.currency0));
        IERC20 t1 = IERC20(Currency.unwrap(key.currency1));
        uint256 b0 = t0.balanceOf(msg.sender);
        uint256 b1 = t1.balanceOf(msg.sender);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, uint256(liquidity), uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1, msg.sender);
        positionManager.modifyLiquidities(abi.encode(abi.encodePacked(DECREASE_LIQUIDITY, TAKE_PAIR), params), block.timestamp);
        amount0 = t0.balanceOf(msg.sender) - b0;
        amount1 = t1.balanceOf(msg.sender) - b1;
        emit Removed(tokenId, liquidity, amount0, amount1);
    }

    /// @notice True while the locker holds the position and its time has not come.
    function locked(uint256 tokenId) external view returns (bool) {
        uint256 lock = lockOf[tokenId];
        return lock != 0 && locker.isLocked(lock - 1);
    }
}
