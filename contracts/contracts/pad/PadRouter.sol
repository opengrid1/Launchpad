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

import {IPadFactory, IWETH} from "./PadTypes.sol";

/// @title PadRouter
/// @notice Buys and sells launched coins against their own pool. It names the
///         trader in hookData, so games and rewards credit the real wallet,
///         pays exactly the input and refunds the rest. ETH pairs trade with
///         native ETH: the router wraps and unwraps.
contract PadRouter is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IPoolManager public immutable poolManager;
    IPadFactory public immutable factory;
    address public immutable weth;

    error Slippage();
    error NotEthPair();
    error EthSendFailed();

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
    // Internals
    // ---------------------------------------------------------------------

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
        bytes memory res = poolManager.unlock(abi.encode(key, zeroForOne, amountSpecified, msg.sender));
        (uint256 a0, uint256 a1) = abi.decode(res, (uint256, uint256));
        (coinAmount, quoteAmount) = coinIs0 ? (a0, a1) : (a1, a0);
    }

    function unlockCallback(bytes calldata raw) external override returns (bytes memory) {
        require(msg.sender == address(poolManager), "not pm");
        (PoolKey memory key, bool zeroForOne, int256 amountSpecified, address trader) =
            abi.decode(raw, (PoolKey, bool, int256, address));
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            abi.encode(trader)
        );
        return abi.encode(_resolve(key.currency0, delta.amount0()), _resolve(key.currency1, delta.amount1()));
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
