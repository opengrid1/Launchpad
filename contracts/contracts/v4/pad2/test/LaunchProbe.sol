// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {PadV2Factory} from "../PadV2Factory.sol";
import {PadV2Token} from "../PadV2Token.sol";
import {PadV2Router} from "../PadV2Router.sol";

/// @dev Simulation only (eth_call with creation code against a live factory):
///      launches a coin with a first buy, buys and sells it through the
///      router, and claims the creator's share as ETH, then reverts with what
///      each step returned. Nothing is sent.
contract LaunchProbe {
    error Result(address coin, uint256 creatorCoins, uint256 bought, uint256 ethBack, uint256 burned, uint256 lpAdded, uint256 creatorEth);

    receive() external payable {}

    constructor(PadV2Factory factory, PadV2Router router, address pair, bytes memory route, uint256 devBuy, uint256 buy) payable {
        PadV2Factory.LaunchParams memory p = PadV2Factory.LaunchParams({
            name: "Probe", symbol: "PROBE", metadataURI: "{}", pair: pair, taxBps: 300,
            creatorBps: 1000, holderBps: 3000, burnBps: 2000, lpBps: 2000, maxTxBps: 0, antiMev: false
        });
        (address coin,) = factory.launch{value: devBuy}(p, keccak256("probe"), route);
        uint256 creatorCoins = IERC20(coin).balanceOf(address(this));
        uint256 bought = router.buy{value: buy}(coin, route, 0);
        uint256 all = IERC20(coin).balanceOf(address(this));
        IERC20(coin).approve(address(router), all);
        uint256 ethBack = router.sell(coin, all, route, 0);
        PadV2Token t = PadV2Token(payable(coin));
        uint256 before = address(this).balance;
        t.claimCreatorFees(true, 0, route);
        revert Result(coin, creatorCoins, bought, ethBack, t.totalBurned(), t.totalLpAdded(), address(this).balance - before);
    }
}
