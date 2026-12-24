// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {SafeCast} from "@uniswap/v4-core/src/libraries/SafeCast.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {PadMath} from "./PadMath.sol";
import {Mods, PoolCfg, AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadPlugin, IPadHook, IPadBank, IPadVenue} from "./PadTypes.sol";

/// @title PadHook
/// @notice The one Uniswap v4 hook every coin trades through. Each pool has a
///         module set frozen at launch. On every swap the hook:
///           1. runs the guards (Anti-MEV, Max Tx, plugin gates),
///           2. charges a fee in the quote asset only: the 1% base, the
///              temporary anti-snipe tax, the hook tax (fixed, dynamic or
///              Evolve's) and any plugin surcharge, capped at 10% steady,
///           3. hands the fee to the bank, which splits the base between the
///              creator and the platform and spends the hook pot on the
///              coin's sinks.
///         The fee is minted to the bank as PoolManager claims, so it never
///         depends on the manager's spare balance in the middle of a swap.
contract PadHook is IHooks, IPadHook, IPadVenue {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using SafeCast for uint256;

    uint256 private constant BPS = 10_000;
    uint16 public constant BASE_BPS = 100;
    /// @notice Base + hook tax + surcharges never exceed 10% of a swap.
    uint16 public constant MAX_STEADY_BPS = 1_000;
    /// @dev With the opening anti-snipe tax on top, never more than 99%.
    uint16 private constant MAX_OPEN_BPS = 9_900;
    uint256 public constant MAX_PLUGINS = 8;
    uint256 public constant PLUGIN_GAS = 600_000;

    IPoolManager public immutable poolManager;
    address public immutable deployer;
    address public factory;
    IPadBank public bank;
    address public evolve;

    struct Plug {
        address plugin;
        uint8 caps;
    }

    mapping(PoolId => PoolCfg) internal _cfg;
    mapping(PoolId => Plug[]) internal _plugs;
    /// @notice A halted plugin is skipped; its pools keep trading without it.
    mapping(address => bool) public halted;
    /// @dev Anti-MEV: last direction a tx.origin traded in a pool, per block.
    mapping(PoolId => mapping(address => uint256)) internal _lastSwap;

    error NotPoolManager();
    error NotFactory();
    error NotEvolve();
    error AlreadySet();
    error PoolNotConfigured();
    error BadModules(uint8 rule);
    error SandwichBlocked();
    error ExactOutputBuy();
    error MaxTxExceeded(uint256 amount, uint256 cap);
    event MaxTxLifted(PoolId indexed id);
    /// @notice True once a pool's price has reached its Max Tx lift: the cap is gone for good.
    mapping(PoolId => bool) public maxTxLifted;
    error NotEnoughGas();
    error VenueOnly();
    error HookNotImplemented();

    event PoolConfigured(PoolId indexed id, address indexed coin, uint32 modules, uint16 hookTaxBps);
    event Plugged(PoolId indexed id, address indexed plugin);
    event Unplugged(PoolId indexed id, address indexed plugin);
    event HookTaxSet(PoolId indexed id, uint16 bps);
    event PluginHalted(address indexed plugin, bool halted);
    event PluginFailed(PoolId indexed id, address indexed plugin);
    event Traded(
        PoolId indexed id,
        address indexed trader,
        bool isBuy,
        uint256 grossQuote,
        uint256 coinAmount,
        uint256 fee,
        uint16 taxBps,
        uint16 surchargeBps,
        uint16 snipeBps
    );

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    modifier onlyFactory() {
        if (msg.sender != factory) revert NotFactory();
        _;
    }

    modifier onlyEvolve() {
        if (msg.sender != evolve) revert NotEvolve();
        _;
    }

    constructor(IPoolManager poolManager_, address deployer_) {
        poolManager = poolManager_;
        deployer = deployer_;
    }

    /// @notice One-time wiring, by the deployer, right after deployment.
    function init(address factory_, IPadBank bank_, address evolve_) external {
        if (msg.sender != deployer || factory != address(0)) revert AlreadySet();
        require(factory_ != address(0) && address(bank_) != address(0) && evolve_ != address(0), "zero");
        factory = factory_;
        bank = bank_;
        evolve = evolve_;
    }

    // ---------------------------------------------------------------------
    // Configuration
    // ---------------------------------------------------------------------

    function configure(PoolKey calldata key, PoolCfg calldata c, address[] calldata plugins, bytes[] calldata data)
        external
        onlyFactory
    {
        PoolId id = key.toId();
        if (_cfg[id].coin != address(0)) revert AlreadySet();
        _checkModules(c, plugins.length);
        _cfg[id] = c;
        emit PoolConfigured(id, c.coin, c.modules, c.hookTaxBps);
        for (uint256 i = 0; i < plugins.length; i++) {
            _plug(id, plugins[i], data[i]);
        }
    }

    function _checkModules(PoolCfg calldata c, uint256 pluginCount) private pure {
        uint32 m = c.modules;
        bool fixedFee = m & Mods.FIXED_FEES != 0;
        bool dyn = m & Mods.DYNAMIC_FEES != 0;
        bool evo = m & Mods.EVOLVE != 0;
        if (fixedFee && dyn) revert BadModules(1);
        if (evo && (fixedFee || dyn)) revert BadModules(2);
        if (c.hookTaxBps > MAX_STEADY_BPS - BASE_BPS || c.dynMaxBps > MAX_STEADY_BPS - BASE_BPS) revert BadModules(3);
        if (dyn) {
            if (c.dynMaxBps < c.hookTaxBps || c.dynSigmaBps == 0 || c.dynSigmaBps > BPS) revert BadModules(3);
        } else if (c.dynMaxBps != 0 || c.dynSigmaBps != 0) {
            revert BadModules(3);
        }
        if (fixedFee && c.hookTaxBps == 0) revert BadModules(3);
        if (!fixedFee && !dyn && !evo && c.hookTaxBps != 0) revert BadModules(3);
        if (m & Mods.BUYBACK_VESTING != 0 && m & Mods.CREATOR_TO_HOOK != 0) revert BadModules(4);
        if (m & Mods.HOOK_TO_CREATOR != 0 && m & Mods.CREATOR_TO_HOOK != 0) revert BadModules(5);
        if (m & Mods.GATED_BUY != 0 && m & Mods.AGENT_ONLY != 0) revert BadModules(6);
        if (m & Mods.LOAN != 0 && m & Mods.BACKED_FLOOR == 0) revert BadModules(7);
        if (m & Mods.MEMORY != 0 && (!evo || m & Mods.VELOCITY_FEE != 0)) revert BadModules(8);
        if (m & (Mods.KING_OF_HILL | Mods.ATH_BREAKER) != 0 && (evo || m & Mods.NFT_STRATEGY != 0)) revert BadModules(9);
        if (m & Mods.DAO != 0 && !evo) revert BadModules(10);
        if (m & Mods.ANTI_SNIPE != 0) {
            if (c.snipeBps == 0 || c.snipeBps > MAX_OPEN_BPS || c.snipeWindow == 0 || c.snipeWindow > 3600) {
                revert BadModules(11);
            }
        } else if (c.snipeBps != 0 || c.snipeWindow != 0) {
            revert BadModules(11);
        }
        if (m & Mods.MAX_TX != 0) {
            if (c.maxTxBps < 10 || c.maxTxBps > 250) revert BadModules(12);
            // the lift, when there is one, sits between 1.2 times and about 22,000 times the launch price
            if (c.maxTxLiftTicks != 0 && (c.maxTxLiftTicks < 1_800 || c.maxTxLiftTicks > 100_000)) revert BadModules(12);
        } else if (c.maxTxBps != 0 || c.maxTxLiftTicks != 0) {
            revert BadModules(12);
        }
        if (pluginCount > MAX_PLUGINS) revert BadModules(13);
        // several pairs: no shared floor, no Evolve, no pool-only, no single-price game
        if (
            m & Mods.MULTI_PAIR != 0
                && m & (Mods.BACKED_FLOOR | Mods.EVOLVE | Mods.POOL_ONLY | Mods.ATH_BREAKER) != 0
        ) revert BadModules(14);
    }

    function _plug(PoolId id, address plugin, bytes calldata data) private {
        Plug[] storage list = _plugs[id];
        bool present;
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i].plugin == plugin) present = true;
        }
        if (!present) {
            if (list.length >= MAX_PLUGINS) revert BadModules(13);
            list.push(Plug({plugin: plugin, caps: IPadPlugin(plugin).caps()}));
        }
        PoolCfg storage p = _cfg[id];
        IPadPlugin(plugin).onAttach(
            AttachCtx({
                id: id,
                coin: p.coin,
                quote: p.quote,
                creator: p.creator,
                modules: p.modules,
                hookTaxBps: p.hookTaxBps,
                launchTick: p.launchTick
            }),
            data
        );
        emit Plugged(id, plugin);
    }

    /// @notice Evolve moves its fee, inside the cap it enforces itself.
    function setHookTax(PoolId id, uint16 bps) external onlyEvolve {
        PoolCfg storage p = _cfg[id];
        if (p.modules & Mods.EVOLVE == 0) revert PoolNotConfigured();
        if (bps > MAX_STEADY_BPS - BASE_BPS) revert BadModules(3);
        p.hookTaxBps = bps;
        emit HookTaxSet(id, bps);
    }

    function plug(PoolId id, address plugin, bytes calldata data) external onlyEvolve {
        if (_cfg[id].modules & Mods.EVOLVE == 0) revert PoolNotConfigured();
        _plug(id, plugin, data);
    }

    function unplug(PoolId id, address plugin) external onlyEvolve {
        Plug[] storage list = _plugs[id];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i].plugin == plugin) {
                list[i] = list[list.length - 1];
                list.pop();
                emit Unplugged(id, plugin);
                return;
            }
        }
    }

    function setLaunchLiquidity(PoolId id, uint128 liquidity) external onlyFactory {
        _cfg[id].liquidity = liquidity;
    }

    // ---------------------------------------------------------------------
    // Pool-only coins: what a trade on the coin's own pool moves through the
    // PoolManager. Counted per transaction; the coin checks its transfers
    // against it, so it cannot enter or leave the manager for any other pool.
    // ---------------------------------------------------------------------

    uint256 private constant V_IN = 0x7061642e76696e; // "pad.vin"
    uint256 private constant V_OUT = 0x7061642e766f7574; // "pad.vout"

    function _venueSlot(address coin, uint256 side) private pure returns (uint256) {
        return uint256(keccak256(abi.encode(coin, side)));
    }

    function _venueUse(uint256 slot, uint256 amount) private {
        uint256 left = _tget(slot);
        if (left < amount) revert VenueOnly();
        _tset(slot, left - amount);
    }

    /// @notice Called by a pool-only coin when it is paid into the PoolManager.
    function venueIn(uint256 amount) external {
        _venueUse(_venueSlot(msg.sender, V_IN), amount);
    }

    /// @notice Called by a pool-only coin when it is taken out of the PoolManager.
    function venueOut(uint256 amount) external {
        _venueUse(_venueSlot(msg.sender, V_OUT), amount);
    }

    /// @notice The factory lets liquidity it removes leave the PoolManager.
    function allowVenueOut(address coin, uint256 amount) external onlyFactory {
        uint256 slot = _venueSlot(coin, V_OUT);
        _tset(slot, _tget(slot) + amount);
    }

    function setHalted(address plugin, bool isHalted) external onlyFactory {
        halted[plugin] = isHalted;
        emit PluginHalted(plugin, isHalted);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function poolCfg(PoolId id) external view returns (PoolCfg memory) {
        return _cfg[id];
    }

    function pluginsOf(PoolId id) external view returns (Plug[] memory) {
        return _plugs[id];
    }

    function isPlugin(PoolId id, address plugin) external view returns (bool) {
        Plug[] storage list = _plugs[id];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i].plugin == plugin) return true;
        }
        return false;
    }

    /// @notice The anti-snipe tax a buy would pay right now.
    function snipeBpsNow(PoolId id) public view returns (uint16) {
        PoolCfg storage p = _cfg[id];
        if (p.modules & Mods.ANTI_SNIPE == 0) return 0;
        uint256 elapsed = block.timestamp - p.launchedAt;
        if (elapsed >= p.snipeWindow) return 0;
        return uint16((uint256(p.snipeBps) * (p.snipeWindow - elapsed)) / p.snipeWindow);
    }

    /// @notice The hook tax a swap of `notional` quote would pay, without surcharges.
    function hookTaxFor(PoolId id, uint256 notional) external view returns (uint16) {
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        return _taxBps(_cfg[id], id, notional, sqrtP);
    }

    // ---------------------------------------------------------------------
    // Swap
    // ---------------------------------------------------------------------

    // Values carried from beforeSwap to afterSwap of the same swap.
    uint256 private constant T_TICK = 0x7061642e7469636b; // "pad.tick"
    uint256 private constant T_SQRT = 0x7061642e73717274;
    uint256 private constant T_SUR = 0x7061642e737572;
    uint256 private constant T_FEE = 0x7061642e666565;
    uint256 private constant T_BASE = 0x7061642e62617365;
    uint256 private constant T_GROSS = 0x7061642e67726f73;
    uint256 private constant T_TAX = 0x7061642e746178;
    uint256 private constant T_SNIPE = 0x7061642e736e69;

    function _tset(uint256 slot, uint256 value) private {
        assembly ("memory-safe") {
            tstore(slot, value)
        }
    }

    function _tget(uint256 slot) private view returns (uint256 value) {
        assembly ("memory-safe") {
            value := tload(slot)
        }
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        // The bank's own buybacks and liquidity adds pay no fee and meet no guard.
        if (sender == address(bank)) return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);

        PoolId id = key.toId();
        PoolCfg storage p = _cfg[id];
        if (p.coin == address(0)) revert PoolNotConfigured();

        (uint160 sqrtP, int24 tick,,) = poolManager.getSlot0(id);
        SwapCtx memory c = _ctx(id, p, sender, params, hookData, tick);

        if (!c.exempt) {
            if (p.modules & Mods.ANTI_MEV != 0) _antiMev(id, c.isBuy);
            // A buy that asks for an exact number of coins cannot be charged on what
            // it pays while the opening tax runs, or on Evolve coins: refuse it.
            if (c.isBuy && !c.exactIn) {
                if (snipeBpsNow(id) > 0 || (p.modules & Mods.EVOLVE != 0 && p.hookTaxBps > 0)) revert ExactOutputBuy();
            }
        }

        uint256 sur = _pluginsBefore(id, c);
        _tset(T_TICK, uint256(int256(c.tickBefore)));
        _tset(T_SQRT, sqrtP);
        _tset(T_SUR, sur);
        _tset(T_FEE, 0);

        // The quote is the specified side on an exact-input buy and an exact-output sell:
        // only then is the fee known before the swap.
        if (c.isBuy != c.exactIn) return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);

        (uint256 taxBps, uint256 snipe, uint256 surBps) = _rates(p, id, c, c.amountSpecified, sqrtP, sur);
        uint256 total = BASE_BPS + taxBps + snipe + surBps;
        uint256 fee = c.exactIn ? (c.amountSpecified * total) / BPS : (c.amountSpecified * total) / (BPS - total);
        if (fee > 0) poolManager.mint(address(bank), Currency.wrap(p.quote).toId(), fee);
        _tset(T_FEE, fee);
        _tset(T_BASE, (fee * (BASE_BPS + snipe)) / total);
        _tset(T_GROSS, c.exactIn ? c.amountSpecified : c.amountSpecified + fee);
        _tset(T_TAX, taxBps);
        _tset(T_SUR, surBps);
        _tset(T_SNIPE, snipe);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(fee.toInt128(), 0), 0);
    }

    function afterSwap(address sender, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata hookData)
        external
        onlyPoolManager
        returns (bytes4, int128)
    {
        if (sender == address(bank)) return (IHooks.afterSwap.selector, 0);

        PoolId id = key.toId();
        PoolCfg storage p = _cfg[id];
        SwapCtx memory c = _ctx(id, p, sender, params, hookData, 0);
        c.tickBefore = int24(int256(_tget(T_TICK)));

        (uint160 sqrtAfter, int24 tickAfter,,) = poolManager.getSlot0(id);
        AfterCtx memory a;
        a.tickAfter = p.coinIs0 ? tickAfter : -tickAfter;
        {
            int128 dq = p.coinIs0 ? delta.amount1() : delta.amount0();
            int128 dc = p.coinIs0 ? delta.amount0() : delta.amount1();
            a.poolQuote = dq < 0 ? uint256(uint128(-dq)) : uint256(uint128(dq));
            a.coinAmount = dc < 0 ? uint256(uint128(-dc)) : uint256(uint128(dc));
        }
        if (!c.exempt && p.modules & Mods.MAX_TX != 0 && !maxTxLifted[id]) {
            // the price before this trade decides: one large buy cannot lift its own cap
            if (p.maxTxLiftTicks != 0 && c.tickBefore >= p.launchTick + int24(p.maxTxLiftTicks)) {
                maxTxLifted[id] = true;
                emit MaxTxLifted(id);
            } else {
                uint256 cap = (PadMath.SUPPLY * p.maxTxBps) / BPS;
                if (a.coinAmount > cap) revert MaxTxExceeded(a.coinAmount, cap);
            }
        }

        bool feeTaken = c.isBuy == c.exactIn;
        uint256 fee;
        uint256 basePart;
        uint256 snipe;
        uint256 surBps;
        if (feeTaken) {
            fee = _tget(T_FEE);
            basePart = _tget(T_BASE);
            a.grossQuote = _tget(T_GROSS);
            a.taxBps = uint16(_tget(T_TAX));
            surBps = _tget(T_SUR);
            snipe = _tget(T_SNIPE);
            _pluginsAfter(id, c, a);
        } else {
            uint256 taxBps;
            (taxBps, snipe,) = _rates(p, id, c, a.poolQuote, uint160(_tget(T_SQRT)), 0);
            a.taxBps = uint16(taxBps);
            // a buy pays the fee on top of what the pool received, a sell out of what it paid out
            a.grossQuote = c.isBuy ? (a.poolQuote * BPS) / (BPS - BASE_BPS - taxBps - snipe) : a.poolQuote;
            uint256 sur = _pluginsAfter(id, c, a);
            uint256 before = _tget(T_SUR);
            if (before > sur) sur = before;
            (, snipe, surBps) = _rates(p, id, c, a.poolQuote, uint160(_tget(T_SQRT)), sur);
            uint256 total = BASE_BPS + taxBps + snipe + surBps;
            fee = c.isBuy ? (a.poolQuote * total) / (BPS - total) : (a.poolQuote * total) / BPS;
            if (c.isBuy) a.grossQuote = a.poolQuote + fee;
            basePart = (fee * (BASE_BPS + snipe)) / total;
            if (fee > 0) poolManager.mint(address(bank), Currency.wrap(p.quote).toId(), fee);
        }

        if (p.modules & Mods.POOL_ONLY != 0) {
            // a buy may take its coins out, a sell must pay its coins in
            uint256 slot = _venueSlot(p.coin, c.isBuy ? V_OUT : V_IN);
            _tset(slot, _tget(slot) + a.coinAmount);
        }
        if (fee > 0) bank.onFees(id, basePart, fee - basePart, sqrtAfter);
        emit Traded(id, c.trader, c.isBuy, a.grossQuote, a.coinAmount, fee, a.taxBps, uint16(surBps), uint16(snipe));
        return (IHooks.afterSwap.selector, feeTaken ? int128(0) : fee.toInt128());
    }

    function _ctx(PoolId id, PoolCfg storage p, address sender, SwapParams calldata params, bytes calldata hookData, int24 tick)
        private
        view
        returns (SwapCtx memory c)
    {
        c.id = id;
        c.coin = p.coin;
        c.quote = p.quote;
        c.origin = tx.origin;
        c.trader = tx.origin;
        if (hookData.length == 32) {
            address named = abi.decode(hookData, (address));
            if (named != address(0)) c.trader = named;
        }
        // zeroForOne sells currency0: a buy when the coin is currency1
        c.isBuy = params.zeroForOne != p.coinIs0;
        c.exactIn = params.amountSpecified < 0;
        c.exempt = sender == factory;
        c.tickBefore = p.coinIs0 ? tick : -tick;
        c.amountSpecified = c.exactIn ? uint256(-params.amountSpecified) : uint256(params.amountSpecified);
    }

    function _antiMev(PoolId id, bool isBuy) private {
        uint256 last = _lastSwap[id][tx.origin];
        uint256 dir = isBuy ? 1 : 0;
        if (last >> 1 == block.number && (last & 1) != dir) revert SandwichBlocked();
        _lastSwap[id][tx.origin] = (block.number << 1) | dir;
    }

    /// @dev Hook tax for a swap of `notional` quote: flat, or ramped with the share
    ///      of the protocol-owned in-range quote depth the swap uses.
    function _taxBps(PoolCfg storage p, PoolId id, uint256 notional, uint160 sqrtBefore) private view returns (uint16) {
        if (p.modules & Mods.DYNAMIC_FEES == 0) return p.hookTaxBps;
        uint256 depth =
            PadMath.quoteReserve(sqrtBefore, p.tickLower, p.tickUpper, p.liquidity, p.coinIs0) + bank.deepened(id);
        if (depth == 0) return p.hookTaxBps; // empty book stays at the minimum
        uint256 r = (notional * BPS) / depth; // share of the depth, in bps
        r = (r * BPS) / p.dynSigmaBps;
        if (r > BPS) r = BPS;
        return uint16(p.hookTaxBps + ((uint256(p.dynMaxBps) - p.hookTaxBps) * r) / BPS);
    }

    function _rates(PoolCfg storage p, PoolId id, SwapCtx memory c, uint256 notional, uint160 sqrtBefore, uint256 sur)
        private
        view
        returns (uint256 taxBps, uint256 snipe, uint256 surBps)
    {
        taxBps = _taxBps(p, id, notional, sqrtBefore);
        uint256 room = MAX_STEADY_BPS - BASE_BPS - taxBps;
        surBps = sur > room ? room : sur;
        if (c.isBuy && !c.exempt) {
            snipe = snipeBpsNow(id);
            uint256 steady = BASE_BPS + taxBps + surBps;
            if (steady + snipe > MAX_OPEN_BPS) snipe = MAX_OPEN_BPS - steady;
        }
    }

    function _pluginsBefore(PoolId id, SwapCtx memory c) private returns (uint256 sur) {
        Plug[] storage list = _plugs[id];
        for (uint256 i = 0; i < list.length; i++) {
            Plug memory pl = list[i];
            if (pl.caps & PluginCaps.BEFORE == 0 || halted[pl.plugin]) continue;
            if (c.isBuy) {
                // a buy can be refused by a gate: the revert is the guard
                sur += IPadPlugin(pl.plugin).beforeSwap(c);
            } else {
                // a plugin can never stop a sell; it always gets its full gas, so a
                // seller cannot starve it to dodge a surcharge
                if (gasleft() < PLUGIN_GAS + PLUGIN_GAS / 32) revert NotEnoughGas();
                try IPadPlugin(pl.plugin).beforeSwap{gas: PLUGIN_GAS}(c) returns (uint16 s) {
                    sur += s;
                } catch {
                    emit PluginFailed(id, pl.plugin);
                }
            }
        }
    }

    function _pluginsAfter(PoolId id, SwapCtx memory c, AfterCtx memory a) private returns (uint256 sur) {
        Plug[] storage list = _plugs[id];
        for (uint256 i = 0; i < list.length; i++) {
            Plug memory pl = list[i];
            if (pl.caps & PluginCaps.AFTER == 0 || halted[pl.plugin]) continue;
            if (gasleft() < PLUGIN_GAS + PLUGIN_GAS / 32) revert NotEnoughGas();
            try IPadPlugin(pl.plugin).afterSwap{gas: PLUGIN_GAS}(c, a) returns (uint16 s) {
                sur += s;
            } catch {
                emit PluginFailed(id, pl.plugin);
            }
        }
    }

    // ---------------------------------------------------------------------
    // IHooks surface: beforeInitialize, beforeSwap and afterSwap (both with
    // return deltas) are live. The address flags keep the rest unreachable.
    // ---------------------------------------------------------------------

    function beforeInitialize(address sender, PoolKey calldata, uint160) external view onlyPoolManager returns (bytes4) {
        if (sender != factory) revert NotFactory();
        return IHooks.beforeInitialize.selector;
    }

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
