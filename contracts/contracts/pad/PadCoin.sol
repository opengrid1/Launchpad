// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IHolderTracker, IPadBank} from "./PadTypes.sol";

/// @title PadCoin
/// @notice A launched coin: fixed 1B supply minted once to the factory, no
///         owner, no mint, no blacklist. Holders can burn. When the coin was
///         launched with holder rewards, every transfer reports to the
///         tracker so rewards follow live balances.
contract PadCoin is ERC20 {
    uint256 public constant SUPPLY = 1_000_000_000 ether;

    address public immutable factory;
    address public immutable bank;
    /// @notice HolderVault, or zero when the coin has no holder rewards.
    address public immutable tracker;
    string public metadataURI;

    constructor(string memory name_, string memory symbol_, string memory uri_, address factory_, address bank_, address tracker_)
        ERC20(name_, symbol_)
    {
        factory = factory_;
        bank = bank_;
        tracker = tracker_;
        metadataURI = uri_;
        _mint(factory_, SUPPLY);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }

    /// @notice The platform share waiting for this coin, in its quote asset.
    function platformFees() external view returns (uint256) {
        return IPadBank(bank).platformFeesOf(address(this));
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (tracker != address(0)) IHolderTracker(tracker).sync(from, to, value);
    }
}

/// @notice Deploys coins for the factory, so the factory does not carry the
///         coin's creation code.
contract PadCoinDeployer {
    address public factory;
    address public immutable deployer;

    constructor() {
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    function deploy(string calldata name, string calldata symbol, string calldata uri, address bank, address tracker)
        external
        returns (address)
    {
        require(msg.sender == factory, "not factory");
        return address(new PadCoin(name, symbol, uri, factory, bank, tracker));
    }
}
