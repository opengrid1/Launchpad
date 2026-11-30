// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {Test} from "forge-std/Test.sol";
import {PairPriceFeed, PairFeedSource} from "../src/PairPriceFeed.sol";

contract PairPriceFeedTest is Test {
    PairPriceFeed feed;
    address owner = address(0x0a);
    address pusher = address(0x0b);

    function setUp() public {
        vm.warp(1_800_000_000);
        feed = new PairPriceFeed(owner, pusher, 600, 1 days);
    }

    function _half(uint256 id, uint256 confBps, uint256 price) private pure returns (uint256) {
        return id | (confBps << 16) | (price << 32);
    }

    function _add(uint256 n) private returns (address[] memory) {
        string[] memory s = new string[](n);
        for (uint256 i; i < n; i++) s[i] = string(abi.encodePacked("C", vm.toString(i)));
        vm.prank(owner);
        return feed.addAssets(s);
    }

    function testPushAndRead() public {
        address[] memory src = _add(3);
        uint256[] memory w = new uint256[](2);
        w[0] = _half(0, 10, 150 ether) | (_half(1, 25, 0.00001234 ether) << 128);
        w[1] = _half(2, 0, 81_000 ether);
        vm.prank(pusher);
        feed.push(w);
        (uint256 p, uint256 c, uint256 t) = PairFeedSource(src[0]).latest();
        assertEq(p, 150 ether);
        assertEq(c, 0.15 ether, "10 bps of the price");
        assertEq(t, block.timestamp);
        (p, c,) = PairFeedSource(src[1]).latest();
        assertEq(p, 0.00001234 ether, "sub-cent prices keep full precision");
        (p,,) = PairFeedSource(src[2]).latest();
        assertEq(p, 81_000 ether);
        assertEq(PairFeedSource(src[2]).symbol(), "C2");
    }

    function testServiceDownStopsEveryPrice() public {
        address[] memory src = _add(1);
        uint256[] memory w = new uint256[](1);
        w[0] = _half(0, 0, 150 ether);
        vm.prank(pusher);
        feed.push(w);
        vm.warp(block.timestamp + 601);
        vm.expectRevert(PairPriceFeed.ServiceDown.selector);
        PairFeedSource(src[0]).latest();
        // a heartbeat alone brings the unchanged price back
        vm.prank(pusher);
        feed.push(new uint256[](0));
        (uint256 p,,) = PairFeedSource(src[0]).latest();
        assertEq(p, 150 ether);
    }

    function testOldPriceStopsEvenWithHeartbeats() public {
        address[] memory src = _add(1);
        uint256[] memory w = new uint256[](1);
        w[0] = _half(0, 0, 150 ether);
        vm.prank(pusher);
        feed.push(w);
        uint256 t = block.timestamp;
        for (uint256 i; i < 150; i++) {
            t += 600;
            vm.warp(t);
            vm.prank(pusher);
            feed.push(new uint256[](0));
        }
        vm.expectRevert(PairPriceFeed.StalePrice.selector);
        PairFeedSource(src[0]).latest();
    }

    function testNoPriceBeforeTheFirstPush() public {
        address[] memory src = _add(1);
        vm.expectRevert(PairPriceFeed.NoPrice.selector);
        PairFeedSource(src[0]).latest();
    }

    function testRoles() public {
        _add(1);
        uint256[] memory w = new uint256[](1);
        w[0] = _half(0, 0, 1 ether);
        vm.expectRevert(PairPriceFeed.Unauthorized.selector);
        feed.push(w);
        vm.prank(owner);
        vm.expectRevert(PairPriceFeed.Unauthorized.selector);
        feed.push(w);
        vm.expectRevert(PairPriceFeed.Unauthorized.selector);
        feed.addAssets(new string[](1));
        vm.prank(pusher);
        vm.expectRevert(PairPriceFeed.Unauthorized.selector);
        feed.setPusher(pusher);
        vm.prank(owner);
        feed.setPusher(address(0x0c));
        vm.prank(pusher);
        vm.expectRevert(PairPriceFeed.Unauthorized.selector);
        feed.push(w);
    }

    function testRejectsUnknownIdAndZeroPrice() public {
        _add(1);
        uint256[] memory w = new uint256[](1);
        w[0] = _half(5, 0, 1 ether);
        vm.prank(pusher);
        vm.expectRevert(PairPriceFeed.Invalid.selector);
        feed.push(w);
        w[0] = _half(0, 7, 0);
        vm.prank(pusher);
        vm.expectRevert(PairPriceFeed.Invalid.selector);
        feed.push(w);
    }

    function testBatchGas() public {
        _add(200);
        uint256[] memory w = new uint256[](100);
        for (uint256 i; i < 100; i++) w[i] = _half(2 * i, 10, 1 ether + i) | (_half(2 * i + 1, 10, 2 ether + i) << 128);
        vm.prank(pusher);
        feed.push(w);
        // the second push is the steady state: every slot already written
        for (uint256 i; i < 100; i++) w[i] = _half(2 * i, 12, 3 ether + i) | (_half(2 * i + 1, 12, 4 ether + i) << 128);
        vm.prank(pusher);
        uint256 g = gasleft();
        feed.push(w);
        g -= gasleft();
        emit log_named_uint("execution gas to update 200 prices", g);
        assertLt(g / 200, 8_000, "under 8k gas per price");
    }
}
