// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Test} from "forge-std/Test.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {PairFeeMath} from "../src/PairFeeMath.sol";
import {PairLaunchHook} from "../src/PairLaunchHook.sol";
import {PairFeeVault} from "../src/PairFeeVault.sol";
import {PairNativeRouter} from "../src/PairNativeRouter.sol";
import {PairNativeFactory} from "./helpers/DirectPoolFactory.sol";
import {PairLaunchToken} from "../src/PairLaunchToken.sol";
import {PairPositionLocker, IPositionMinter} from "../src/PairPositionLocker.sol";
import {MockPositionManager} from "./helpers/MockPositionManager.sol";

contract QuoteToken is ERC20 {
    uint8 private d;
    bool public taxed;

    constructor(uint8 decimals_) ERC20("Quote", "Q") {
        d = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return d;
    }

    function mint(address who, uint256 amount) external {
        _mint(who, amount);
    }

    function setTaxed(bool yes) external {
        taxed = yes;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (taxed && from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0), fee);
            value -= fee;
        }
        super._update(from, to, value);
    }
}

contract ContractWallet {
    address public owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(hash, signature) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }

    function approve(address token, address spender) external {
        require(msg.sender == owner);
        IERC20(token).approve(spender, type(uint256).max);
    }
    receive() external payable {}
}

/// @dev An independent V4 settlement path with no Pair-specific fee logic or identity hints.
contract ForeignRouter is IUnlockCallback {
    using BalanceDeltaLibrary for BalanceDelta;
    IPoolManager public manager;

    constructor(IPoolManager m) {
        manager = m;
    }

    function swap(PoolKey memory key, IPoolManager.SwapParams memory params, bytes memory data)
        external
        payable
        returns (BalanceDelta)
    {
        BalanceDelta d = abi.decode(manager.unlock(abi.encode(msg.sender, key, params, data)), (BalanceDelta));
        if (address(this).balance > 0) {
            (bool ok,) = msg.sender.call{value: address(this).balance}("");
            require(ok);
        }
        return d;
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        require(msg.sender == address(manager));
        (address payer, PoolKey memory key, IPoolManager.SwapParams memory p, bytes memory data) =
            abi.decode(raw, (address, PoolKey, IPoolManager.SwapParams, bytes));
        BalanceDelta d = manager.swap(key, p, data);
        _settle(key.currency0, d.amount0(), payer);
        _settle(key.currency1, d.amount1(), payer);
        return abi.encode(d);
    }

    function _settle(Currency c, int128 amount, address payer) private {
        if (amount > 0) {
            manager.take(c, payer, uint256(uint128(amount)));
        } else if (amount < 0) {
            uint256 owed = uint256(-int256(amount));
            if (Currency.unwrap(c) == address(0)) {
                manager.settle{value: owed}();
            } else {
                manager.sync(c);
                IERC20(Currency.unwrap(c)).transferFrom(payer, address(manager), owed);
                manager.settle();
            }
        }
    }
    receive() external payable {}
}

contract PairNativeTest is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;
    IPoolManager manager;
    PairNativeFactory factory;
    PairLaunchHook hook;
    PairNativeRouter router;
    PairFeeVault vault;
    PairPositionLocker locker;
    ForeignRouter foreignRouter;
    address creator = address(0xcafe);
    address trader = address(0xbeef);
    address platform = address(0xfee);
    uint256 sequence;

    function setUp() public virtual {
        vm.warp(1000);
        manager = IPoolManager(address(new PoolManager(address(this))));
        _deploy();
        foreignRouter = new ForeignRouter(manager);
        vm.deal(creator, 100 ether);
        vm.deal(trader, 100 ether);
    }

    function _deploy() internal {
        address positions = address(new MockPositionManager(manager));
        uint256 n = vm.getNonce(address(this));
        address v = vm.computeCreateAddress(address(this), n);
        address l = vm.computeCreateAddress(address(this), n + 1);
        address r = vm.computeCreateAddress(address(this), n + 2);
        address f = vm.computeCreateAddress(address(this), n + 4);
        bytes memory code = abi.encodePacked(type(PairLaunchHook).creationCode, abi.encode(manager, f, r, v, address(0)));
        bytes32 codeHash = keccak256(code);
        bytes32 salt;
        address h;
        for (uint256 i;; i++) {
            salt = bytes32(i);
            h = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, codeHash)))));
            if (uint160(h) & 0x3fff == 10444) break;
        }
        vault = new PairFeeVault(manager, f, h, platform);
        assertEq(address(vault), v);
        locker = new PairPositionLocker(manager, f, IPositionMinter(positions), address(this));
        assertEq(address(locker), l);
        router = new PairNativeRouter(manager, f, h);
        assertEq(address(router), r);
        hook = new PairLaunchHook{salt: salt}(manager, f, address(router), vault, address(0));
        assertEq(address(hook), h);
        factory = new PairNativeFactory(manager, hook, router, vault, locker, address(this));
        assertEq(address(factory), f);
        factory.enableLaunches();
    }

    function _params(address quote, uint16 extra, uint256 dev, address[] memory exemptions)
        internal
        returns (PairNativeFactory.LaunchParams memory p)
    {
        p.name = "Fixture";
        p.symbol = "FIX";
        p.metadataURI = "ipfs://fixture";
        p.metadataHash = keccak256("fixture");
        p.quoteAsset = quote;
        p.creatorTaxBps = extra;
        p.creatorRecipient = creator;
        p.salt = bytes32(++sequence);
        p.devBuyAmount = dev;
        p.minTokensOut = dev > 0 ? 1 : 0;
        p.deadline = block.timestamp + 100;
        p.exemptions = exemptions;
        address token = factory.predictToken(creator, p.name, p.symbol, p.salt);
        int24 tick = quote == address(0)
            ? int24(204200)
            : IERC20MetadataLike(quote).decimals() == 6 ? int24(414400) : int24(138200);
        p.initialTick = token < quote ? -tick : tick;
    }

    function _launch(address quote, uint16 extra, uint256 dev)
        internal
        returns (address token, bytes32 id, PoolKey memory key)
    {
        PairNativeFactory.LaunchParams memory p = _params(quote, extra, dev, new address[](0));
        vm.prank(creator);
        (token, id,) = factory.launch{value: quote == address(0) ? dev : 0}(p);
        key = factory.poolKey(token, quote);
    }

    function _swapParams(PoolKey memory key, address token, bool buy, int256 amount)
        internal
        pure
        returns (IPoolManager.SwapParams memory)
    {
        bool zeroForOne = buy != (Currency.unwrap(key.currency0) == token);
        return IPoolManager.SwapParams(
            zeroForOne, amount, zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
        );
    }

    function _buy(PoolKey memory key, address token, uint256 input) internal returns (uint256 out) {
        bool native = Currency.unwrap(key.currency0) == address(0) || Currency.unwrap(key.currency1) == address(0);
        vm.prank(trader);
        BalanceDelta d = foreignRouter.swap{value: native ? input : 0}(
            key, _swapParams(key, token, true, -int256(input)), hex"123456"
        );
        return uint256(uint128(Currency.unwrap(key.currency0) == token ? d.amount0() : d.amount1()));
    }

    function testNativeFirstBuyCollectsOnlyETHAndNoWalletCap() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        uint256 out = _buy(key, token, 1 ether);
        assertGt(out, 50_000_000 ether);
        assertEq(IERC20(token).balanceOf(trader), out);
        assertEq(vault.claimable(id, platform), 0.005 ether);
        assertEq(vault.claimable(id, creator), 0.005 ether);
        assertEq(IERC20(token).balanceOf(address(vault)), 0);
        vm.prank(creator);
        vault.claim(id, creator);
        assertEq(creator.balance, 100 ether + 0.005 ether);
    }

    function testAtomicDevBuyOnlySkipsTemporaryTax() public {
        (address token, bytes32 id,) = _launch(address(0), 100, 0.1 ether);
        assertGt(IERC20(token).balanceOf(creator), 0);
        assertEq(vault.claimable(id, platform), 0.0005 ether);
        assertEq(vault.claimable(id, creator), 0.0015 ether);
    }

    function testFirstBlockBuyPaysTheNormalRate() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 100, 0);
        _buy(key, token, 1 ether);
        assertEq(vault.claimable(id, platform), 0.005 ether);
        assertEq(vault.claimable(id, creator), 0.015 ether);
        assertEq(vault.liabilities(address(0)), 0.02 ether);
    }

    function testMaximumExtraTaxIsFlatFromLaunch() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 900, 0);
        (, uint16 bonus, uint16 rate) = hook.currentFees(id, trader, true);
        assertEq(bonus, 0);
        assertEq(rate, 1000);
        _buy(key, token, 1 ether);
        assertEq(vault.claimable(id, platform), 0.005 ether);
        assertEq(vault.claimable(id, creator), 0.095 ether);
        vm.warp(1001);
        (, bonus, rate) = hook.currentFees(id, trader, true);
        assertEq(bonus, 0);
        assertEq(rate, 1000);
    }

    function testSellEntirePositionPaysQuoteFeesWithoutHoldTax() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        uint256 out = _buy(key, token, 1 ether);
        uint256 prior = vault.liabilities(address(0));
        vm.startPrank(trader);
        IERC20(token).approve(address(foreignRouter), out);
        BalanceDelta d = foreignRouter.swap(key, _swapParams(key, token, false, -int256(out)), "");
        vm.stopPrank();
        assertEq(IERC20(token).balanceOf(trader), 0);
        uint256 net = uint256(uint128(d.amount0()));
        uint256 fee = vault.liabilities(address(0)) - prior;
        assertApproxEqAbs(fee, (net + fee) / 100, 1);
        assertGt(vault.claimable(id, creator), 0);
        assertEq(IERC20(token).balanceOf(address(vault)), 0);
    }

    function testSixDecimalQuoteFirstBuyWorksAndClaimsQuote() public {
        QuoteToken quote = new QuoteToken(6);
        quote.mint(trader, 1000e6);
        (address token, bytes32 id, PoolKey memory key) = _launch(address(quote), 100, 0);
        vm.warp(1003);
        vm.prank(trader);
        quote.approve(address(foreignRouter), type(uint256).max);
        _buy(key, token, 100e6);
        assertEq(vault.claimable(id, platform), 500000);
        assertEq(vault.claimable(id, creator), 1500000);
        vm.prank(creator);
        vault.claim(id, creator);
        assertEq(quote.balanceOf(creator), 1500000);
        assertEq(address(vault).balance, 0);
    }

    function testExactOutputBuyAndSellThroughForeignRouter() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 100, 0);
        vm.warp(1003);
        vm.prank(trader);
        BalanceDelta d =
            foreignRouter.swap{value: 1 ether}(key, _swapParams(key, token, true, int256(1_000_000 ether)), "");
        assertEq(uint256(uint128(d.amount1())), 1_000_000 ether);
        uint256 gross = uint256(-int256(d.amount0()));
        assertApproxEqAbs(vault.liabilities(address(0)), gross * 200 / 10000, 2);
        vm.startPrank(trader);
        IERC20(token).approve(address(foreignRouter), type(uint256).max);
        uint256 before = trader.balance;
        foreignRouter.swap(key, _swapParams(key, token, false, int256(0.0001 ether)), "");
        vm.stopPrank();
        assertEq(trader.balance - before, 0.0001 ether);
        assertGt(vault.claimable(id, creator), vault.claimable(id, platform));
    }

    function testCreatorFeeRecipientCannotChangeAfterLaunch() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        _buy(key, token, 1 ether);
        address next = address(0x123);
        vm.prank(creator);
        (bool proposed,) = address(vault).call(abi.encodeWithSignature("proposeRecipient(bytes32,address)", id, next));
        assertFalse(proposed);
        vm.warp(block.timestamp + 3 days);
        vm.prank(next);
        (bool accepted,) = address(vault).call(abi.encodeWithSignature("acceptRecipient(bytes32)", id));
        assertFalse(accepted);
        _buy(key, token, 1 ether);
        assertEq(vault.creatorRecipient(id), creator);
        assertEq(vault.claimable(id, creator), 0.01 ether);
        assertEq(vault.claimable(id, next), 0);
    }

    function testSixtyFourCustomExemptionsAndCreatorAutomatic() public {
        address[] memory wallets = new address[](64);
        for (uint256 i; i < 64; i++) {
            wallets[i] = address(uint160(100 + i));
        }
        PairNativeFactory.LaunchParams memory p = _params(address(0), 0, 0, wallets);
        vm.prank(creator);
        (, bytes32 id,) = factory.launch(p);
        assertTrue(hook.exempt(id, creator));
        for (uint256 i; i < 64; i++) {
            assertTrue(hook.exempt(id, wallets[i]));
        }
        p = _params(address(0), 0, 0, new address[](65));
        vm.prank(creator);
        vm.expectRevert();
        factory.launch(p);
    }

    function testRejectExtraFeeAboveNinePercent() public {
        PairNativeFactory.LaunchParams memory p = _params(address(0), 901, 0, new address[](0));
        vm.prank(creator);
        vm.expectRevert();
        factory.launch(p);
    }

    function testTaxedQuoteRevertsAtomically() public {
        QuoteToken quote = new QuoteToken(6);
        quote.mint(trader, 1000e6);
        (address token,, PoolKey memory key) = _launch(address(quote), 0, 0);
        quote.setTaxed(true);
        vm.warp(1003);
        vm.prank(trader);
        quote.approve(address(foreignRouter), type(uint256).max);
        vm.prank(trader);
        vm.expectRevert();
        foreignRouter.swap(key, _swapParams(key, token, true, -int256(100e6)), "");
        assertEq(quote.balanceOf(trader), 1000e6);
        assertEq(vault.liabilities(address(quote)), 0);
    }

    function testQuoteDoesNotChangeBalancesOrFees() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        PairNativeRouter.Trade memory t = PairNativeRouter.Trade(
            key, _swapParams(key, token, true, -int256(1 ether)), trader, trader, 1 ether, 1, 2000, ""
        );
        (uint256 input, uint256 output) = router.quote(t);
        assertEq(input, 1 ether);
        assertGt(output, 0);
        assertEq(vault.claimable(id, creator), 0);
        assertEq(IERC20(token).balanceOf(trader), 0);
        vm.prank(trader);
        (, uint256 actual) = router.swap{value: 1 ether}(t);
        assertEq(actual, output);
    }

    function testRelayERC1271SmartWalletAndReplayProtection() public {
        uint256 pk = 0x12345;
        address owner = vm.addr(pk);
        ContractWallet smart = new ContractWallet(owner);
        (address token,, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        PairNativeRouter.Trade memory t = PairNativeRouter.Trade(
            key,
            _swapParams(key, token, true, -int256(0.1 ether)),
            address(smart),
            address(smart),
            0.1 ether,
            1,
            2000,
            ""
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, router.tradeDigest(t, 0));
        bytes memory sig = abi.encodePacked(r, s, v);
        vm.prank(trader);
        router.swapFor{value: 0.1 ether}(t, 0, sig);
        assertGt(IERC20(token).balanceOf(address(smart)), 0);
        vm.prank(trader);
        vm.expectRevert();
        router.swapFor{value: 0.1 ether}(t, 0, sig);
    }

    function testExternalHookDataCannotBorrowWhitelistedIdentity() public {
        address[] memory wallets = new address[](1);
        wallets[0] = vm.addr(0xabc);
        PairNativeFactory.LaunchParams memory p = _params(address(0), 0, 0, wallets);
        vm.prank(creator);
        (address token,,) = factory.launch(p);
        PoolKey memory key = factory.poolKey(token, address(0));
        IPoolManager.SwapParams memory params = _swapParams(key, token, true, -int256(0.1 ether));
        // Old tagged permits, fabricated signatures and arbitrary terminal payloads
        // cannot grant another payer the whitelisted wallet's opening discount.
        bytes memory data = abi.encode(bytes4(0x50414952), wallets[0], uint256(0), uint256(1002), hex"abcd");
        vm.prank(trader);
        foreignRouter.swap{value: 0.1 ether}(key, params, data);
        assertEq(vault.liabilities(address(0)), 0.001 ether);
        vm.prank(trader);
        foreignRouter.swap{value: 0.1 ether}(key, params, data);
        assertEq(vault.liabilities(address(0)), 0.002 ether);
    }

    function testPartialQuoteFillRevertsWithoutFees() public {
        (address token,, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        (uint160 price,,,) = manager.getSlot0(key.toId());
        IPoolManager.SwapParams memory p = _swapParams(key, token, true, -int256(1 ether));
        p.sqrtPriceLimitX96 = uint160(uint256(price) * 9999 / 10000);
        vm.prank(trader);
        vm.expectRevert();
        foreignRouter.swap{value: 1 ether}(key, p, "");
        assertEq(vault.liabilities(address(0)), 0);
    }

    function testFuzzFeeSplitConserves(uint128 amount, uint16 extra_, uint8 elapsed) public pure {
        uint16 extra = extra_ % 901;
        (, uint16 bonus, uint16 rate) = PairFeeMath.rates(extra, elapsed, true, false);
        uint256 fee = PairFeeMath.fromGross(amount, rate);
        (uint256 platformAmount, uint256 creatorAmount, uint256 anti) = PairFeeMath.split(fee, extra, bonus);
        assertEq(platformAmount + creatorAmount, fee);
        assertLe(fee, amount);
        assertLe(anti, fee);
        assertLe(rate, 9900);
    }
}

interface IERC20MetadataLike {
    function decimals() external view returns (uint8);
}
