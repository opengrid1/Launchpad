// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title PadCoin
/// @notice A launched coin: a plain ERC-20 with a fixed supply of one billion,
///         minted once, at launch, to the launchpad that seeds its pool. There
///         is no owner, no mint, no blacklist, no pause and no fee on transfer.
///         A transfer runs no code outside this contract, and nothing about the
///         coin can be changed after launch. Holders can burn their own coins.
contract PadCoin is ERC20 {
    uint256 public constant SUPPLY = 1_000_000_000 ether;

    /// @notice The launchpad that launched this coin.
    address public immutable factory;
    /// @notice Where the coin's name card lives: its logo, description and links.
    string public metadataURI;

    constructor(string memory name_, string memory symbol_, string memory uri_, address factory_) ERC20(name_, symbol_) {
        factory = factory_;
        metadataURI = uri_;
        _mint(factory_, SUPPLY);
    }

    /// @notice Destroys coins of the caller's own.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @notice Always false: this coin can be traded anywhere.
    function poolOnlyActive() external pure returns (bool) {
        return false;
    }
}
