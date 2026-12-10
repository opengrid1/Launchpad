// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {PairHolderRewards} from "./PairHolderRewards.sol";

/// @notice A Cloverpad coin. Fixed supply, ordinary transfers: no wallet cap, no transfer tax, no blacklist, no mint
/// authority, no owner. The coin pays its own holders: three quarters of its trading fees reach this contract from
/// the fee vault and are streamed to holders pro rata (PairHolderRewards).
///
/// A transfer settles the sender's and the receiver's rewards in this contract's own storage and then moves the
/// coins. It calls no other contract and has no condition of its own, so every transfer the balance covers goes
/// through.
contract PairLaunchToken is ERC20, ERC20Permit, PairHolderRewards {
    uint256 public constant INITIAL_SUPPLY = 1_000_000_000 ether;

    /// @dev The whole supply is minted to the liquidity locker, which seeds the coin's pool with it.
    constructor(string memory name_, string memory symbol_, address quote_, int24 spacing, Shared memory shared)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
        PairHolderRewards(shared, quote_, spacing)
    {
        _mint(shared.locker, INITIAL_SUPPLY);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    function _holderBalance(address account) internal view override returns (uint256) {
        return balanceOf(account);
    }

    /// @dev Rewards are settled at the old balances, the coins move, and the supply held by holders follows.
    function _update(address from, address to, uint256 value) internal override {
        (bool fromEarns, bool toEarns) = _settleTransfer(from, to);
        super._update(from, to, value);
        _moveEligible(fromEarns, toEarns, value);
    }
}
