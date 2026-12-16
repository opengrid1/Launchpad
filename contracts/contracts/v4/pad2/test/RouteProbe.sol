// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";

import {StockPadFactory} from "../../eth/StockPadFactory.sol";
import {PadV2Router, ISwapRouter02} from "../PadV2Router.sol";

/// @dev Simulation only (eth_call with creation code): deploys a router, turns
///      the ETH sent into `pair` along `route` and back into ETH, then reverts
///      with (pairOut, ethBack) so a caller can read both without spending.
contract RouteProbe {
    error Result(uint256 pairOut, uint256 ethBack);

    constructor(IPoolManager pm, address weth, ISwapRouter02 v3, address pair, bytes memory route) payable {
        PadV2Router r = new PadV2Router(pm, StockPadFactory(payable(address(0))), weth, v3);
        uint256 out = r.ethToPair{value: msg.value}(pair, route, address(this), 0);
        IERC20(pair).approve(address(r), out);
        uint256 back = r.pairToEth(pair, out, address(this), 0, route);
        revert Result(out, back);
    }
}
