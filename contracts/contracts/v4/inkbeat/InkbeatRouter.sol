// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";


interface IInkbeatListings {
    function listings(address coin) external view returns (address creator, address pair, uint16 taxBps, uint64 createdAt, bytes32 poolId);
    function poolKeyOf(address coin) external view returns (PoolKey memory);
}

interface IWrappedNative {
    function deposit() external payable;
    function withdraw(uint256) external;
}

/// @dev A concentrated-liquidity pool with the Uniswap V3 swap surface:
///      Aerodrome Slipstream pools (and Uniswap V3 pools) on Base.
interface ICLPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
}

/// @dev Uniswap V3 SwapRouter02 multi-hop surface (no deadline).
interface ISwapRouter02 {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }
    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

/// @title InkbeatRouter
/// @notice Buys and sells Inkbeat coins with ETH. A coin is paired with native ETH (its pair is the zero
///         address) or with a tokenized stock. For an ETH pair the router swaps in the coin's own pool
///         and nothing else. For a stock pair it wraps the ETH and walks a route the caller names to the
///         stock first, exactly as the Octink router does (PadV2Router), and back again on a sale.
///         It holds nothing between calls and has no owner.
contract InkbeatRouter is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IPoolManager public immutable poolManager;
    IInkbeatListings public immutable factory;
    address public immutable weth;
    ISwapRouter02 public immutable v3Router;

    struct V4Swap {
        PoolKey key;
        bool zeroForOne;
        uint256 amountIn;
    }

    event Bought(address indexed coin, address indexed buyer, uint256 ethIn, uint256 pairIn, uint256 coinOut);
    event Sold(address indexed coin, address indexed seller, uint256 coinIn, uint256 pairOut, uint256 ethOut);

    error NotListed();
    error Slippage();
    error ZeroAmount();
    error BadRoute();
    error PartialFill();
    error NoOutput();

    /// @dev Longest Uniswap V4 leg a route may have.
    uint256 internal constant MAX_V4_HOPS = 6;
    /// @dev Longest concentrated-liquidity leg a route may have.
    uint256 internal constant MAX_CL_HOPS = 4;
    /// @dev The pool a CL swap is running against: the only caller its
    ///      swap callback accepts. Zero outside a swap.
    address private _clPool;

    constructor(IPoolManager pm, IInkbeatListings factory_, address weth_, ISwapRouter02 v3Router_) {
        poolManager = pm;
        factory = factory_;
        weth = weth_;
        v3Router = v3Router_;
    }

    receive() external payable {}

    // ---------------------------------------------------------------------
    // ETH in / ETH out
    // ---------------------------------------------------------------------

    /// @notice Buy `coin` with the ETH sent, along `route` (empty for an ETH pair).
    function buy(address coin, bytes calldata route, uint256 minCoinOut) external payable nonReentrant returns (uint256 coinOut) {
        if (msg.value == 0) revert ZeroAmount();
        address pair = _pairOf(coin);
        uint256 pairIn = pair == address(0) ? msg.value : _ethToPair(pair, msg.value, route);
        coinOut = _coinSwap(coin, pair, pairIn);
        if (coinOut < minCoinOut) revert Slippage();
        IERC20(coin).safeTransfer(msg.sender, coinOut);
        emit Bought(coin, msg.sender, msg.value, pairIn, coinOut);
    }

    /// @notice Sell `amountIn` of `coin` for ETH along `route` (the buy route;
    ///         the router walks it backwards).
    function sell(address coin, uint256 amountIn, bytes calldata route, uint256 minEthOut) external nonReentrant returns (uint256 ethOut) {
        if (amountIn == 0) revert ZeroAmount();
        address pair = _pairOf(coin);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        uint256 pairOut = _coinSwap(coin, coin, amountIn);
        ethOut = pair == address(0) ? pairOut : _pairToWeth(pair, pairOut, route);
        if (ethOut < minEthOut) revert Slippage();
        if (pair != address(0)) IWrappedNative(weth).withdraw(ethOut);
        (bool ok,) = msg.sender.call{value: ethOut}("");
        require(ok, "eth xfer");
        emit Sold(coin, msg.sender, amountIn, pairOut, ethOut);
    }

    // ---------------------------------------------------------------------
    // Pair in / pair out (for wallets that hold the stock)
    // ---------------------------------------------------------------------

    function buyWithPair(address coin, uint256 pairIn, uint256 minCoinOut) external nonReentrant returns (uint256 coinOut) {
        if (pairIn == 0) revert ZeroAmount();
        address pair = _pairOf(coin);
        if (pair == address(0)) revert BadRoute(); // an ETH pair is bought with {buy}
        IERC20(pair).safeTransferFrom(msg.sender, address(this), pairIn);
        coinOut = _coinSwap(coin, pair, pairIn);
        if (coinOut < minCoinOut) revert Slippage();
        IERC20(coin).safeTransfer(msg.sender, coinOut);
        emit Bought(coin, msg.sender, 0, pairIn, coinOut);
    }

    function sellForPair(address coin, uint256 amountIn, uint256 minPairOut) external nonReentrant returns (uint256 pairOut) {
        if (amountIn == 0) revert ZeroAmount();
        address pair = _pairOf(coin);
        if (pair == address(0)) revert BadRoute(); // an ETH pair is sold with {sell}
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        pairOut = _coinSwap(coin, coin, amountIn);
        if (pairOut < minPairOut) revert Slippage();
        IERC20(pair).safeTransfer(msg.sender, pairOut);
        emit Sold(coin, msg.sender, amountIn, pairOut, 0);
    }

    // ---------------------------------------------------------------------
    // Conversions for the factory (first buy) and coins (claim as ETH)
    // ---------------------------------------------------------------------

    /// @notice Turn the ETH sent into `pair` along `route`, delivered to `to`.
    function ethToPair(address pair, bytes calldata route, address to, uint256 minOut) external payable nonReentrant returns (uint256 pairOut) {
        if (msg.value == 0) revert ZeroAmount();
        if (pair == address(0)) revert BadRoute();
        pairOut = _ethToPair(pair, msg.value, route);
        if (pairOut < minOut) revert Slippage();
        IERC20(pair).safeTransfer(to, pairOut);
    }

    /// @notice Pull `amount` of `pair` from the caller, turn it into ETH along
    ///         `route` (walked backwards) and send it to `to`.
    function pairToEth(address pair, uint256 amount, address to, uint256 minOut, bytes calldata route) external nonReentrant returns (uint256 ethOut) {
        if (amount == 0) return 0;
        if (pair == address(0)) revert BadRoute();
        IERC20(pair).safeTransferFrom(msg.sender, address(this), amount);
        ethOut = _pairToWeth(pair, amount, route);
        if (ethOut < minOut) revert Slippage();
        IWrappedNative(weth).withdraw(ethOut);
        (bool ok,) = to.call{value: ethOut}("");
        require(ok, "eth xfer");
    }

    // ---------------------------------------------------------------------
    // Routing
    // ---------------------------------------------------------------------

    /// @dev A route is abi.encode(bytes v3Path, address[] clPools, PoolKey[] v4Path):
    ///      an optional Uniswap V3 path starting at WETH, then concentrated-
    ///      liquidity pools (Aerodrome Slipstream) walked in order, then Uniswap
    ///      V4 pools walked in order (each may have a hook), ending at the pair.
    ///      Empty for a WETH pair. The caller names the pools and trades its own
    ///      funds through them.
    function _decode(bytes calldata route) internal pure returns (bytes memory v3Path, address[] memory clPools, PoolKey[] memory v4Path) {
        if (route.length == 0) return (v3Path, clPools, v4Path);
        (v3Path, clPools, v4Path) = abi.decode(route, (bytes, address[], PoolKey[]));
        if (v4Path.length > MAX_V4_HOPS || clPools.length > MAX_CL_HOPS) revert BadRoute();
    }

    /// @dev Forward: WETH -[v3Path]-> X -[v4Path...]-> pair. Returns pair held here.
    function _ethToPair(address pair, uint256 ethAmount, bytes calldata route) internal returns (uint256 amount) {
        IWrappedNative(weth).deposit{value: ethAmount}();
        if (pair == weth) return ethAmount;
        (bytes memory v3Path, address[] memory clPools, PoolKey[] memory v4Path) = _decode(route);
        address held = weth;
        amount = ethAmount;
        if (v3Path.length > 0) {
            if (_first(v3Path) != weth) revert BadRoute();
            IERC20(weth).forceApprove(address(v3Router), amount);
            amount = v3Router.exactInput(ISwapRouter02.ExactInputParams({path: v3Path, recipient: address(this), amountIn: amount, amountOutMinimum: 0}));
            held = _last(v3Path);
        }
        for (uint256 i; i < clPools.length; ++i) (held, amount) = _clSwap(clPools[i], held, amount);
        for (uint256 i; i < v4Path.length; ++i) {
            address other = _otherSide(v4Path[i], held);
            amount = _v4Swap(v4Path[i], held, amount);
            held = other;
        }
        if (held != pair) revert BadRoute();
    }

    /// @dev Backward: pair -[v4Path reversed]-> X -[reversed v3Path]-> WETH. Returns WETH held.
    function _pairToWeth(address pair, uint256 pairAmount, bytes calldata route) internal returns (uint256 amount) {
        if (pair == weth) return pairAmount;
        (bytes memory v3Path, address[] memory clPools, PoolKey[] memory v4Path) = _decode(route);
        address held = pair;
        amount = pairAmount;
        for (uint256 i = v4Path.length; i > 0; --i) {
            address other = _otherSide(v4Path[i - 1], held);
            amount = _v4Swap(v4Path[i - 1], held, amount);
            held = other;
        }
        for (uint256 i = clPools.length; i > 0; --i) (held, amount) = _clSwap(clPools[i - 1], held, amount);
        if (v3Path.length > 0) {
            if (_last(v3Path) != held || _first(v3Path) != weth) revert BadRoute();
            bytes memory rev = _reverse(v3Path);
            IERC20(held).forceApprove(address(v3Router), amount);
            amount = v3Router.exactInput(ISwapRouter02.ExactInputParams({path: rev, recipient: address(this), amountIn: amount, amountOutMinimum: 0}));
            held = weth;
        }
        if (held != weth) revert BadRoute();
    }

    /// @dev Swap all of `amountIn` of `tokenIn` in a concentrated-liquidity
    ///      pool; the pool must take all of it and give something back.
    function _clSwap(address pool, address tokenIn, uint256 amountIn) internal returns (address tokenOut, uint256 amountOut) {
        if (amountIn == 0 || amountIn > uint256(type(int256).max)) revert ZeroAmount();
        address t0 = ICLPool(pool).token0();
        address t1 = ICLPool(pool).token1();
        bool zeroForOne;
        if (tokenIn == t0) {
            zeroForOne = true;
            tokenOut = t1;
        } else if (tokenIn == t1) {
            tokenOut = t0;
        } else {
            revert BadRoute();
        }
        _clPool = pool;
        (int256 a0, int256 a1) = ICLPool(pool).swap(
            address(this), zeroForOne, int256(amountIn), zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1, abi.encode(tokenIn)
        );
        _clPool = address(0);
        (int256 dIn, int256 dOut) = zeroForOne ? (a0, a1) : (a1, a0);
        if (dIn != int256(amountIn)) revert PartialFill();
        if (dOut >= 0) revert NoOutput();
        amountOut = uint256(-dOut);
    }

    /// @dev Pay a CL pool what this router owes it, during its own swap only.
    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata data) external {
        if (_clPool == address(0) || msg.sender != _clPool) revert BadRoute();
        address tokenIn = abi.decode(data, (address));
        int256 owed = amount0Delta > 0 ? amount0Delta : amount1Delta;
        if (owed <= 0) revert NoOutput();
        IERC20(tokenIn).safeTransfer(msg.sender, uint256(owed));
    }

    function _otherSide(PoolKey memory key, address held) internal pure returns (address) {
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        if (held == c0) return c1;
        if (held == c1) return c0;
        revert BadRoute();
    }

    /// @dev First / last token of a V3 path (20-byte address, 3-byte fee, ...).
    function _first(bytes memory path) internal pure returns (address a) {
        assembly { a := shr(96, mload(add(path, 32))) }
    }

    function _last(bytes memory path) internal pure returns (address a) {
        uint256 off = path.length - 20;
        assembly { a := shr(96, mload(add(add(path, 32), off))) }
    }

    /// @dev Reverse a V3 path: tokenA fee tokenB fee tokenC -> tokenC fee tokenB fee tokenA.
    function _reverse(bytes memory path) internal pure returns (bytes memory out) {
        uint256 hops = (path.length - 20) / 23;
        out = new bytes(path.length);
        // copy tokens: token i at offset 23*i; fees at 23*i + 20
        for (uint256 i = 0; i <= hops; i++) {
            uint256 src = 23 * i;
            uint256 dst = 23 * (hops - i);
            for (uint256 b = 0; b < 20; b++) out[dst + b] = path[src + b];
        }
        for (uint256 i = 0; i < hops; i++) {
            uint256 src = 23 * i + 20;
            uint256 dst = 23 * (hops - 1 - i) + 20;
            for (uint256 b = 0; b < 3; b++) out[dst + b] = path[src + b];
        }
    }

    // ---------------------------------------------------------------------
    // V4 swap plumbing (any pool, via PoolManager.unlock)
    // ---------------------------------------------------------------------

    function _pairOf(address coin) internal view returns (address pair) {
        uint64 createdAt;
        (, pair,, createdAt,) = factory.listings(coin);
        if (createdAt == 0) revert NotListed();
    }

    /// @dev Swap through the coin's own pool: `currencyIn` is the coin (sell) or its pair (buy).
    function _coinSwap(address coin, address currencyIn, uint256 amountIn) internal returns (uint256) {
        return _v4Swap(factory.poolKeyOf(coin), currencyIn, amountIn);
    }

    function _v4Swap(PoolKey memory key, address currencyIn, uint256 amountIn) internal returns (uint256 amountOut) {
        if (amountIn == 0) return 0;
        bool zeroForOne = currencyIn == Currency.unwrap(key.currency0);
        bytes memory res = poolManager.unlock(abi.encode(V4Swap(key, zeroForOne, amountIn)));
        amountOut = abi.decode(res, (uint256));
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pool manager");
        V4Swap memory a = abi.decode(data, (V4Swap));
        BalanceDelta delta = poolManager.swap(
            a.key,
            SwapParams({
                zeroForOne: a.zeroForOne,
                amountSpecified: -int256(a.amountIn),
                sqrtPriceLimitX96: a.zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (int128 dIn, int128 dOut) = a.zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
        // The pool must take the whole input and hand something back. A pool
        // that fills only part of the trade, or a hook that leaves the swapper
        // owing the output side, would otherwise strand tokens in this contract.
        if (dIn >= 0 || uint256(uint128(-dIn)) != a.amountIn) revert PartialFill();
        if (dOut <= 0) revert NoOutput();
        _resolve(a.key.currency0, delta.amount0());
        _resolve(a.key.currency1, delta.amount1());
        return abi.encode(uint256(uint128(dOut)));
    }

    function _resolve(Currency currency, int128 amount) internal {
        if (amount < 0) {
            uint256 owed = uint256(uint128(-amount));
            poolManager.sync(currency);
            if (Currency.unwrap(currency) == address(0)) {
                poolManager.settle{value: owed}();
            } else {
                IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), owed);
                poolManager.settle();
            }
        } else if (amount > 0) {
            poolManager.take(currency, address(this), uint256(uint128(amount)));
        }
    }
}
