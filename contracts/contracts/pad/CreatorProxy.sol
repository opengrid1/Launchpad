// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {PadFactory} from "./PadFactory.sol";

interface ICreatorBank {
    function claimCreatorFees(address coin) external returns (uint256 amount);
}

/// @title CreatorProxy
/// @notice Launches a coin so that this contract is its creator, and passes
///         every creator fee on to one fixed wallet. A coin's creator is the
///         address that launched it and can never change; this lets a coin be
///         launched by one wallet while its fees belong to another.
///         It holds nothing: whatever arrives is sent to `owner`.
contract CreatorProxy {
    using SafeERC20 for IERC20;

    /// @notice The wallet every fee is sent to. Fixed for good.
    address public immutable owner;
    /// @notice The wallet that deployed this and may launch through it.
    address public immutable launcher;
    PadFactory public immutable factory;
    ICreatorBank public immutable bank;

    error NotLauncher();
    error NoDevBuy();
    error ZeroAddress();
    error EthSendFailed();

    event Collected(address indexed coin, address indexed asset, uint256 amount);

    constructor(address owner_, address payable factory_, address bank_) {
        if (owner_ == address(0) || factory_ == address(0) || bank_ == address(0)) revert ZeroAddress();
        owner = owner_;
        launcher = msg.sender;
        factory = PadFactory(factory_);
        bank = ICreatorBank(bank_);
    }

    /// @notice Launch a coin with this contract as its creator. No dev buy:
    ///         the coins it buys would be sent here.
    function launch(PadFactory.LaunchParams calldata p) external payable returns (address token) {
        if (msg.sender != launcher && msg.sender != owner) revert NotLauncher();
        if (p.devBuy != 0) revert NoDevBuy();
        (token,) = factory.launch{value: msg.value}(p);
    }

    /// @notice Collect a coin's creator fees and send them to the owner.
    ///         Anyone may call it; the money can only go to the owner.
    /// @param asset the coin's pair asset, which the fees are paid in
    function collect(address coin, address asset) external returns (uint256 amount) {
        bank.claimCreatorFees(coin);
        amount = sweep(asset);
        emit Collected(coin, asset, amount);
    }

    /// @notice Send this contract's whole balance of a token to the owner.
    function sweep(address asset) public returns (uint256 amount) {
        amount = IERC20(asset).balanceOf(address(this));
        if (amount > 0) IERC20(asset).safeTransfer(owner, amount);
    }

    /// @notice Send any ETH held here to the owner.
    function sweepEth() external {
        (bool ok,) = owner.call{value: address(this).balance}("");
        if (!ok) revert EthSendFailed();
    }

    receive() external payable {}
}
