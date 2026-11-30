// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

contract PairNativeRouter is IUnlockCallback, ReentrancyGuard, EIP712 {
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;
    using SafeERC20 for IERC20;
    IPoolManager public immutable manager;
    address public immutable factory;
    address public immutable hook;
    mapping(address => uint256) public nonces;
    bytes32 public constant TRADE_TYPEHASH = keccak256(
        "Trade(bytes32 poolId,bool zeroForOne,int256 amountSpecified,uint160 sqrtPriceLimitX96,address payer,address recipient,uint256 maxInput,uint256 minOutput,uint256 deadline,uint256 nonce,bytes32 hookDataHash)"
    );

    struct Trade {
        PoolKey key;
        IPoolManager.SwapParams params;
        address payer;
        address recipient;
        uint256 maxInput;
        uint256 minOutput;
        uint256 deadline;
        bytes hookData;
    }

    struct Execution {
        Trade trade;
        address funding;
        bool simulation;
    }
    address private payerContext;
    bytes32 private swapContext;
    bool private executing;
    error Invalid();
    error Unauthorized();
    error Slippage();
    error UnsupportedTransfer();
    error QuoteResult(uint256 input, uint256 output);
    event TradeExecuted(
        bytes32 indexed poolId,
        address indexed payer,
        address indexed recipient,
        address inputAsset,
        address outputAsset,
        uint256 input,
        uint256 output
    );

    constructor(IPoolManager manager_, address factory_, address hook_) EIP712("Pair native trades", "1") {
        manager = manager_;
        factory = factory_;
        hook = hook_;
    }

    receive() external payable {
        if (msg.sender != address(manager)) revert Unauthorized();
    }

    function authenticatedPayer(bytes32 id, IPoolManager.SwapParams calldata params) external view returns (address) {
        if (msg.sender != hook || !executing || swapContext != keccak256(abi.encode(id, params))) return address(0);
        return payerContext;
    }

    function tradeDigest(Trade calldata t, uint256 nonce) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    TRADE_TYPEHASH,
                    PoolId.unwrap(PoolIdLibrary.toId(t.key)),
                    t.params.zeroForOne,
                    t.params.amountSpecified,
                    t.params.sqrtPriceLimitX96,
                    t.payer,
                    t.recipient,
                    t.maxInput,
                    t.minOutput,
                    t.deadline,
                    nonce,
                    keccak256(t.hookData)
                )
            )
        );
    }

    function swap(Trade calldata t) external payable nonReentrant returns (uint256 input, uint256 output) {
        if (t.payer != msg.sender) revert Unauthorized();
        return _execute(t, t.payer, false);
    }

    function swapFor(Trade calldata t, uint256 nonce, bytes calldata signature)
        external
        payable
        nonReentrant
        returns (uint256 input, uint256 output)
    {
        if (nonce != nonces[t.payer]++) revert Unauthorized();
        if (!SignatureChecker.isValidSignatureNow(t.payer, tradeDigest(t, nonce), signature)) revert Unauthorized();
        return _execute(t, t.payer, false);
    }

    function initialBuy(Trade calldata t) external payable nonReentrant returns (uint256 input, uint256 output) {
        if (msg.sender != factory) revert Unauthorized();
        return _execute(t, msg.sender, false);
    }

    function quote(Trade calldata t) external nonReentrant returns (uint256 input, uint256 output) {
        _validate(t);
        payerContext = t.payer;
        swapContext = keccak256(abi.encode(PoolId.unwrap(PoolIdLibrary.toId(t.key)), t.params));
        executing = true;
        try manager.unlock(abi.encode(Execution(t, t.payer, true))) {
            revert Invalid();
        } catch (bytes memory reason) {
            executing = false;
            delete payerContext;
            delete swapContext;
            if (reason.length != 68 || bytes4(reason) != QuoteResult.selector) {
                assembly ("memory-safe") { revert(add(reason, 32), mload(reason)) }
            }
            assembly ("memory-safe") {
                input := mload(add(reason, 36))
                output := mload(add(reason, 68))
            }
        }
    }

    function _validate(Trade memory t) private view {
        if (
            address(t.key.hooks) != hook || t.payer == address(0) || t.recipient == address(0)
                || t.deadline < block.timestamp || t.params.amountSpecified == 0 || t.maxInput == 0 || t.minOutput == 0
        ) revert Invalid();
    }

    function _execute(Trade memory t, address funding, bool simulation)
        private
        returns (uint256 input, uint256 output)
    {
        _validate(t);
        address inputAsset = Currency.unwrap(t.params.zeroForOne ? t.key.currency0 : t.key.currency1);
        if (msg.value != (inputAsset == address(0) ? t.maxInput : 0)) revert Invalid();
        payerContext = t.payer;
        swapContext = keccak256(abi.encode(PoolId.unwrap(PoolIdLibrary.toId(t.key)), t.params));
        executing = true;
        (input, output) = abi.decode(manager.unlock(abi.encode(Execution(t, funding, simulation))), (uint256, uint256));
        executing = false;
        delete payerContext;
        delete swapContext;
        if (inputAsset == address(0) && msg.value > input) {
            (bool ok,) = msg.sender.call{value: msg.value - input}("");
            if (!ok) revert Invalid();
        }
        emit TradeExecuted(
            PoolId.unwrap(PoolIdLibrary.toId(t.key)),
            t.payer,
            t.recipient,
            inputAsset,
            Currency.unwrap(t.params.zeroForOne ? t.key.currency1 : t.key.currency0),
            input,
            output
        );
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        if (msg.sender != address(manager) || !executing) revert Unauthorized();
        Execution memory e = abi.decode(raw, (Execution));
        Trade memory t = e.trade;
        BalanceDelta delta = manager.swap(t.key, t.params, t.hookData);
        int128 inputDelta = t.params.zeroForOne ? delta.amount0() : delta.amount1();
        int128 outputDelta = t.params.zeroForOne ? delta.amount1() : delta.amount0();
        if (inputDelta >= 0 || outputDelta <= 0) revert Invalid();
        uint256 input = uint256(-int256(inputDelta));
        uint256 output = uint256(uint128(outputDelta));
        if (e.simulation) revert QuoteResult(input, output);
        if (
            input > t.maxInput || output < t.minOutput
                || (t.params.amountSpecified > 0 && output < uint256(t.params.amountSpecified))
        ) revert Slippage();
        Currency inputCurrency = t.params.zeroForOne ? t.key.currency0 : t.key.currency1;
        Currency outputCurrency = t.params.zeroForOne ? t.key.currency1 : t.key.currency0;
        address asset = Currency.unwrap(inputCurrency);
        if (asset == address(0)) {
            manager.sync(inputCurrency);
            manager.settle{value: input}();
        } else {
            manager.sync(inputCurrency);
            IERC20(asset).safeTransferFrom(e.funding, address(manager), input);
            if (manager.settle() != input) revert UnsupportedTransfer();
        }
        address outAsset = Currency.unwrap(outputCurrency);
        uint256 beforeBalance = outAsset == address(0) ? 0 : IERC20(outAsset).balanceOf(t.recipient);
        manager.take(outputCurrency, t.recipient, output);
        if (outAsset != address(0) && IERC20(outAsset).balanceOf(t.recipient) != beforeBalance + output) {
            revert UnsupportedTransfer();
        }
        return abi.encode(input, output);
    }
}
