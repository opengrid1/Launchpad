// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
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
import {Mods, SinkKind, Sink, PoolCfg, IPadPlugin, IPadHook, IPadBank, IPadFactory, IPadCoin} from "./PadTypes.sol";

interface IFloorVault {
    function fund(address coin, uint256 amount) external;
}

interface IHolderVault {
    function fund(address coin, address quote, uint256 amount) external;
    function observe(address coin, uint256 fdvUsd8) external;
}

interface IBuybackVault {
    function deposit(PoolId id, uint256 amount) external;
    function observe(PoolId id, uint256 fdvUsd8) external;
}

/// @title PadBank
/// @notice Holds every fee the hook collects and keeps the books.
///
///         Custody: fees arrive as PoolManager claims (ERC-6909). The bank
///         keeps one ledger per account and asset: vaults and plugins own a
///         balance here instead of holding tokens, and pay out of it with
///         `pay`. Claims are turned into real tokens only when someone is paid.
///
///         Per swap: the 1% base (and the anti-snipe take) is split between the
///         creator and the platform; the hook pot is split across the coin's
///         sinks. Burn and Deepen LPs run inside the same swap; a failed one
///         stays queued for the next swap.
contract PadBank is IPadBank, IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 private constant BPS = 10_000;
    /// @notice The platform's share of the base fee. The creator keeps the rest.
    uint16 public immutable PLATFORM_BPS;

    IPoolManager public immutable poolManager;
    IPadHook public immutable hook;
    address public immutable deployer;
    address public factory;
    address public floorVault;
    address public holderVault;
    address public buybackVault;

    struct PoolInfo {
        address coin;
        address quote;
        address creator;
        bool coinIs0;
        uint32 modules;
        int24 tickLower;
        int24 tickUpper;
        int24 tickSpacing;
        uint8 quoteDecimals;
    }

    mapping(PoolId => PoolInfo) public info;
    /// @notice A coin's first pool. A multi-pair coin has more: see `poolsOf`.
    mapping(address coin => PoolId) public poolOf;
    mapping(address coin => PoolId[]) internal _poolsOf;
    mapping(PoolId => Sink[]) internal _sinks;

    /// @notice Balances owned by vaults, plugins and anyone who deposited.
    mapping(address account => mapping(address asset => uint256)) public ledger;

    mapping(PoolId => uint256) public creatorFees; // claimable by the creator
    mapping(PoolId => uint256) public creatorFeesTotal;
    mapping(PoolId => uint256) public platformFees; // waiting to be pushed, in the pool's pair asset
    /// @notice The same, summed over the coin's pools. On a multi-pair coin the pools
    ///         are in different assets: read it as "something is waiting", not as an amount.
    mapping(address coin => uint256) public platformFeesOf;
    mapping(address coin => uint256) public platformFeesTotal;
    mapping(PoolId => uint256) public pendingBurn;
    mapping(PoolId => uint256) public pendingDeepen;
    mapping(PoolId => uint256) public burnedCoins;
    mapping(PoolId => uint256) public burnSpent;
    /// @notice Quote already minted into the launch range by Deepen LPs.
    mapping(PoolId => uint256) public deepened;

    error NotHook();
    error NotFactory();
    error NotEvolve();
    error NotCreator();
    error AlreadySet();
    error BadSinks();
    error Insufficient();
    error NotEnoughGas();

    event CreatorFee(PoolId indexed id, uint256 amount);
    event PlatformFee(address indexed coin, uint256 amount);
    event PotSplit(PoolId indexed id, uint256 amount);
    event Burned(PoolId indexed id, uint256 quoteSpent, uint256 coinsBurned);
    event LpDeepened(PoolId indexed id, uint256 quoteAmount, uint128 liquidity);
    event SinkFailed(PoolId indexed id, uint8 kind, address target);
    event SinksSet(PoolId indexed id, uint256 count);
    event CreatorClaimed(PoolId indexed id, address indexed creator, uint256 amount);
    event PlatformPushed(address indexed coin, address indexed recipient, uint256 amount);
    event Paid(address indexed account, address indexed asset, address indexed to, uint256 amount);

    modifier onlyHook() {
        if (msg.sender != address(hook)) revert NotHook();
        _;
    }

    modifier onlyFactory() {
        if (msg.sender != factory) revert NotFactory();
        _;
    }

    constructor(IPoolManager poolManager_, IPadHook hook_, uint16 platformBps_) {
        require(platformBps_ <= BPS, "bps");
        poolManager = poolManager_;
        hook = hook_;
        PLATFORM_BPS = platformBps_;
        deployer = msg.sender;
    }

    function init(address factory_, address floorVault_, address holderVault_, address buybackVault_) external {
        if (msg.sender != deployer || factory != address(0)) revert AlreadySet();
        factory = factory_;
        floorVault = floorVault_;
        holderVault = holderVault_;
        buybackVault = buybackVault_;
    }

    // ---------------------------------------------------------------------
    // Pools
    // ---------------------------------------------------------------------

    function register(PoolKey calldata key, PoolCfg calldata c, Sink[] calldata sinks) external onlyFactory {
        PoolId id = key.toId();
        if (info[id].coin != address(0)) revert AlreadySet();
        info[id] = PoolInfo({
            coin: c.coin,
            quote: c.quote,
            creator: c.creator,
            coinIs0: c.coinIs0,
            modules: c.modules,
            tickLower: c.tickLower,
            tickUpper: c.tickUpper,
            tickSpacing: key.tickSpacing,
            quoteDecimals: _decimals(c.quote)
        });
        if (_poolsOf[c.coin].length == 0) poolOf[c.coin] = id;
        _poolsOf[c.coin].push(id);
        _setSinks(id, sinks, c.modules);
    }

    /// @notice Evolve rewrites the split of an Evolve coin, under its own rules.
    function setSinks(PoolId id, Sink[] calldata sinks) external {
        if (msg.sender != hook.evolve()) revert NotEvolve();
        _setSinks(id, sinks, info[id].modules);
    }

    function _setSinks(PoolId id, Sink[] calldata sinks, uint32 modules) private {
        delete _sinks[id];
        uint256 sum;
        for (uint256 i = 0; i < sinks.length; i++) {
            Sink calldata s = sinks[i];
            if (s.bps == 0 || s.kind > SinkKind.PLUGIN) revert BadSinks();
            if (s.kind == SinkKind.PLUGIN) {
                if (!hook.isPlugin(id, s.target)) revert BadSinks();
            } else if (s.target != address(0)) {
                revert BadSinks();
            }
            if (s.kind == SinkKind.FLOOR && modules & Mods.BACKED_FLOOR == 0) revert BadSinks();
            if (s.kind == SinkKind.AIRDROP && modules & Mods.HOLDER_AIRDROP == 0) revert BadSinks();
            sum += s.bps;
            _sinks[id].push(s);
        }
        // An empty split is allowed: an unfunded pot has no destination.
        if (sinks.length != 0 && sum != BPS) revert BadSinks();
        emit SinksSet(id, sinks.length);
    }

    function poolsOf(address coin) external view returns (PoolId[] memory) {
        return _poolsOf[coin];
    }

    function sinksOf(PoolId id) external view returns (Sink[] memory) {
        return _sinks[id];
    }

    function keyOf(PoolId id) public view returns (PoolKey memory key) {
        PoolInfo storage p = info[id];
        key = PoolKey({
            currency0: Currency.wrap(p.coinIs0 ? p.coin : p.quote),
            currency1: Currency.wrap(p.coinIs0 ? p.quote : p.coin),
            fee: 0,
            tickSpacing: p.tickSpacing,
            hooks: IHooks(address(hook))
        });
    }

    // ---------------------------------------------------------------------
    // Fees (called by the hook inside the swap, claims already minted here)
    // ---------------------------------------------------------------------

    function onFees(PoolId id, uint256 baseFee, uint256 potFee, uint160 sqrtPriceX96) external onlyHook {
        PoolInfo storage p = info[id];
        uint32 m = p.modules;

        uint256 platform = (baseFee * PLATFORM_BPS) / BPS;
        uint256 creatorCut = baseFee - platform;
        if (platform > 0) {
            platformFees[id] += platform;
            platformFeesOf[p.coin] += platform;
            platformFeesTotal[p.coin] += platform;
            emit PlatformFee(p.coin, platform);
        }
        if (creatorCut > 0) {
            if (m & Mods.CREATOR_TO_HOOK != 0 && _sinks[id].length != 0) potFee += creatorCut;
            else _creditCreator(id, creatorCut);
        }
        if (potFee > 0) _split(id, potFee);

        _work(id);

        if (m & (Mods.BUYBACK_VESTING | Mods.HOLDER_AIRDROP) != 0) {
            uint256 usd = IPadFactory(factory).quoteUsd8(p.quote);
            if (usd != 0) {
                uint256 fdv = PadMath.fdvUsd8(sqrtPriceX96, p.coinIs0, usd, p.quoteDecimals);
                if (m & Mods.BUYBACK_VESTING != 0) IBuybackVault(buybackVault).observe(id, fdv);
                if (m & Mods.HOLDER_AIRDROP != 0) IHolderVault(holderVault).observe(p.coin, fdv);
            }
        }
    }

    function _creditCreator(PoolId id, uint256 amount) private {
        PoolInfo storage p = info[id];
        creatorFeesTotal[id] += amount;
        if (p.modules & Mods.BUYBACK_VESTING != 0) {
            ledger[buybackVault][p.quote] += amount;
            IBuybackVault(buybackVault).deposit(id, amount);
        } else {
            creatorFees[id] += amount;
        }
        emit CreatorFee(id, amount);
    }

    function _split(PoolId id, uint256 pot) private {
        Sink[] storage list = _sinks[id];
        uint256 n = list.length;
        if (n == 0) {
            // a surcharge on a coin with no destination goes to its creator
            _creditCreator(id, pot);
            return;
        }
        uint256 left = pot;
        for (uint256 i = 0; i < n; i++) {
            Sink memory s = list[i];
            uint256 amount = i + 1 == n ? left : (pot * s.bps) / BPS;
            left -= amount;
            if (amount > 0) _sink(id, s.kind, s.target, amount);
        }
        emit PotSplit(id, pot);
    }

    function _sink(PoolId id, uint8 kind, address target, uint256 amount) private {
        PoolInfo storage p = info[id];
        if (kind == SinkKind.BURN) {
            pendingBurn[id] += amount;
        } else if (kind == SinkKind.DEEPEN) {
            pendingDeepen[id] += amount;
        } else if (kind == SinkKind.FLOOR) {
            ledger[floorVault][p.quote] += amount;
            IFloorVault(floorVault).fund(p.coin, amount);
        } else if (kind == SinkKind.AIRDROP) {
            ledger[holderVault][p.quote] += amount;
            IHolderVault(holderVault).fund(p.coin, p.quote, amount);
        } else if (kind == SinkKind.CREATOR) {
            _creditCreator(id, amount);
        } else {
            ledger[target][p.quote] += amount;
            if (gasleft() < 420_000) revert NotEnoughGas();
            try IPadPlugin(target).onFunds{gas: 400_000}(id, amount) {}
            catch {
                emit SinkFailed(id, kind, target);
            }
        }
    }

    /// @notice Send part of the caller's own ledger balance into one of a coin's
    ///         built-in sinks (burn, Deepen LPs, floor, holders, creator).
    function route(PoolId id, uint8 kind, uint256 amount) external {
        PoolInfo storage p = info[id];
        if (p.coin == address(0) || kind >= SinkKind.PLUGIN) revert BadSinks();
        if (kind == SinkKind.FLOOR && p.modules & Mods.BACKED_FLOOR == 0) revert BadSinks();
        if (kind == SinkKind.AIRDROP && p.modules & Mods.HOLDER_AIRDROP == 0) revert BadSinks();
        _debit(msg.sender, p.quote, amount);
        _sink(id, kind, address(0), amount);
    }

    /// @notice Run a coin's queued burn and Deepen LPs. Anyone can call it.
    function poke(PoolId id) external nonReentrant {
        poolManager.unlock(abi.encode(uint8(1), abi.encode(id)));
    }

    function _work(PoolId id) private {
        uint256 burnAmt = pendingBurn[id];
        if (burnAmt > 0) {
            try this.execBurn(id, burnAmt) returns (uint256 spent, uint256 coins) {
                pendingBurn[id] = burnAmt - spent;
                burnSpent[id] += spent;
                burnedCoins[id] += coins;
                emit Burned(id, spent, coins);
            } catch {
                emit SinkFailed(id, SinkKind.BURN, address(0));
            }
        }
        uint256 deepAmt = pendingDeepen[id];
        if (deepAmt > 0) {
            try this.execDeepen(id, deepAmt) returns (uint256 spent, uint128 liquidity) {
                pendingDeepen[id] = deepAmt - spent;
                deepened[id] += spent;
                if (spent > 0) emit LpDeepened(id, spent, liquidity);
            } catch {
                emit SinkFailed(id, SinkKind.DEEPEN, address(0));
            }
        }
    }

    /// @dev Buys the coin from its own pool and burns it. Self-call only, so a
    ///      failure rolls back cleanly and the amount stays queued.
    function execBurn(PoolId id, uint256 amount) external returns (uint256 spent, uint256 coins) {
        require(msg.sender == address(this), "self");
        PoolInfo storage p = info[id];
        PoolKey memory key = keyOf(id);
        bool zeroForOne = !p.coinIs0; // sell the quote
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amount),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        int128 dq = p.coinIs0 ? d.amount1() : d.amount0();
        int128 dc = p.coinIs0 ? d.amount0() : d.amount1();
        require(dq < 0 && dc > 0, "no fill");
        spent = uint256(uint128(-dq));
        coins = uint256(uint128(dc));
        _settle(p.quote, spent);
        poolManager.take(Currency.wrap(p.coin), address(this), coins);
        IPadCoin(p.coin).burn(coins);
    }

    /// @dev Mints quote-only liquidity between the launch edge and the current
    ///      price: the part of the launch range the price has already crossed.
    ///      The bank has no way to remove it.
    function execDeepen(PoolId id, uint256 amount) external returns (uint256 spent, uint128 liquidity) {
        require(msg.sender == address(this), "self");
        PoolInfo storage p = info[id];
        (, int24 tick,,) = poolManager.getSlot0(id);
        int24 sp = p.tickSpacing;
        int24 lower;
        int24 upper;
        if (p.coinIs0) {
            // quote is currency1: a range entirely at or below the current tick
            lower = p.tickLower;
            upper = PadMath.alignDown(tick, sp);
        } else {
            // quote is currency0: a range entirely above the current tick
            lower = PadMath.alignDown(tick, sp) + sp;
            upper = p.tickUpper;
        }
        if (upper <= lower) return (0, 0);
        uint160 a = TickMath.getSqrtPriceAtTick(lower);
        uint160 b = TickMath.getSqrtPriceAtTick(upper);
        liquidity = p.coinIs0
            ? LiquidityAmounts.getLiquidityForAmount1(a, b, amount)
            : LiquidityAmounts.getLiquidityForAmount0(a, b, amount);
        if (liquidity == 0) return (0, 0);
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            keyOf(id),
            ModifyLiquidityParams({tickLower: lower, tickUpper: upper, liquidityDelta: int256(uint256(liquidity)), salt: bytes32(0)}),
            ""
        );
        int128 dq = p.coinIs0 ? d.amount1() : d.amount0();
        int128 dc = p.coinIs0 ? d.amount0() : d.amount1();
        require(dc == 0 && dq <= 0, "not quote only");
        spent = uint256(uint128(-dq));
        require(spent <= amount, "over");
        _settle(p.quote, spent);
    }

    /// @dev Pay the PoolManager what the bank owes: claims first, tokens for the rest.
    function _settle(address asset, uint256 amount) private {
        if (amount == 0) return;
        Currency c = Currency.wrap(asset);
        uint256 claims = poolManager.balanceOf(address(this), c.toId());
        uint256 fromClaims = claims < amount ? claims : amount;
        if (fromClaims > 0) poolManager.burn(address(this), c.toId(), fromClaims);
        if (amount > fromClaims) {
            poolManager.sync(c);
            IERC20(asset).safeTransfer(address(poolManager), amount - fromClaims);
            poolManager.settle();
        }
    }

    // ---------------------------------------------------------------------
    // Ledger
    // ---------------------------------------------------------------------

    /// @notice Bring tokens in and own them on the ledger.
    function deposit(address asset, uint256 amount) external {
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);
        ledger[msg.sender][asset] += amount;
    }

    /// @notice Move part of the caller's balance to another ledger account.
    function move(address asset, address to, uint256 amount) external {
        _debit(msg.sender, asset, amount);
        ledger[to][asset] += amount;
    }

    /// @notice Pay real tokens out of the caller's own ledger balance.
    /// @dev Never call it from inside a swap: it may need to unlock the PoolManager.
    function pay(address asset, address to, uint256 amount) external nonReentrant {
        _debit(msg.sender, asset, amount);
        _send(asset, to, amount);
        emit Paid(msg.sender, asset, to, amount);
    }

    function _debit(address account, address asset, uint256 amount) private {
        uint256 bal = ledger[account][asset];
        if (bal < amount) revert Insufficient();
        ledger[account][asset] = bal - amount;
    }

    function _send(address asset, address to, uint256 amount) private {
        if (amount == 0) return;
        uint256 real = IERC20(asset).balanceOf(address(this));
        if (real >= amount) {
            IERC20(asset).safeTransfer(to, amount);
            return;
        }
        if (real > 0) IERC20(asset).safeTransfer(to, real);
        poolManager.unlock(abi.encode(uint8(0), abi.encode(asset, to, amount - real)));
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pm");
        (uint8 action, bytes memory payload) = abi.decode(data, (uint8, bytes));
        if (action == 0) {
            (address asset, address to, uint256 amount) = abi.decode(payload, (address, address, uint256));
            Currency c = Currency.wrap(asset);
            poolManager.burn(address(this), c.toId(), amount);
            poolManager.take(c, to, amount);
        } else {
            _work(abi.decode(payload, (PoolId)));
        }
        return "";
    }

    // ---------------------------------------------------------------------
    // Creator and platform
    // ---------------------------------------------------------------------

    /// @notice The creator claims the fees credited to them, in the quote asset.
    function claimCreatorFees(address coin) external nonReentrant returns (uint256 amount) {
        PoolId[] storage pools = _poolsOf[coin];
        if (pools.length == 0 || msg.sender != info[pools[0]].creator) revert NotCreator();
        // one payment per pool, each in its own pair asset; the return value is their raw sum
        for (uint256 i = 0; i < pools.length; i++) {
            PoolId id = pools[i];
            uint256 part = creatorFees[id];
            if (part == 0) continue;
            creatorFees[id] = 0;
            amount += part;
            _send(info[id].quote, msg.sender, part);
            emit CreatorClaimed(id, msg.sender, part);
        }
    }

    /// @notice Push each coin's waiting platform share to the fee recipient.
    ///         Called through the factory, which anyone can call.
    function pushPlatformFees(address[] calldata coins, address recipient) external onlyFactory nonReentrant {
        for (uint256 i = 0; i < coins.length; i++) {
            if (platformFeesOf[coins[i]] == 0) continue;
            platformFeesOf[coins[i]] = 0;
            PoolId[] storage pools = _poolsOf[coins[i]];
            for (uint256 j = 0; j < pools.length; j++) {
                uint256 amount = platformFees[pools[j]];
                if (amount == 0) continue;
                platformFees[pools[j]] = 0;
                _send(info[pools[j]].quote, recipient, amount);
                emit PlatformPushed(coins[i], recipient, amount);
            }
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
