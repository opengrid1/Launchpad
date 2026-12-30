// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Test-only. One call that walks a whole token life on the real chain: launch, buy, sell, sync,
// sell out, collect. scripts/simulate-bnb.js runs it with eth_call against live BNB Chain state,
// so the real CAS20 factory and the real PancakeSwap Infinity contracts execute and nothing is sent.
import {ICAS20, ICAS20Factory} from "../interfaces/ICAS20.sol";

interface IPad {
    function create(string calldata n, string calldata s, string calldata uri, uint256 minOut) external payable returns (address);
    function buy(address token, uint256 minOut, uint256 deadline) external payable returns (uint256);
    function sell(address token, uint256 amount, uint256 minOut, uint256 deadline) external returns (uint256);
    function sync(address token) external;
    function collect(address token, uint16 bps, address to) external returns (uint256, uint256);
    function fees() external view returns (uint256);
}
interface IApprove { function approve(address spender, uint256 value) external returns (bool); }

contract BnbScenario {
    struct Result {
        address token; bool initialized; uint256 codeSize;
        uint256 totalSupply; uint256 supplyCap; string uri;
        uint256 firstBuy; uint256 bought; bool mintBlocked;
        uint256 soldHalfFor; uint256 soldRestFor; uint256 left;
        uint256 platformFees; uint256 collectedTokens; uint256 collectedNative;
    }

    function run(IPad pad, ICAS20Factory factory) external payable returns (Result memory r) {
        r.token = pad.create{value: 1e12 + 0.05 ether}("Sim Token", "SIM", "ipfs://sim", 0);
        ICAS20 t = ICAS20(r.token);
        r.initialized = factory.isCAS20Initialized(r.token);
        r.codeSize = r.token.code.length;
        r.totalSupply = t.totalSupply(); r.supplyCap = t.supplyCap(); r.uri = t.contractURI();
        r.firstBuy = t.balanceOf(address(this));
        r.bought = pad.buy{value: 0.5 ether}(r.token, 0, block.timestamp);
        try t.mint(address(this), 1) {} catch { r.mintBlocked = true; }
        IApprove(r.token).approve(address(pad), type(uint256).max);
        r.soldHalfFor = pad.sell(r.token, t.balanceOf(address(this)) / 2, 0, block.timestamp);
        pad.sync(r.token);
        r.soldRestFor = pad.sell(r.token, t.balanceOf(address(this)), 0, block.timestamp);
        r.left = t.balanceOf(address(this));
        r.platformFees = pad.fees();
        (r.collectedTokens, r.collectedNative) = pad.collect(r.token, 10_000, address(this));
    }

    receive() external payable {}
}
