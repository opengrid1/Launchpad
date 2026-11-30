// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice Fixed supply, ordinary transfers. No wallet cap, holding tax, blacklist or mint authority.
contract PairLaunchToken is ERC20, ERC20Permit {
    uint256 public constant INITIAL_SUPPLY = 1_000_000_000 ether;

    constructor(string memory name_, string memory symbol_, address liquidityOwner)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        _mint(liquidityOwner, INITIAL_SUPPLY);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }
}
