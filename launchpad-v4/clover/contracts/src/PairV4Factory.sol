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
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {PairHolderRewards} from "./PairHolderRewards.sol";
import {PairTokenDeployer} from "./PairTokenDeployer.sol";
import {PairLaunchHook} from "./PairLaunchHook.sol";
import {PairNativeRouter} from "./PairNativeRouter.sol";
import {PairFeeVault} from "./PairFeeVault.sol";
import {PairPositionLocker} from "./PairPositionLocker.sol";

/// @notice Token-backed V4 curve from the first swap; quote principal stays permanently locked.
/// Cloverpad: every coin is launched with its own holder-rewards distributor, which receives three quarters of the
/// coin's trading fees and streams them to its holders. There is no creator fee and no fee exemption list.
contract PairV4Factory is ReentrancyGuard, EIP712 {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using SafeERC20 for IERC20;
    uint256 public constant SUPPLY = 1_000_000_000 ether;
    int24 public constant SPACING = 1;
    IPoolManager public immutable manager;
    PairLaunchHook public immutable hook;
    PairNativeRouter public immutable router;
    PairFeeVault public immutable vault;
    PairPositionLocker public immutable locker;
    /// @notice The holder-rewards implementation every coin's distributor is a clone of.
    address public immutable rewardsImplementation;
    /// @notice Creates each coin, at an address known beforehand.
    PairTokenDeployer public immutable tokenDeployer;
    /// @notice A coin's holder-rewards distributor.
    mapping(address => address) public rewardsOf;
    /// @notice Base fork: the administrator can pause launches and hand the role over (two steps), as on Kinex.
    address public administrator;
    address public pendingAdministrator;
    address public immutable economicsSigner;
    /// @notice Base fork: the opening market cap and the graduation mark of a native-paired coin, in wei of the native
    /// coin (the Elysium original fixed them at 65 and 112 HYPE). Other pairs scale them by their signed rate.
    uint256 public immutable START_QUOTE;
    uint256 public immutable GRADUATION_QUOTE;
    bool public launchesPaused;
    bytes32 public constant ECONOMICS_TYPEHASH = keccak256(
        "Economics(address creator,address quoteAsset,uint8 quoteDecimals,uint256 quotePerETH,bytes32 salt,uint256 deadline)"
    );
    mapping(bytes32 => bool) public usedEconomics;
    bool public launchesEnabled;

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        bytes32 metadataHash;
        address quoteAsset;
        uint8 quoteDecimals;
        uint256 quotePerETH;
        uint16 creatorTaxBps;
        address creatorRecipient;
        bytes32 salt;
        uint256 devBuyAmount;
        uint256 minTokensOut;
        uint256 deadline;
        address[] exemptions;
        bytes economicsSignature;
    }

    struct Launch {
        address token;
        address curve;
        address creator;
        address quoteAsset;
        uint8 quoteDecimals;
        bytes32 poolId;
        uint16 creatorTaxBps;
        uint64 launchedAt;
        bool graduated;
        uint256 quotePerETH;
        string metadataURI;
        bytes32 metadataHash;
    }
    mapping(address => Launch) private launches;
    mapping(address => uint256) public graduationThreshold;
    address[] public tokens;
    error Invalid();
    error Unauthorized();
    error UnsupportedQuote();
    event CurveLaunched(
        address indexed token,
        address indexed curve,
        address indexed creator,
        bytes32 poolId,
        address quoteAsset,
        uint8 quoteDecimals,
        uint256 quotePerETH,
        uint256 phantomQuote,
        uint256 graduationThreshold,
        uint16 creatorTaxBps,
        address creatorRecipient,
        string metadataURI,
        bytes32 metadataHash
    );
    event PoolGraduated(
        address indexed token,
        bytes32 indexed poolId,
        uint256 quoteLiquidity,
        uint256 poolTokens,
        uint256 excessTokensLocked,
        uint160 sqrtPriceX96,
        uint128 liquidity
    );

    event LaunchesEnabled();
    event LaunchesPaused(bool paused);
    event AdministrationOffered(address indexed to);
    event AdministrationAccepted(address indexed administrator);

    constructor(
        IPoolManager manager_,
        PairLaunchHook hook_,
        PairNativeRouter router_,
        PairFeeVault vault_,
        PairPositionLocker locker_,
        address rewardsImplementation_,
        PairTokenDeployer tokenDeployer_,
        address administrator_,
        address signer_,
        uint256 startQuote_,
        uint256 graduationQuote_
    ) EIP712("Pair launch economics", "1") {
        if (
            address(manager_).code.length == 0 || administrator_ == address(0) || signer_ == address(0)
                || rewardsImplementation_ == address(0) || address(tokenDeployer_) == address(0)
        ) revert Invalid();
        if (startQuote_ == 0 || graduationQuote_ <= startQuote_ || graduationQuote_ > type(uint128).max / 2) revert Invalid();
        START_QUOTE = startQuote_;
        GRADUATION_QUOTE = graduationQuote_;
        manager = manager_;
        hook = hook_;
        router = router_;
        vault = vault_;
        locker = locker_;
        rewardsImplementation = rewardsImplementation_;
        tokenDeployer = tokenDeployer_;
        administrator = administrator_;
        economicsSigner = signer_;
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
        PairHolderRewards r = PairHolderRewards(payable(rewardsImplementation));
        if (
            rewardsImplementation.code.length == 0 || r.factory() != address(this) || r.manager() != address(manager)
                || r.hook() != address(hook) || r.router() != address(router) || r.vault() != address(vault)
                || r.locker() != address(locker) || r.positions() != address(locker.positions())
                || address(tokenDeployer).code.length == 0 || tokenDeployer.factory() != address(this)
        ) revert Invalid();
        launchesEnabled = true;
        emit LaunchesEnabled();
    }

    /// @notice Pauses or reopens new launches. Coins already launched trade on regardless.
    function setLaunchesPaused(bool paused) external {
        if (msg.sender != administrator || !launchesEnabled) revert Unauthorized();
        launchesPaused = paused;
        emit LaunchesPaused(paused);
    }

    function transferAdministration(address to) external {
        if (msg.sender != administrator) revert Unauthorized();
        pendingAdministrator = to;
        emit AdministrationOffered(to);
    }

    function acceptAdministration() external {
        if (msg.sender != pendingAdministrator || msg.sender == address(0)) revert Unauthorized();
        administrator = msg.sender;
        pendingAdministrator = address(0);
        emit AdministrationAccepted(msg.sender);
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
        bytes32 s = keccak256(abi.encode(creator, salt));
        return tokenDeployer.predict(
            name, symbol, address(locker), Clones.predictDeterministicAddress(rewardsImplementation, s, address(this)), s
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

    function economicsDigest(address creator, address quoteAsset, uint8 decimals, uint256 rate, bytes32 salt, uint256 deadline)
        public view returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(ECONOMICS_TYPEHASH, creator, quoteAsset, decimals, rate, salt, deadline)));
    }

    function initialPosition(address token, address quote, uint256 phantom)
        public pure returns (uint160 sqrtPrice, int24 lower, int24 upper, uint128 liquidity)
    {
        if (token == quote || phantom == 0 || phantom > type(uint128).max) revert Invalid();
        bool first = token < quote;
        uint256 a = first ? SUPPLY : phantom;
        uint256 b = first ? phantom : SUPPLY;
        uint256 ratio = FullMath.mulDiv(b, 1 << 128, a);
        uint256 root = Math.sqrt(ratio);
        if (root == 0 || root > type(uint128).max) revert Invalid();
        uint160 desired = uint160(root << 32);
        if (desired <= TickMath.MIN_SQRT_PRICE || desired >= TickMath.MAX_SQRT_PRICE) revert Invalid();
        int24 tick = TickMath.getTickAtSqrtPrice(desired);
        // The one-sided position starts at a real tick boundary, within one basis point of the target price.
        if (first && TickMath.getSqrtPriceAtTick(tick) < desired) tick++;
        if (tick <= -887272 || tick >= 887272) revert Invalid();
        sqrtPrice = TickMath.getSqrtPriceAtTick(tick);
        lower = first ? tick : int24(-887272);
        upper = first ? int24(887272) : tick;
        liquidity = first
            ? LiquidityAmounts.getLiquidityForAmount0(sqrtPrice, TickMath.getSqrtPriceAtTick(upper), SUPPLY)
            : LiquidityAmounts.getLiquidityForAmount1(TickMath.getSqrtPriceAtTick(lower), sqrtPrice, SUPPLY);
        if (liquidity == 0 || liquidity > type(uint128).max / 1774545) revert Invalid();
    }

    function graduateV4(address token) external {
        if (msg.sender != address(hook)) revert Unauthorized();
        Launch storage l = launches[token];
        if (l.token == address(0) || l.graduated || hook.curveQuote(l.poolId) < graduationThreshold[token]) revert Invalid();
        l.graduated = true;
        // Pair keeps the launch range [spawn price, max) after graduation instead of moving it to full range, so the
        // spawn price stays a floor for good: selling every token back returns the price to spawn, never below.
        PoolKey memory key = poolKey(token, l.quoteAsset);
        (uint160 price,,,) = manager.getSlot0(key.toId());
        emit PoolGraduated(token, l.poolId, hook.curveQuote(l.poolId), 0, 0, price, manager.getLiquidity(key.toId()));
    }

    function launch(LaunchParams calldata p)
        external
        payable
        nonReentrant
        returns (address token, address curve, bytes32 id, uint256 bought)
    {
        if (
            !launchesEnabled || launchesPaused || bytes(p.name).length == 0 || bytes(p.name).length > 64 || bytes(p.symbol).length == 0
                || bytes(p.symbol).length > 16 || bytes(p.metadataURI).length == 0 || bytes(p.metadataURI).length > 512
                || p.metadataHash == bytes32(0) || p.creatorTaxBps != 0 || p.exemptions.length != 0 || p.deadline < block.timestamp || p.deadline > block.timestamp + 15 minutes
        ) revert Invalid();
        if (
            (p.devBuyAmount == 0 && p.minTokensOut != 0) || (p.devBuyAmount != 0 && p.minTokensOut == 0)
                || msg.value != (p.quoteAsset == address(0) ? p.devBuyAmount : 0)
        ) revert Invalid();
        uint8 decimals = 18;
        if (p.quoteAsset != address(0)) {
            if (p.quoteAsset.code.length == 0) revert UnsupportedQuote();
            decimals = IERC20Metadata(p.quoteAsset).decimals();
            if (decimals > 36 || decimals != p.quoteDecimals || p.quotePerETH == 0) revert UnsupportedQuote();
            bytes32 digest = economicsDigest(msg.sender, p.quoteAsset, decimals, p.quotePerETH, p.salt, p.deadline);
            if (usedEconomics[digest] || !SignatureChecker.isValidSignatureNow(economicsSigner, digest, p.economicsSignature)) revert Unauthorized();
            usedEconomics[digest] = true;
        } else {
            if (p.quoteDecimals != 18 || p.quotePerETH != 1 ether) revert Invalid();
        }
        curve = address(0);
        // The coin's holder-rewards distributor comes first, bound to the address the coin is about to have, so the
        // coin can report to it from its very first balance change (the mint).
        address rewards;
        {
            bytes32 s = keccak256(abi.encode(msg.sender, p.salt));
            rewards = Clones.cloneDeterministic(rewardsImplementation, s);
            token = tokenDeployer.predict(p.name, p.symbol, address(locker), rewards, s);
            PoolKey memory k = poolKey(token, p.quoteAsset);
            PairHolderRewards(payable(rewards)).initialize(token, PoolId.unwrap(k.toId()), p.quoteAsset);
            if (tokenDeployer.deploy(p.name, p.symbol, address(locker), rewards, s) != token) revert Invalid();
            rewardsOf[token] = rewards;
        }
        PoolKey memory key = poolKey(token, p.quoteAsset);
        id = PoolId.unwrap(key.toId());
        uint256 phantom = FullMath.mulDiv(p.quotePerETH, START_QUOTE, 1 ether);
        uint256 target = FullMath.mulDiv(p.quotePerETH, GRADUATION_QUOTE, 1 ether);
        if (target == 0 || target > type(uint128).max / 2) revert Invalid();
        (uint160 price, int24 lower, int24 upper, uint128 liquidity) = initialPosition(token, p.quoteAsset, phantom);
        // The vault's creator slot is the coin's distributor: the holders' share of every fee is credited to it.
        vault.register(id, p.quoteAsset, rewards);
        hook.register(key, token, p.quoteAsset, 0, msg.sender, p.exemptions, price);
        hook.registerV4Curve(id, target);
        manager.initialize(key, price);
        locker.seed(key, token, lower, upper, liquidity, SUPPLY);
        hook.activatePool(id);
        // A zero curve address identifies the V4-native lifecycle to version-aware clients.
        graduationThreshold[token] = target;
        launches[token] = Launch(token, address(0), msg.sender, p.quoteAsset, decimals, id,
            p.creatorTaxBps, uint64(block.timestamp), false, p.quotePerETH, p.metadataURI, p.metadataHash);
        tokens.push(token);
        emit CurveLaunched(token, address(0), msg.sender, id, p.quoteAsset, decimals,
            p.quotePerETH, phantom, target, p.creatorTaxBps, rewards, p.metadataURI, p.metadataHash);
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
