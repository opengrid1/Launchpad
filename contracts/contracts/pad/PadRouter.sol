// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

import {IPadFactory, IWETH} from "./PadTypes.sol";

/// @title PadRouter
/// @notice Buys and sells launched coins against their own pool. It names the
///         trader in hookData, so games and rewards credit the real wallet,
///         pays exactly the input and refunds the rest. ETH pairs trade with
///         native ETH: the router wraps and unwraps.
///
///         A coin paired with another asset (a stock, a dollar) can still be
///         bought and sold with ETH along a route: a list of other Uniswap v4
///         pools that lead from WETH to that asset. The caller supplies the
///         route and is protected by the minimum it asks for.
contract PadRouter is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;

    IPoolManager public immutable poolManager;
    IPadFactory public immutable factory;
    address public immutable weth;

    error Slippage();
    error NotEthPair();
    error EthSendFailed();
    error BadRoute();
    /// @dev Carries the result of `previewVia` out of the swap it undoes.
    error Preview(uint256 out);

    constructor(IPoolManager pm, IPadFactory factory_, address weth_) {
        poolManager = pm;
        factory = factory_;
        weth = weth_;
    }

    receive() external payable {}

    // ---------------------------------------------------------------------
    // ETH pairs
    // ---------------------------------------------------------------------

    /// @notice Buy with native ETH, exact input.
    function buy(address coin, uint256 minOut, address to) external payable nonReentrant returns (uint256 out) {
        PoolKey memory key = _ethKey(coin);
        IWETH(weth).deposit{value: msg.value}();
        (, out) = _swap(key, coin, true, -int256(msg.value));
        if (out < minOut) revert Slippage();
        IERC20(coin).safeTransfer(to, out);
    }

    /// @notice Buy an exact number of coins with native ETH; unused ETH is refunded.
    function buyExactOut(address coin, uint256 coinOut, address to) external payable nonReentrant returns (uint256 paid) {
        PoolKey memory key = _ethKey(coin);
        IWETH(weth).deposit{value: msg.value}();
        (paid,) = _swap(key, coin, true, int256(coinOut));
        IERC20(coin).safeTransfer(to, coinOut);
        _sendEth(msg.sender, msg.value - paid);
    }

    /// @notice Sell coins for native ETH, exact input.
    function sell(address coin, uint256 amountIn, uint256 minOut, address to) external nonReentrant returns (uint256 out) {
        PoolKey memory key = _ethKey(coin);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        (out,) = _swap(key, coin, false, -int256(amountIn));
        if (out < minOut) revert Slippage();
        _sendEth(to, out);
    }

    /// @notice Sell coins for an exact amount of native ETH; unused coins are refunded.
    function sellExactOut(address coin, uint256 ethOut, uint256 maxIn, address to) external nonReentrant returns (uint256 coinIn) {
        PoolKey memory key = _ethKey(coin);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), maxIn);
        (, coinIn) = _swap(key, coin, false, int256(ethOut));
        IERC20(coin).safeTransfer(msg.sender, maxIn - coinIn);
        _sendEth(to, ethOut);
    }

    // ---------------------------------------------------------------------
    // Any pair, in the pair asset itself
    // ---------------------------------------------------------------------

    function buyWithQuote(address coin, uint256 quoteIn, uint256 minOut, address to) external nonReentrant returns (uint256 out) {
        PoolKey memory key = factory.poolKeyOf(coin);
        IERC20(_quoteOf(key, coin)).safeTransferFrom(msg.sender, address(this), quoteIn);
        (, out) = _swap(key, coin, true, -int256(quoteIn));
        if (out < minOut) revert Slippage();
        IERC20(coin).safeTransfer(to, out);
    }

    function sellForQuote(address coin, uint256 amountIn, uint256 minOut, address to) external nonReentrant returns (uint256 out) {
        PoolKey memory key = factory.poolKeyOf(coin);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        (out,) = _swap(key, coin, false, -int256(amountIn));
        if (out < minOut) revert Slippage();
        IERC20(_quoteOf(key, coin)).safeTransfer(to, out);
    }

    // ---------------------------------------------------------------------
    // One market of a multi-pair coin, picked by its pair asset
    // ---------------------------------------------------------------------

    function buyOn(address coin, address quote, uint256 quoteIn, uint256 minOut, address to)
        external
        nonReentrant
        returns (uint256 out)
    {
        PoolKey memory key = factory.poolKeyFor(coin, quote);
        IERC20(quote).safeTransferFrom(msg.sender, address(this), quoteIn);
        (, out) = _swap(key, coin, true, -int256(quoteIn));
        if (out < minOut) revert Slippage();
        IERC20(coin).safeTransfer(to, out);
    }

    function sellOn(address coin, address quote, uint256 amountIn, uint256 minOut, address to)
        external
        nonReentrant
        returns (uint256 out)
    {
        PoolKey memory key = factory.poolKeyFor(coin, quote);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        (out,) = _swap(key, coin, false, -int256(amountIn));
        if (out < minOut) revert Slippage();
        IERC20(quote).safeTransfer(to, out);
    }

    // ---------------------------------------------------------------------
    // Any pair, paid in ETH along a route
    // ---------------------------------------------------------------------
    //
    // A route is abi.encode(bytes v3Path, address[] unused, PoolKey[] hops). The
    // hops are Uniswap v4 pools in order from WETH to the pair asset. The first
    // two fields exist so the flywheel can store the same bytes for either kind
    // of path; the router reads only the hops.

    /// @notice Buy a coin with native ETH on a pair that is not ETH: the ETH is
    ///         swapped along the route to the pair asset, then into the coin.
    function buyVia(address coin, address quote, bytes calldata route, uint256 minOut, address to)
        external
        payable
        nonReentrant
        returns (uint256 out)
    {
        PoolKey memory key = factory.poolKeyFor(coin, quote);
        IWETH(weth).deposit{value: msg.value}();
        uint256 quoteIn = _along(_hops(route), weth, quote, msg.value);
        (, out) = _swap(key, coin, true, -int256(quoteIn));
        if (out < minOut) revert Slippage();
        IERC20(coin).safeTransfer(to, out);
    }

    /// @notice Sell a coin for native ETH on a pair that is not ETH: the coin is
    ///         sold for the pair asset, which is swapped back along the route.
    function sellVia(address coin, address quote, uint256 amountIn, bytes calldata route, uint256 minEthOut, address to)
        external
        nonReentrant
        returns (uint256 out)
    {
        PoolKey memory key = factory.poolKeyFor(coin, quote);
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amountIn);
        (uint256 quoteOut,) = _swap(key, coin, false, -int256(amountIn));
        out = _along(_hops(route), quote, weth, quoteOut);
        if (out < minEthOut) revert Slippage();
        _sendEth(to, out);
    }

    /// @notice Swap a pair asset to WETH along a route. The flywheel uses it for
    ///         the platform share of fees paid in a pair asset.
    function toWeth(address asset, uint256 amountIn, bytes calldata route, uint256 minOut, address to)
        external
        nonReentrant
        returns (uint256 out)
    {
        IERC20(asset).safeTransferFrom(msg.sender, address(this), amountIn);
        out = _along(_hops(route), asset, weth, amountIn);
        if (out < minOut) revert Slippage();
        IERC20(weth).safeTransfer(to, out);
    }

    /// @notice What `buyVia` (ETH in, coins out) or `sellVia` (coins in, ETH out)
    ///         would return right now. It runs the swaps and undoes them, so it
    ///         needs no funds; call it with eth_call from the trader's address.
    function previewVia(address coin, address quote, bytes calldata route, bool isBuy, uint256 amountIn)
        external
        returns (uint256 out)
    {
        PoolKey[] memory hops = _hops(route);
        uint256 n = hops.length;
        PoolKey[] memory path = new PoolKey[](n + 1);
        PoolKey memory key = factory.poolKeyFor(coin, quote);
        // a buy walks the hops outwards and ends in the coin's pool; a sell starts there and walks them back
        for (uint256 i; i < n; ++i) path[isBuy ? i : i + 1] = hops[isBuy ? i : n - 1 - i];
        path[isBuy ? n : 0] = key;
        try poolManager.unlock(abi.encode(uint8(1), abi.encode(path, isBuy ? weth : coin, amountIn, key.toId(), msg.sender))) {
            revert BadRoute();
        } catch (bytes memory reason) {
            if (reason.length == 36 && bytes4(reason) == Preview.selector) {
                assembly ("memory-safe") {
                    out := mload(add(reason, 36))
                }
            } else {
                assembly ("memory-safe") {
                    revert(add(reason, 32), mload(reason))
                }
            }
        }
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _hops(bytes calldata route) private pure returns (PoolKey[] memory hops) {
        (,, hops) = abi.decode(route, (bytes, address[], PoolKey[]));
        if (hops.length == 0) revert BadRoute();
    }

    /// @dev Swap `amount` of `from` into `to_` through the hops, exact input at every step.
    ///      The hops are listed from WETH outwards, so a swap that starts at WETH
    ///      walks them forwards and any other walks them backwards.
    function _along(PoolKey[] memory hops, address from, address to_, uint256 amount) private returns (uint256) {
        uint256 n = hops.length;
        bool forward = from == weth;
        address cur = from;
        for (uint256 i; i < n; ++i) {
            PoolKey memory k = hops[forward ? i : n - 1 - i];
            address c0 = Currency.unwrap(k.currency0);
            bool zeroForOne = cur == c0;
            if (!zeroForOne && cur != Currency.unwrap(k.currency1)) revert BadRoute();
            bytes memory res = poolManager.unlock(abi.encode(uint8(0), abi.encode(k, zeroForOne, -int256(amount), address(0))));
            (uint256 a0, uint256 a1) = abi.decode(res, (uint256, uint256));
            amount = zeroForOne ? a1 : a0;
            cur = zeroForOne ? Currency.unwrap(k.currency1) : c0;
        }
        if (cur != to_) revert BadRoute();
        return amount;
    }

    /// @dev The coin's ETH market: its only pair, or the ETH one of a multi-pair coin.
    function _ethKey(address coin) private view returns (PoolKey memory key) {
        try factory.poolKeyFor(coin, weth) returns (PoolKey memory k) {
            key = k;
        } catch {
            revert NotEthPair();
        }
    }

    function _quoteOf(PoolKey memory key, address coin) private pure returns (address) {
        return Currency.unwrap(key.currency0) == coin ? Currency.unwrap(key.currency1) : Currency.unwrap(key.currency0);
    }

    /// @return quoteAmount quote paid (buy) or received (sell), coinAmount coins received (buy) or paid (sell)
    function _swap(PoolKey memory key, address coin, bool isBuy, int256 amountSpecified)
        private
        returns (uint256 quoteAmount, uint256 coinAmount)
    {
        bool coinIs0 = Currency.unwrap(key.currency0) == coin;
        bool zeroForOne = isBuy != coinIs0;
        bytes memory res = poolManager.unlock(abi.encode(uint8(0), abi.encode(key, zeroForOne, amountSpecified, msg.sender)));
        (uint256 a0, uint256 a1) = abi.decode(res, (uint256, uint256));
        (coinAmount, quoteAmount) = coinIs0 ? (a0, a1) : (a1, a0);
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pm");
        (uint8 kind, bytes memory data) = abi.decode(raw, (uint8, bytes));
        if (kind == 1) _preview(data);
        (PoolKey memory key, bool zeroForOne, int256 amountSpecified, address trader) =
            abi.decode(data, (PoolKey, bool, int256, address));
        BalanceDelta delta = _pmSwap(key, zeroForOne, amountSpecified, trader);
        return abi.encode(_resolve(key.currency0, delta.amount0()), _resolve(key.currency1, delta.amount1()));
    }

    /// @dev One swap to the end of the price range. A coin's own pool is told who
    ///      the trader is; a pool that is only a hop gets no hook data.
    function _pmSwap(PoolKey memory key, bool zeroForOne, int256 amountSpecified, address trader)
        private
        returns (BalanceDelta)
    {
        return poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            trader == address(0) ? bytes("") : abi.encode(trader)
        );
    }

    /// @dev Runs a whole path inside one unlock and reverts with what came out,
    ///      so nothing is paid and nothing changes.
    function _preview(bytes memory data) private {
        (PoolKey[] memory path, address cur, uint256 amount, PoolId coinPool, address trader) =
            abi.decode(data, (PoolKey[], address, uint256, PoolId, address));
        for (uint256 i; i < path.length; ++i) {
            PoolKey memory k = path[i];
            address c0 = Currency.unwrap(k.currency0);
            bool zeroForOne = cur == c0;
            if (!zeroForOne && cur != Currency.unwrap(k.currency1)) revert BadRoute();
            bool own = PoolId.unwrap(k.toId()) == PoolId.unwrap(coinPool);
            BalanceDelta d = _pmSwap(k, zeroForOne, -int256(amount), own ? trader : address(0));
            int128 got = zeroForOne ? d.amount1() : d.amount0();
            amount = got > 0 ? uint256(uint128(got)) : 0;
            cur = zeroForOne ? Currency.unwrap(k.currency1) : c0;
        }
        revert Preview(amount);
    }

    function _resolve(Currency c, int128 amount) private returns (uint256 abs_) {
        if (amount < 0) {
            abs_ = uint256(uint128(-amount));
            poolManager.sync(c);
            IERC20(Currency.unwrap(c)).safeTransfer(address(poolManager), abs_);
            poolManager.settle();
        } else if (amount > 0) {
            abs_ = uint256(uint128(amount));
            poolManager.take(c, address(this), abs_);
        }
    }

    function _sendEth(address to, uint256 amount) private {
        if (amount == 0) return;
        IWETH(weth).withdraw(amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthSendFailed();
    }
}
