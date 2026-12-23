// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test stand-in for a pair token whose real code cannot run under a hardhat fork (Coinbase's B-20 tokens,
///         such as cbZEC, are precompiles of the Base node). Fork tests put this code at the token's address and mint
///         each pool the balance it really holds. 8 decimals; anyone may mint.
contract MockPairToken is ERC20 {
    constructor() ERC20("", "") {}

    function decimals() public pure override returns (uint8) {
        return 8;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
