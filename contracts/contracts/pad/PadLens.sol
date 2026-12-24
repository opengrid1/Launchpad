// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {PadMath} from "./PadMath.sol";
import {Sink, PoolCfg} from "./PadTypes.sol";

interface ILensFactory {
    function poolManager() external view returns (address);
    function hook() external view returns (address);
    function bank() external view returns (address);
    function weth() external view returns (address);
    function converter() external view returns (address);
    function floorVault() external view returns (address);
    function holderVault() external view returns (address);
    function buybackVault() external view returns (address);
    function evolve() external view returns (address);
    function poolKeyFor(address coin, address quote) external view returns (PoolKey memory);
    function totalTokens() external view returns (uint256);
    function allTokens(uint256) external view returns (address);
    function tokensByCreator(address) external view returns (address[] memory);
    function marketsOf(address) external view returns (address[] memory);
    function quoteUsd8(address) external view returns (uint256);
    function listings(address)
        external
        view
        returns (address creator, address pair, uint32 modules, uint64 createdAt, bytes32 poolId);
}

interface ILensHook {
    struct Plug {
        address plugin;
        uint8 caps;
    }

    function poolCfg(PoolId id) external view returns (PoolCfg memory);
    function pluginsOf(PoolId id) external view returns (Plug[] memory);
    function snipeBpsNow(PoolId id) external view returns (uint16);
}

interface ILensBank {
    function poolsOf(address coin) external view returns (PoolId[] memory);
    function sinksOf(PoolId id) external view returns (Sink[] memory);
    function creatorFees(PoolId id) external view returns (uint256);
    function creatorFeesTotal(PoolId id) external view returns (uint256);
    function platformFees(PoolId id) external view returns (uint256);
    function pendingBurn(PoolId id) external view returns (uint256);
    function pendingDeepen(PoolId id) external view returns (uint256);
    function burnedCoins(PoolId id) external view returns (uint256);
    function burnSpent(PoolId id) external view returns (uint256);
    function deepened(PoolId id) external view returns (uint256);
}

interface ILensCoin {
    function metadataURI() external view returns (string memory);
    function poolOnlyActive() external view returns (bool);
}

interface ILensFloor {
    function floors(address coin) external view returns (address quote, bool active, bool loans, uint256 cash, uint256 lent);
    function floorPriceX18(address coin) external view returns (uint256);
}

interface ILensHolders {
    function shares(address coin, address holder) external view returns (uint256);
    function pendingRewardsIn(address coin, address quote, address holder) external view returns (uint256);
    function coinOf(address coin) external view returns (uint8 mode, uint32 epoch, uint256 totalShares, uint256 fdvHigh);
    function unlockedBps(address coin) external view returns (uint256);
}

interface ILensVest {
    function vestOf(PoolId id)
        external
        view
        returns (address quote, address creator, uint8 mode, uint40 start, uint32 duration, uint256 deposited, uint256 claimed, uint256 fdvHigh);
    function claimable(PoolId id) external view returns (uint256);
    function unlockedBps(PoolId id) external view returns (uint256);
}

/// @title PadLens
/// @notice Read-only views for the website: a page of coins with their live
///         prices, one coin in full, and what a wallet holds and can claim.
///         It holds nothing and changes nothing.
contract PadLens is IUnlockCallback {
    using StateLibrary for IPoolManager;

    /// @dev Carries a quote out of the swap it was measured in, which is then undone.
    error QuoteResult(uint256 quoteAmount, uint256 coinAmount);

    ILensFactory public immutable factory;
    IPoolManager public immutable poolManager;
    ILensHook public immutable hook;
    ILensBank public immutable bank;
    address public immutable router;

    struct MarketView {
        address quote;
        string quoteSymbol;
        uint8 quoteDecimals;
        bytes32 poolId;
        bool coinIs0;
        uint160 sqrtPriceX96;
        int24 tick;
        uint256 quoteUsd8;
        uint256 fdvUsd8;
        uint256 quoteReserve; // quote held by the launch position at the current price
        uint128 launchLiquidity;
        uint16 hookTaxBps;
        uint16 dynMaxBps;
        uint16 snipeBpsNow;
        uint256 creatorFees;
        uint256 creatorFeesTotal;
        uint256 platformFees;
        uint256 burnedCoins;
        uint256 burnSpent;
        uint256 deepened;
        uint256 pendingBurn;
        uint256 pendingDeepen;
    }

    struct CoinView {
        address coin;
        string name;
        string symbol;
        string metadataURI;
        address creator;
        uint64 createdAt;
        uint32 modules;
        uint256 totalSupply;
        bool poolOnly;
        MarketView[] markets;
    }

    struct CoinDetail {
        CoinView view_;
        PoolCfg cfg; // first market
        Sink[] sinks; // first market
        address[] plugins; // first market
        // Backed Floor
        uint256 floorCash;
        uint256 floorLent;
        uint256 floorPriceX18;
        bool loans;
        // Holder Airdrop
        uint8 airdropMode;
        uint32 airdropEpoch;
        uint256 airdropShares;
        uint256 airdropUnlockedBps;
        // Buyback Vesting (first market)
        uint8 vestMode;
        uint40 vestStart;
        uint32 vestDuration;
        uint256 vestDeposited;
        uint256 vestClaimed;
        uint256 vestClaimable;
        uint256 vestUnlockedBps;
    }

    struct AccountView {
        uint256 nativeBalance;
        uint256 coinBalance;
        uint256 coinAllowanceRouter;
        uint256 coinAllowanceFloor;
        uint256 holderShares;
        uint256[] quoteBalances; // per market
        uint256[] quoteAllowancesRouter;
        uint256[] holderRewards; // per market, unclaimed
        bool isCreator;
    }

    constructor(ILensFactory factory_) {
        factory = factory_;
        poolManager = IPoolManager(factory_.poolManager());
        hook = ILensHook(factory_.hook());
        bank = ILensBank(factory_.bank());
        router = factory_.converter();
    }

    // ---------------------------------------------------------------------
    // Coins
    // ---------------------------------------------------------------------

    /// @notice A page of coins, newest first.
    function coins(uint256 offset, uint256 limit) external view returns (CoinView[] memory page, uint256 total) {
        total = factory.totalTokens();
        if (offset >= total) return (new CoinView[](0), total);
        uint256 n = total - offset < limit ? total - offset : limit;
        page = new CoinView[](n);
        for (uint256 i = 0; i < n; i++) {
            page[i] = coin(factory.allTokens(total - 1 - offset - i));
        }
    }

    function coinsOf(address[] calldata list) external view returns (CoinView[] memory page) {
        page = new CoinView[](list.length);
        for (uint256 i = 0; i < list.length; i++) {
            page[i] = coin(list[i]);
        }
    }

    function createdBy(address creator) external view returns (address[] memory) {
        return factory.tokensByCreator(creator);
    }

    function coin(address token) public view returns (CoinView memory v) {
        (address creator,, uint32 modules, uint64 createdAt,) = factory.listings(token);
        v.coin = token;
        v.name = IERC20Metadata(token).name();
        v.symbol = IERC20Metadata(token).symbol();
        v.metadataURI = ILensCoin(token).metadataURI();
        v.creator = creator;
        v.createdAt = createdAt;
        v.modules = modules;
        v.totalSupply = IERC20(token).totalSupply();
        v.poolOnly = ILensCoin(token).poolOnlyActive();
        PoolId[] memory pools = bank.poolsOf(token);
        v.markets = new MarketView[](pools.length);
        for (uint256 i = 0; i < pools.length; i++) {
            v.markets[i] = _market(pools[i], v.totalSupply);
        }
    }

    function _market(PoolId id, uint256 supply) private view returns (MarketView memory m) {
        PoolCfg memory c = hook.poolCfg(id);
        (uint160 sqrtP, int24 tick,,) = poolManager.getSlot0(id);
        m.quote = c.quote;
        m.quoteSymbol = _symbol(c.quote);
        m.quoteDecimals = _decimals(c.quote);
        m.poolId = PoolId.unwrap(id);
        m.coinIs0 = c.coinIs0;
        m.sqrtPriceX96 = sqrtP;
        m.tick = tick;
        m.quoteUsd8 = factory.quoteUsd8(c.quote);
        // priced on the live supply, so burns show
        uint256 fdv = PadMath.fdvUsd8(sqrtP, c.coinIs0, m.quoteUsd8, m.quoteDecimals);
        m.fdvUsd8 = (fdv / 1e9) * supply / 1e18;
        // what the factory's launch position holds now, read from the PoolManager
        (uint128 seeded,,) = poolManager.getPositionInfo(id, address(factory), c.tickLower, c.tickUpper, bytes32(0));
        m.quoteReserve = PadMath.quoteReserve(sqrtP, c.tickLower, c.tickUpper, seeded, c.coinIs0);
        m.launchLiquidity = seeded;
        m.hookTaxBps = c.hookTaxBps;
        m.dynMaxBps = c.dynMaxBps;
        m.snipeBpsNow = hook.snipeBpsNow(id);
        m.creatorFees = bank.creatorFees(id);
        m.creatorFeesTotal = bank.creatorFeesTotal(id);
        m.platformFees = bank.platformFees(id);
        m.burnedCoins = bank.burnedCoins(id);
        m.burnSpent = bank.burnSpent(id);
        m.deepened = bank.deepened(id);
        m.pendingBurn = bank.pendingBurn(id);
        m.pendingDeepen = bank.pendingDeepen(id);
    }

    // ---------------------------------------------------------------------
    // One coin in full
    // ---------------------------------------------------------------------

    function detail(address token) external view returns (CoinDetail memory d) {
        d.view_ = coin(token);
        PoolId id = PoolId.wrap(d.view_.markets[0].poolId);
        d.cfg = hook.poolCfg(id);
        d.sinks = bank.sinksOf(id);
        ILensHook.Plug[] memory plugs = hook.pluginsOf(id);
        d.plugins = new address[](plugs.length);
        for (uint256 i = 0; i < plugs.length; i++) {
            d.plugins[i] = plugs[i].plugin;
        }
        ILensFloor floor = ILensFloor(factory.floorVault());
        (,, d.loans, d.floorCash, d.floorLent) = floor.floors(token);
        d.floorPriceX18 = floor.floorPriceX18(token);
        ILensHolders holders = ILensHolders(factory.holderVault());
        (d.airdropMode, d.airdropEpoch, d.airdropShares,) = holders.coinOf(token);
        d.airdropUnlockedBps = holders.unlockedBps(token);
        ILensVest vest = ILensVest(factory.buybackVault());
        (,, d.vestMode, d.vestStart, d.vestDuration, d.vestDeposited, d.vestClaimed,) = vest.vestOf(id);
        d.vestClaimable = vest.claimable(id);
        d.vestUnlockedBps = vest.unlockedBps(id);
    }

    // ---------------------------------------------------------------------
    // A wallet
    // ---------------------------------------------------------------------

    function account(address token, address user) public view returns (AccountView memory a) {
        (address creator,,,,) = factory.listings(token);
        address[] memory quotes = factory.marketsOf(token);
        ILensHolders holders = ILensHolders(factory.holderVault());
        a.nativeBalance = user.balance;
        a.coinBalance = IERC20(token).balanceOf(user);
        a.coinAllowanceRouter = IERC20(token).allowance(user, router);
        a.coinAllowanceFloor = IERC20(token).allowance(user, factory.floorVault());
        a.holderShares = holders.shares(token, user);
        a.isCreator = creator == user;
        a.quoteBalances = new uint256[](quotes.length);
        a.quoteAllowancesRouter = new uint256[](quotes.length);
        a.holderRewards = new uint256[](quotes.length);
        for (uint256 i = 0; i < quotes.length; i++) {
            a.quoteBalances[i] = IERC20(quotes[i]).balanceOf(user);
            a.quoteAllowancesRouter[i] = IERC20(quotes[i]).allowance(user, router);
            a.holderRewards[i] = holders.pendingRewardsIn(token, quotes[i], user);
        }
    }

    /// @notice The same for many coins: used by the portfolio page.
    function accounts(address[] calldata tokens, address user) external view returns (AccountView[] memory list) {
        list = new AccountView[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i++) {
            list[i] = account(tokens[i], user);
        }
    }

    /// @notice A wallet's balance of every launched coin, in launch order.
    function balances(address user, uint256 offset, uint256 limit) external view returns (address[] memory tokens, uint256[] memory amounts) {
        uint256 total = factory.totalTokens();
        if (offset >= total) return (new address[](0), new uint256[](0));
        uint256 n = total - offset < limit ? total - offset : limit;
        tokens = new address[](n);
        amounts = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            tokens[i] = factory.allTokens(offset + i);
            amounts[i] = IERC20(tokens[i]).balanceOf(user);
        }
    }

    // ---------------------------------------------------------------------
    // Quotes
    // ---------------------------------------------------------------------

    /// @notice What a trade would pay and receive right now, every fee, tax and
    ///         surcharge included. Call it with eth_call from the trader's wallet:
    ///         it runs the real swap and undoes it, so a gate or a size cap that
    ///         would refuse the trade refuses the quote with the same error.
    /// @param amountSpecified negative for an exact input, positive for an exact output
    /// @return quoteAmount pair asset paid (buy) or received (sell)
    /// @return coinAmount coins received (buy) or paid (sell)
    function quote(address token, address pair, bool isBuy, int256 amountSpecified)
        external
        returns (uint256 quoteAmount, uint256 coinAmount)
    {
        PoolKey memory key = factory.poolKeyFor(token, pair);
        bool coinIs0 = Currency.unwrap(key.currency0) == token;
        try poolManager.unlock(abi.encode(key, isBuy != coinIs0, amountSpecified, coinIs0)) {
            revert("no quote");
        } catch (bytes memory reason) {
            if (reason.length == 68 && bytes4(reason) == QuoteResult.selector) {
                assembly ("memory-safe") {
                    quoteAmount := mload(add(reason, 36))
                    coinAmount := mload(add(reason, 68))
                }
            } else {
                assembly ("memory-safe") {
                    revert(add(reason, 32), mload(reason))
                }
            }
        }
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pm");
        (PoolKey memory key, bool zeroForOne, int256 amountSpecified, bool coinIs0) =
            abi.decode(data, (PoolKey, bool, int256, bool));
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            abi.encode(tx.origin)
        );
        int128 dc = coinIs0 ? d.amount0() : d.amount1();
        int128 dq = coinIs0 ? d.amount1() : d.amount0();
        revert QuoteResult(uint256(uint128(dq < 0 ? -dq : dq)), uint256(uint128(dc < 0 ? -dc : dc)));
    }

    function _symbol(address asset) private view returns (string memory) {
        try IERC20Metadata(asset).symbol() returns (string memory s) {
            return s;
        } catch {
            return "?";
        }
    }

    function _decimals(address asset) private view returns (uint8) {
        try IERC20Metadata(asset).decimals() returns (uint8 d) {
            return d;
        } catch {
            return 18;
        }
    }
}
