// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Test} from "forge-std/Test.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PairLaunchHook} from "../src/PairLaunchHook.sol";
import {PairFeeVault} from "../src/PairFeeVault.sol";
import {PairNativeRouter} from "../src/PairNativeRouter.sol";
import {PairV4Factory} from "../src/PairV4Factory.sol";
import {PairLaunchToken} from "../src/PairLaunchToken.sol";
import {PairTokenDeployer} from "../src/PairTokenDeployer.sol";
import {PairHolderRewards} from "../src/PairHolderRewards.sol";
import {PairPositionLocker, IPositionMinter} from "../src/PairPositionLocker.sol";
import {MockPositionManager} from "./helpers/MockPositionManager.sol";
import {QuoteToken, ForeignRouter} from "./helpers/Helpers.sol";

/// @notice Cloverpad's own terms on top of the Launchport stack: the anti-snipe fee of a coin's first minute, the
/// 75/25 split of every fee between the coin's holders and the platform, and the holder-rewards distributor.
contract CloverRewardsTest is Test {
    using BalanceDeltaLibrary for BalanceDelta;
    IPoolManager manager;
    PairV4Factory factory;
    PairLaunchHook hook;
    PairNativeRouter router;
    PairFeeVault vault;
    PairPositionLocker locker;
    PairTokenDeployer tokenDeployer;
    address positions;
    ForeignRouter foreign;
    address creator = address(0xcafe);
    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address carol = address(0xCA401);
    address platform = address(0xfee);
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 constant SIGNER_KEY = 0x998877;
    uint256 sequence;

    function setUp() public {
        vm.warp(1000);
        manager = IPoolManager(address(new PoolManager(address(this))));
        positions = address(new MockPositionManager(manager));
        uint256 n = vm.getNonce(address(this));
        address v = vm.computeCreateAddress(address(this), n);
        address l = vm.computeCreateAddress(address(this), n + 1);
        address r = vm.computeCreateAddress(address(this), n + 2);
        address f = vm.computeCreateAddress(address(this), n + 4);
        address td = vm.computeCreateAddress(address(this), n + 5);
        bytes32 codeHash =
            keccak256(abi.encodePacked(type(PairLaunchHook).creationCode, abi.encode(manager, f, r, v, address(0))));
        bytes32 salt;
        address h;
        for (uint256 i;; i++) {
            salt = bytes32(i);
            h = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, codeHash)))));
            if (uint160(h) & 0x3fff == 10444) break;
        }
        vault = new PairFeeVault(manager, f, h, platform);
        locker = new PairPositionLocker(manager, f, IPositionMinter(positions), address(this));
        router = new PairNativeRouter(manager, f, h);
        hook = new PairLaunchHook{salt: salt}(manager, f, address(router), vault, address(0));
        factory = new PairV4Factory(
            manager, hook, router, vault, locker, PairTokenDeployer(td), address(this), vm.addr(SIGNER_KEY), 2.5 ether, 4.3 ether
        );
        tokenDeployer = new PairTokenDeployer(f, address(manager), h, r, v, l, positions, 1);
        assertEq(address(factory), f);
        assertEq(address(tokenDeployer), td);
        factory.enableLaunches();
        foreign = new ForeignRouter(manager);
        for (uint256 i; i < 4; i++) vm.deal([creator, alice, bob, carol][i], 1000 ether);
    }

    // ---- helpers
    function _params(address quote, uint256 dev) internal returns (PairV4Factory.LaunchParams memory p) {
        p.name = "Fixture";
        p.symbol = "FIX";
        p.metadataURI = "ipfs://fixture";
        p.metadataHash = keccak256("fixture");
        p.quoteAsset = quote;
        p.creatorRecipient = creator;
        p.salt = bytes32(++sequence);
        p.devBuyAmount = dev;
        p.minTokensOut = dev > 0 ? 1 : 0;
        p.deadline = block.timestamp + 100;
        p.quoteDecimals = quote == address(0) ? 18 : QuoteToken(quote).decimals();
        p.quotePerETH = quote == address(0) ? 1 ether : 2000 * 10 ** p.quoteDecimals;
        if (quote != address(0)) {
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(
                SIGNER_KEY, factory.economicsDigest(creator, quote, p.quoteDecimals, p.quotePerETH, p.salt, p.deadline)
            );
            p.economicsSignature = abi.encodePacked(r, s, v);
        }
    }

    function _launch(address quote, uint256 dev)
        internal
        returns (address token, bytes32 id, PoolKey memory key, PairLaunchToken rewards)
    {
        PairV4Factory.LaunchParams memory p = _params(quote, dev);
        vm.prank(creator);
        (token,, id,) = factory.launch{value: quote == address(0) ? dev : 0}(p);
        key = factory.poolKey(token, quote);
        rewards = PairLaunchToken(payable(factory.rewardsOf(token)));
    }

    function _swap(address who, PoolKey memory key, address token, bool buy, uint256 input) internal returns (uint256 out) {
        bool tokenIs0 = Currency.unwrap(key.currency0) == token;
        bool zeroForOne = buy != tokenIs0;
        address quote = Currency.unwrap(tokenIs0 ? key.currency1 : key.currency0);
        IPoolManager.SwapParams memory sp = IPoolManager.SwapParams(
            zeroForOne, -int256(input), zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
        );
        if (!buy) {
            vm.prank(who);
            IERC20(token).approve(address(foreign), input);
        } else if (quote != address(0)) {
            vm.prank(who);
            IERC20(quote).approve(address(foreign), input);
        }
        vm.prank(who);
        BalanceDelta d = foreign.swap{value: buy && quote == address(0) ? input : 0}(key, sp, "");
        int128 got = (buy == tokenIs0) ? d.amount0() : d.amount1();
        return uint256(uint128(got));
    }

    function _buy(address who, PoolKey memory key, address token, uint256 input) internal returns (uint256) {
        return _swap(who, key, token, true, input);
    }

    function _sell(address who, PoolKey memory key, address token, uint256 amount) internal returns (uint256) {
        return _swap(who, key, token, false, amount);
    }

    // ---- the launch
    function testTheCoinPaysItsOwnHolders() public {
        (address token, bytes32 id,, PairLaunchToken rewards) = _launch(address(0), 0);
        assertEq(address(rewards), token, "the coin is its own rewards contract");
        assertEq(factory.rewardsOf(address(0xdead01)), address(0));
        assertEq(rewards.poolId(), id);
        assertEq(rewards.quote(), address(0));
        assertEq(vault.creatorRecipient(id), address(rewards));
        assertEq(rewards.eligibleSupply(), 0, "the pool's own balance is not a holder's");
        assertEq(IERC20(token).totalSupply(), 1_000_000_000 ether);
    }

    function testPredictTokenMatchesTheLaunch() public {
        PairV4Factory.LaunchParams memory p = _params(address(0), 0);
        address predicted = factory.predictToken(creator, p.name, p.symbol, p.quoteAsset, p.salt);
        vm.prank(creator);
        (address token,,,) = factory.launch(p);
        assertEq(token, predicted);
    }

    function testCreatorFeeAndExemptionListAreRefused() public {
        PairV4Factory.LaunchParams memory p = _params(address(0), 0);
        p.creatorTaxBps = 100;
        vm.prank(creator);
        vm.expectRevert(PairV4Factory.Invalid.selector);
        factory.launch(p);
        p = _params(address(0), 0);
        p.exemptions = new address[](1);
        p.exemptions[0] = alice;
        vm.prank(creator);
        vm.expectRevert(PairV4Factory.Invalid.selector);
        factory.launch(p);
    }

    // ---- the fee: 1%, 80% falling to 1% over the first minute, 75/25 to holders and the platform
    function testSnipeFeeFallsFromEightyPercentToOneOverAMinute() public {
        (address token, bytes32 id, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        _buy(alice, key, token, 1 ether); // the launch second: 80%
        assertEq(vault.claimable(id, platform), 0.2 ether);
        assertEq(vault.claimable(id, address(rewards)), 0.6 ether);
        vm.warp(1030); // half way: 1% + 79% / 2 = 40.5%
        _buy(alice, key, token, 1 ether);
        assertEq(vault.claimable(id, platform), 0.2 ether + 0.10125 ether);
        assertEq(vault.claimable(id, address(rewards)), 0.6 ether + 0.30375 ether);
        vm.warp(1060); // the minute is over: 1%
        _buy(alice, key, token, 1 ether);
        assertEq(vault.claimable(id, platform), 0.2 ether + 0.10125 ether + 0.0025 ether);
        assertEq(vault.claimable(id, address(rewards)), 0.6 ether + 0.30375 ether + 0.0075 ether);
        (uint16 normal, uint16 bonus, uint16 total) = hook.currentFees(id, alice, true);
        assertEq(normal, 100);
        assertEq(bonus, 0);
        assertEq(total, 100);
    }

    function testASellInTheFirstMinutePaysTheSnipeFeeToo() public {
        (address token, bytes32 id, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        uint256 got = _buy(alice, key, token, 1 ether);
        vm.warp(1012); // 1% + 79% * 48/60 = 64.2%
        (,, uint16 total) = hook.currentFees(id, alice, false);
        assertEq(total, 6420);
        uint256 feesBefore = vault.claimable(id, platform) + vault.claimable(id, address(rewards));
        uint256 ethBefore = alice.balance;
        _sell(alice, key, token, got / 2);
        uint256 fee = vault.claimable(id, platform) + vault.claimable(id, address(rewards)) - feesBefore;
        uint256 received = alice.balance - ethBefore;
        // of what the pool paid out, 64.2% is the fee and 35.8% reaches the seller
        assertApproxEqAbs(received * 6420, fee * 3580, 1e7);
        assertGt(fee, received);
    }

    function testTheLaunchersFirstBuyPaysThePlainFee() public {
        (address token, bytes32 id,, PairLaunchToken rewards) = _launch(address(0), 1 ether);
        assertEq(vault.claimable(id, platform), 0.0025 ether);
        assertEq(vault.claimable(id, address(rewards)), 0.0075 ether);
        assertGt(IERC20(token).balanceOf(creator), 0);
        assertEq(rewards.eligibleSupply(), IERC20(token).balanceOf(creator));
        // the exemption is the launcher's alone and ends with the launch: three seconds on, they pay like anyone
        (,, uint16 total) = hook.currentFees(id, alice, true);
        assertEq(total, 8000);
        (,, total) = hook.currentFees(id, creator, false);
        assertEq(total, 8000, "never on a sell");
        vm.warp(1003);
        (,, total) = hook.currentFees(id, creator, true);
        assertEq(total, 100 + uint16(uint256(7900) * 57 / 60));
        uint256 before = vault.claimable(id, platform) + vault.claimable(id, address(rewards));
        PoolKey memory key = factory.poolKey(token, address(0));
        _buy(creator, key, token, 1 ether);
        assertEq(vault.claimable(id, platform) + vault.claimable(id, address(rewards)) - before, 0.7605 ether);
    }

    // ---- holder rewards
    function testHoldersEarnProRataOverADay() public {
        (address token, bytes32 id, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        uint256 a = _buy(alice, key, token, 1 ether);
        uint256 b = _buy(bob, key, token, 1 ether);
        assertEq(rewards.eligibleSupply(), a + b);
        assertEq(rewards.pendingInVault(), 0.015 ether);
        rewards.pull();
        assertEq(vault.claimable(id, address(rewards)), 0);
        assertEq(address(rewards).balance, 0.015 ether);
        assertEq(rewards.periodFinish(), 1100 + 1 days);
        assertEq(rewards.earned(alice), 0);

        vm.warp(1100 + 12 hours);
        uint256 ea = rewards.earned(alice);
        uint256 eb = rewards.earned(bob);
        assertApproxEqAbs(ea + eb, 0.0075 ether, 1e6, "half the stream after half a day");
        assertApproxEqRel(ea * b, eb * a, 1e9, "pro rata to balance");
        assertGt(ea, eb);

        vm.warp(1100 + 1 days + 1);
        uint256 before = alice.balance;
        vm.prank(alice);
        uint256 paid = rewards.claim();
        assertEq(alice.balance - before, paid);
        assertApproxEqAbs(paid, 0.015 ether * a / (a + b), 1e6);
        before = bob.balance;
        vm.prank(carol); // anyone may trigger a payment; it goes to the holder
        uint256 paidBob = rewards.claimFor(bob);
        assertEq(bob.balance - before, paidBob);
        assertLe(paid + paidBob, 0.015 ether);
        assertGe(paid + paidBob, 0.015 ether - 1e6);
        assertEq(rewards.totalClaimed(), paid + paidBob);
        assertEq(rewards.earned(address(manager)), 0);
        vm.prank(alice);
        vm.expectRevert(PairHolderRewards.NothingToClaim.selector);
        rewards.claim();
    }

    function testATransferSettlesThePastAndMovesTheFuture() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        uint256 a = _buy(alice, key, token, 1 ether);
        rewards.pull(); // 0.0075 ETH over a day, all alice's
        vm.warp(1100 + 12 hours);
        vm.prank(alice);
        IERC20(token).transfer(carol, a);
        assertEq(rewards.eligibleSupply(), a);
        vm.warp(1100 + 1 days + 1);
        assertApproxEqAbs(rewards.earned(alice), 0.00375 ether, 1e6);
        assertApproxEqAbs(rewards.earned(carol), 0.00375 ether, 1e6);
        vm.prank(alice); // no balance left, and still paid for the time she held
        assertApproxEqAbs(rewards.claim(), 0.00375 ether, 1e6);
    }

    function testBurnedCoinsEarnNothing() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        uint256 a = _buy(alice, key, token, 1 ether);
        uint256 b = _buy(bob, key, token, 1 ether);
        vm.prank(alice);
        IERC20(token).transfer(DEAD, a);
        assertEq(rewards.eligibleSupply(), b);
        vm.prank(bob);
        PairLaunchToken(payable(token)).burn(b / 4);
        assertEq(rewards.eligibleSupply(), b - b / 4);
        assertEq(IERC20(token).totalSupply(), 1_000_000_000 ether - b / 4);
        rewards.pull();
        vm.warp(1100 + 1 days + 1);
        assertEq(rewards.earned(DEAD), 0);
        assertEq(rewards.earned(alice), 0);
        assertApproxEqAbs(rewards.earned(bob), 0.015 ether, 1e6);
        vm.expectRevert(PairHolderRewards.NotAHolder.selector);
        rewards.claimFor(DEAD);
    }

    function testAStreamWaitsWhileNobodyHolds() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        uint256 a = _buy(alice, key, token, 1 ether);
        _sell(alice, key, token, a); // fees paid, and no holder left
        assertEq(rewards.eligibleSupply(), 0);
        rewards.pull();
        uint256 received = rewards.totalReceived();
        assertGt(received, 0.0075 ether);
        vm.warp(1100 + 12 hours);
        _buy(bob, key, token, 0.5 ether); // half a day streamed to nobody goes back to the queue
        assertApproxEqAbs(rewards.queued(), received / 2, 1e6);
        assertEq(rewards.earned(bob), 0);
        for (uint256 i = 1; i <= 6; i++) {
            vm.warp(1100 + 12 hours + i * 1 days);
            rewards.pull();
        }
        // everything received, the first half day's share included, ends up with the one holder
        assertGe(rewards.earned(bob), rewards.totalReceived() * 999 / 1000);
        assertLe(rewards.earned(bob), rewards.totalReceived());
    }

    function testPullingCannotStretchAStream() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        _buy(alice, key, token, 1 ether);
        rewards.pull();
        uint256 finish = rewards.periodFinish();
        uint256 rate = rewards.rewardRate();
        vm.warp(1100 + 1 hours);
        _buy(bob, key, token, 0.001 ether); // a fee far under a tenth of what the stream still holds
        rewards.pull();
        assertEq(rewards.periodFinish(), finish, "a small top-up waits in the queue");
        assertEq(rewards.rewardRate(), rate);
        assertGt(rewards.queued(), 0);
        _buy(bob, key, token, 1 ether);
        rewards.pull();
        assertEq(rewards.periodFinish(), 1100 + 1 hours + 1 days, "a large one restarts the day");
        assertGt(rewards.rewardRate(), rate);
    }

    function testATokenPairPaysItsHoldersInThatToken() public {
        QuoteToken usd = new QuoteToken(6);
        usd.mint(alice, 1_000_000e6);
        (address token, bytes32 id, PoolKey memory key, PairLaunchToken rewards) = _launch(address(usd), 0);
        assertEq(rewards.quote(), address(usd));
        vm.warp(1100);
        _buy(alice, key, token, 1000e6);
        assertEq(vault.claimable(id, address(rewards)), 7.5e6);
        assertEq(vault.claimable(id, platform), 2.5e6);
        rewards.pull();
        vm.warp(1100 + 1 days + 1);
        uint256 before = usd.balanceOf(alice);
        vm.prank(alice);
        uint256 paid = rewards.claim();
        assertEq(usd.balanceOf(alice) - before, paid);
        assertApproxEqAbs(paid, 7.5e6, 86400);
    }

    function testClaimForManySkipsWhoCannotBePaid() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        uint256 a = _buy(alice, key, token, 1 ether);
        vm.prank(alice);
        IERC20(token).transfer(address(this), a / 2); // this test contract refuses ETH
        rewards.pull();
        vm.warp(1100 + 1 days + 1);
        address[] memory who = new address[](4);
        (who[0], who[1], who[2], who[3]) = (alice, address(this), carol, DEAD);
        uint256 owedHere = rewards.earned(address(this));
        assertGt(owedHere, 0);
        uint256 paid = rewards.claimForMany(who);
        assertApproxEqAbs(paid, 0.00375 ether, 1e6);
        assertEq(rewards.earned(address(this)), owedHere, "kept for later, not lost");
        vm.expectRevert(PairHolderRewards.PayoutFailed.selector);
        rewards.claimFor(address(this));
    }

    function testOnlyTheFactoryCreatesCoins() public {
        vm.expectRevert(PairTokenDeployer.Unauthorized.selector);
        tokenDeployer.deploy("x", "x", address(0), bytes32(0));
    }

    /// @dev A transfer between wallets reads and writes the coin's own storage only. With every launchpad contract
    /// and the pool manager replaced by code that always reverts, holders still move their coins freely.
    function testATransferDependsOnNoOtherContract() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(block.timestamp + 61);
        _buy(alice, key, token, 1 ether);
        _buy(bob, key, token, 1 ether);
        rewards.pull();
        vm.warp(block.timestamp + 6 hours);
        bytes memory broken = hex"60006000fd";
        vm.etch(address(vault), broken);
        vm.etch(address(hook), broken);
        vm.etch(address(router), broken);
        vm.etch(address(locker), broken);
        vm.etch(address(factory), broken);
        vm.etch(address(tokenDeployer), broken);
        vm.etch(address(manager), broken);
        uint256 a = IERC20(token).balanceOf(alice);
        uint256 owed = rewards.earned(alice);
        assertGt(owed, 0);
        vm.prank(alice);
        IERC20(token).transfer(carol, a / 2);
        vm.prank(carol);
        IERC20(token).transfer(bob, a / 4);
        vm.prank(alice);
        IERC20(token).approve(carol, a / 4);
        vm.prank(carol);
        IERC20(token).transferFrom(alice, DEAD, a / 4);
        assertEq(IERC20(token).balanceOf(alice), a - a / 2 - a / 4);
        assertEq(rewards.earned(alice), owed, "what was earned before the transfers is kept");
    }

    function testAnUncoveredTransferFailsTheOrdinaryWay() public {
        (address token,, PoolKey memory key,) = _launch(address(0), 0);
        vm.warp(block.timestamp + 61);
        _buy(alice, key, token, 1 ether);
        uint256 a = IERC20(token).balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", alice, a, a + 1));
        IERC20(token).transfer(bob, a + 1);
    }

    /// @dev A holder that is a contract and, while it is being paid, tries every way back in: a second claim, a claim
    /// for itself through the public functions, a pull, and moving its coins to a second wallet that then claims.
    /// It ends with exactly what it had earned, once; the other holder's rewards are untouched and still covered.
    function testAPayoutCannotBeTakenTwice() public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        vm.warp(1100);
        Reenterer thief = new Reenterer(rewards);
        vm.deal(address(thief), 10 ether);
        _buy(address(thief), key, token, 1 ether);
        _buy(bob, key, token, 1 ether);
        rewards.pull();
        vm.warp(1100 + 12 hours);
        uint256 owedThief = rewards.earned(address(thief));
        uint256 owedBob = rewards.earned(bob);
        assertGt(owedThief, 0);
        assertGt(owedBob, 0);
        uint256 held = address(rewards).balance;

        uint256 before = address(thief).balance;
        thief.attack(); // claim(), re-entered from the payment
        assertEq(thief.entered(), 1, "it was paid once");
        assertEq(thief.reentriesThatWorked(), 0, "no claim or pull got back in during the payment");
        uint256 got = address(thief).balance - before + address(thief.accomplice()).balance;
        assertEq(got, owedThief, "paid what it had earned, once");
        assertEq(held - address(rewards).balance, owedThief, "the coin paid out exactly that");
        assertEq(rewards.totalClaimed(), owedThief);

        // the same again through the functions anyone may call, which must not pay it a second time
        address[] memory who = new address[](3);
        (who[0], who[1], who[2]) = (address(thief), address(thief.accomplice()), address(thief));
        assertEq(rewards.claimForMany(who), 0, "nothing more to pay in the same second");
        vm.expectRevert(PairHolderRewards.NothingToClaim.selector);
        rewards.claimFor(address(thief));
        assertEq(rewards.totalClaimed(), owedThief);

        // the honest holder's rewards are all still there
        assertEq(rewards.earned(bob), owedBob);
        uint256 b = bob.balance;
        vm.prank(bob);
        rewards.claim();
        assertEq(bob.balance - b, owedBob);
        assertGe(address(rewards).balance, rewards.tracked(), "everything still owed is held");
        assertLe(
            rewards.earned(address(thief)) + rewards.earned(address(thief.accomplice())) + rewards.earned(bob)
                + rewards.queued() + rewards.remainingStream(),
            rewards.tracked()
        );
    }

    /// @dev Whatever holders do, what they are owed plus what is still to stream never exceeds what is held.
    function testFuzzTheBooksStaySolvent(uint256 seed) public {
        (address token,, PoolKey memory key, PairLaunchToken rewards) = _launch(address(0), 0);
        address[3] memory who = [alice, bob, carol];
        uint256 t = 1000;
        for (uint256 i; i < 24; i++) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            t += seed % 9 hours;
            vm.warp(t);
            address actor = who[seed % 3];
            uint256 action = (seed >> 8) % 5;
            uint256 balance = IERC20(token).balanceOf(actor);
            if (action == 0 || balance == 0) _buy(actor, key, token, 0.01 ether + ((seed >> 16) % 0.3 ether));
            else if (action == 1) _sell(actor, key, token, balance / (1 + (seed >> 16) % 4));
            else if (action == 2) {
                vm.prank(actor);
                IERC20(token).transfer(who[(seed >> 16) % 3], balance / (1 + (seed >> 24) % 4));
            } else if (action == 3) rewards.pull();
            else if (rewards.earned(actor) != 0) {
                vm.prank(actor);
                rewards.claim();
            }
            uint256 owed = rewards.earned(alice) + rewards.earned(bob) + rewards.earned(carol);
            assertLe(owed + rewards.queued() + rewards.remainingStream(), rewards.tracked());
            assertGe(address(rewards).balance, rewards.tracked(), "everything counted is held");
            assertEq(
                rewards.eligibleSupply(),
                IERC20(token).balanceOf(alice) + IERC20(token).balanceOf(bob) + IERC20(token).balanceOf(carol)
            );
        }
    }
}

/// @dev The second wallet of the attacker below: it only receives coins and ETH.
contract Accomplice {
    receive() external payable {}
}

/// @dev A holder that tries to be paid twice. Its receive hook, which runs while the coin is paying it, calls every
/// rewards function again and moves its coins to a second wallet for that wallet to claim on them too.
contract Reenterer {
    PairLaunchToken public immutable coin;
    Accomplice public immutable accomplice;
    uint256 public entered;
    uint256 public reentriesThatWorked;

    constructor(PairLaunchToken coin_) {
        coin = coin_;
        accomplice = new Accomplice();
    }

    function attack() external {
        coin.claim();
    }

    receive() external payable {
        if (msg.sender != address(coin)) return; // change from a swap
        entered++;
        try coin.claim() returns (uint256) { reentriesThatWorked++; } catch {}
        try coin.claimFor(address(this)) returns (uint256) { reentriesThatWorked++; } catch {}
        try coin.pull() { reentriesThatWorked++; } catch {}
        address[] memory who = new address[](2);
        (who[0], who[1]) = (address(this), address(accomplice));
        try coin.claimForMany(who) returns (uint256) { reentriesThatWorked++; } catch {}
        // move the coins on while the payment is still in flight, then try to be paid for them at the other wallet
        coin.transfer(address(accomplice), coin.balanceOf(address(this)));
        try coin.claimFor(address(accomplice)) returns (uint256) { reentriesThatWorked++; } catch {}
    }
}
