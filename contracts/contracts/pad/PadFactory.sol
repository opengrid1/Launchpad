// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

import {PadMath} from "./PadMath.sol";
import {Mods, SinkKind, Sink, PoolCfg, IPadHook, IPadBank, IWETH} from "./PadTypes.sol";

interface ICoinDeployer {
    function deploy(string calldata name, string calldata symbol, string calldata uri, address bank, address tracker)
        external
        returns (address);
}

interface IFloorReg {
    function register(address coin, address quote, bool loansOn) external;
}

interface IHolderReg {
    function register(address coin, address quote, address[] calldata noShare, bytes calldata config) external;
}

interface IVestReg {
    function register(PoolId id, address quote, address creator, bytes calldata config) external;
}

interface IEvolveReg {
    function register(PoolId id, address decider, bytes calldata data, address[] calldata plugins, uint16[] calldata shares) external;
}

interface IDaoReg {
    function register(PoolId id, address coin, bytes calldata data) external;
}

interface IPriceFeed {
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
    function decimals() external view returns (uint8);
}

interface IBankBps {
    function PLATFORM_BPS() external view returns (uint16);
}

/// @title PadFactory
/// @notice Launches a coin in one transaction: the token (1B supply), its
///         Uniswap v4 pool on the shared PadHook, the whole supply as
///         single-sided liquidity, the chosen modules, and an optional dev buy.
///
///         Liquidity is held by this contract. It is NOT locked: the platform
///         admin can remove a coin's launch liquidity with `collect`.
///
///         Platform admin (immutable, survives an ownership renounce):
///           pause / resume          new launches only; trading keeps running
///           setFeeRecipient         where every coin's platform share is pushed
///           setQuoteAsset           approve, price or retire a pair asset
///           collect                 remove launch liquidity to a chosen wallet
///           setPluginHalted         switch a faulty plugin off; pools trade on
///         Anyone: pushPlatformFees, to the fee recipient only.
contract PadFactory is Ownable, ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 private constant TOTAL_SUPPLY_WHOLE = 1_000_000_000;
    int24 public constant TICK_SPACING = 60;
    uint24 public constant LP_FEE = 0;
    uint256 public constant FEED_MAX_AGE = 1 days;

    /// @notice Opening market cap in USD (8 decimals).
    uint256 public immutable INITIAL_MARKET_CAP_USD_8;
    /// @notice Flat fee per launch, in ETH, sent to the fee recipient.
    uint256 public immutable LAUNCH_FEE;

    IPoolManager public immutable poolManager;
    IPadHook public immutable hook;
    IPadBank public immutable bank;
    address public immutable weth;
    ICoinDeployer public immutable coinDeployer;
    address public immutable floorVault;
    address public immutable holderVault;
    address public immutable buybackVault;
    address public immutable evolve;
    address public immutable dao;
    address public immutable admin;

    /// @notice The router coins trade through (set once).
    address public converter;
    address public feeRecipient;
    bool public launchesPaused;

    struct Deps {
        IPoolManager poolManager;
        IPadHook hook;
        IPadBank bank;
        address weth;
        ICoinDeployer coinDeployer;
        address floorVault;
        address holderVault;
        address buybackVault;
        address evolve;
        address dao;
        uint256 wethUsd8; // ETH price on file at deployment
        address wethFeed; // ETH/USD feed, or zero
    }

    struct QuoteAsset {
        bool approved;
        bool listed;
        uint256 usd8;
        address feed;
    }

    struct Listing {
        address creator;
        address pair;
        uint32 modules;
        uint64 createdAt;
        bytes32 poolId;
    }

    struct Position {
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
    }

    struct SinkInit {
        uint8 kind;
        uint16 bps;
    }

    struct PluginInit {
        uint32 module; // one Mods bit
        uint16 potBps; // its share of the hook pot (of Evolve's fee on Evolve coins)
        bytes data;
    }

    struct LaunchParams {
        string name;
        string symbol;
        string metadataURI;
        address quote;
        uint32 modules; // built-in modules; plugin modules come from `plugins`
        uint16 hookTaxBps;
        uint16 dynMaxBps;
        uint16 dynSigmaBps;
        uint16 snipeBps;
        uint32 snipeWindow;
        uint16 maxTxBps;
        SinkInit[] sinks;
        PluginInit[] plugins;
        bytes vesting;
        bytes airdrop;
        bytes evolve;
        bytes dao;
        uint256 devBuy; // in the quote asset
    }

    mapping(address => QuoteAsset) public quoteAssets;
    address[] public quoteList;
    mapping(uint32 module => address) public pluginOf;
    mapping(address => bool) public isListedPlugin;
    mapping(address token => Listing) public listings;
    mapping(address token => Position) public positions;
    address[] public allTokens;
    mapping(address creator => address[]) internal _tokensByCreator;

    event Launched(address indexed token, address indexed creator, address indexed pair, uint32 modules, bytes32 poolId);
    event DevBuy(address indexed token, address indexed creator, uint256 quoteIn, uint256 tokensOut);
    event QuoteAssetSet(address indexed asset, bool approved, uint256 usd8, address feed);
    event FeeRecipientSet(address indexed recipient);
    event LaunchesPausedSet(bool paused);
    event Collected(address indexed token, uint128 liquidityRemoved, uint256 tokenAmount, uint256 pairAmount, address indexed recipient);

    error LaunchesPaused();
    error InvalidParams();
    error PairNotAllowed();
    error BadValue();
    error BadPlugin();
    error NotProtocolAdmin();
    error AlreadySet();

    modifier onlyProtocolAdmin() {
        if (msg.sender != admin) revert NotProtocolAdmin();
        _;
    }

    constructor(
        address owner_,
        address admin_,
        Deps memory d,
        address feeRecipient_,
        uint256 startMcapUsd8_,
        uint256 launchFee_,
        uint32[] memory pluginModules,
        address[] memory pluginAddrs
    ) Ownable(owner_) {
        require(admin_ != address(0) && feeRecipient_ != address(0) && startMcapUsd8_ > 0, "params");
        require(pluginModules.length == pluginAddrs.length, "plugins");
        admin = admin_;
        poolManager = d.poolManager;
        hook = d.hook;
        bank = d.bank;
        weth = d.weth;
        coinDeployer = d.coinDeployer;
        floorVault = d.floorVault;
        holderVault = d.holderVault;
        buybackVault = d.buybackVault;
        evolve = d.evolve;
        dao = d.dao;
        feeRecipient = feeRecipient_;
        INITIAL_MARKET_CAP_USD_8 = startMcapUsd8_;
        LAUNCH_FEE = launchFee_;
        // ETH is a pair asset from the start; the admin can re-price it, never retire it
        require(d.wethUsd8 > 0 || d.wethFeed != address(0), "eth price");
        quoteAssets[d.weth] = QuoteAsset({approved: true, listed: true, usd8: d.wethUsd8, feed: d.wethFeed});
        quoteList.push(d.weth);
        for (uint256 i = 0; i < pluginModules.length; i++) {
            pluginOf[pluginModules[i]] = pluginAddrs[i];
            isListedPlugin[pluginAddrs[i]] = true;
        }
    }

    // ---------------------------------------------------------------------
    // Platform admin
    // ---------------------------------------------------------------------

    function pause() external onlyProtocolAdmin {
        launchesPaused = true;
        emit LaunchesPausedSet(true);
    }

    function resume() external onlyProtocolAdmin {
        launchesPaused = false;
        emit LaunchesPausedSet(false);
    }

    function setFeeRecipient(address recipient) external onlyProtocolAdmin {
        if (recipient == address(0)) revert InvalidParams();
        feeRecipient = recipient;
        emit FeeRecipientSet(recipient);
    }

    /// @notice Approve, re-price or retire a pair asset. A Chainlink-style feed,
    ///         when set and fresh, overrides the USD price on file. Retiring stops
    ///         new launches on the asset; existing coins keep trading. ETH cannot
    ///         be retired.
    function setQuoteAsset(address asset, bool approved, uint256 usd8, address feed) external onlyProtocolAdmin {
        if (asset == address(0) || asset.code.length == 0) revert InvalidParams();
        if (approved && usd8 == 0 && feed == address(0)) revert InvalidParams();
        if (!approved && asset == weth) revert InvalidParams();
        QuoteAsset storage q = quoteAssets[asset];
        if (!q.listed) {
            q.listed = true;
            quoteList.push(asset);
        }
        q.approved = approved;
        q.usd8 = usd8;
        q.feed = feed;
        emit QuoteAssetSet(asset, approved, usd8, feed);
    }

    function setPluginHalted(address plugin, bool isHalted) external onlyProtocolAdmin {
        hook.setHalted(plugin, isHalted);
    }

    /// @notice One-time wiring of the trading router, by the owner.
    function setConverter(address converter_) external onlyOwner {
        if (converter != address(0) || converter_ == address(0)) revert AlreadySet();
        converter = converter_;
    }

    /// @notice Send each coin's waiting platform share to the fee recipient.
    ///         Anyone can call it; the destination cannot be chosen.
    function pushPlatformFees(address[] calldata coins) external {
        bank.pushPlatformFees(coins, feeRecipient);
    }

    function claimPlatformFees(address coin) external {
        address[] memory coins = new address[](1);
        coins[0] = coin;
        bank.pushPlatformFees(coins, feeRecipient);
    }

    /// @notice Remove `liquidityBps` of a coin's launch liquidity and send the
    ///         coins and the pair asset to `recipient`. Platform admin only.
    ///         Not reversible; trading on an emptied pool stops working.
    function collect(address token, uint16 liquidityBps, address recipient)
        external
        onlyProtocolAdmin
        nonReentrant
        returns (uint256 tokenAmount, uint256 pairAmount)
    {
        if (liquidityBps == 0 || liquidityBps > 10_000 || recipient == address(0)) revert InvalidParams();
        Position storage pos = positions[token];
        uint128 held = pos.liquidity;
        uint128 removed = uint128((uint256(held) * liquidityBps) / 10_000);
        if (removed == 0) revert InvalidParams();
        pos.liquidity = held - removed;

        PoolKey memory key = poolKeyOf(token);
        bool tokenIs0 = Currency.unwrap(key.currency0) == token;
        bytes memory res = poolManager.unlock(
            abi.encode(uint8(1), abi.encode(key, pos.tickLower, pos.tickUpper, removed, recipient, tokenIs0))
        );
        (tokenAmount, pairAmount) = abi.decode(res, (uint256, uint256));
        hook.setLaunchLiquidity(key.toId(), pos.liquidity);
        emit Collected(token, removed, tokenAmount, pairAmount, recipient);
    }

    // ---------------------------------------------------------------------
    // Launch
    // ---------------------------------------------------------------------

    function launch(LaunchParams calldata p) external payable nonReentrant returns (address token, bytes32 poolId) {
        if (launchesPaused) revert LaunchesPaused();
        if (bytes(p.name).length == 0 || bytes(p.symbol).length == 0) revert InvalidParams();
        if (!quoteAssets[p.quote].approved) revert PairNotAllowed();
        if (msg.value != LAUNCH_FEE + (p.quote == weth ? p.devBuy : 0)) revert BadValue();

        (uint32 modules, address[] memory plugins, bytes[] memory plugData, uint16[] memory plugBps) = _modules(p);
        token = coinDeployer.deploy(
            p.name, p.symbol, p.metadataURI, address(bank), modules & Mods.HOLDER_AIRDROP != 0 ? holderVault : address(0)
        );

        bool tokenIs0 = token < p.quote;
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(tokenIs0 ? token : p.quote),
            currency1: Currency.wrap(tokenIs0 ? p.quote : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        PoolId id = key.toId();
        poolId = PoolId.unwrap(id);

        PoolCfg memory cfg = _seed(p, key, token, tokenIs0, modules);
        hook.configure(key, cfg, plugins, plugData);

        bool evo = modules & Mods.EVOLVE != 0;
        bank.register(key, cfg, evo ? new Sink[](0) : _sinks(p, plugins, plugBps, modules));
        _registerVaults(p, id, token, modules);
        if (evo) {
            if (p.sinks.length != 0) revert InvalidParams();
            bool isDao = modules & Mods.DAO != 0;
            IEvolveReg(evolve).register(id, isDao ? dao : msg.sender, p.evolve, plugins, plugBps);
            if (isDao) IDaoReg(dao).register(id, token, p.dao);
        }

        listings[token] =
            Listing({creator: msg.sender, pair: p.quote, modules: modules, createdAt: uint64(block.timestamp), poolId: poolId});
        allTokens.push(token);
        _tokensByCreator[msg.sender].push(token);
        emit Launched(token, msg.sender, p.quote, modules, poolId);

        if (LAUNCH_FEE > 0) {
            (bool ok,) = feeRecipient.call{value: LAUNCH_FEE}("");
            require(ok, "launch fee");
        }
        if (p.devBuy > 0) _devBuy(p, key, token, tokenIs0);
    }

    /// @dev Built-in module bits, plus one bit per plugin picked. A sink implies its module.
    function _modules(LaunchParams calldata p)
        private
        view
        returns (uint32 modules, address[] memory plugins, bytes[] memory data, uint16[] memory bps)
    {
        modules = p.modules & ~Mods.PLUGIN_MASK;
        if (modules & Mods.LOAN != 0) modules |= Mods.BACKED_FLOOR;
        if (modules & Mods.DAO != 0) modules |= Mods.EVOLVE;
        if (modules & Mods.EVOLVE != 0) modules |= Mods.HOLDER_AIRDROP;
        for (uint256 i = 0; i < p.sinks.length; i++) {
            uint8 k = p.sinks[i].kind;
            if (k == SinkKind.BURN) modules |= Mods.AUTO_BURN;
            else if (k == SinkKind.DEEPEN) modules |= Mods.DEEPEN_LPS;
            else if (k == SinkKind.FLOOR) modules |= Mods.BACKED_FLOOR;
            else if (k == SinkKind.AIRDROP) modules |= Mods.HOLDER_AIRDROP;
            else if (k == SinkKind.CREATOR) modules |= Mods.HOOK_TO_CREATOR;
            else revert InvalidParams();
        }
        uint256 n = p.plugins.length;
        plugins = new address[](n);
        data = new bytes[](n);
        bps = new uint16[](n);
        for (uint256 i = 0; i < n; i++) {
            uint32 bit = p.plugins[i].module;
            address a = pluginOf[bit];
            if (a == address(0) || bit & Mods.PLUGIN_MASK == 0 || modules & bit != 0) revert BadPlugin();
            modules |= bit;
            plugins[i] = a;
            data[i] = p.plugins[i].data;
            bps[i] = p.plugins[i].potBps;
        }
    }

    function _sinks(LaunchParams calldata p, address[] memory plugins, uint16[] memory plugBps, uint32 modules)
        private
        pure
        returns (Sink[] memory sinks)
    {
        uint256 n = p.sinks.length;
        for (uint256 i = 0; i < plugins.length; i++) {
            if (plugBps[i] != 0) n++;
        }
        sinks = new Sink[](n);
        uint256 j;
        for (uint256 i = 0; i < p.sinks.length; i++) {
            sinks[j++] = Sink({kind: p.sinks[i].kind, bps: p.sinks[i].bps, target: address(0)});
        }
        bool taxed = modules & (Mods.FIXED_FEES | Mods.DYNAMIC_FEES) != 0;
        for (uint256 i = 0; i < plugins.length; i++) {
            // Velocity pays its buy rebates from a fixed 10% of the hook pot
            if (p.plugins[i].module == Mods.VELOCITY_FEE && taxed && plugBps[i] != 1_000) revert BadPlugin();
            if (plugBps[i] != 0) sinks[j++] = Sink({kind: SinkKind.PLUGIN, bps: plugBps[i], target: plugins[i]});
        }
        // a funded pot needs a 100% destination
        bool funded = taxed || modules & (Mods.CREATOR_TO_HOOK | Mods.VELOCITY_FEE) != 0;
        if (funded && n == 0) revert InvalidParams();
    }

    /// @dev Deploys nothing: initializes the pool at the opening price and adds
    ///      the whole supply as single-sided liquidity above it.
    function _seed(LaunchParams calldata p, PoolKey memory key, address token, bool tokenIs0, uint32 modules)
        private
        returns (PoolCfg memory cfg)
    {
        uint256 usd = quoteUsd8(p.quote);
        if (usd == 0) revert PairNotAllowed();
        uint256 priceQ = Math.mulDiv(INITIAL_MARKET_CAP_USD_8, 10 ** _decimals(p.quote), TOTAL_SUPPLY_WHOLE * usd);
        if (priceQ == 0) revert InvalidParams();
        (uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper) = _initialPosition(tokenIs0, priceQ);
        poolManager.initialize(key, sqrtPriceX96);

        uint160 a = TickMath.getSqrtPriceAtTick(tickLower);
        uint160 b = TickMath.getSqrtPriceAtTick(tickUpper);
        uint128 liquidity = tokenIs0
            ? LiquidityAmounts.getLiquidityForAmount0(a, b, TOTAL_SUPPLY)
            : LiquidityAmounts.getLiquidityForAmount1(a, b, TOTAL_SUPPLY);
        positions[token] = Position({tickLower: tickLower, tickUpper: tickUpper, liquidity: liquidity});
        poolManager.unlock(abi.encode(uint8(0), abi.encode(key, tickLower, tickUpper, liquidity)));

        int24 tick = TickMath.getTickAtSqrtPrice(sqrtPriceX96);
        cfg = PoolCfg({
            coin: token,
            quote: p.quote,
            creator: msg.sender,
            coinIs0: tokenIs0,
            launchedAt: uint40(block.timestamp),
            modules: modules,
            hookTaxBps: p.hookTaxBps,
            dynMaxBps: p.dynMaxBps,
            dynSigmaBps: p.dynSigmaBps,
            snipeBps: p.snipeBps,
            snipeWindow: p.snipeWindow,
            maxTxBps: p.maxTxBps,
            tickLower: tickLower,
            tickUpper: tickUpper,
            launchTick: tokenIs0 ? tick : -tick,
            liquidity: liquidity
        });
    }

    function _registerVaults(LaunchParams calldata p, PoolId id, address token, uint32 modules) private {
        if (modules & Mods.BACKED_FLOOR != 0) IFloorReg(floorVault).register(token, p.quote, modules & Mods.LOAN != 0);
        if (modules & Mods.HOLDER_AIRDROP != 0) {
            address[] memory noShare = new address[](5);
            noShare[0] = address(poolManager);
            noShare[1] = address(this);
            noShare[2] = address(bank);
            noShare[3] = address(hook);
            noShare[4] = floorVault;
            IHolderReg(holderVault).register(token, p.quote, noShare, p.airdrop);
        }
        if (modules & Mods.BUYBACK_VESTING != 0) IVestReg(buybackVault).register(id, p.quote, msg.sender, p.vesting);
    }

    /// @dev The creator's buy, inside the launch, so nobody can trade first. It
    ///      pays the base fee and the hook tax, but no anti-snipe tax and meets
    ///      no gate or size cap.
    function _devBuy(LaunchParams calldata p, PoolKey memory key, address token, bool tokenIs0) private {
        if (p.quote == weth) IWETH(weth).deposit{value: p.devBuy}();
        else IERC20(p.quote).safeTransferFrom(msg.sender, address(this), p.devBuy);
        bytes memory r = poolManager.unlock(abi.encode(uint8(2), abi.encode(key, p.devBuy, tokenIs0, msg.sender)));
        uint256 out = abi.decode(r, (uint256));
        IERC20(token).safeTransfer(msg.sender, out);
        emit DevBuy(token, msg.sender, p.devBuy, out);
    }

    // ---------------------------------------------------------------------
    // PoolManager callbacks
    // ---------------------------------------------------------------------

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pool manager");
        (uint8 action, bytes memory payload) = abi.decode(data, (uint8, bytes));

        if (action == 0) {
            (PoolKey memory key, int24 tickLower, int24 tickUpper, uint128 liquidity) =
                abi.decode(payload, (PoolKey, int24, int24, uint128));
            (BalanceDelta delta,) = poolManager.modifyLiquidity(
                key,
                ModifyLiquidityParams({tickLower: tickLower, tickUpper: tickUpper, liquidityDelta: int256(uint256(liquidity)), salt: bytes32(0)}),
                ""
            );
            _settleNeg(key.currency0, delta.amount0());
            _settleNeg(key.currency1, delta.amount1());
            return "";
        }

        if (action == 2) {
            (PoolKey memory k, uint256 amountIn, bool tokenIs0, address buyer) =
                abi.decode(payload, (PoolKey, uint256, bool, address));
            bool zeroForOne = !tokenIs0; // sell the pair asset for the coin
            BalanceDelta d = poolManager.swap(
                k,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(amountIn),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                abi.encode(buyer)
            );
            _settleNeg(k.currency0, d.amount0());
            _settleNeg(k.currency1, d.amount1());
            uint256 out = _takePositive(tokenIs0 ? k.currency0 : k.currency1, tokenIs0 ? d.amount0() : d.amount1(), address(this));
            return abi.encode(out);
        }

        (PoolKey memory key1, int24 lower, int24 upper, uint128 removed, address recipient, bool tokenIsCurrency0) =
            abi.decode(payload, (PoolKey, int24, int24, uint128, address, bool));
        (BalanceDelta delta1,) = poolManager.modifyLiquidity(
            key1,
            ModifyLiquidityParams({tickLower: lower, tickUpper: upper, liquidityDelta: -int256(uint256(removed)), salt: bytes32(0)}),
            ""
        );
        uint256 amt0 = _takePositive(key1.currency0, delta1.amount0(), recipient);
        uint256 amt1 = _takePositive(key1.currency1, delta1.amount1(), recipient);
        return tokenIsCurrency0 ? abi.encode(amt0, amt1) : abi.encode(amt1, amt0);
    }

    function _settleNeg(Currency currency, int128 amount) internal {
        if (amount >= 0) return;
        poolManager.sync(currency);
        IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), uint256(uint128(-amount)));
        poolManager.settle();
    }

    function _takePositive(Currency currency, int128 amount, address to) internal returns (uint256 value) {
        if (amount <= 0) return 0;
        value = uint256(uint128(amount));
        poolManager.take(currency, to, value);
    }

    // ---------------------------------------------------------------------
    // Pricing
    // ---------------------------------------------------------------------

    /// @notice USD price of a pair asset, 8 decimals: the feed when set and fresh,
    ///         else the price on file.
    function quoteUsd8(address asset) public view returns (uint256) {
        QuoteAsset storage q = quoteAssets[asset];
        if (q.feed != address(0)) {
            try IPriceFeed(q.feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
                if (answer > 0 && updatedAt + FEED_MAX_AGE >= block.timestamp) {
                    try IPriceFeed(q.feed).decimals() returns (uint8 d) {
                        return d >= 8 ? uint256(answer) / 10 ** (d - 8) : uint256(answer) * 10 ** (8 - d);
                    } catch {}
                }
            } catch {}
        }
        return q.usd8;
    }

    function ethUsd8() external view returns (uint256) {
        return quoteUsd8(weth);
    }

    function _decimals(address token) internal view returns (uint8) {
        try IERC20Metadata(token).decimals() returns (uint8 d) {
            return d;
        } catch {
            return 18;
        }
    }

    function _initialPosition(bool tokenIsCurrency0, uint256 priceQ)
        internal
        pure
        returns (uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper)
    {
        uint160 target = tokenIsCurrency0
            ? uint160(Math.sqrt(Math.mulDiv(priceQ, 1 << 192, 1e18)))
            : uint160(Math.sqrt(Math.mulDiv(1e18, 1 << 192, priceQ)));
        int24 aligned = PadMath.alignDown(TickMath.getTickAtSqrtPrice(target), TICK_SPACING);
        int24 minTick = (TickMath.MIN_TICK / TICK_SPACING) * TICK_SPACING;
        int24 maxTick = (TickMath.MAX_TICK / TICK_SPACING) * TICK_SPACING;
        if (tokenIsCurrency0) {
            sqrtPriceX96 = TickMath.getSqrtPriceAtTick(aligned);
            tickLower = aligned + TICK_SPACING;
            tickUpper = maxTick;
        } else {
            sqrtPriceX96 = TickMath.getSqrtPriceAtTick(aligned + TICK_SPACING);
            tickLower = minTick;
            tickUpper = aligned + TICK_SPACING;
        }
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function PLATFORM_BPS() external view returns (uint16) {
        return IBankBps(address(bank)).PLATFORM_BPS();
    }

    function totalTokens() external view returns (uint256) {
        return allTokens.length;
    }

    function tokensByCreator(address creator) external view returns (address[] memory) {
        return _tokensByCreator[creator];
    }

    function quoteCount() external view returns (uint256) {
        return quoteList.length;
    }

    function poolKeyOf(address token) public view returns (PoolKey memory key) {
        address pair = listings[token].pair;
        if (pair == address(0)) revert InvalidParams();
        bool tokenIs0 = token < pair;
        key = PoolKey({
            currency0: Currency.wrap(tokenIs0 ? token : pair),
            currency1: Currency.wrap(tokenIs0 ? pair : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    /// @notice Live pool price for a coin: sqrtPriceX96, the coin's side and the pair's decimals.
    function poolSpot(address token) external view returns (uint160 sqrtPriceX96, bool tokenIsCurrency0, uint8 pairDecimals) {
        address pair = listings[token].pair;
        if (pair == address(0)) revert InvalidParams();
        tokenIsCurrency0 = token < pair;
        pairDecimals = _decimals(pair);
        (sqrtPriceX96,,,) = poolManager.getSlot0(poolKeyOf(token).toId());
    }
}
