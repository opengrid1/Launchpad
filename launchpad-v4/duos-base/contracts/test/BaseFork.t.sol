// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {BaseAdminTest} from "./BaseAdmin.t.sol";
import {ForeignRouter} from "./PairNative.t.sol";

/// @notice Every PairV4Test and BaseAdminTest case again on a fork of Base, against Uniswap's own pool manager and
/// position manager there (the launch position is a real position NFT, and collect goes through the real position
/// manager's DECREASE_LIQUIDITY and TAKE_PAIR). Runs when BASE_RPC is set:
///   BASE_RPC=https://mainnet.base.org forge test --match-contract BaseForkTest \
///     --no-match-test 'testFirstBuyGraduatesBeforeBuyerSettlesAndCanSellAll|testProductionFirstBuyHasRealPositionBeforeGraduation|testGraduationUsesNetReservesNotVolume'
/// The three tests left out read the pool manager's whole ETH balance, which is theirs alone on a fresh local manager
/// but not on Base's (it holds every pool's ETH); they run in the local suite.
contract BaseForkTest is BaseAdminTest {
    address constant BASE_POOL_MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b;
    address constant BASE_POSITION_MANAGER = 0x7C5f5A4bBd8fD63184577525326123B519429bDc;

    function setUp() public override {
        string memory rpc = vm.envOr("BASE_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        vm.warp(1000); // the shared tests count time from 1000, as the local setUp does
        manager = IPoolManager(BASE_POOL_MANAGER);
        _deploy();
        foreignRouter = new ForeignRouter(manager);
        vm.deal(creator, 1000 ether);
        vm.deal(trader, 1000 ether);
    }

    function _positionManager() internal pure override returns (address) {
        return BASE_POSITION_MANAGER;
    }
}
