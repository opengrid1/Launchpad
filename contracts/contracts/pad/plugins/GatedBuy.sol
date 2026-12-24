// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, PluginCaps, IPadHook, IAgentPass} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title GatedBuy
/// @notice For a window after launch (5 minutes to 24 hours) only the wallets
///         on the creator's list can buy. After the window anyone buys,
///         forever. Sells are never blocked; the module takes no fee and holds
///         no funds. The wallet checked is the one that signs the transaction.
///         An optional cap limits what each wallet may spend during the
///         window; with a cap only exact-input buys go through.
contract GatedBuy is PluginBase {
    struct Gate {
        address creator;
        uint40 opensAt;
        bool sealed_;
        uint256 walletCap;
    }

    mapping(PoolId => Gate) public gates;
    mapping(PoolId => mapping(address => bool)) public listed;
    mapping(PoolId => mapping(address => uint256)) public spent;

    error BadWindow();
    error LaunchOnly();
    error NotEligible();
    error ExactInputOnly();
    error CapExceeded(uint256 left);
    error NotCreator();
    error Sealed();

    event GateSet(PoolId indexed id, uint40 opensAt, uint256 walletCap);
    event WalletsListed(PoolId indexed id, uint256 count);
    event ListSealed(PoolId indexed id);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.BEFORE;
    }

    /// @param data abi.encode(uint32 windowSeconds, uint256 walletCap, address[] wallets)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        // a gate exists only from the launch: it can never be plugged on a live coin
        if (hook.poolCfg(a.id).launchedAt != block.timestamp || gates[a.id].opensAt != 0) revert LaunchOnly();
        (uint32 window, uint256 walletCap, address[] memory wallets) = abi.decode(data, (uint32, uint256, address[]));
        if (window < 5 minutes || window > 24 hours) revert BadWindow();
        gates[a.id] = Gate({creator: a.creator, opensAt: uint40(block.timestamp + window), sealed_: false, walletCap: walletCap});
        _list(a.id, wallets);
        emit GateSet(a.id, uint40(block.timestamp + window), walletCap);
    }

    /// @notice Add wallets in more batches, until the list is sealed.
    function addWallets(PoolId id, address[] calldata wallets) external {
        Gate storage g = gates[id];
        if (msg.sender != g.creator) revert NotCreator();
        if (g.sealed_) revert Sealed();
        _list(id, wallets);
    }

    /// @notice Seal the list: it never changes again.
    function seal(PoolId id) external {
        Gate storage g = gates[id];
        if (msg.sender != g.creator) revert NotCreator();
        g.sealed_ = true;
        emit ListSealed(id);
    }

    function _list(PoolId id, address[] memory wallets) private {
        for (uint256 i = 0; i < wallets.length; i++) {
            listed[id][wallets[i]] = true;
        }
        emit WalletsListed(id, wallets.length);
    }

    function canBuy(PoolId id, address wallet) external view returns (bool) {
        Gate storage g = gates[id];
        return block.timestamp >= g.opensAt || wallet == g.creator || listed[id][wallet];
    }

    function beforeSwap(SwapCtx calldata c) external override onlyHook returns (uint16) {
        if (!c.isBuy || c.exempt) return 0;
        Gate storage g = gates[c.id];
        if (block.timestamp >= g.opensAt || c.origin == g.creator) return 0;
        if (!listed[c.id][c.origin]) revert NotEligible();
        if (g.walletCap != 0) {
            if (!c.exactIn) revert ExactInputOnly();
            uint256 used = spent[c.id][c.origin];
            if (used + c.amountSpecified > g.walletCap) revert CapExceeded(g.walletCap - used);
            spent[c.id][c.origin] = used + c.amountSpecified;
        }
        return 0;
    }
}

/// @title AgentGate
/// @notice AI agent only: for a window after launch (up to 24 hours) only AI
///         agents can buy: wallets holding the Agent Pass, and agents the pass
///         contract marks as validated. No allowlist. After the window anyone
///         buys, forever. Sells are never blocked.
contract AgentGate is PluginBase {
    IAgentPass public immutable agentPass;

    struct Gate {
        address creator;
        uint40 opensAt;
    }

    mapping(PoolId => Gate) public gates;

    error BadWindow();
    error LaunchOnly();
    error NotAnAgent();

    event GateSet(PoolId indexed id, uint40 opensAt);

    constructor(IPadHook hook_, IPluginBank bank_, IAgentPass agentPass_) PluginBase(hook_, bank_) {
        agentPass = agentPass_;
    }

    function caps() external pure returns (uint8) {
        return PluginCaps.BEFORE;
    }

    /// @param data abi.encode(uint32 windowSeconds)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        if (hook.poolCfg(a.id).launchedAt != block.timestamp || gates[a.id].opensAt != 0) revert LaunchOnly();
        uint32 window = abi.decode(data, (uint32));
        if (window < 5 minutes || window > 24 hours) revert BadWindow();
        gates[a.id] = Gate({creator: a.creator, opensAt: uint40(block.timestamp + window)});
        emit GateSet(a.id, uint40(block.timestamp + window));
    }

    function canBuy(PoolId id, address wallet) external view returns (bool) {
        Gate storage g = gates[id];
        return block.timestamp >= g.opensAt || wallet == g.creator || agentPass.isAgent(wallet);
    }

    function beforeSwap(SwapCtx calldata c) external view override onlyHook returns (uint16) {
        if (!c.isBuy || c.exempt) return 0;
        Gate storage g = gates[c.id];
        if (block.timestamp >= g.opensAt || c.origin == g.creator) return 0;
        if (!agentPass.isAgent(c.origin)) revert NotAnAgent();
        return 0;
    }
}
