// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PairLaunchToken} from "../../src/PairLaunchToken.sol";
import {PairLaunchHook} from "../../src/PairLaunchHook.sol";
import {PairNativeRouter} from "../../src/PairNativeRouter.sol";
import {PairFeeVault} from "../../src/PairFeeVault.sol";
import {PairPositionLocker} from "../../src/PairPositionLocker.sol";

/// @dev Test-only direct-pool fixture. Production launches use PairCurveFactory.
contract PairNativeFactory is ReentrancyGuard {
    using PoolIdLibrary for PoolKey;
    using SafeERC20 for IERC20;
    uint256 public constant SUPPLY = 1_000_000_000 ether;
    int24 public constant SPACING = 200;
    IPoolManager public immutable manager;
    PairLaunchHook public immutable hook;
    PairNativeRouter public immutable router;
    PairFeeVault public immutable vault;
    PairPositionLocker public immutable locker;
    address public immutable administrator;
    bool public launchesEnabled;

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        bytes32 metadataHash;
        address quoteAsset;
        uint16 creatorTaxBps;
        address creatorRecipient;
        int24 initialTick;
        bytes32 salt;
        uint256 devBuyAmount;
        uint256 minTokensOut;
        uint256 deadline;
        address[] exemptions;
    }

    struct Launch {
        address token;
        address creator;
        address quoteAsset;
        uint8 quoteDecimals;
        bytes32 poolId;
        uint16 creatorTaxBps;
        uint64 launchedAt;
        int24 initialTick;
        uint128 initialLiquidity;
        string metadataURI;
        bytes32 metadataHash;
    }
    mapping(address => Launch) private launches;
    address[] public tokens;
    error Invalid();
    error Unauthorized();
    error UnsupportedQuote();
    event NativeLaunch(
        address indexed token,
        bytes32 indexed poolId,
        address indexed creator,
        address quoteAsset,
        uint8 quoteDecimals,
        uint16 creatorTaxBps,
        address creatorRecipient,
        int24 initialTick,
        uint128 liquidity,
        string metadataURI,
        bytes32 metadataHash
    );
    event LaunchesEnabled();

    constructor(
        IPoolManager manager_,
        PairLaunchHook hook_,
        PairNativeRouter router_,
        PairFeeVault vault_,
        PairPositionLocker locker_,
        address administrator_
    ) {
        if (address(manager_).code.length == 0 || administrator_ == address(0)) revert Invalid();
        manager = manager_;
        hook = hook_;
        router = router_;
        vault = vault_;
        locker = locker_;
        administrator = administrator_;
    }

    receive() external payable {
        if (msg.sender != address(router)) revert Unauthorized();
    }

    function enableLaunches() external {
        if (msg.sender != administrator || launchesEnabled) revert Unauthorized();
        if (
            hook.factory() != address(this) || hook.router() != address(router)
                || address(hook.vault()) != address(vault) || address(hook.manager()) != address(manager)
                || router.factory() != address(this) || router.hook() != address(hook)
                || address(router.manager()) != address(manager) || vault.factory() != address(this)
                || vault.hook() != address(hook) || address(vault.manager()) != address(manager)
                || locker.factory() != address(this) || address(locker.manager()) != address(manager)
        ) revert Invalid();
        launchesEnabled = true;
        emit LaunchesEnabled();
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function launchInfo(address token) external view returns (Launch memory) {
        return launches[token];
    }

    function predictToken(address creator, string memory name, string memory symbol, bytes32 salt)
        public
        view
        returns (address)
    {
        bytes32 initHash = keccak256(
            abi.encodePacked(type(PairLaunchToken).creationCode, abi.encode(name, symbol, address(locker)))
        );
        return address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(bytes1(0xff), address(this), keccak256(abi.encode(creator, salt)), initHash)
                    )
                )
            )
        );
    }

    function poolKey(address token, address quote) public view returns (PoolKey memory) {
        bool first = token < quote;
        return PoolKey(
            Currency.wrap(first ? token : quote),
            Currency.wrap(first ? quote : token),
            0,
            SPACING,
            IHooks(address(hook))
        );
    }

    function initialPosition(address token, address quote, int24 tick)
        public
        pure
        returns (uint160 sqrtPrice, int24 lower, int24 upper, uint128 liquidity)
    {
        if (token == quote || tick % SPACING != 0 || tick <= -887200 || tick >= 887200) revert Invalid();
        bool first = token < quote;
        sqrtPrice = TickMath.getSqrtPriceAtTick(tick);
        lower = first ? tick : int24(-887200);
        upper = first ? int24(887200) : tick;
        liquidity = first
            ? LiquidityAmounts.getLiquidityForAmount0(sqrtPrice, TickMath.getSqrtPriceAtTick(upper), SUPPLY)
            : LiquidityAmounts.getLiquidityForAmount1(TickMath.getSqrtPriceAtTick(lower), sqrtPrice, SUPPLY);
        if (liquidity == 0 || liquidity > type(uint128).max / 8873) revert Invalid();
    }

    function launch(LaunchParams calldata p)
        external
        payable
        nonReentrant
        returns (address token, bytes32 id, uint256 bought)
    {
        if (
            !launchesEnabled || bytes(p.name).length == 0 || bytes(p.name).length > 64 || bytes(p.symbol).length == 0
                || bytes(p.symbol).length > 16 || bytes(p.metadataURI).length == 0 || bytes(p.metadataURI).length > 512
                || p.metadataHash == bytes32(0) || p.creatorRecipient == address(0) || p.creatorTaxBps > 900
                || p.exemptions.length > 64 || p.deadline < block.timestamp
        ) revert Invalid();
        if (
            (p.devBuyAmount == 0 && p.minTokensOut != 0) || (p.devBuyAmount != 0 && p.minTokensOut == 0)
                || msg.value != (p.quoteAsset == address(0) ? p.devBuyAmount : 0)
        ) revert Invalid();
        uint8 decimals = 18;
        if (p.quoteAsset != address(0)) {
            if (p.quoteAsset.code.length == 0) revert UnsupportedQuote();
            decimals = IERC20Metadata(p.quoteAsset).decimals();
            if (decimals > 36) revert UnsupportedQuote();
        }
        token = address(
            new PairLaunchToken{salt: keccak256(abi.encode(msg.sender, p.salt))}(p.name, p.symbol, address(locker))
        );
        PoolKey memory key = poolKey(token, p.quoteAsset);
        id = PoolId.unwrap(key.toId());
        (uint160 price, int24 lower, int24 upper, uint128 liquidity) =
            initialPosition(token, p.quoteAsset, p.initialTick);
        vault.register(id, p.quoteAsset, p.creatorRecipient);
        hook.register(key, token, p.quoteAsset, p.creatorTaxBps, msg.sender, p.exemptions, price);
        manager.initialize(key, price);
        locker.seed(key, token, lower, upper, liquidity, SUPPLY);
        hook.activatePool(id);
        launches[token] = Launch(
            token,
            msg.sender,
            p.quoteAsset,
            decimals,
            id,
            p.creatorTaxBps,
            uint64(block.timestamp),
            p.initialTick,
            liquidity,
            p.metadataURI,
            p.metadataHash
        );
        tokens.push(token);
        emit NativeLaunch(
            token,
            id,
            msg.sender,
            p.quoteAsset,
            decimals,
            p.creatorTaxBps,
            p.creatorRecipient,
            p.initialTick,
            liquidity,
            p.metadataURI,
            p.metadataHash
        );
        if (p.devBuyAmount != 0) {
            if (p.devBuyAmount > uint256(type(int256).max)) revert Invalid();
            bool zeroForOne = Currency.unwrap(key.currency0) == p.quoteAsset;
            PairNativeRouter.Trade memory t = PairNativeRouter.Trade(
                key,
                IPoolManager.SwapParams(
                    zeroForOne,
                    -int256(p.devBuyAmount),
                    zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                ),
                msg.sender,
                msg.sender,
                p.devBuyAmount,
                p.minTokensOut,
                p.deadline,
                ""
            );
            if (p.quoteAsset != address(0)) {
                uint256 beforeBalance = IERC20(p.quoteAsset).balanceOf(address(this));
                IERC20(p.quoteAsset).safeTransferFrom(msg.sender, address(this), p.devBuyAmount);
                if (IERC20(p.quoteAsset).balanceOf(address(this)) != beforeBalance + p.devBuyAmount) {
                    revert UnsupportedQuote();
                }
                IERC20(p.quoteAsset).forceApprove(address(router), p.devBuyAmount);
            }
            (uint256 spent, uint256 output) = router.initialBuy{value: msg.value}(t);
            bought = output;
            if (p.quoteAsset != address(0)) IERC20(p.quoteAsset).forceApprove(address(router), 0);
            if (spent < p.devBuyAmount) {
                uint256 refund = p.devBuyAmount - spent;
                if (p.quoteAsset == address(0)) {
                    (bool ok,) = msg.sender.call{value: refund}("");
                    if (!ok) revert Invalid();
                } else {
                    IERC20(p.quoteAsset).safeTransfer(msg.sender, refund);
                }
            }
        }
    }
}
