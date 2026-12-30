// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice A plain fixed-supply ERC-20 with permit. Nobody, the launchpad included, has any
///         standing permission over a holder's balance: selling needs an approval or a signature.
contract FloorToken is ERC20, ERC20Permit {
    string public uri;
    address public immutable pad;

    constructor(string memory n, string memory s, string memory u, uint256 supply) ERC20(n, s) ERC20Permit(n) {
        uri = u;
        pad = msg.sender;
        _mint(msg.sender, supply);
    }
}
