// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice What the token tells its rewards distributor before every balance change, with the balances as they stand
/// before the change.
interface IHolderHook {
    function onTransfer(address from, address to, uint256 value, uint256 fromBalance, uint256 toBalance) external;
}

/// @notice Fixed supply, ordinary transfers. No wallet cap, holding tax, blacklist or mint authority. Every balance
/// change is reported to the coin's rewards distributor first, so holders earn their share of the trading fees for
/// exactly the time they hold. The distributor is fixed at deployment and cannot be changed.
contract PairLaunchToken is ERC20, ERC20Permit {
    uint256 public constant INITIAL_SUPPLY = 1_000_000_000 ether;
    address public immutable rewardHook;

    constructor(string memory name_, string memory symbol_, address liquidityOwner, address rewardHook_)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        rewardHook = rewardHook_;
        _mint(liquidityOwner, INITIAL_SUPPLY);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @dev The distributor first, then the move. It never calls out and never reverts on a transfer the token would
    /// accept, so it cannot stop one.
    function _update(address from, address to, uint256 value) internal override {
        IHolderHook(rewardHook).onTransfer(
            from, to, value, from == address(0) ? 0 : balanceOf(from), to == address(0) ? 0 : balanceOf(to)
        );
        super._update(from, to, value);
    }
}
