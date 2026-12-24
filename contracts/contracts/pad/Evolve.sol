// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Mods, SinkKind, Sink, PoolCfg, IPadHook, IPadBank} from "./PadTypes.sol";

interface IPluginList {
    function isListedPlugin(address plugin) external view returns (bool);
}

/// @title Evolve
/// @notice A coin launched with Evolve can change how its fee is spent after
///         launch. Its decider (the launching wallet, an agent's wallet, or the
///         DAO contract) moves, inside caps fixed at launch:
///           - the fee on every swap, up to the launch's cap (9% at most),
///           - the split between burn, Deepen LPs, holders and the creator
///             (the creator at most 20%),
///           - up to 8 listed hooks, each with a share of the fee.
///         A change that raises neither the fee nor the creator share applies
///         at once. A raise, and any hook change, is announced and applies
///         after a 1 hour notice. A newer decision, or a cancel, drops an
///         announced one. Every decision is an event, with an optional reason.
///
///         The decider never changes, and nobody else can decide for the coin.
///         It cannot touch the coin's code, liquidity or name, and cannot send
///         fees anywhere but these sinks and the listed hooks.
contract Evolve {
    uint256 public constant NOTICE = 1 hours;
    uint16 public constant MAX_CREATOR_BPS = 2_000;
    uint16 public constant MAX_FEE_CAP_BPS = 900;
    uint8 public constant SLOTS = 8;

    IPadHook public immutable hook;
    IPadBank public immutable bank;
    address public immutable deployer;
    address public factory;

    struct Split {
        uint16 burn;
        uint16 deepen;
        uint16 holders;
        uint16 creator;
    }

    struct Coin {
        address decider;
        uint16 feeCapBps;
        bool active;
        Split split;
    }

    struct Slot {
        address plugin;
        uint16 shareBps;
    }

    struct PendingDecision {
        uint40 applyAt;
        uint16 feeBps;
        Split split;
    }

    struct PendingSlot {
        uint40 applyAt;
        address plugin;
        uint16 shareBps;
        bytes data;
    }

    mapping(PoolId => Coin) public coins;
    mapping(PoolId => Slot[8]) internal _slots;
    mapping(PoolId => PendingDecision) public pendingDecision;
    mapping(PoolId => mapping(uint8 => PendingSlot)) public pendingSlot;

    error NotFactory();
    error NotDecider();
    error BadSplit();
    error FeeAboveCap();
    error BadSlot();
    error NotListed();
    error NothingPending();
    error NoticeRunning();

    event Registered(PoolId indexed id, address indexed decider, uint16 feeCapBps);
    event Decided(PoolId indexed id, uint16 feeBps, Split split, string reason);
    event Announced(PoolId indexed id, uint16 feeBps, Split split, uint40 applyAt, string reason);
    event SlotAnnounced(PoolId indexed id, uint8 slot, address plugin, uint16 shareBps, uint40 applyAt, string reason);
    event SlotSet(PoolId indexed id, uint8 slot, address plugin, uint16 shareBps);
    event Cancelled(PoolId indexed id, uint8 what);

    modifier onlyDecider(PoolId id) {
        if (msg.sender != coins[id].decider) revert NotDecider();
        _;
    }

    constructor(IPadHook hook_, IPadBank bank_) {
        hook = hook_;
        bank = bank_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @notice Called by the factory inside the launch. The plugins are already
    ///         attached to the pool: they fill the slots in order, live at once.
    /// @param data abi.encode(uint16 feeCapBps, Split split)
    function register(PoolId id, address decider, bytes calldata data, address[] calldata plugins, uint16[] calldata shares)
        external
    {
        if (msg.sender != factory) revert NotFactory();
        (uint16 feeCapBps, Split memory split) = abi.decode(data, (uint16, Split));
        PoolCfg memory c = hook.poolCfg(id);
        if (feeCapBps > MAX_FEE_CAP_BPS || c.hookTaxBps > feeCapBps) revert FeeAboveCap();
        _checkSplit(split);
        if (plugins.length > SLOTS) revert BadSlot();
        coins[id] = Coin({decider: decider, feeCapBps: feeCapBps, active: true, split: split});
        for (uint256 i = 0; i < plugins.length; i++) {
            _slots[id][i] = Slot({plugin: plugins[i], shareBps: shares[i]});
            emit SlotSet(id, uint8(i), plugins[i], shares[i]);
        }
        _pushSinks(id);
        emit Registered(id, decider, feeCapBps);
    }

    // ---------------------------------------------------------------------
    // Fee and split
    // ---------------------------------------------------------------------

    /// @notice Set the fee and the split. A cut applies at once; a raise of the
    ///         fee or of the creator share is announced and applies after the notice.
    function decide(PoolId id, uint16 feeBps, Split calldata split, string calldata reason) external onlyDecider(id) {
        Coin storage c = coins[id];
        if (feeBps > c.feeCapBps) revert FeeAboveCap();
        _checkSplit(split);
        delete pendingDecision[id];
        bool raise = feeBps > hook.poolCfg(id).hookTaxBps || split.creator > c.split.creator;
        if (raise) {
            uint40 at = uint40(block.timestamp + NOTICE);
            pendingDecision[id] = PendingDecision({applyAt: at, feeBps: feeBps, split: split});
            emit Announced(id, feeBps, split, at, reason);
        } else {
            _apply(id, feeBps, split);
            emit Decided(id, feeBps, split, reason);
        }
    }

    /// @notice Apply an announced decision once its notice has run. Anyone can call it.
    function applyDecision(PoolId id) external {
        PendingDecision memory p = pendingDecision[id];
        if (p.applyAt == 0) revert NothingPending();
        if (block.timestamp < p.applyAt) revert NoticeRunning();
        delete pendingDecision[id];
        _apply(id, p.feeBps, p.split);
        emit Decided(id, p.feeBps, p.split, "");
    }

    function cancelDecision(PoolId id) external onlyDecider(id) {
        delete pendingDecision[id];
        emit Cancelled(id, 255);
    }

    function _apply(PoolId id, uint16 feeBps, Split memory split) private {
        coins[id].split = split;
        hook.setHookTax(id, feeBps);
        _pushSinks(id);
    }

    function _checkSplit(Split memory s) private pure {
        if (uint256(s.burn) + s.deepen + s.holders + s.creator != 10_000) revert BadSplit();
        if (s.creator > MAX_CREATOR_BPS) revert BadSplit();
    }

    // ---------------------------------------------------------------------
    // Hooks
    // ---------------------------------------------------------------------

    /// @notice Announce a hook change for one slot: plug, replace (another plugin
    ///         or another share) or unplug (plugin = 0). Live after the notice.
    function plug(PoolId id, uint8 slot, address plugin, uint16 shareBps, bytes calldata data, string calldata reason)
        external
        onlyDecider(id)
    {
        if (slot >= SLOTS) revert BadSlot();
        if (plugin == address(0)) {
            if (shareBps != 0) revert BadSlot();
        } else if (!IPluginList(factory).isListedPlugin(plugin)) {
            revert NotListed();
        }
        uint40 at = uint40(block.timestamp + NOTICE);
        pendingSlot[id][slot] = PendingSlot({applyAt: at, plugin: plugin, shareBps: shareBps, data: data});
        emit SlotAnnounced(id, slot, plugin, shareBps, at, reason);
    }

    function applySlot(PoolId id, uint8 slot) external {
        PendingSlot memory p = pendingSlot[id][slot];
        if (p.applyAt == 0) revert NothingPending();
        if (block.timestamp < p.applyAt) revert NoticeRunning();
        delete pendingSlot[id][slot];

        Slot[8] storage slots = _slots[id];
        address old = slots[slot].plugin;
        for (uint256 i = 0; i < SLOTS; i++) {
            if (i != slot && p.plugin != address(0) && slots[i].plugin == p.plugin) revert BadSlot();
        }
        slots[slot] = Slot({plugin: p.plugin, shareBps: p.shareBps});
        if (p.plugin != address(0)) hook.plug(id, p.plugin, p.data);
        _pushSinks(id);
        if (old != address(0) && old != p.plugin) hook.unplug(id, old);
        emit SlotSet(id, slot, p.plugin, p.shareBps);
    }

    function cancelSlot(PoolId id, uint8 slot) external onlyDecider(id) {
        delete pendingSlot[id][slot];
        emit Cancelled(id, slot);
    }

    function slotsOf(PoolId id) external view returns (Slot[8] memory) {
        return _slots[id];
    }

    function deciderOf(PoolId id) external view returns (address) {
        return coins[id].decider;
    }

    /// @dev Hooks take their shares first; the split spends what is left.
    function _pushSinks(PoolId id) private {
        Slot[8] storage slots = _slots[id];
        Split memory s = coins[id].split;
        Sink[] memory tmp = new Sink[](12);
        uint256 n;
        uint256 hooksBps;
        for (uint256 i = 0; i < SLOTS; i++) {
            if (slots[i].plugin != address(0) && slots[i].shareBps != 0) {
                tmp[n++] = Sink({kind: SinkKind.PLUGIN, bps: slots[i].shareBps, target: slots[i].plugin});
                hooksBps += slots[i].shareBps;
            }
        }
        if (hooksBps > 10_000) revert BadSlot();
        uint256 rest = 10_000 - hooksBps;
        uint16[4] memory parts = [s.burn, s.deepen, s.holders, s.creator];
        uint8[4] memory kinds = [SinkKind.BURN, SinkKind.DEEPEN, SinkKind.AIRDROP, SinkKind.CREATOR];
        uint256 used = hooksBps;
        uint256 lastIdx = type(uint256).max;
        for (uint256 i = 0; i < 4; i++) {
            uint256 bps = (rest * parts[i]) / 10_000;
            if (bps == 0) continue;
            tmp[n] = Sink({kind: kinds[i], bps: uint16(bps), target: address(0)});
            lastIdx = n++;
            used += bps;
        }
        // rounding dust joins the last split entry so the shares add to 100%
        if (used < 10_000 && lastIdx != type(uint256).max) tmp[lastIdx].bps += uint16(10_000 - used);
        Sink[] memory out = new Sink[](n);
        for (uint256 i = 0; i < n; i++) {
            out[i] = tmp[i];
        }
        bank.setSinks(id, out);
    }
}
