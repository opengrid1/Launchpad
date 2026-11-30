// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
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
import {PairV4Factory} from "../src/PairV4Factory.sol";
import {QuoteToken, ContractWallet, ForeignRouter, IERC20MetadataLike} from "./PairNative.t.sol";
import {PairLaunchToken} from "../src/PairLaunchToken.sol";
import {PairPositionLocker, IPositionMinter} from "../src/PairPositionLocker.sol";
import {MockPositionManager} from "./helpers/MockPositionManager.sol";

contract PairV4Test is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;
    IPoolManager manager;
    PairV4Factory factory;
    PairLaunchHook hook;
    PairNativeRouter router;
    PairFeeVault vault;
    PairPositionLocker locker;
    address positions;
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
        vm.deal(creator, 1000 ether);
        vm.deal(trader, 1000 ether);
    }

    /// @dev Uniswap's position manager on forks; a stand-in with the same actions and position keys otherwise.
    function _positionManager() internal virtual returns (address) {
        return address(new MockPositionManager(manager));
    }

    function _deploy() internal {
        positions = _positionManager();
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
        factory = new PairV4Factory(manager, hook, router, vault, locker, address(this), vm.addr(0x998877), 65 ether, 112 ether);
        assertEq(address(factory), f);
        factory.enableLaunches();
    }

    function _params(address quote, uint16 extra, uint256 dev, address[] memory exemptions)
        internal
        returns (PairV4Factory.LaunchParams memory p)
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
        p.quoteDecimals = quote == address(0) ? 18 : IERC20MetadataLike(quote).decimals();
        p.quotePerETH = (quote == address(0) || quote == 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73) ? 1 ether : 2000 * 10 ** p.quoteDecimals;
        if (quote != address(0)) {
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(0x998877,
                factory.economicsDigest(creator, quote, p.quoteDecimals, p.quotePerETH, p.salt, p.deadline));
            p.economicsSignature = abi.encodePacked(r, s, v);
        }
    }

    function _launch(address quote, uint16 extra, uint256 dev)
        internal
        returns (address token, bytes32 id, PoolKey memory key)
    {
        PairV4Factory.LaunchParams memory p = _params(quote, extra, dev, new address[](0));
        vm.prank(creator);
        (token,, id,) = factory.launch{value: quote == address(0) ? dev : 0}(p);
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
        assertGt(out, 10_000_000 ether);
        assertEq(IERC20(token).balanceOf(trader), out);
        assertEq(vault.claimable(id, platform), 0.005 ether);
        assertEq(vault.claimable(id, creator), 0.005 ether);
        assertEq(IERC20(token).balanceOf(address(vault)), 0);
        vm.prank(creator);
        vault.claim(id, creator);
        assertEq(creator.balance, 1000 ether + 0.005 ether);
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
        PairV4Factory.LaunchParams memory p = _params(address(0), 0, 0, wallets);
        vm.prank(creator);
        (,, bytes32 id,) = factory.launch(p);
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
        PairV4Factory.LaunchParams memory p = _params(address(0), 901, 0, new address[](0));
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
        PairV4Factory.LaunchParams memory p = _params(address(0), 0, 0, wallets);
        vm.prank(creator);
        (address token,,,) = factory.launch(p);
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

    function testProductionFirstBuyHasRealPositionBeforeGraduation() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 100, 0);
        assertGt(locker.lockedLiquidity(id), 0);
        assertTrue(hook.active(id));
        assertFalse(factory.launchInfo(token).graduated);
        assertEq(address(manager).balance, 0);
        vm.warp(1003);
        uint256 output = _buy(key, token, 0.1 ether);
        assertGt(output, 0);
        assertEq(hook.curveQuote(id), 0.098 ether);
        assertFalse(factory.launchInfo(token).graduated);
        vm.startPrank(trader);
        IERC20(token).approve(address(foreignRouter), output);
        foreignRouter.swap(key, _swapParams(key, token, false, -int256(output)), "");
        vm.stopPrank();
        assertEq(IERC20(token).balanceOf(trader), 0);
        assertLt(hook.curveQuote(id), 1000);
        assertEq(address(manager).balance, hook.curveQuote(id) + vault.claimable(id, creator) + vault.claimable(id, platform));
        assertEq(IERC20(token).balanceOf(address(vault)), 0);
    }

    // Base fork: the launch position is held by the locker (whose owner keeps collect), not burnt
    function testLaunchPositionIsAnNftOwnedByTheLocker() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        uint256 nft = locker.positionId(id);
        assertEq(MockPositionManager(positions).ownerOf(nft), address(locker));
        // the spawn price sits on the range's edge, so the pool's active liquidity can read 0 until the first buy;
        // the position itself holds all of it
        uint128 liquidity = locker.lockedLiquidity(id);
        assertGt(liquidity, 0);
        (int24 lower, int24 upper,) = locker.ranges(id);
        bytes32 owned = keccak256(abi.encodePacked(positions, lower, upper, bytes32(nft)));
        assertEq(manager.getPositionLiquidity(key.toId(), owned), liquidity);
        // tokens the mint did not need stay in the locker, never with the position manager
        assertEq(IERC20(token).balanceOf(positions), 0);
        assertEq(IERC20(token).balanceOf(address(locker)) + IERC20(token).balanceOf(address(manager)), factory.SUPPLY());
        assertFalse(locker.seeding());
    }

    function testPositionManagerCannotAddCurveLiquidityOutsideSeeding() public {
        (,, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.prank(address(manager));
        vm.expectRevert(PairLaunchHook.Unauthorized.selector);
        hook.beforeAddLiquidity(positions, key, IPoolManager.ModifyLiquidityParams(-200, 200, 1, 0), "");
    }

    function testCurveCounterFloorsAtZeroInsteadOfBlockingSells() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(block.timestamp + 3);
        uint256 bought = _buy(key, token, 1 ether);
        // force the counter below what the sell pays out, which real trading cannot do
        vm.record();
        hook.curveQuote(id);
        (bytes32[] memory reads,) = vm.accesses(address(hook));
        vm.store(address(hook), reads[0], bytes32(uint256(1)));
        assertEq(hook.curveQuote(id), 1);
        vm.startPrank(trader);
        IERC20(token).approve(address(foreignRouter), bought);
        foreignRouter.swap(key, _swapParams(key, token, false, -int256(bought)), "");
        vm.stopPrank();
        assertEq(IERC20(token).balanceOf(trader), 0);
        assertEq(hook.curveQuote(id), 0);
    }

    function testFirstBuyGraduatesBeforeBuyerSettlesAndCanSellAll() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 100, 0);
        vm.warp(1003);
        assertEq(address(manager).balance, 0);
        vm.recordLogs();
        uint256 bought = _buy(key, token, 120 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint160 swapPrice;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(manager) && logs[i].topics[0] == keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)")) {
                (,,swapPrice,,,) = abi.decode(logs[i].data, (int128,int128,uint160,uint128,int24,uint24));
            }
        }
        (uint160 afterPrice,,,) = manager.getSlot0(key.toId());
        assertEq(afterPrice, swapPrice, "migration must not move the swap price");
        assertTrue(factory.launchInfo(token).graduated);
        assertTrue(hook.curveGraduated(id));
        assertEq(hook.curveQuote(id), 117.6 ether);
        assertGt(manager.getLiquidity(key.toId()), 0);
        assertEq(vault.claimable(id, platform), 0.6 ether);
        assertEq(vault.claimable(id, creator), 1.8 ether);
        vm.startPrank(trader);
        IERC20(token).approve(address(foreignRouter), bought);
        foreignRouter.swap(key, _swapParams(key, token, false, -int256(bought)), "");
        vm.stopPrank();
        assertEq(IERC20(token).balanceOf(trader), 0);
        // Pair keeps the launch range after graduation: selling every token back returns the price to spawn, not below
        (,,,,,, uint160 spawn) = hook.pools(id);
        (uint160 end,,,) = manager.getSlot0(key.toId());
        assertApproxEqRel(uint256(end), uint256(spawn), 1e14, "the spawn price stays the floor");
        vm.prank(creator);
        assertGt(vault.claim(id, creator), 1.8 ether);
    }

    function testDevBuyCanGraduateAtomically() public {
        (address token, bytes32 id,) = _launch(address(0), 100, 120 ether);
        assertTrue(factory.launchInfo(token).graduated);
        assertEq(hook.curveQuote(id), 117.6 ether);
        assertGt(IERC20(token).balanceOf(creator), 0);
        assertEq(vault.claimable(id, platform), 0.6 ether);
        assertEq(vault.claimable(id, creator), 1.8 ether);
        assertEq(address(factory).balance, 0);
    }

    function testGraduationUsesNetReservesNotVolume() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.warp(1003);
        for (uint256 i; i < 4; i++) {
            uint256 bought = _buy(key, token, 2 ether);
            vm.startPrank(trader);
            IERC20(token).approve(address(foreignRouter), bought);
            foreignRouter.swap(key, _swapParams(key, token, false, -int256(bought)), "");
            vm.stopPrank();
        }
        assertFalse(factory.launchInfo(token).graduated);
        assertLt(hook.curveQuote(id), 1000);
        assertEq(address(manager).balance, hook.curveQuote(id) + vault.claimable(id, creator) + vault.claimable(id, platform));
    }

    function testCannotPrematurelyGraduateOrAddExternalCurveLiquidity() public {
        (address token,, PoolKey memory key) = _launch(address(0), 0, 0);
        vm.expectRevert(PairV4Factory.Unauthorized.selector);
        factory.graduateV4(token);
        vm.expectRevert(PairPositionLocker.Unauthorized.selector);
        locker.graduateUnlocked(key, token);
        vm.prank(address(manager));
        vm.expectRevert(PairLaunchHook.Unauthorized.selector);
        hook.beforeAddLiquidity(trader, key, IPoolManager.ModifyLiquidityParams(-200,200,1,0), "");
    }

    function testSixDecimalGraduationBothCurrencyOrders() public {
        QuoteToken implementation = new QuoteToken(6);
        address[2] memory quotes = [address(0x100), address(type(uint160).max - 1)];
        for (uint256 i; i < quotes.length; i++) {
            vm.etch(quotes[i], address(implementation).code);
            vm.store(quotes[i], bytes32(uint256(5)), bytes32(uint256(6)));
            // QuoteToken stores its decimals in slot 5 after OpenZeppelin ERC20's five slots.
            assertEq(QuoteToken(quotes[i]).decimals(), 6);
            (address token, bytes32 id, PoolKey memory key) = _launch(quotes[i], 100, 0);
            QuoteToken(quotes[i]).mint(trader, 600_000 * 1e6);
            vm.prank(trader);
            IERC20(quotes[i]).approve(address(foreignRouter), type(uint256).max);
            vm.warp(vm.getBlockTimestamp() + 3);
            uint256 bought = _buy(key, token, 300_000 * 1e6);
            assertTrue(factory.launchInfo(token).graduated);
            assertEq(vault.claimable(id, creator), 4_500 * 1e6);
            assertEq(vault.claimable(id, platform), 1_500 * 1e6);
            vm.startPrank(trader);
            IERC20(token).approve(address(foreignRouter), bought);
            foreignRouter.swap(key, _swapParams(key, token, false, -int256(bought)), "");
            vm.stopPrank();
            assertEq(IERC20(token).balanceOf(trader), 0);
            vm.prank(creator);
            vault.claim(id, creator);
            assertGt(IERC20(quotes[i]).balanceOf(creator), 4_500 * 1e6);
        }
    }
}
