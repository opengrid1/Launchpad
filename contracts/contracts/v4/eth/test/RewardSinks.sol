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

/// @dev Wrapped ether that can be told to misbehave: `withdraw` reverts, or
///      `balanceOf` reverts for one account. Used to show that no reward
///      payout can make a coin's transfer or swap fail.
contract FlakyWeth is ERC20 {
    bool public withdrawBroken;
    address public balanceBrokenFor;

    constructor() ERC20("Wrapped Ether", "WETH") {}

    function setWithdrawBroken(bool value) external {
        withdrawBroken = value;
    }

    function setBalanceBrokenFor(address who) external {
        balanceBrokenFor = who;
    }

    receive() external payable {
        _mint(msg.sender, msg.value);
    }

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        require(!withdrawBroken, "withdraw broken");
        _burn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "eth send");
    }

    function balanceOf(address account) public view override returns (uint256) {
        require(account != balanceBrokenFor || account == address(0), "balance broken");
        return super.balanceOf(account);
    }
}
