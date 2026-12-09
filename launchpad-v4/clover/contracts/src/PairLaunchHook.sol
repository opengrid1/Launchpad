// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {HookCallbacks} from "./HookCallbacks.sol";
import {PairFeeMath} from "./PairFeeMath.sol";
import {PairFeeVault} from "./PairFeeVault.sol";

interface IPairExemptionContext {
    function authenticatedPayer(bytes32 poolId, IPoolManager.SwapParams calldata params) external view returns (address);
}

interface IPairLockerFactory {
    function locker() external view returns (address);
}

interface IPairPositionSeeder {
    function positions() external view returns (address);
    function seeding() external view returns (bool);
}

interface IPairV4Graduation {
    function graduateV4(address token) external;
}

interface IUniversalPayerContext {
    function msgSender() external view returns (address);
}

contract PairLaunchHook is HookCallbacks {
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;
    uint160 public constant PERMISSION_FLAGS = (1 << 13) | (1 << 11) | (1 << 7) | (1 << 6) | (1 << 3) | (1 << 2);
    // This non-upgradeable router's lock context is authenticated by its runtime code.
    // A signed route context alone is not payer identity, so it is deliberately unused.
    // Base fork: the chain's Universal Router is given at deployment and its runtime code hash is read then, where
    // the Elysium original fixed both as constants.
    address public immutable UNIVERSAL_ROUTER;
    bytes32 public immutable UNIVERSAL_CODE_HASH;
    IPoolManager public immutable manager;
    address public immutable factory;
    address public immutable router;
    PairFeeVault public immutable vault;

    struct Config {
        address token;
        address quote;
        uint64 launchedAt;
        uint16 creatorTaxBps;
        bool token0;
        bool initialized;
        uint160 initialPrice;
    }
    mapping(bytes32 => Config) public pools;
    mapping(bytes32 => bool) public active;
    mapping(bytes32 => uint160) public graduationPrice;
    mapping(bytes32 => mapping(address => bool)) public exempt;
    mapping(bytes32 => uint256) public curveThreshold;
    mapping(bytes32 => uint256) public curveQuote;
    mapping(bytes32 => bool) public curveGraduated;

    struct SwapCache {
        bytes32 hash;
        uint256 specifiedFee;
        uint16 rate;
        uint16 bonus;
        bool buy;
        bool quoteSpecified;
    }
    SwapCache private cached;
    bool private swapping;
    error Unauthorized();
    error Invalid();
    error ReentrantSwap();
    error PartialQuoteFillUnsupported();
    error AmountTooLarge();
    event LaunchPolicy(
        bytes32 indexed poolId,
        address indexed token,
        address indexed quote,
        uint16 creatorTaxBps,
        uint64 launchedAt,
        uint8 taxSeconds
    );
    event ExemptionRegistered(bytes32 indexed poolId, address indexed wallet);
    event PairSwap(
        bytes32 indexed poolId,
        address indexed router,
        bool buy,
        uint256 tokenAmount,
        uint256 poolQuoteAmount,
        uint256 fee,
        uint16 totalFeeBps,
        uint16 bonusFeeBps
    );

    constructor(IPoolManager manager_, address factory_, address router_, PairFeeVault vault_, address universalRouter_) {
        if (
            address(manager_) == address(0) || factory_ == address(0) || router_ == address(0)
                || address(vault_) == address(0)
        ) {
            revert Invalid();
        }
        manager = manager_;
        factory = factory_;
        router = router_;
        vault = vault_;
        UNIVERSAL_ROUTER = universalRouter_;
        UNIVERSAL_CODE_HASH = universalRouter_.codehash;
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    function register(
        PoolKey calldata key,
        address token,
        address quote,
        uint16 extra,
        address creator,
        address[] calldata exemptions,
        uint160 initialPrice
    ) external {
        if (msg.sender != factory) revert Unauthorized();
        bytes32 id = PoolId.unwrap(PoolIdLibrary.toId(key));
        if (
            pools[id].token != address(0) || exemptions.length > 64 || creator == address(0) || token == quote
                || extra > 900 || address(key.hooks) != address(this) || key.fee != 0
                || (key.tickSpacing != 200 && key.tickSpacing != 1)
                || Currency.unwrap(key.currency0) >= Currency.unwrap(key.currency1)
        ) revert Invalid();
        bool token0 = Currency.unwrap(key.currency0) == token;
        if (
            (token0 ? Currency.unwrap(key.currency1) : Currency.unwrap(key.currency0)) != quote
                || (!token0 && Currency.unwrap(key.currency1) != token)
        ) revert Invalid();
        pools[id] = Config(token, quote, uint64(block.timestamp), extra, token0, false, initialPrice);
        exempt[id][creator] = true;
        emit ExemptionRegistered(id, creator);
        for (uint256 i; i < exemptions.length; i++) {
            address wallet = exemptions[i];
            if (wallet == address(0)) revert Invalid();
            if (!exempt[id][wallet]) {
                exempt[id][wallet] = true;
                emit ExemptionRegistered(id, wallet);
            }
        }
        emit LaunchPolicy(id, token, quote, extra, uint64(block.timestamp), uint8(PairFeeMath.SNIPE_SECONDS));
    }

    function beforeInitialize(address sender, PoolKey calldata key, uint160 sqrtPriceX96) external returns (bytes4) {
        if (msg.sender != address(manager) || sender != factory) revert Unauthorized();
        Config storage p = pools[PoolId.unwrap(PoolIdLibrary.toId(key))];
        if (p.token == address(0) || p.initialized || p.initialPrice != sqrtPriceX96) revert Invalid();
        p.initialized = true;
        return IHooks.beforeInitialize.selector;
    }

    function prepareGraduation(bytes32 id, uint160 price) external {
        if (msg.sender != factory) revert Unauthorized();
        Config storage p = pools[id];
        if (p.token == address(0) || !p.initialized || active[id] || graduationPrice[id] != 0 || price == 0) {
            revert Invalid();
        }
        graduationPrice[id] = price;
    }

    function beforeAddLiquidity(
        address sender,
        PoolKey calldata key,
        IPoolManager.ModifyLiquidityParams calldata,
        bytes calldata
    ) external view returns (bytes4) {
        if (msg.sender != address(manager)) revert Unauthorized();
        bytes32 id = PoolId.unwrap(key.toId());
        if ((!active[id] || (curveThreshold[id] != 0 && !curveGraduated[id])) && !_seeding(sender)) {
            revert Unauthorized();
        }
        return IHooks.beforeAddLiquidity.selector;
    }

    /// @dev The locker adds launch liquidity itself, or through Uniswap's position manager, which mints the launch
    /// position as an NFT owned by the burn address. The position manager is accepted only while the locker is seeding.
    function _seeding(address sender) private view returns (bool) {
        address locker = IPairLockerFactory(factory).locker();
        if (sender == locker) return true;
        IPairPositionSeeder seeder = IPairPositionSeeder(locker);
        return sender != address(0) && sender == seeder.positions() && seeder.seeding();
    }

    function registerV4Curve(bytes32 id, uint256 threshold) external {
        if (msg.sender != factory) revert Unauthorized();
        if (pools[id].token == address(0) || active[id] || curveThreshold[id] != 0 || threshold == 0) revert Invalid();
        curveThreshold[id] = threshold;
    }

    function activatePool(bytes32 id) external {
        if (msg.sender != factory) revert Unauthorized();
        if (!pools[id].initialized || active[id]) revert Invalid();
        active[id] = true;
        delete graduationPrice[id];
    }

    function currentFees(bytes32 id, address account, bool buy)
        external
        view
        returns (uint16 normal, uint16 bonus, uint16 total)
    {
        Config storage p = pools[id];
        if (p.token == address(0)) revert Invalid();
        // The only exemption is the launcher's own first buy, in the launch transaction (see beforeSwap).
        return PairFeeMath.rates(
            p.creatorTaxBps,
            block.timestamp - p.launchedAt,
            buy,
            buy && block.timestamp < uint256(p.launchedAt) + 3 && exempt[id][account]
        );
    }

    function _isExempt(bytes32 id, address sender, IPoolManager.SwapParams calldata params)
        private
        view
        returns (bool)
    {
        if (sender == router) {
            return exempt[id][IPairExemptionContext(router).authenticatedPayer(id, params)];
        }
        if (sender == UNIVERSAL_ROUTER && sender.codehash == UNIVERSAL_CODE_HASH) {
            return exempt[id][IUniversalPayerContext(sender).msgSender()];
        }
        // Unknown routers still trade. Their hookData cannot prove who paid or receives
        // the tokens, so no bearer permit or self-reported identity grants a discount.
        return false;
    }

    function beforeSwap(
        address sender,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        bytes calldata data
    ) external returns (bytes4, BeforeSwapDelta, uint24) {
        if (msg.sender != address(manager)) revert Unauthorized();
        if (swapping) revert ReentrantSwap();
        swapping = true;
        bytes32 id = PoolId.unwrap(PoolIdLibrary.toId(key));
        Config storage p = pools[id];
        if (!active[id]) {
            // Only the factory can align an empty pool immediately before seeding it.
            if (
                sender != factory || graduationPrice[id] == 0 || params.amountSpecified != -1
                    || params.sqrtPriceLimitX96 != graduationPrice[id]
            ) revert Unauthorized();
            cached.hash = keccak256(abi.encode(sender, id, params, data));
            return (IHooks.beforeSwap.selector, toBeforeSwapDelta(0, 0), 0);
        }
        if (params.amountSpecified == 0 || params.amountSpecified == type(int256).min) revert Invalid();
        bool buy = params.zeroForOne != p.token0;
        bool discounted = buy && block.timestamp < uint256(p.launchedAt) + 3 && _isExempt(id, sender, params);
        (, uint16 bonus, uint16 rate) =
            PairFeeMath.rates(p.creatorTaxBps, block.timestamp - p.launchedAt, buy, discounted);
        bool quoteSpecified = (params.amountSpecified < 0) == buy;
        uint256 fee;
        if (quoteSpecified) {
            fee = params.amountSpecified < 0
                ? PairFeeMath.fromGross(uint256(-params.amountSpecified), rate)
                : PairFeeMath.onTop(uint256(params.amountSpecified), rate);
        }
        if (fee > uint256(uint128(type(int128).max))) revert AmountTooLarge();
        cached = SwapCache(keccak256(abi.encode(sender, id, params, data)), fee, rate, bonus, buy, quoteSpecified);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(int128(uint128(fee)), 0), 0);
    }

    function afterSwap(
        address sender,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        BalanceDelta delta,
        bytes calldata data
    ) external returns (bytes4, int128) {
        if (msg.sender != address(manager)) revert Unauthorized();
        bytes32 id = PoolId.unwrap(PoolIdLibrary.toId(key));
        SwapCache memory s = cached;
        if (!swapping || s.hash != keccak256(abi.encode(sender, id, params, data))) revert Invalid();
        Config storage p = pools[id];
        if (!active[id]) {
            if (sender != factory || graduationPrice[id] != params.sqrtPriceLimitX96 || BalanceDelta.unwrap(delta) != 0)
            {
                revert Invalid();
            }
            delete cached;
            swapping = false;
            return (IHooks.afterSwap.selector, 0);
        }
        int128 q = p.token0 ? delta.amount1() : delta.amount0();
        int128 t = p.token0 ? delta.amount0() : delta.amount1();
        if ((s.buy && (q >= 0 || t <= 0)) || (!s.buy && (q <= 0 || t >= 0))) revert Invalid();
        uint256 quoteAmount = uint256(q < 0 ? -int256(q) : int256(q));
        uint256 fee = s.specifiedFee;
        if (s.quoteSpecified) {
            uint256 expected = s.buy ? uint256(-params.amountSpecified) - fee : uint256(params.amountSpecified) + fee;
            // A fixed specified delta cannot be repriced after a partial fill. Fail atomically, never overcharge.
            if (quoteAmount != expected) revert PartialQuoteFillUnsupported();
        } else {
            fee = s.buy ? PairFeeMath.onTop(quoteAmount, s.rate) : PairFeeMath.fromGross(quoteAmount, s.rate);
        }
        if (fee > uint256(uint128(type(int128).max))) revert AmountTooLarge();
        if (fee != 0) {
            (uint256 platform, uint256 creator, uint256 bonus) = PairFeeMath.split(fee, p.creatorTaxBps, s.bonus);
            // Quote-backed claims settle alongside the swap, including a new pool's first buy.
            manager.mint(address(vault), uint256(uint160(p.quote)), fee);
            vault.credit(id, platform, creator, bonus);
        }
        emit PairSwap(id, sender, s.buy, uint256(t < 0 ? -int256(t) : int256(t)), quoteAmount, fee, s.rate, s.bonus);
        uint256 threshold = curveThreshold[id];
        if (threshold != 0 && !curveGraduated[id]) {
            // A sell pays out only quote that earlier buys put in, so this never floors in practice. Flooring at zero
            // keeps the counter from ever being able to revert a sell.
            uint256 counted = curveQuote[id];
            curveQuote[id] = s.buy ? counted + quoteAmount : (quoteAmount < counted ? counted - quoteAmount : 0);
            if (curveQuote[id] >= threshold) {
                curveGraduated[id] = true;
                IPairV4Graduation(factory).graduateV4(p.token);
            }
        }
        delete cached;
        swapping = false;
        return (IHooks.afterSwap.selector, s.quoteSpecified ? int128(0) : int128(uint128(fee)));
    }
}
