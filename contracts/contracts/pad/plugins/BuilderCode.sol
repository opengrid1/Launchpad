// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, PluginCaps, IPadHook, IWETH} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

interface IBuilderVenue {
    function donate(uint256 builderCode) external payable;
}

/// @title BuilderCode
/// @notice A share of an ETH coin's hook pot is donated to a partner venue
///         under the creator's own builder code, which earns that code builder
///         points there. Each swap only books the coin's share; anyone can
///         push what is booked with `flush`, and a keeper does it every hour.
///         If the venue refuses a donation the ETH stays booked to the coin:
///         nothing is lost and trades never stop.
///
///         The venue is set once by the platform admin and never changes. Until
///         it is set, booked ETH simply waits.
contract BuilderCode is PluginBase {
    address public immutable weth;
    address public immutable admin;
    address public venue;

    mapping(PoolId => uint256) public codeOf;
    mapping(PoolId => bool) public attached;
    mapping(PoolId => uint256) public booked;
    mapping(PoolId => uint256) public donated;

    error EthCoinsOnly();
    error NotAdmin();
    error VenueSet();
    error NoVenue();

    event VenueFixed(address indexed venue);
    event Donated(PoolId indexed id, uint256 code, uint256 amount);

    constructor(IPadHook hook_, IPluginBank bank_, address weth_, address admin_) PluginBase(hook_, bank_) {
        weth = weth_;
        admin = admin_;
    }

    receive() external payable {}

    function caps() external pure returns (uint8) {
        return PluginCaps.SINK;
    }

    function setVenue(address venue_) external {
        if (msg.sender != admin) revert NotAdmin();
        if (venue != address(0) || venue_ == address(0)) revert VenueSet();
        venue = venue_;
        emit VenueFixed(venue_);
    }

    /// @param data abi.encode(uint256 builderCode)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        if (a.quote != weth) revert EthCoinsOnly();
        codeOf[a.id] = abi.decode(data, (uint256));
        attached[a.id] = true;
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        booked[id] += amount;
    }

    /// @notice Donate everything booked to a coin. Anyone can call it.
    function flush(PoolId id) external returns (uint256 amount) {
        if (venue == address(0)) revert NoVenue();
        amount = booked[id];
        if (amount == 0) return 0;
        booked[id] = 0;
        donated[id] += amount;
        bank.pay(weth, address(this), amount);
        IWETH(weth).withdraw(amount);
        IBuilderVenue(venue).donate{value: amount}(codeOf[id]);
        emit Donated(id, codeOf[id], amount);
    }
}
