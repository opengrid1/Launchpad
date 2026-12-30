// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title ReservoCoin
/// @notice A plain fixed-supply ERC-20: no fee, no transfer logic, no owner,
///         no mint after construction. The whole supply goes to the LP hook,
///         which seeds it into the coin's pool at launch. Every coin has the
///         same runtime code (no immutables).
contract ReservoCoin is ERC20 {
    address public creator;
    string public metadataURI;

    constructor(string memory name_, string memory symbol_, string memory uri_, address creator_, uint256 supply, address holder)
        ERC20(name_, symbol_)
    {
        creator = creator_;
        metadataURI = uri_;
        _mint(holder, supply);
    }
}
