// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, PluginCaps, IPadHook} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title FeeForward
/// @notice A share of the hook pot is forwarded to up to 4 addresses the creator
///         chose at launch, such as their own distributor contract. The split
///         is fixed at launch. Each swap books every address its part; anyone
///         can flush what is booked to the address it belongs to.
contract FeeForward is PluginBase {
    struct Target {
        address to;
        uint16 bps;
    }

    mapping(PoolId => Target[]) internal _targets;
    mapping(PoolId => address) public quoteOf;
    mapping(address to => mapping(address asset => uint256)) public booked;

    error BadTargets();

    event Forwarded(address indexed to, address indexed asset, uint256 amount);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.SINK;
    }

    /// @param data abi.encode(address[] to, uint16[] bps), 1 to 4 targets, bps adding to 10_000
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        (address[] memory to, uint16[] memory bps) = abi.decode(data, (address[], uint16[]));
        if (to.length == 0 || to.length > 4 || to.length != bps.length) revert BadTargets();
        delete _targets[a.id];
        uint256 sum;
        for (uint256 i = 0; i < to.length; i++) {
            if (to[i] == address(0) || bps[i] == 0) revert BadTargets();
            sum += bps[i];
            _targets[a.id].push(Target({to: to[i], bps: bps[i]}));
        }
        if (sum != 10_000) revert BadTargets();
        quoteOf[a.id] = a.quote;
    }

    function targetsOf(PoolId id) external view returns (Target[] memory) {
        return _targets[id];
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        Target[] storage list = _targets[id];
        address asset = quoteOf[id];
        uint256 left = amount;
        for (uint256 i = 0; i < list.length; i++) {
            uint256 part = i + 1 == list.length ? left : (amount * list[i].bps) / 10_000;
            left -= part;
            booked[list[i].to][asset] += part;
        }
    }

    /// @notice Send an address everything booked to it in `asset`. Anyone can call it.
    function flush(address to, address asset) external returns (uint256 amount) {
        amount = booked[to][asset];
        if (amount == 0) return 0;
        booked[to][asset] = 0;
        bank.pay(asset, to, amount);
        emit Forwarded(to, asset, amount);
    }
}
