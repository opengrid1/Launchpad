// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Pair token for an asset that lives on another chain. The whole supply is minted once, to the pool hook that
/// creates it, and the unsold part stays inside that Uniswap v4 pool. No owner, no mint, no burn. contractURI follows ERC-7572.
contract PairToken is ERC20 {
    string public contractURI;

    constructor(string memory name_, string memory symbol_, string memory uri_, uint256 supply) ERC20(name_, symbol_) {
        contractURI = uri_;
        _mint(msg.sender, supply);
    }
}
