// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Mods, SinkKind, AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook, IAgentPass} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

interface IEvolveDecider {
    function deciderOf(PoolId id) external view returns (address);
}

/// @title MemoryHook
/// @notice For Evolve coins whose decider is an AI agent. The agent writes up to
///         8 rules; Memory applies them in every trade without the agent:
///
///           for who   anyone, friends, enemies, holders of N seconds or more,
///                     flippers, or anyone but enemies
///           when      always, or for up to 1 h after a market moment: a sell
///                     that drops the price, or a big buy
///           then      an extra fee (3% at most, all rules together), a
///                     give-back (10% at most, never to enemies or flippers,
///                     never more than the trade paid in fees), and a status
///                     for the wallet: enemy for 24 h at most, friend for 30
///                     days at most
///
///         A wallet is the transaction's signer. One that trades more than the
///         agent's daily limit turns neutral: no status, no give-back. Memory
///         only moves money: it never blocks or changes a trade. Statuses come
///         only from the rules; the agent can only pardon. A rule change that
///         raises the extra fee waits a 1 hour notice; anything else applies
///         at once.
contract MemoryHook is PluginBase {
    uint256 public constant MAX_RULES = 8;
    uint16 public constant MAX_FEE_BPS = 300;
    uint16 public constant MAX_GIVEBACK_BPS = 1_000;
    uint256 public constant NOTICE = 1 hours;
    uint256 public constant FLIP_WINDOW = 1 hours;

    uint8 internal constant WHO_ANYONE = 0;
    uint8 internal constant WHO_FRIENDS = 1;
    uint8 internal constant WHO_ENEMIES = 2;
    uint8 internal constant WHO_HOLDERS = 3;
    uint8 internal constant WHO_FLIPPERS = 4;
    uint8 internal constant WHO_NOT_ENEMIES = 5;

    uint8 internal constant WHEN_ALWAYS = 0;
    uint8 internal constant WHEN_SELL_DROP = 1; // whenParam: price ticks the sell dropped
    uint8 internal constant WHEN_BIG_BUY = 2; // whenParam: quote that entered the pool, in 1e12 units

    struct Rule {
        uint8 who;
        uint8 when;
        uint32 whenParam;
        uint32 holdSeconds; // WHO_HOLDERS
        uint16 feeBps;
        uint16 givebackBps;
        uint8 status; // 0 none, 1 enemy, 2 friend: given to the trader the rule fires on
        uint32 statusSeconds;
        uint32 lastSeconds; // how long the rule stays on after its moment
    }

    struct Cfg {
        address quote;
        uint16 capBps; // the agent's own cap on the extra fee
        uint16 reserveBps; // share of Memory's funds kept for give-backs
        uint8 routeKind; // where the rest goes: burn, Deepen LPs or holders
        uint32 dailyLimit; // trades per day before a wallet turns neutral
        uint256 reserve;
    }

    struct Wallet {
        uint40 enemyUntil;
        uint40 friendUntil;
        uint40 flipperUntil;
        uint40 heldSince;
        uint40 lastBuy;
        uint32 day;
        uint32 tradesToday;
    }

    mapping(PoolId => Cfg) public cfgs;
    mapping(PoolId => Rule[]) internal _rules;
    mapping(PoolId => Rule[]) internal _pendingRules;
    mapping(PoolId => uint40) public pendingAt;
    mapping(PoolId => mapping(uint256 => uint40)) public activeUntil;
    mapping(PoolId => mapping(address => Wallet)) public wallets;
    mapping(PoolId => mapping(address => uint256)) public cashback;

    error NotAgentCoin();
    error NotDecider();
    error BadRules();
    error NoticeRunning();

    event RulesSet(PoolId indexed id, uint256 count);
    event RulesAnnounced(PoolId indexed id, uint256 count, uint40 applyAt);
    event StatusSet(PoolId indexed id, address indexed wallet, uint8 status, uint40 until);
    event Pardoned(PoolId indexed id, address indexed wallet);
    event GaveBack(PoolId indexed id, address indexed wallet, uint256 amount);

    IAgentPass public immutable agentPass;

    constructor(IPadHook hook_, IPluginBank bank_, IAgentPass agentPass_) PluginBase(hook_, bank_) {
        agentPass = agentPass_;
    }

    function caps() external pure returns (uint8) {
        return PluginCaps.BEFORE | PluginCaps.AFTER | PluginCaps.SINK;
    }

    function _decider(PoolId id) private view returns (address) {
        return IEvolveDecider(hook.evolve()).deciderOf(id);
    }

    /// @param data abi.encode(uint16 capBps, uint16 reserveBps, uint8 routeKind, uint32 dailyLimit)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        // Inside the launch the decider is not recorded yet: it will be the creator,
        // unless the coin is a DAO, whose decider is never an agent.
        address decider = _decider(a.id);
        if (decider == address(0) && a.modules & Mods.DAO == 0) decider = a.creator;
        if (a.modules & Mods.EVOLVE == 0 || !agentPass.isAgent(decider)) revert NotAgentCoin();
        (uint16 capBps, uint16 reserveBps, uint8 routeKind, uint32 dailyLimit) = abi.decode(data, (uint16, uint16, uint8, uint32));
        if (capBps > MAX_FEE_BPS || reserveBps > 10_000) revert BadRules();
        if (routeKind != SinkKind.BURN && routeKind != SinkKind.DEEPEN && routeKind != SinkKind.AIRDROP) revert BadRules();
        Cfg storage c = cfgs[a.id];
        c.quote = a.quote;
        c.capBps = capBps;
        c.reserveBps = reserveBps;
        c.routeKind = routeKind;
        c.dailyLimit = dailyLimit == 0 ? 50 : dailyLimit;
    }

    // ---------------------------------------------------------------------
    // Rules (the agent)
    // ---------------------------------------------------------------------

    function setRules(PoolId id, Rule[] calldata rules) external {
        if (msg.sender != _decider(id)) revert NotDecider();
        if (rules.length > MAX_RULES) revert BadRules();
        uint256 newFee;
        for (uint256 i = 0; i < rules.length; i++) {
            Rule calldata r = rules[i];
            if (r.who > WHO_NOT_ENEMIES || r.when > WHEN_BIG_BUY || r.status > 2) revert BadRules();
            if (r.feeBps > MAX_FEE_BPS || r.givebackBps > MAX_GIVEBACK_BPS || r.lastSeconds > 1 hours) revert BadRules();
            if (r.status == 1 && r.statusSeconds > 24 hours) revert BadRules();
            if (r.status == 2 && r.statusSeconds > 30 days) revert BadRules();
            // never give back to enemies or flippers
            if (r.givebackBps != 0 && (r.who == WHO_ENEMIES || r.who == WHO_FLIPPERS)) revert BadRules();
            newFee += r.feeBps;
        }
        uint256 oldFee;
        Rule[] storage cur = _rules[id];
        for (uint256 i = 0; i < cur.length; i++) {
            oldFee += cur[i].feeBps;
        }
        delete _pendingRules[id];
        pendingAt[id] = 0;
        if (newFee > oldFee) {
            for (uint256 i = 0; i < rules.length; i++) {
                _pendingRules[id].push(rules[i]);
            }
            pendingAt[id] = uint40(block.timestamp + NOTICE);
            emit RulesAnnounced(id, rules.length, pendingAt[id]);
        } else {
            delete _rules[id];
            for (uint256 i = 0; i < rules.length; i++) {
                _rules[id].push(rules[i]);
            }
            emit RulesSet(id, rules.length);
        }
    }

    /// @notice Apply announced rules once their notice has run. Anyone can call it.
    function applyRules(PoolId id) external {
        uint40 at = pendingAt[id];
        if (at == 0 || block.timestamp < at) revert NoticeRunning();
        delete _rules[id];
        Rule[] storage p = _pendingRules[id];
        for (uint256 i = 0; i < p.length; i++) {
            _rules[id].push(p[i]);
        }
        emit RulesSet(id, p.length);
        delete _pendingRules[id];
        pendingAt[id] = 0;
    }

    /// @notice The agent can pardon an enemy. It can never mark one.
    function pardon(PoolId id, address wallet) external {
        if (msg.sender != _decider(id)) revert NotDecider();
        wallets[id][wallet].enemyUntil = 0;
        emit Pardoned(id, wallet);
    }

    function rulesOf(PoolId id) external view returns (Rule[] memory) {
        return _rules[id];
    }

    // ---------------------------------------------------------------------
    // Swap
    // ---------------------------------------------------------------------

    function beforeSwap(SwapCtx calldata c) external view override onlyHook returns (uint16) {
        (uint256 fee,) = _effects(c.id, c.origin);
        return uint16(fee);
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16) {
        PoolId id = c.id;
        Cfg storage cfg = cfgs[id];
        if (cfg.quote == address(0)) return 0;
        Wallet storage w = wallets[id][c.origin];
        (uint256 fee, uint256 giveback) = _effects(id, c.origin);

        // the day's trade count: a busy wallet (a solver, a bot) is neutral
        uint32 today = uint32(block.timestamp / 1 days);
        if (w.day != today) (w.day, w.tradesToday) = (today, 0);
        w.tradesToday += 1;
        bool neutral = w.tradesToday > cfg.dailyLimit;

        if (giveback > 0 && !neutral) {
            uint256 paidFees = (a.grossQuote * (100 + a.taxBps + fee)) / 10_000;
            uint256 back = (a.grossQuote * giveback) / 10_000;
            if (back > paidFees) back = paidFees;
            if (back > cfg.reserve) back = cfg.reserve;
            if (back > 0) {
                cfg.reserve -= back;
                cashback[id][c.origin] += back;
                emit GaveBack(id, c.origin, back);
            }
        }

        Rule[] storage rules = _rules[id];
        for (uint256 i = 0; i < rules.length; i++) {
            Rule memory r = rules[i];
            bool fired;
            if (r.when == WHEN_SELL_DROP) {
                fired = !c.isBuy && int256(c.tickBefore) - a.tickAfter >= int256(uint256(r.whenParam));
            } else if (r.when == WHEN_BIG_BUY) {
                fired = c.isBuy && a.poolQuote >= uint256(r.whenParam) * 1e12;
            } else {
                fired = _matches(r, w);
            }
            if (!fired) continue;
            if (r.when != WHEN_ALWAYS) activeUntil[id][i] = uint40(block.timestamp + r.lastSeconds);
            if (r.status != 0 && !neutral) {
                uint40 until = uint40(block.timestamp + r.statusSeconds);
                if (r.status == 1) w.enemyUntil = until;
                else w.friendUntil = until;
                emit StatusSet(id, c.origin, r.status, until);
            }
        }

        if (c.isBuy) {
            if (w.heldSince == 0) w.heldSince = uint40(block.timestamp);
            w.lastBuy = uint40(block.timestamp);
        } else {
            if (w.lastBuy != 0 && block.timestamp - w.lastBuy <= FLIP_WINDOW) {
                w.flipperUntil = uint40(block.timestamp + 24 hours);
            }
            w.heldSince = 0;
        }
        return uint16(fee);
    }

    /// @dev Extra fee and give-back the live rules ask of this wallet right now.
    function _effects(PoolId id, address wallet) private view returns (uint256 fee, uint256 giveback) {
        Rule[] storage rules = _rules[id];
        Wallet storage w = wallets[id][wallet];
        for (uint256 i = 0; i < rules.length; i++) {
            Rule memory r = rules[i];
            if (r.when != WHEN_ALWAYS && block.timestamp > activeUntil[id][i]) continue;
            if (!_matches(r, w)) continue;
            fee += r.feeBps;
            giveback += r.givebackBps;
        }
        uint256 cap = cfgs[id].capBps;
        if (fee > cap) fee = cap;
        if (giveback > MAX_GIVEBACK_BPS) giveback = MAX_GIVEBACK_BPS;
        if (block.timestamp < w.enemyUntil || block.timestamp < w.flipperUntil) giveback = 0;
    }

    function _matches(Rule memory r, Wallet storage w) private view returns (bool) {
        bool enemy = block.timestamp < w.enemyUntil;
        if (r.who == WHO_ANYONE) return true;
        if (r.who == WHO_FRIENDS) return block.timestamp < w.friendUntil;
        if (r.who == WHO_ENEMIES) return enemy;
        if (r.who == WHO_HOLDERS) return w.heldSince != 0 && block.timestamp - w.heldSince >= r.holdSeconds;
        if (r.who == WHO_FLIPPERS) return block.timestamp < w.flipperUntil;
        return !enemy;
    }

    // ---------------------------------------------------------------------
    // Money
    // ---------------------------------------------------------------------

    /// @dev Keeps the give-back reserve, sends the rest to the burn, the LP or the holders.
    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        Cfg storage cfg = cfgs[id];
        uint256 keep = (amount * cfg.reserveBps) / 10_000;
        cfg.reserve += keep;
        if (amount > keep) bank.route(id, cfg.routeKind, amount - keep);
    }

    function claim(PoolId id) external returns (uint256 amount) {
        amount = cashback[id][msg.sender];
        if (amount == 0) return 0;
        cashback[id][msg.sender] = 0;
        bank.pay(cfgs[id].quote, msg.sender, amount);
    }
}
