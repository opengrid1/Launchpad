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
    struct Init {
        string name;
        string symbol;
        string uri;
        address factory;
        address bank;
        address tracker;
        address poolManager;
        address hook;
        bool poolOnly;
    }

    function deploy(Init calldata i) external returns (address);
}

interface IPadLp {
    function seed(PoolKey calldata key, int24 tickLower, int24 tickUpper, uint128 liquidity, address coin, uint256 amount, uint256 unlockAt)
        external
        returns (uint256 tokenId, uint128 left);
    function remove(PoolKey calldata key, uint256 tokenId, uint128 liquidity) external returns (uint256 amount0, uint256 amount1);
    function positionOwner() external view returns (address);
}

interface IPoolOnlyCoin {
    function disablePoolOnly() external;
}

interface IFloorReg {
    function register(address coin, address quote, bool loansOn) external;
}

interface IHolderReg {
    function register(address coin, address[] calldata quotes, address[] calldata noShare, bytes calldata config) external;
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
///         Liquidity is held by the factory. This base has no function that takes
///         it out again; `PadFactory` below adds a lock and the admin's recovery.
///
///         A coin can launch on one pair, or on 2 to 5 pairs at once: each pair
///         is its own pool with the same modules, and the supply is split
///         between them in the shares the creator sets.
///
///         Platform admin (immutable, survives an ownership renounce):
///           pause / resume          new launches only; trading keeps running
///           setFeeRecipient         where every coin's platform share is pushed
///           setQuoteAsset           approve, price or retire a pair asset
///           setPluginHalted         switch a faulty plugin off; pools trade on
///           disablePoolOnly         switch a coin's pool-only rule off, for good
///         Anyone: pushPlatformFees, to the fee recipient only.
abstract contract PadFactoryBase is Ownable, ReentrancyGuard, IUnlockCallback {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 private constant TOTAL_SUPPLY_WHOLE = 1_000_000_000;
    int24 public constant TICK_SPACING = 60;
    uint24 public constant LP_FEE = 0;
    uint256 public constant FEED_MAX_AGE = 1 days;
    uint256 public constant MAX_MARKETS = 5;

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
        address lp; // keeper of launch positions as locked position NFTs, or zero to hold them here
        uint32 minLpLock; // the shortest lock the admin may set, in seconds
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

    struct Market {
        address quote;
        uint16 supplyBps; // share of the 1B supply seeded on this pair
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
        address quote; // the pair asset, or the first market's on a multi-pair launch
        Market[] markets; // empty for one pair; 2 to 5 entries adding to 10_000 for several
        uint32 modules; // built-in modules; plugin modules come from `plugins`
        uint16 hookTaxBps;
        uint16 dynMaxBps;
        uint16 dynSigmaBps;
        uint16 snipeBps;
        uint32 snipeWindow;
        uint16 maxTxBps;
        uint24 maxTxLiftTicks; // how far above the launch price Max Tx lifts, in ticks; 0 = never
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
    mapping(address token => mapping(address quote => Position)) public marketPositions;
    mapping(address token => address[]) internal _marketsOf;
    address[] public allTokens;
    mapping(address creator => address[]) internal _tokensByCreator;

    event Launched(address indexed token, address indexed creator, address indexed pair, uint32 modules, bytes32 poolId);
    event DevBuy(address indexed token, address indexed creator, uint256 quoteIn, uint256 tokensOut);
    event QuoteAssetSet(address indexed asset, bool approved, uint256 usd8, address feed);
    event FeeRecipientSet(address indexed recipient);
    event LaunchesPausedSet(bool paused);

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
        _setQuoteAsset(asset, approved, usd8, feed);
    }

    /// @notice List the pair assets a deployment starts with, in one call. Only the deployer can call
    ///         it, and only while wiring: the deployer's ownership is renounced when wiring ends, and
    ///         from then on pair assets are the admin's alone (setQuoteAsset).
    function seedQuoteAssets(address[] calldata assets, uint256[] calldata usd8s, address[] calldata feeds)
        external
        onlyOwner
    {
        if (assets.length != usd8s.length || assets.length != feeds.length) revert InvalidParams();
        for (uint256 i = 0; i < assets.length; i++) _setQuoteAsset(assets[i], true, usd8s[i], feeds[i]);
    }

    function _setQuoteAsset(address asset, bool approved, uint256 usd8, address feed) internal {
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

    /// @notice Switch a coin's pool-only rule off if it ever breaks something.
    ///         One way: it can never be switched back on.
    function disablePoolOnly(address token) external onlyProtocolAdmin {
        IPoolOnlyCoin(token).disablePoolOnly();
    }


    // ---------------------------------------------------------------------
    // Launch
    // ---------------------------------------------------------------------

    function launch(LaunchParams calldata p) external payable nonReentrant returns (address token, bytes32 poolId) {
        if (launchesPaused) revert LaunchesPaused();
        if (bytes(p.name).length == 0 || bytes(p.symbol).length == 0) revert InvalidParams();
        uint256 n = p.markets.length; // 0: one pair, on p.quote
        if (n == 1 || n > MAX_MARKETS || (n != 0 && p.markets[0].quote != p.quote)) revert InvalidParams();
        if (msg.value != LAUNCH_FEE + (p.quote == weth ? p.devBuy : 0)) revert BadValue();

        (uint32 modules, address[] memory plugins, bytes[] memory plugData, uint16[] memory plugBps) = _modules(p);
        token = coinDeployer.deploy(
            ICoinDeployer.Init({
                name: p.name,
                symbol: p.symbol,
                uri: p.metadataURI,
                factory: address(this),
                bank: address(bank),
                tracker: modules & Mods.HOLDER_AIRDROP != 0 ? holderVault : address(0),
                poolManager: address(poolManager),
                hook: address(hook),
                poolOnly: modules & Mods.POOL_ONLY != 0
            })
        );

        bool evo = modules & Mods.EVOLVE != 0;
        if (evo && p.sinks.length != 0) revert InvalidParams();
        Sink[] memory sinks = evo ? new Sink[](0) : _sinks(p, plugins, plugBps, modules);

        // one pool per market, each seeded with its share of the supply
        address[] memory quotes = new address[](n == 0 ? 1 : n);
        PoolKey memory firstKey;
        uint256 left = TOTAL_SUPPLY;
        uint256 bpsSum;
        for (uint256 i = 0; i < quotes.length; i++) {
            address quote = n == 0 ? p.quote : p.markets[i].quote;
            if (n != 0) bpsSum += p.markets[i].supplyBps;
            uint256 amount = i + 1 == quotes.length ? left : (TOTAL_SUPPLY * p.markets[i].supplyBps) / 10_000;
            if (amount == 0 || amount > left || marketPositions[token][quote].liquidity != 0) revert InvalidParams();
            left -= amount;
            quotes[i] = quote;
            (PoolKey memory key, PoolCfg memory cfg) = _seed(p, token, quote, amount, modules);
            hook.configure(key, cfg, plugins, plugData);
            bank.register(key, cfg, sinks);
            if (modules & Mods.BUYBACK_VESTING != 0) IVestReg(buybackVault).register(key.toId(), quote, msg.sender, p.vesting);
            if (i == 0) firstKey = key;
        }
        if (n != 0 && bpsSum != 10_000) revert InvalidParams();
        _marketsOf[token] = quotes;
        _registerVaults(p, token, quotes, modules);

        PoolId id = firstKey.toId();
        poolId = PoolId.unwrap(id);
        if (evo) {
            bool isDao = modules & Mods.DAO != 0;
            IEvolveReg(evolve).register(id, isDao ? dao : msg.sender, p.evolve, plugins, plugBps);
            if (isDao) IDaoReg(dao).register(id, token, p.dao);
        }

        _afterListed(token);
        listings[token] =
            Listing({creator: msg.sender, pair: p.quote, modules: modules, createdAt: uint64(block.timestamp), poolId: poolId});
        allTokens.push(token);
        _tokensByCreator[msg.sender].push(token);
        emit Launched(token, msg.sender, p.quote, modules, poolId);

        if (LAUNCH_FEE > 0) {
            (bool ok,) = feeRecipient.call{value: LAUNCH_FEE}("");
            require(ok, "launch fee");
        }
        if (p.devBuy > 0) _devBuy(p, firstKey, token, Currency.unwrap(firstKey.currency0) == token);
    }

    /// @dev Built-in module bits, plus one bit per plugin picked. A sink implies its module.
    function _modules(LaunchParams calldata p)
        private
        view
        returns (uint32 modules, address[] memory plugins, bytes[] memory data, uint16[] memory bps)
    {
        modules = p.modules & ~(Mods.PLUGIN_MASK | Mods.MULTI_PAIR);
        if (p.markets.length > 1) modules |= Mods.MULTI_PAIR;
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
        bool funded = taxed || modules & (Mods.CREATOR_TO_HOOK | Mods.VELOCITY_FEE | Mods.JEET_TAX) != 0;
        if (funded && n == 0) revert InvalidParams();
    }

    /// @dev Initializes one market's pool at the opening price and adds its share of
    ///      the supply as single-sided liquidity above it.
    function _seed(LaunchParams calldata p, address token, address quote, uint256 amount, uint32 modules)
        private
        returns (PoolKey memory key, PoolCfg memory cfg)
    {
        if (!quoteAssets[quote].approved) revert PairNotAllowed();
        uint256 usd = quoteUsd8(quote);
        if (usd == 0) revert PairNotAllowed();
        bool tokenIs0 = token < quote;
        key = PoolKey({
            currency0: Currency.wrap(tokenIs0 ? token : quote),
            currency1: Currency.wrap(tokenIs0 ? quote : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        // raw quote units per whole coin, times 1e18: a low-decimal, high-priced asset (8-decimal BTC) is a
        // tiny fraction of one unit per coin, and a 6-decimal dollar is only 5 units, so whole units are too coarse
        uint256 priceQ = Math.mulDiv(INITIAL_MARKET_CAP_USD_8 * 1e18, 10 ** _decimals(quote), TOTAL_SUPPLY_WHOLE * usd);
        if (priceQ == 0) revert InvalidParams();
        (uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper) = _initialPosition(tokenIs0, priceQ);
        poolManager.initialize(key, sqrtPriceX96);

        uint160 a = TickMath.getSqrtPriceAtTick(tickLower);
        uint160 b = TickMath.getSqrtPriceAtTick(tickUpper);
        uint128 liquidity = tokenIs0
            ? LiquidityAmounts.getLiquidityForAmount0(a, b, amount)
            : LiquidityAmounts.getLiquidityForAmount1(a, b, amount);
        address lpOwner;
        bytes32 lpSalt;
        (liquidity, lpOwner, lpSalt) = _place(key, tickLower, tickUpper, liquidity, token, quote, amount, modules);
        marketPositions[token][quote] = Position({tickLower: tickLower, tickUpper: tickUpper, liquidity: liquidity});

        int24 tick = TickMath.getTickAtSqrtPrice(sqrtPriceX96);
        cfg = PoolCfg({
            coin: token,
            quote: quote,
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
            maxTxLiftTicks: p.maxTxLiftTicks,
            tickLower: tickLower,
            tickUpper: tickUpper,
            launchTick: tokenIs0 ? tick : -tick,
            liquidity: liquidity,
            lpOwner: lpOwner,
            lpSalt: lpSalt
        });
    }

    function _registerVaults(LaunchParams calldata p, address token, address[] memory quotes, uint32 modules) private {
        if (modules & Mods.BACKED_FLOOR != 0) IFloorReg(floorVault).register(token, quotes[0], modules & Mods.LOAN != 0);
        if (modules & Mods.HOLDER_AIRDROP != 0) {
            // contracts that only pass coins along hold no share: a router carries a
            // seller's coins while the swap releases rewards, and would keep a slice
            address[] memory noShare = new address[](6);
            noShare[0] = address(poolManager);
            noShare[1] = address(this);
            noShare[2] = address(bank);
            noShare[3] = address(hook);
            noShare[4] = floorVault;
            noShare[5] = converter;
            IHolderReg(holderVault).register(token, quotes, noShare, p.airdrop);
        }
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

        return _unlockOther(action, payload);
    }

    /// @dev Puts a launch's liquidity into its pool and says who holds the position. Here the factory holds it.
    function _place(PoolKey memory key, int24 tickLower, int24 tickUpper, uint128 liquidity, address, address, uint256, uint32)
        internal
        virtual
        returns (uint128, address, bytes32)
    {
        poolManager.unlock(abi.encode(uint8(0), abi.encode(key, tickLower, tickUpper, liquidity)));
        return (liquidity, address(this), bytes32(0));
    }

    /// @dev Called once a coin is listed, before its pools are made.
    function _afterListed(address token) internal virtual {}

    /// @dev A pool-manager callback that is neither adding launch liquidity nor the dev buy. There is none here.
    function _unlockOther(uint8, bytes memory) internal virtual returns (bytes memory) {
        revert InvalidParams();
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
        // priceQ / 1e36 is raw quote per raw coin. The second form takes the root at 128 bits and shifts,
        // because the full 192-bit product would overflow for the cheapest prices.
        uint160 target = tokenIsCurrency0
            ? uint160(Math.sqrt(Math.mulDiv(priceQ, 1 << 192, 1e36)))
            : uint160(Math.sqrt(Math.mulDiv(1e36, 1 << 128, priceQ)) << 32);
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

    /// @notice A coin's pair assets, one per market, the first one first.
    function marketsOf(address token) external view returns (address[] memory) {
        return _marketsOf[token];
    }

    /// @notice The launch position of a coin's first market.
    function positions(address token) external view returns (int24 tickLower, int24 tickUpper, uint128 liquidity) {
        Position storage pos = marketPositions[token][listings[token].pair];
        return (pos.tickLower, pos.tickUpper, pos.liquidity);
    }

    /// @notice The pool of a coin's first market.
    function poolKeyOf(address token) public view returns (PoolKey memory) {
        return poolKeyFor(token, listings[token].pair);
    }

    function poolKeyFor(address token, address pair) public view returns (PoolKey memory key) {
        Position storage pos = marketPositions[token][pair];
        if (pair == address(0) || pos.tickLower == pos.tickUpper) revert InvalidParams();
        bool tokenIs0 = token < pair;
        key = PoolKey({
            currency0: Currency.wrap(tokenIs0 ? token : pair),
            currency1: Currency.wrap(tokenIs0 ? pair : token),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }
}

/// @title PadFactory
/// @notice The factory with a lock on launch liquidity and a way for the platform admin to recover it
///         once the lock is over (`collect`, `collectMarket`). Everything else is PadFactoryBase.
///         Liquidity is NOT locked for good here: after `lpUnlockAt[coin]` the admin can remove it.
contract PadFactory is PadFactoryBase {
    using SafeERC20 for IERC20;

    /// @notice A coin's launch liquidity cannot be taken out before `lpUnlockAt[coin]`: the launch time plus
    ///         the lock in force when it launched. Nobody can shorten it for a coin already launched. After
    ///         that time the platform admin can recover it (`collect`).
    ///         A deployment made with a lock of zero has no lock at all: `lpUnlockAt` is the launch time
    ///         itself and the admin can recover launch liquidity at any moment. Such a deployment holds
    ///         the liquidity itself and cannot use a locker, so nothing on chain reads as locked.
    uint32 public immutable MIN_LP_LOCK;
    uint32 public constant MAX_LP_LOCK = 365 days;
    /// @notice The lock new launches get, in seconds.
    uint32 public lpLock;
    mapping(address => uint64) public lpUnlockAt;
    /// @notice Keeps launch positions as Uniswap v4 position NFTs in a third-party locker; zero when the
    ///         factory holds them itself. Pool-only coins are always held here.
    address public immutable lp;
    /// @notice The position NFT of a market whose liquidity `lp` keeps; zero when the factory holds it.
    mapping(address => mapping(address => uint256)) public lpTokenId;
    event Collected(address indexed token, uint128 liquidityRemoved, uint256 tokenAmount, uint256 pairAmount, address indexed recipient);
    event LpLockSet(uint32 lockSeconds);

    error LiquidityLocked();

    constructor(
        address owner_,
        address admin_,
        Deps memory d,
        address feeRecipient_,
        uint256 startMcapUsd8_,
        uint256 launchFee_,
        uint32[] memory pluginModules,
        address[] memory pluginAddrs
    ) PadFactoryBase(owner_, admin_, d, feeRecipient_, startMcapUsd8_, launchFee_, pluginModules, pluginAddrs) {
        // zero is "no lock", and only without a locker; any other lock is at least three minutes
        require(d.minLpLock == 0 ? d.lp == address(0) : (d.minLpLock >= 3 minutes && d.minLpLock <= MAX_LP_LOCK), "lock");
        MIN_LP_LOCK = d.minLpLock;
        lpLock = d.minLpLock == 0 ? 0 : (d.minLpLock > 10 minutes ? d.minLpLock : 10 minutes);
        lp = d.lp;
    }

    /// @notice Set how long the launch liquidity of coins launched from now on stays locked.
    ///         Coins already launched keep the lock they launched with.
    function setLpLock(uint32 lockSeconds) external onlyProtocolAdmin {
        if (lockSeconds < MIN_LP_LOCK || lockSeconds > MAX_LP_LOCK) revert InvalidParams();
        lpLock = lockSeconds;
        emit LpLockSet(lockSeconds);
    }

    /// @notice Remove `liquidityBps` of a coin's launch liquidity and send the
    ///         coins and the pair asset to `recipient`. Platform admin only.
    ///         Not reversible; trading on an emptied pool stops working.
    ///         On a multi-pair coin this is its first market: see `collectMarket`.
    function collect(address token, uint16 liquidityBps, address recipient)
        external
        onlyProtocolAdmin
        nonReentrant
        returns (uint256 tokenAmount, uint256 pairAmount)
    {
        return _collect(token, listings[token].pair, liquidityBps, recipient);
    }

    /// @notice The same, for one market of a multi-pair coin.
    function collectMarket(address token, address quote, uint16 liquidityBps, address recipient)
        external
        onlyProtocolAdmin
        nonReentrant
        returns (uint256 tokenAmount, uint256 pairAmount)
    {
        return _collect(token, quote, liquidityBps, recipient);
    }

    function _collect(address token, address quote, uint16 liquidityBps, address recipient)
        private
        returns (uint256 tokenAmount, uint256 pairAmount)
    {
        if (liquidityBps == 0 || liquidityBps > 10_000 || recipient == address(0)) revert InvalidParams();
        if (block.timestamp < lpUnlockAt[token]) revert LiquidityLocked();
        Position storage pos = marketPositions[token][quote];
        uint128 held = pos.liquidity;
        uint128 removed = uint128((uint256(held) * liquidityBps) / 10_000);
        if (removed == 0) revert InvalidParams();
        pos.liquidity = held - removed;

        PoolKey memory key = poolKeyFor(token, quote);
        bool tokenIs0 = Currency.unwrap(key.currency0) == token;
        uint256 tokenId = lpTokenId[token][quote];
        if (tokenId != 0) {
            // `lp` takes the NFT back from the locker, which refuses before its time, and sends both sides here
            (uint256 a0, uint256 a1) = IPadLp(lp).remove(key, tokenId, removed);
            (tokenAmount, pairAmount) = tokenIs0 ? (a0, a1) : (a1, a0);
            if (tokenAmount != 0) IERC20(token).safeTransfer(recipient, tokenAmount);
            if (pairAmount != 0) IERC20(quote).safeTransfer(recipient, pairAmount);
        } else {
            bytes memory res = poolManager.unlock(
                abi.encode(uint8(1), abi.encode(key, pos.tickLower, pos.tickUpper, removed, recipient, tokenIs0))
            );
            (tokenAmount, pairAmount) = abi.decode(res, (uint256, uint256));
        }
        emit Collected(token, removed, tokenAmount, pairAmount, recipient);
    }

    function _afterListed(address token) internal override {
        lpUnlockAt[token] = uint64(block.timestamp) + lpLock;
    }

    function _place(
        PoolKey memory key,
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        address token,
        address quote,
        uint256 amount,
        uint32 modules
    ) internal override returns (uint128, address, bytes32) {
        if (lp == address(0) || modules & Mods.POOL_ONLY != 0) {
            return super._place(key, tickLower, tickUpper, liquidity, token, quote, amount, modules);
        }
        // a standard position NFT, kept by `lp` in a locker until this coin's unlock time
        IERC20(token).safeTransfer(lp, amount);
        uint256 tokenId;
        (tokenId, liquidity) =
            IPadLp(lp).seed(key, tickLower, tickUpper, liquidity, token, amount, block.timestamp + lpLock);
        lpTokenId[token][quote] = tokenId;
        return (liquidity, IPadLp(lp).positionOwner(), bytes32(tokenId));
    }

    /// @dev Removing launch liquidity: the one other thing this factory asks the pool manager to do.
    function _unlockOther(uint8, bytes memory payload) internal override returns (bytes memory) {
        (PoolKey memory key1, int24 lower, int24 upper, uint128 removed, address recipient, bool tokenIsCurrency0) =
            abi.decode(payload, (PoolKey, int24, int24, uint128, address, bool));
        (BalanceDelta delta1,) = poolManager.modifyLiquidity(
            key1,
            ModifyLiquidityParams({tickLower: lower, tickUpper: upper, liquidityDelta: -int256(uint256(removed)), salt: bytes32(0)}),
            ""
        );
        // The coin side comes to the factory first and is passed on: a pool-only coin lets the
        // PoolManager pay the factory, so the hook needs no switch for it.
        Currency coinC = tokenIsCurrency0 ? key1.currency0 : key1.currency1;
        Currency pairC = tokenIsCurrency0 ? key1.currency1 : key1.currency0;
        uint256 coinAmt = _takePositive(coinC, tokenIsCurrency0 ? delta1.amount0() : delta1.amount1(), address(this));
        if (coinAmt > 0) IERC20(Currency.unwrap(coinC)).safeTransfer(recipient, coinAmt);
        uint256 pairAmt = _takePositive(pairC, tokenIsCurrency0 ? delta1.amount1() : delta1.amount0(), recipient);
        return abi.encode(coinAmt, pairAmt);
    }
}
