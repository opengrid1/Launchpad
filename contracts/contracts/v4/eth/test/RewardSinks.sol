// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test-only: a holder that refuses native ETH.
contract RefusesEth {
    receive() external payable {
        revert("no eth");
    }
}

/// @dev Test-only: a holder whose receive() burns far more gas than a reward send forwards.
contract BurnsGas {
    uint256 public n;

    receive() external payable {
        for (uint256 i; i < 200; ++i) n += i;
    }
}

/// @dev Test-only: an 18-decimal pair asset whose issuer can block wallets,
///      the way a tokenized stock can.
contract BlockableStock is ERC20 {
    mapping(address => bool) public blocked;

    constructor() ERC20("Blockable Stock", "BLK") {
        _mint(msg.sender, 1_000_000e18);
    }

    function setBlocked(address who, bool value) external {
        blocked[who] = value;
    }

    function _update(address from, address to, uint256 value) internal override {
        require(!blocked[to], "blocked");
        super._update(from, to, value);
    }
}

/// @dev Test-only: a holder that, when it is sent ETH, pays 1 wei into the
///      Uniswap V4 PoolManager. Inside a swap that leaves an unsettled balance
///      behind and the whole swap reverts, so a coin must never let a
///      holder's code run while it pays rewards.
contract SettlesOnReceive {
    address public immutable poolManager;

    constructor(address poolManager_) payable {
        poolManager = poolManager_;
    }

    receive() external payable {
        // settle() selector; storage-free so it fits in a small gas stipend.
        (bool ok,) = poolManager.call{value: 1}(hex"11da60b4");
        ok;
    }
}
