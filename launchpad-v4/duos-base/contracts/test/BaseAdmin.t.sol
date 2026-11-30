// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PairV4Test} from "./PairV4.t.sol";
import {PairV4Factory} from "../src/PairV4Factory.sol";
import {PairPositionLocker} from "../src/PairPositionLocker.sol";
import {MockPositionManager} from "./helpers/MockPositionManager.sol";

/// @notice The Base fork's admin functions, on the same setup as PairV4Test (whose tests run here as well): the
/// locker's owner collects a launch's liquidity, the administrator pauses launches, both roles change hands in two
/// steps, and the launch economics are deployment settings.
contract BaseAdminTest is PairV4Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    address receiver = address(0xc011ec7);

    function _positionLiquidity(bytes32 id) internal view returns (uint128) {
        (int24 lower, int24 upper,) = locker.ranges(id);
        bytes32 owned = keccak256(abi.encodePacked(positions, lower, upper, bytes32(locker.positionId(id))));
        return manager.getPositionLiquidity(PoolId.wrap(id), owned);
    }

    function testOwnerCollectsAllOfALaunchsLiquidity() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        _buy(key, token, 1 ether);
        uint128 before = _positionLiquidity(id);
        assertGt(before, 0);
        uint128 removed = locker.collect(id, 10_000, receiver);
        assertEq(removed, before, "all of it");
        assertEq(_positionLiquidity(id), 0, "the position is empty");
        assertEq(locker.lockedLiquidity(id), 0);
        assertGt(receiver.balance, 0.9 ether, "the ETH buyers paid in, less fees, reaches the receiver");
        assertGt(IERC20(token).balanceOf(receiver), 0, "and the unsold coins");
    }

    function testOwnerCollectsAShare() public {
        (address token, bytes32 id, PoolKey memory key) = _launch(address(0), 0, 0);
        _buy(key, token, 1 ether);
        uint128 before = _positionLiquidity(id);
        locker.collect(id, 2_500, receiver);
        assertApproxEqAbs(_positionLiquidity(id), before - before / 4, 1, "three quarters stay");
        assertGt(receiver.balance, 0.2 ether);
        assertLt(receiver.balance, 0.3 ether);
        // the pool keeps trading on what is left
        _buy(key, token, 0.1 ether);
    }

    function testOnlyTheOwnerCollects() public {
        (, bytes32 id,) = _launch(address(0), 0, 0);
        vm.prank(trader);
        vm.expectRevert(PairPositionLocker.Unauthorized.selector);
        locker.collect(id, 10_000, trader);
        vm.prank(creator);
        vm.expectRevert(PairPositionLocker.Unauthorized.selector);
        locker.collect(id, 10_000, creator);
    }

    function testCollectRejectsBadArguments() public {
        (, bytes32 id,) = _launch(address(0), 0, 0);
        vm.expectRevert(PairPositionLocker.Invalid.selector);
        locker.collect(id, 0, receiver);
        vm.expectRevert(PairPositionLocker.Invalid.selector);
        locker.collect(id, 10_001, receiver);
        vm.expectRevert(PairPositionLocker.Invalid.selector);
        locker.collect(id, 10_000, address(0));
        vm.expectRevert(PairPositionLocker.Invalid.selector);
        locker.collect(bytes32(uint256(12345)), 10_000, receiver);
    }

    function testNobodyElseCanDecreaseTheLockersPosition() public {
        (, bytes32 id,) = _launch(address(0), 0, 0);
        uint256 nft = locker.positionId(id);
        // straight at the position manager, as a stranger: only the NFT's owner (the locker) may decrease it
        bytes[] memory params = new bytes[](1);
        params[0] = abi.encode(nft, uint256(1), uint128(0), uint128(0), bytes(""));
        vm.prank(trader);
        vm.expectRevert();
        MockPositionManager(positions).modifyLiquidities(abi.encode(hex"01", params), block.timestamp);
    }

    function testLockerOwnershipMovesInTwoSteps() public {
        (, bytes32 id,) = _launch(address(0), 0, 0);
        address next = address(0x0a11ce);
        locker.transferOwnership(next);
        assertEq(locker.owner(), address(this), "still the owner until it is accepted");
        vm.prank(trader);
        vm.expectRevert(PairPositionLocker.Unauthorized.selector);
        locker.acceptOwnership();
        vm.prank(next);
        locker.acceptOwnership();
        assertEq(locker.owner(), next);
        vm.expectRevert(PairPositionLocker.Unauthorized.selector);
        locker.collect(id, 10_000, receiver);
        vm.prank(next);
        locker.collect(id, 10_000, receiver);
    }

    function testAdministratorPausesAndReopensLaunches() public {
        (address token,, PoolKey memory key) = _launch(address(0), 0, 0);
        factory.setLaunchesPaused(true);
        assertTrue(factory.launchesPaused());
        PairV4Factory.LaunchParams memory p = _params(address(0), 0, 0, new address[](0));
        vm.prank(creator);
        vm.expectRevert(PairV4Factory.Invalid.selector);
        factory.launch(p);
        _buy(key, token, 0.1 ether); // coins already launched trade on
        factory.setLaunchesPaused(false);
        _launch(address(0), 0, 0);
    }

    function testOnlyTheAdministratorPauses() public {
        vm.prank(trader);
        vm.expectRevert(PairV4Factory.Unauthorized.selector);
        factory.setLaunchesPaused(true);
    }

    function testAdministrationMovesInTwoSteps() public {
        address next = address(0x0a11ce);
        factory.transferAdministration(next);
        assertEq(factory.administrator(), address(this));
        vm.prank(next);
        factory.acceptAdministration();
        assertEq(factory.administrator(), next);
        vm.expectRevert(PairV4Factory.Unauthorized.selector);
        factory.setLaunchesPaused(true);
        vm.prank(next);
        factory.setLaunchesPaused(true);
    }

    function testLaunchEconomicsAreTheDeploymentSettings() public {
        assertEq(factory.START_QUOTE(), 65 ether);
        assertEq(factory.GRADUATION_QUOTE(), 112 ether);
        (address token,,) = _launch(address(0), 0, 0);
        assertEq(factory.graduationThreshold(token), 112 ether, "a native pair graduates at GRADUATION_QUOTE");
    }

    function testHookTakesItsUniversalRouterFromDeployment() public view {
        assertEq(hook.UNIVERSAL_ROUTER(), address(0));
        assertEq(hook.UNIVERSAL_CODE_HASH(), address(0).codehash, "the router's code hash as it was at deployment");
    }
}
