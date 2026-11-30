// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Test} from "forge-std/Test.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PairPairHookV2} from "../src/PairPairHookV2.sol";
import {PairPairLauncher} from "../src/PairPairLauncher.sol";
import {PairToken} from "../src/PairToken.sol";
import {PairPriceFeed} from "../src/PairPriceFeed.sol";
import {IPairPriceSource, ChainlinkPriceSource, IChainlinkFeed} from "../src/PairPriceSources.sol";

interface IPermit2S {
    function approve(address, address, uint160, uint48) external;
}

/// A treasury that is a contract: plain, or one that calls back into the pool while it is being paid.
contract TreasuryContract {
    PairPairHookV2 public pool;
    IPoolManager immutable manager;
    uint8 public mode; // 0 accepts, 1 calls poke back, 2 calls sweep back, 3 tries to take more from the PoolManager
    uint256 public received;

    constructor(IPoolManager m) {
        manager = m;
    }

    function set(PairPairHookV2 p, uint8 m) external {
        pool = p;
        mode = m;
    }

    function sweep() external {
        pool.sweep(type(uint256).max);
    }

    receive() external payable {
        received += msg.value;
        if (mode == 1) pool.poke();
        if (mode == 2) pool.sweep(type(uint256).max);
        if (mode == 3) manager.take(Currency.wrap(address(0)), address(this), 1 ether);
    }
}

/// The treasury sweep on a Robinhood mainnet fork: real PoolManager and Universal Router, real Chainlink feeds with the
/// answers mocked only to simulate market moves.
contract PairPairV2SweepForkTest is Test {
    address constant UNIVERSAL = 0x8876789976dEcBfCbBbe364623C63652db8C0904;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant LINK_FEED = address(uint160(0x00e86e3422aa9b5e8ee9f3e41a63975bc387a8bce9));
    address constant ETH_FEED = address(uint160(0x0078f3556b67e17df817d51ef5a990cdaf09e8d3a9));
    IPoolManager constant MANAGER = IPoolManager(0x8366a39CC670B4001A1121B8F6A443A643e40951);

    struct UniversalExactInput {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    address treasury = address(0x7ea5);
    address trader = address(0xA11CE);
    address stranger = address(0xB0B);
    PairPairHookV2 pool;
    PairToken token;
    PairPairLauncher launcher;
    PairPairHookV2.Config base;
    int256 linkAnswer;
    uint80 linkRound;
    uint256 clock; // via_ir may reuse one block.timestamp read, so the clock is kept here

    function setUp() public {
        if (!vm.envOr("PAIR_ORACLE_FORK", false)) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(vm.envString("PAIR_ORACLE_RPC"));
        clock = block.timestamp;
        (linkRound, linkAnswer,,,) = IChainlinkFeed(LINK_FEED).latestRoundData();
        _setLink(linkAnswer);
        IPairPriceSource linkSource = new ChainlinkPriceSource(IChainlinkFeed(LINK_FEED), 90_000);
        IPairPriceSource ethSource = new ChainlinkPriceSource(IChainlinkFeed(ETH_FEED), 90_000);
        (uint256 a,,) = linkSource.latest();
        (uint256 e,,) = ethSource.latest();
        launcher = new PairPairLauncher(address(this));
        base = PairPairHookV2.Config({
            assetSource: linkSource,
            ethSource: ethSource,
            bandTicks: 10,
            depthEth: 5 ether,
            emaSeconds: 1800,
            capEth: 25 ether,
            windowSeconds: 3600,
            windowCapEth: 15 ether,
            supply: 2000 ether * e / a,
            treasury: treasury,
            sweepCoverageBps: 10_000
        });
        pool = _launch(base);
        token = pool.pairToken();
        vm.deal(trader, 1000 ether);
        vm.startPrank(trader, trader);
        token.approve(PERMIT2, type(uint256).max);
        IPermit2S(PERMIT2).approve(address(token), UNIVERSAL, type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- helpers

    function _launch(PairPairHookV2.Config memory c) private returns (PairPairHookV2) {
        bytes memory init = abi.encodePacked(type(PairPairHookV2).creationCode, abi.encode(MANAGER, c, "LINK (Pair)", "pLINK", "ipfs://x"));
        return PairPairHookV2(launcher.launch(_mine(keccak256(init)), init));
    }

    function _mine(bytes32 h) private view returns (bytes32 salt) {
        address l = address(launcher);
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore8(p, 0xff)
            mstore(add(p, 1), shl(96, l))
            mstore(add(p, 53), h)
            for { let i := 0 } 1 { i := add(i, 1) } {
                mstore(add(p, 21), i)
                if eq(and(keccak256(p, 85), 0x3fff), 0x2a80) {
                    salt := i
                    break
                }
            }
        }
    }

    function _setLink(int256 answer) private {
        vm.mockCall(LINK_FEED, abi.encodeWithSelector(IChainlinkFeed.latestRoundData.selector), abi.encode(linkRound, answer, block.timestamp, block.timestamp, linkRound));
        (uint80 r, int256 e,,,) = IChainlinkFeed(ETH_FEED).latestRoundData();
        vm.mockCall(ETH_FEED, abi.encodeWithSelector(IChainlinkFeed.latestRoundData.selector), abi.encode(r, e, block.timestamp, block.timestamp, r));
    }

    /// Lets a price hold for two hours, long enough for the average to follow it.
    function _hold(PairPairHookV2 on, int256 answer) private {
        for (uint256 i; i < 13; i++) {
            clock += 600;
            vm.warp(clock);
            _setLink(answer);
            on.poke();
        }
    }

    function _try(PairPairHookV2 on, bool buy, uint256 amount) private returns (bool ok, uint256 out) {
        address t = address(on.pairToken());
        bytes[] memory p = new bytes[](3);
        p[0] = abi.encode(UniversalExactInput(on.poolKey(), buy, uint128(amount), 1, 0, ""));
        p[1] = abi.encode(buy ? Currency.wrap(address(0)) : Currency.wrap(t), type(uint256).max);
        p[2] = abi.encode(buy ? Currency.wrap(t) : Currency.wrap(address(0)), uint256(1));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"060c0f", p);
        uint256 before = buy ? PairToken(t).balanceOf(trader) : trader.balance;
        vm.prank(trader, trader);
        (ok,) = UNIVERSAL.call{value: buy ? amount : 0}(abi.encodeWithSignature("execute(bytes,bytes[],uint256)", hex"10", inputs, block.timestamp + 300));
        out = (buy ? PairToken(t).balanceOf(trader) : trader.balance) - before;
    }

    function _buy(uint256 amount) private returns (uint256 out) {
        bool ok;
        (ok, out) = _try(pool, true, amount);
        assertTrue(ok, "buy");
    }

    function _sell(uint256 amount) private returns (uint256 out) {
        bool ok;
        (ok, out) = _try(pool, false, amount);
        assertTrue(ok, "sell");
    }

    function _sweepAll() private returns (uint256 got) {
        uint256 before = treasury.balance;
        vm.prank(treasury);
        pool.sweep(type(uint256).max);
        got = treasury.balance - before;
    }

    function _trySweep(address who) private returns (bool ok) {
        vm.prank(who);
        (ok,) = address(pool).call(abi.encodeCall(PairPairHookV2.sweep, (type(uint256).max)));
    }

    // ---------------------------------------------------------------- who and how much

    function testSweepIsTreasuryOnly() public {
        _buy(2 ether);
        _sell(token.balanceOf(trader) / 2);
        assertFalse(_trySweep(stranger), "a stranger cannot sweep");
        assertFalse(_trySweep(trader), "a trader cannot sweep");
        assertFalse(_trySweep(address(launcher)), "the launcher cannot sweep");
        assertFalse(_trySweep(address(this)), "the deployer cannot sweep");
        assertTrue(_trySweep(treasury), "the treasury can");
    }

    function testNothingToSweepOnAFreshPool() public {
        assertEq(pool.sweepable(), 0);
        assertFalse(_trySweep(treasury), "an empty pool reverts");
    }

    function testConstructorRefusesCoverageBelowFullAndNoTreasury() public {
        PairPairHookV2.Config memory c = base;
        c.sweepCoverageBps = 9_999;
        bytes memory init = abi.encodePacked(type(PairPairHookV2).creationCode, abi.encode(MANAGER, c, "x", "x", "x"));
        bytes32 salt = _mine(keccak256(init)); // a valid hook address, so only the settings can make it fail
        vm.expectRevert(PairPairLauncher.DeployFailed.selector);
        launcher.launch(salt, init);
        c = base;
        c.treasury = address(0);
        init = abi.encodePacked(type(PairPairHookV2).creationCode, abi.encode(MANAGER, c, "x", "x", "x"));
        salt = _mine(keccak256(init));
        vm.expectRevert(PairPairLauncher.DeployFailed.selector);
        launcher.launch(salt, init);
    }

    // ---------------------------------------------------------------- only what holders are not owed

    function testFeesCanBeSweptAndTheHolderStillSellsInFull() public {
        uint256 got = _buy(2 ether);
        uint256 owedBefore = pool.liabilityEth();
        uint256 swept = _sweepAll();
        emit log_named_uint("swept after a 2 ETH buy (wei)", swept);
        assertGt(swept, 0.02 ether, "the 1.5% fee on the buy");
        assertLt(swept, 0.04 ether, "and no more");
        assertGe(pool.coverageBps(), 10_000, "what holders are owed stays");
        assertApproxEqRel(pool.liabilityEth(), owedBefore, 1e15);
        uint256 back = _sell(got);
        assertGt(back, 2 ether * 9690 / 10_000, "the holder gets the same as with no sweep: two 1.5% fees and a tick");
    }

    function testRoundTripFeesAccumulateAndCanBeSwept() public {
        for (uint256 i; i < 10; i++) {
            uint256 got = _buy(1 ether);
            _sell(got);
        }
        uint256 swept = _sweepAll();
        emit log_named_uint("swept after 10 ETH of round trips (wei)", swept);
        assertGt(swept, 0.25 ether, "about 3% of 10 ETH");
        assertLt(swept, 0.35 ether);
    }

    function testDeadPoolCanBeSweptAndStillWorksAfter() public {
        uint256 got = _buy(3 ether);
        _sell(got);
        pool.poke(); // the sell's fee, paid in pair tokens, sits uncollected in the band until a re-centre
        (,, uint256 outstanding) = pool.position();
        assertLt(outstanding, 1e6, "no holders");
        uint256 swept = _sweepAll();
        assertGt(swept, 0.08 ether);
        (uint256 reserve,,) = pool.position();
        assertLt(reserve, 1e12, "nothing left to lock away");
        // a new buyer starts from a clean pool and gets out in full
        uint256 again = _buy(1 ether);
        uint256 back = _sell(again);
        assertGt(back, 1 ether * 9690 / 10_000);
    }

    // ---------------------------------------------------------------- the founder's example: 2 ETH in, the asset halves

    function _crashExample(uint256 coverageBps) private returns (uint256 swept, uint256 got) {
        // setUp's pool already keeps 100%; the same settings can't be deployed twice at one address
        if (coverageBps != base.sweepCoverageBps) {
            base.sweepCoverageBps = coverageBps;
            pool = _launch(base);
            token = pool.pairToken();
            vm.startPrank(trader, trader);
            token.approve(PERMIT2, type(uint256).max);
            IPermit2S(PERMIT2).approve(address(token), UNIVERSAL, type(uint160).max, type(uint48).max);
            vm.stopPrank();
        }
        got = _buy(2 ether);
        _hold(pool, linkAnswer / 2);
        swept = _sweepAll();
    }

    function testCrashAtFullCoverageFreesAboutOneEth() public {
        (uint256 swept, uint256 got) = _crashExample(10_000);
        emit log_named_uint("2 ETH in, asset -50%, keep 100%: swept (wei)", swept);
        assertGt(swept, 0.95 ether);
        assertLt(swept, 1.1 ether);
        assertGe(pool.coverageBps(), 10_000);
        uint256 back = _sell(got);
        assertGt(back, 0.96 ether, "the holder sells in full at the new price");
    }

    function testCrashAt150CoverageFreesAboutHalfAnEth() public {
        (uint256 swept, uint256 got) = _crashExample(15_000);
        emit log_named_uint("2 ETH in, asset -50%, keep 150%: swept (wei)", swept);
        assertGt(swept, 0.45 ether);
        assertLt(swept, 0.6 ether);
        assertGe(pool.coverageBps(), 14_900);
        assertGt(_sell(got), 0.96 ether);
    }

    function testAPriceFallThatJustHappenedFreesOnlyTheFees() public {
        _buy(2 ether);
        // the price drops 50% this second: the average has not moved, so the reserve still counts as owed
        _setLink(linkAnswer / 2);
        uint256 swept = _sweepAll();
        emit log_named_uint("swept right after a 50% fall (wei)", swept);
        assertLt(swept, 0.04 ether, "no gain from a fall until it has held");
    }

    function testAPriceFallAfterAQuarterHourStillKeepsMost() public {
        _buy(2 ether);
        for (uint256 i; i < 3; i++) {
            clock += 300;
            vm.warp(clock);
            _setLink(linkAnswer / 2);
            pool.poke();
        }
        uint256 swept = _sweepAll();
        emit log_named_uint("swept 15 minutes after a 50% fall (wei)", swept);
        assertLt(swept, 0.6 ether, "the average is still well above the live price");
    }

    function testRepeatSweepTakesNothingMore() public {
        _buy(2 ether);
        _sweepAll();
        assertFalse(_trySweep(treasury), "nothing left above what is owed");
    }

    // ---------------------------------------------------------------- the risk taken, and the way back

    function testRisingAfterASweepLeavesHoldersShortUntilADeposit() public {
        (uint256 swept, uint256 got) = _crashExample(10_000);
        assertGt(swept, 0.95 ether);
        // the asset returns to its old price: the pool owes about 2 ETH and holds about 1
        _hold(pool, linkAnswer);
        uint256 coverage = pool.coverageBps();
        emit log_named_uint("coverage after the asset recovers (bps)", coverage);
        assertLt(coverage, 5_500);
        (bool ok,) = _try(pool, false, got);
        assertFalse(ok, "a full sell no longer fits");
        // the treasury sends it back and everyone can exit
        vm.prank(treasury);
        pool.deposit{value: swept}();
        assertGt(pool.coverageBps(), 9_800);
        (ok,) = _try(pool, false, got);
        assertTrue(ok, "after the deposit the full sell fits");
    }

    function testADepositCanBeSweptBackWhileNotOwed() public {
        vm.deal(treasury, 5 ether);
        vm.prank(treasury);
        pool.deposit{value: 2 ether}();
        uint256 swept = _sweepAll();
        assertGt(swept, 2 ether - 1e9);
        assertLe(swept, 2 ether);
    }

    function testPartialSweepTakesTheAmountAsked() public {
        vm.deal(treasury, 5 ether);
        vm.prank(treasury);
        pool.deposit{value: 2 ether}();
        uint256 before = treasury.balance;
        vm.prank(treasury);
        pool.sweep(0.5 ether);
        assertEq(treasury.balance - before, 0.5 ether);
        assertGt(pool.sweepable(), 1.49 ether);
    }

    // ---------------------------------------------------------------- nothing else moves

    function testSweepMovesNoPairTokens() public {
        uint256 supply = token.totalSupply();
        uint256 got = _buy(2 ether);
        (,, uint256 outBefore) = pool.position();
        uint256 managerTokens = token.balanceOf(address(MANAGER));
        _sweepAll();
        (,, uint256 outAfter) = pool.position();
        assertEq(token.totalSupply(), supply);
        assertEq(token.balanceOf(trader), got);
        assertEq(token.balanceOf(treasury), 0, "the treasury gets ETH, never pair tokens");
        assertEq(token.balanceOf(address(MANAGER)), managerTokens);
        assertApproxEqAbs(outAfter, outBefore, 1e6);
    }

    function testAStoppedFeedBlocksSweepsAndSells() public {
        PairPriceFeed feed = new PairPriceFeed(address(this), address(this), 600, 1 days);
        string[] memory s = new string[](1);
        s[0] = "SOL";
        address src = feed.addAssets(s)[0];
        uint256[] memory w = new uint256[](1);
        w[0] = (uint256(10) << 16) | (uint256(150 ether) << 32);
        feed.push(w);
        (uint256 e,,) = base.ethSource.latest();
        PairPairHookV2.Config memory c = base;
        c.assetSource = IPairPriceSource(src);
        c.supply = 2000 ether * e / 150 ether;
        pool = _launch(c);
        token = pool.pairToken();
        vm.startPrank(trader, trader);
        token.approve(PERMIT2, type(uint256).max);
        IPermit2S(PERMIT2).approve(address(token), UNIVERSAL, type(uint160).max, type(uint48).max);
        vm.stopPrank();
        uint256 got = _buy(1 ether);
        clock += 601;
        vm.warp(clock);
        _setLink(linkAnswer);
        assertFalse(_trySweep(treasury), "no sweep without a live price");
        (bool ok,) = _try(pool, false, got);
        assertFalse(ok, "no sell either: the ETH stays in the pool until the feed returns");
        feed.push(new uint256[](0));
        assertTrue(_trySweep(treasury), "a heartbeat brings both back");
        (ok,) = _try(pool, false, got);
        assertTrue(ok);
    }

    function _contractTreasuryPool(uint8 mode) private returns (TreasuryContract t, uint256 got) {
        t = new TreasuryContract(MANAGER);
        PairPairHookV2.Config memory c = base;
        c.treasury = address(t);
        pool = _launch(c);
        token = pool.pairToken();
        t.set(pool, mode);
        vm.startPrank(trader, trader);
        token.approve(PERMIT2, type(uint256).max);
        IPermit2S(PERMIT2).approve(address(token), UNIVERSAL, type(uint160).max, type(uint48).max);
        vm.stopPrank();
        got = _buy(2 ether);
    }

    function testAContractTreasuryIsPaid() public {
        (TreasuryContract t, uint256 got) = _contractTreasuryPool(0);
        t.sweep();
        assertGt(t.received(), 0.02 ether);
        assertGe(pool.coverageBps(), 10_000);
        assertGt(_sell(got), 2 ether * 9690 / 10_000);
    }

    function testATreasuryCallingBackCannotTakeMore() public {
        for (uint8 mode = 1; mode <= 3; mode++) {
            uint256 snap = vm.snapshotState();
            (TreasuryContract t, uint256 got) = _contractTreasuryPool(mode);
            (uint256 reserveBefore,,) = pool.position();
            (bool ok,) = address(t).call(abi.encodeCall(TreasuryContract.sweep, ()));
            assertFalse(ok, "the whole sweep reverts");
            assertEq(t.received(), 0);
            (uint256 reserveAfter,,) = pool.position();
            assertEq(reserveAfter, reserveBefore, "nothing left the pool");
            assertGt(_sell(got), 2 ether * 9690 / 10_000, "the holder is untouched");
            vm.revertToState(snap);
        }
    }

    /// forge-config: default.fuzz.runs = 24
    function testFuzzAfterASweepEveryHolderCanStillSell(uint96 buyIn, uint96 sellShare, uint16 movePct) public {
        uint256 amount = bound(uint256(buyIn), 0.01 ether, 4.5 ether);
        uint256 share = bound(uint256(sellShare), 0, 90);
        uint256 move = bound(uint256(movePct), 30, 100); // the asset falls to 30-100% of its price
        uint256 got = _buy(amount);
        if (share != 0) _sell(got * share / 100);
        _hold(pool, linkAnswer * int256(move) / 100);
        (,, uint256 owedUnits) = pool.position();
        uint256 balance = token.balanceOf(trader);
        assertApproxEqAbs(owedUnits, balance, 1e9);
        if (_trySweep(treasury)) assertGe(pool.coverageBps(), 10_000, "at least what is owed stays");
        (bool ok, uint256 out) = _try(pool, false, balance);
        assertTrue(ok, "the holder can always sell it all after a sweep");
        (uint256 a,,) = pool.assetSource().latest();
        (uint256 e,,) = pool.ethSource().latest();
        assertGe(out, (balance * a / e) * 9_800 / 10_000, "paid the price, less the 1.5% fee and the spread");
    }
}
