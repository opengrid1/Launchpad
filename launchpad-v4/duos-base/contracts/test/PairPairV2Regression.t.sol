// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Vm} from "forge-std/Vm.sol";
import {PairV4Test} from "./PairV4.t.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PairV4Factory} from "../src/PairV4Factory.sol";
import {PairPairHookV2 as PairPairHook} from "../src/PairPairHookV2.sol";
import {PairPairLauncher} from "../src/PairPairLauncher.sol";
import {PairBackstop} from "../src/PairBackstop.sol";
import {PairToken} from "../src/PairToken.sol";
import {PairPriceFeed} from "../src/PairPriceFeed.sol";
import {IPairPriceSource, ChainlinkPriceSource, IChainlinkFeed, PythPriceSource, IPythLike} from "../src/PairPriceSources.sol";

interface IPermit2PV2 {
    function approve(address, address, uint160, uint48) external;
}

interface IQuoterPV2 {
    struct QuoteExactSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 exactAmount;
        bytes hookData;
    }

    function quoteExactInputSingle(QuoteExactSingleParams memory) external returns (uint256 amountOut, uint256 gasEstimate);
}

contract OutsiderPV2 is IUnlockCallback {
    IPoolManager immutable manager;
    PoolKey key;

    constructor(IPoolManager m, PoolKey memory k) {
        manager = m;
        key = k;
    }

    function add() external {
        manager.unlock("");
    }

    function unlockCallback(bytes calldata) external returns (bytes memory) {
        manager.modifyLiquidity(key, IPoolManager.ModifyLiquidityParams(-887270, 887270, 1e12, 0), "");
        return "";
    }
}

/// Production pair pool on a Robinhood mainnet fork: real Chainlink feeds (mocked only to simulate market moves),
/// the real PoolManager, Universal Router and Quoter.
contract PairPairV2RegressionForkTest is PairV4Test {
    address constant UNIVERSAL = 0x8876789976dEcBfCbBbe364623C63652db8C0904;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant QUOTER = address(uint160(0x008dc178efb8111bb0973dd9d722ebeff267c98f94));
    address constant PYTH = address(uint160(0x008250f4af4b972684f7b336503e2d6dfedeb1487a));
    address constant LINK_FEED = address(uint160(0x00e86e3422aa9b5e8ee9f3e41a63975bc387a8bce9));
    address constant ETH_FEED = address(uint160(0x0078f3556b67e17df817d51ef5a990cdaf09e8d3a9));

    struct UniversalExactInput {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    PairPairHook pool;
    PairPairLauncher launcher;
    PairToken pairToken;
    PairBackstop backstop;
    PairPairHook.Config base;
    uint256 supply;
    address treasury = address(0x7ea5);
    int256 linkAnswer;
    uint80 linkRound;

    function setUp() public override {
        if (!vm.envOr("PAIR_ORACLE_FORK", false)) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(vm.envString("PAIR_ORACLE_RPC"));
        manager = IPoolManager(0x8366a39CC670B4001A1121B8F6A443A643e40951);
        _deploy();
        (linkRound, linkAnswer,,,) = IChainlinkFeed(LINK_FEED).latestRoundData();
        _setLink(linkAnswer);
        IPairPriceSource linkSource = new ChainlinkPriceSource(IChainlinkFeed(LINK_FEED), 90_000);
        IPairPriceSource ethSource = new ChainlinkPriceSource(IChainlinkFeed(ETH_FEED), 90_000);
        (uint256 a,,) = linkSource.latest();
        (uint256 e,,) = ethSource.latest();
        // a fixed supply worth 2,000 ETH at launch: far above the cap, so the cap is what binds
        supply = 2000 ether * e / a;
        base = PairPairHook.Config({
            assetSource: linkSource,
            ethSource: ethSource,
            bandTicks: 10,
            depthEth: 2 ether,
            emaSeconds: 1800,
            capEth: 20 ether,
            windowSeconds: 3600,
            windowCapEth: 10 ether,
            supply: supply,
            treasury: treasury,
            sweepCoverageBps: 10_000
        });
        launcher = new PairPairLauncher(address(this));
        pool = _launch(base, "pLINK");
        pairToken = pool.pairToken();
        backstop = new PairBackstop(treasury, 10_000, 1 days, 5 ether);
        vm.deal(treasury, 10 ether);
        vm.prank(treasury);
        (bool ok,) = address(backstop).call{value: 5 ether}("");
        assertTrue(ok);
        vm.prank(treasury);
        backstop.approve(address(pool), true);
        vm.deal(trader, 1000 ether);
        vm.deal(creator, 100 ether);
    }

    // ---------------------------------------------------------------- helpers

    function _launch(PairPairHook.Config memory c, string memory symbol) private returns (PairPairHook) {
        bytes memory init = abi.encodePacked(type(PairPairHook).creationCode, abi.encode(manager, c, "LINK (Pair)", symbol, "ipfs://x"));
        return PairPairHook(launcher.launch(_mine(keccak256(init)), init));
    }

    /// CREATE2 salt that gives the hook its permission bits; one reused 85-byte buffer, so the search stays cheap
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

    /// keep the LINK feed fresh at a chosen answer (simulates the real market moving)
    function _setLink(int256 answer) private {
        vm.mockCall(LINK_FEED, abi.encodeWithSelector(IChainlinkFeed.latestRoundData.selector), abi.encode(linkRound, answer, block.timestamp, block.timestamp, linkRound));
        (uint80 r, int256 e,,,) = IChainlinkFeed(ETH_FEED).latestRoundData();
        vm.mockCall(ETH_FEED, abi.encodeWithSelector(IChainlinkFeed.latestRoundData.selector), abi.encode(r, e, block.timestamp, block.timestamp, r));
    }

    function _swap(bool buy, uint256 amount) private returns (uint256 out) {
        bytes[] memory p = new bytes[](3);
        p[0] = abi.encode(UniversalExactInput(pool.poolKey(), buy, uint128(amount), 1, 0, ""));
        p[1] = abi.encode(buy ? Currency.wrap(address(0)) : Currency.wrap(address(pairToken)), type(uint256).max);
        p[2] = abi.encode(buy ? Currency.wrap(address(pairToken)) : Currency.wrap(address(0)), uint256(1));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"060c0f", p);
        uint256 before = buy ? pairToken.balanceOf(trader) : trader.balance;
        vm.prank(trader, trader);
        (bool ok, bytes memory reason) = UNIVERSAL.call{value: buy ? amount : 0}(
            abi.encodeWithSignature("execute(bytes,bytes[],uint256)", hex"10", inputs, block.timestamp + 300)
        );
        if (!ok) assembly ("memory-safe") { revert(add(reason, 32), mload(reason)) }
        out = (buy ? pairToken.balanceOf(trader) : trader.balance) - before;
    }

    function _trySwap(bool buy, uint256 amount) private returns (bool ok) {
        return _trySwapOn(pool, buy, amount);
    }

    function _trySwapOn(PairPairHook on, bool buy, uint256 amount) private returns (bool ok) {
        address token = address(on.pairToken());
        bytes[] memory p = new bytes[](3);
        p[0] = abi.encode(UniversalExactInput(on.poolKey(), buy, uint128(amount), 1, 0, ""));
        p[1] = abi.encode(buy ? Currency.wrap(address(0)) : Currency.wrap(token), type(uint256).max);
        p[2] = abi.encode(buy ? Currency.wrap(token) : Currency.wrap(address(0)), uint256(1));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"060c0f", p);
        vm.prank(trader, trader);
        (ok,) = UNIVERSAL.call{value: buy ? amount : 0}(abi.encodeWithSignature("execute(bytes,bytes[],uint256)", hex"10", inputs, block.timestamp + 300));
    }

    function _approvePair() private {
        vm.startPrank(trader, trader);
        pairToken.approve(PERMIT2, type(uint256).max);
        IPermit2PV2(PERMIT2).approve(address(pairToken), UNIVERSAL, type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    function _spotOut(bool buy, uint256 amountIn) private view returns (uint256) {
        (uint256 a,,) = pool.assetSource().latest();
        (uint256 e,,) = pool.ethSource().latest();
        uint256 net = amountIn * (1_000_000 - 15_000) / 1_000_000;
        return buy ? net * e / a : net * a / e;
    }

    // ---------------------------------------------------------------- tests

    function testForkPairLauncherIsOwnerOnly() public {
        assertEq(launcher.poolCount(), 1);
        vm.prank(trader);
        vm.expectRevert(PairPairLauncher.Unauthorized.selector);
        launcher.launch(bytes32(uint256(1)), hex"00");
    }

    function testForkPairCalmRoundtripCostsOnlyTheFees() public {
        _approvePair();
        uint256 got = _swap(true, 0.01 ether);
        assertApproxEqRel(got, _spotOut(true, 0.01 ether), 5e14, "buy at the oracle minus 1.5%");
        uint256 back = _swap(false, got);
        assertGt(back, 0.01 ether * 9690 / 10_000, "round trip costs the two 1.5% fees and a tick, nothing more");
    }

    function testForkPairPumpThenSellLosesMoney() public {
        _approvePair();
        uint256 got = _swap(true, 1 ether);
        // the attacker pumps the asset's real market 5% and sells into the oracle pool straight away
        _setLink(linkAnswer * 105 / 100);
        uint256 back = _swap(false, got);
        emit log_named_uint("ETH back after a 5% pump (of 1 ETH in)", back);
        assertLt(back, 0.98 ether, "the sell is priced at the moving average, so the pump does not pay");
        // without the average the same trade would have returned about 1.019 ETH
    }

    function testForkPairDumpThenBuyPaysTheAverage() public {
        _setLink(linkAnswer * 95 / 100);
        uint256 got = _swap(true, 0.1 ether);
        uint256 atDumpedSpot = _spotOut(true, 0.1 ether);
        emit log_named_uint("pair tokens received / at the dumped spot (bps)", got * 10_000 / atDumpedSpot);
        assertLt(got, atDumpedSpot * 9600 / 10_000, "buying the dip is priced at the pre-dump average");
    }

    function testForkPairSustainedMoveIsFollowed() public {
        _approvePair();
        uint256 got = _swap(true, 0.1 ether);
        _setLink(linkAnswer * 105 / 100);
        pool.poke();
        // via_ir may reuse one block.timestamp read across the loop, so the clock is kept in a local
        uint256 t = block.timestamp;
        for (uint256 i; i < 12; i++) {
            t += 600;
            vm.warp(t);
            _setLink(linkAnswer * 105 / 100);
            pool.poke();
        }
        // the reserve holds the 0.1 ETH paid in, the tokens are now worth 5% more: the backstop covers the difference
        backstop.topUp(address(pool));
        assertGe(pool.coverageBps(), 9_990);
        uint256 back = _swap(false, got);
        // 2 hours later the average has caught up: the seller gets the new price minus the fees
        assertGt(back, uint256(0.1 ether) * 1040 / 1000 * 9690 / 10_000, "a move that lasts is paid out");
    }

    function testForkPairWindowAndCapLimitIssuance() public {
        for (uint256 i; i < 15; i++) _trySwap(true, 1 ether);
        assertLe(pool.liabilityEth(), 10.2 ether, "at most windowCapEth of new pair tokens per window");
        assertGt(pool.liabilityEth(), 8 ether);
        vm.warp(block.timestamp + 3601);
        _setLink(linkAnswer);
        for (uint256 i; i < 15; i++) _trySwap(true, 1 ether);
        // the fees paid on the way in sit in the reserve as surplus and lift the cap a little (2 x about 0.3 ETH)
        assertLe(pool.liabilityEth(), 20.8 ether, "capEth plus twice the surplus, no more");
        assertGt(pool.liabilityEth(), 15 ether);
    }

    function testForkPairTokenSupplyIsFixed() public {
        assertEq(pairToken.totalSupply(), supply);
        assertEq(pairToken.balanceOf(address(pool)), 0, "the unsold supply sits in the PoolManager, not in the hook");
        _approvePair();
        uint256 got = _swap(true, 1 ether);
        _swap(false, got / 2);
        assertEq(pairToken.totalSupply(), supply, "buys and sells move tokens, never create or destroy them");
        // the 1.5% fees sit uncollected in the bands until the next re-centre
        pool.poke();
        (,, uint256 outstanding) = pool.position();
        assertApproxEqAbs(outstanding, pairToken.balanceOf(trader), 1e6, "circulation is what holders hold (band rounding aside)");
        // the token has no mint and no burn at all
        (bool minted,) = address(pairToken).call(abi.encodeWithSignature("mint(address,uint256)", trader, 1));
        (bool burned,) = address(pairToken).call(abi.encodeWithSignature("burn(address,uint256)", trader, 1));
        assertFalse(minted || burned);
    }

    function testForkPairDepositRaisesTheCap() public {
        // via_ir may reuse one block.timestamp read, so the clock is kept in a local
        uint256 t = block.timestamp;
        for (uint256 i; i < 24; i++) _trySwap(true, 0.5 ether);
        t += 3601;
        vm.warp(t);
        _setLink(linkAnswer);
        for (uint256 i; i < 24; i++) _trySwap(true, 0.5 ether);
        uint256 full = pool.liabilityEth();
        assertLe(full, 20.8 ether);
        // 3 ETH put into the reserve: about 6 ETH more may circulate, and all of it stays covered
        vm.deal(address(this), 3 ether);
        pool.deposit{value: 3 ether}();
        t += 3601;
        vm.warp(t);
        _setLink(linkAnswer);
        for (uint256 i; i < 18; i++) _trySwap(true, 0.5 ether);
        uint256 grown = pool.liabilityEth();
        emit log_named_uint("circulating ETH value before / after a 3 ETH deposit", full);
        emit log_named_uint("after", grown);
        assertGt(grown, full + 5 ether, "the cap follows the money behind it");
        assertLe(grown, 27.5 ether);
        assertGt(pool.coverageBps(), 11_000);
    }

    function testForkPairOversizedBuyReverts() public {
        // the band holds 2 ETH worth: a 5 ETH buy reverts whole, so the price never runs past the bands
        uint256 before = trader.balance;
        assertFalse(_trySwap(true, 5 ether), "too large for the band");
        assertEq(trader.balance, before, "nothing spent");
        uint256 max = pool.maxSwap(true, true);
        emit log_named_uint("largest buy the band fills now (wei)", max);
        assertGt(max, 2 ether);
        assertLt(max, 2.1 ether);
        assertTrue(_trySwap(true, max), "the largest fitting buy fills");
        // the next buy re-centres onto a fresh band; the site's ETH buys end with SWEEP (0x04), which leaves nothing
        // behind in the router
        bytes[] memory p = new bytes[](3);
        p[0] = abi.encode(UniversalExactInput(pool.poolKey(), true, uint128(0.5 ether), 1, 0, ""));
        p[1] = abi.encode(Currency.wrap(address(0)), type(uint256).max);
        p[2] = abi.encode(Currency.wrap(address(pairToken)), uint256(1));
        bytes[] memory inputs = new bytes[](2);
        inputs[0] = abi.encode(hex"060c0f", p);
        inputs[1] = abi.encode(address(0), address(1), uint256(0));
        vm.deal(UNIVERSAL, 0);
        before = trader.balance;
        vm.prank(trader, trader);
        (bool ok,) = UNIVERSAL.call{value: 0.5 ether}(abi.encodeWithSignature("execute(bytes,bytes[],uint256)", hex"1004", inputs, block.timestamp + 300));
        assertTrue(ok);
        assertEq(before - trader.balance, 0.5 ether);
        assertEq(UNIVERSAL.balance, 0, "nothing left behind in the router");
    }

    function testForkPairOversizedSellReverts() public {
        _approvePair();
        uint256 got = _swap(true, 1 ether);
        // someone else's tokens cannot pull more ETH than the pool holds: a sell larger than the bands reverts whole
        deal(address(pairToken), trader, got * 3);
        assertFalse(_trySwap(false, got * 3), "more than the reserve can pay");
        assertTrue(_trySwap(false, got), "a sell the reserve covers fills");
    }

    function testForkPairOnPairFeed() public {
        // a pool priced by Pair's own feed (exchange median pushed by the price service), SOL at $150
        PairPriceFeed feed = new PairPriceFeed(address(this), address(this), 600, 1 days);
        string[] memory s = new string[](1);
        s[0] = "SOL";
        address src = feed.addAssets(s)[0];
        uint256[] memory w = new uint256[](1);
        w[0] = (uint256(10) << 16) | (uint256(150 ether) << 32);
        feed.push(w);
        (uint256 e,,) = base.ethSource.latest();
        PairPairHook.Config memory c = base;
        c.assetSource = IPairPriceSource(src);
        c.supply = 2000 ether * e / 150 ether;
        PairPairHook sol = _launch(c, "pSOL");
        uint256 before = sol.pairToken().balanceOf(trader);
        assertTrue(_trySwapOn(sol, true, 0.1 ether));
        uint256 got = sol.pairToken().balanceOf(trader) - before;
        // 0.1 ETH less 1.5% at ETH/SOL, minus the 10 bps confidence band and a tick
        assertApproxEqRel(got, 0.1 ether * 985 / 1000 * e / 150 ether, 3e15);
        // the service stops: within 10 minutes nothing trades
        uint256 t = block.timestamp + 601;
        vm.warp(t);
        assertFalse(_trySwapOn(sol, true, 0.01 ether), "no trade while the price service is down");
        // a heartbeat brings it back
        feed.push(new uint256[](0));
        assertTrue(_trySwapOn(sol, true, 0.01 ether));
    }

    function testForkPairSupplyIsTheHardCeiling() public {
        (uint256 a,,) = base.assetSource.latest();
        (uint256 e,,) = base.ethSource.latest();
        PairPairHook.Config memory c = base;
        c.depthEth = 1 ether;
        c.capEth = 5 ether;
        c.supply = 0.5 ether * e / a;
        PairPairHook small = _launch(c, "pSMALL");
        assertTrue(_trySwapOn(small, true, 0.4 ether));
        assertFalse(_trySwapOn(small, true, 0.2 ether), "more than the supply left");
        // maxSwap reads the bands as they stand; after a poke they are fresh
        small.poke();
        assertTrue(_trySwapOn(small, true, small.maxSwap(true, true)), "the rest of the supply");
        (,, uint256 outstanding) = small.position();
        assertLe(outstanding, c.supply);
        assertGt(outstanding, c.supply * 99 / 100, "the whole supply can be bought, nothing more");
        assertEq(small.pairToken().totalSupply(), c.supply);
        assertFalse(_trySwapOn(small, true, 0.01 ether), "no tokens left to sell");
    }

    function testForkPairBackstopTopsUpLowCoverage() public {
        _swap(true, 2 ether);
        assertGe(pool.coverageBps(), 9_800);
        // the asset rises 50% and holds: the reserve now covers about two thirds of what it owes
        _setLink(linkAnswer * 150 / 100);
        assertLt(pool.coverageBps(), 7_000);
        uint256 before = address(backstop).balance;
        backstop.topUp(address(pool));
        assertGe(pool.coverageBps(), 9_990, "topped back up to full coverage");
        assertLt(address(backstop).balance, before);
        (uint256 more,) = backstop.needed(address(pool));
        assertLt(more, 0.001 ether, "nothing meaningful left to top up");
    }

    function testForkPairBackstopOnlyForApprovedPools() public {
        vm.expectRevert(PairBackstop.Unauthorized.selector);
        backstop.topUp(address(0xbad));
    }

    function testForkPairStaleOracleStopsTrading() public {
        vm.mockCall(LINK_FEED, abi.encodeWithSelector(IChainlinkFeed.latestRoundData.selector), abi.encode(linkRound, linkAnswer, block.timestamp - 100_000, block.timestamp - 100_000, linkRound));
        assertFalse(_trySwap(true, 0.01 ether), "no trade on a stale price");
    }

    function testForkPairNobodyElseAddsLiquidity() public {
        OutsiderPV2 o = new OutsiderPV2(manager, pool.poolKey());
        vm.expectRevert();
        o.add();
    }

    function testForkPairQuoterMatchesExecution() public {
        (uint256 quoted,) = IQuoterPV2(QUOTER).quoteExactInputSingle(IQuoterPV2.QuoteExactSingleParams(pool.poolKey(), true, 0.01 ether, ""));
        assertEq(_swap(true, 0.01 ether), quoted);
    }

    function testForkPythSourceScalesToEighteenDecimals() public {
        bytes32 id = 0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d;
        vm.mockCall(PYTH, abi.encodeWithSelector(IPythLike.getPriceUnsafe.selector, id), abi.encode(int64(10_239_740_504), uint64(5_000_000), int32(-8), block.timestamp));
        PythPriceSource s = new PythPriceSource(IPythLike(PYTH), id, 120);
        (uint256 price, uint256 conf,) = s.latest();
        assertEq(price, 102.39740504 ether);
        assertEq(conf, 0.05 ether);
        vm.warp(block.timestamp + 121);
        vm.expectRevert(PythPriceSource.StalePrice.selector);
        s.latest();
    }

    function testForkPairCoinTwoHop() public {
        (uint256 a,,) = pool.assetSource().latest();
        (uint256 e,,) = pool.ethSource().latest();
        PairV4Factory.LaunchParams memory p;
        p.name = "TEST";
        p.symbol = "TEST";
        p.metadataURI = "ipfs://x";
        p.metadataHash = keccak256("x");
        p.quoteAsset = address(pairToken);
        p.quoteDecimals = 18;
        p.quotePerETH = 1 ether * e / a;
        p.creatorRecipient = creator;
        p.salt = bytes32(++sequence);
        p.deadline = block.timestamp + 100;
        p.exemptions = new address[](0);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0x998877, factory.economicsDigest(creator, address(pairToken), 18, p.quotePerETH, p.salt, p.deadline));
        p.economicsSignature = abi.encodePacked(r, s, v);
        vm.prank(creator);
        (address token,,,) = factory.launch(p);
        PoolKey memory coinKey = factory.poolKey(token, address(pairToken));
        vm.warp(block.timestamp + 3);
        _setLink(linkAnswer);
        bool coinIs0 = Currency.unwrap(coinKey.currency0) == token;
        bytes[] memory b = new bytes[](4);
        b[0] = abi.encode(UniversalExactInput(pool.poolKey(), true, 0.01 ether, 1, 0, ""));
        b[1] = abi.encode(UniversalExactInput(coinKey, !coinIs0, 0, 1, 0, ""));
        b[2] = abi.encode(Currency.wrap(address(0)), type(uint256).max);
        b[3] = abi.encode(Currency.wrap(token), uint256(1));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"06060c0f", b);
        vm.prank(trader, trader);
        (bool ok,) = UNIVERSAL.call{value: 0.01 ether}(abi.encodeWithSignature("execute(bytes,bytes[],uint256)", hex"10", inputs, block.timestamp + 300));
        assertTrue(ok, "ETH -> pair token -> coin through the production pool");
        assertGt(IERC20(token).balanceOf(trader), 0);
    }
}
