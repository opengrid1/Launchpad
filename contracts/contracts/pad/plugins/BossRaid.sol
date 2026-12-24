// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title BossRaid
/// @notice Each coin has a boss whose HP is counted in the coin's quote. Every
///         buy hits it for the quote that entered the pool, after fees. Sells
///         deal no damage. When the HP reaches zero the boss dies: the kill
///         pays at most 1.5% of its HP from the loot chest, the killing blow
///         takes a bonus, the round's raiders split the rest pro rata to their
///         damage, and a stronger boss spawns. A boss nobody kills in time
///         escapes and the chest rolls over.
///
///         The chest is the coin's share of the hook pot. Nothing goes to the
///         team, the creator or the platform. No owner, no admin.
contract BossRaid is PluginBase {
    uint256 public constant KILL_PAY_BPS = 150;
    uint256 public constant ASSIST_BPS = 1_000;

    struct Raid {
        address quote;
        uint32 round;
        uint32 timeout;
        uint16 growthBps;
        uint16 walletCapBps;
        uint16 lastHitBps;
        uint40 deadline;
        uint256 hp;
        uint256 remaining;
        uint256 ceiling;
        uint256 minBuy;
        uint256 chest;
    }

    struct Kill {
        uint256 hp;
        uint256 pool; // split pro rata to damage
        uint256 bonus; // to the last hit
        address lastHit;
    }

    mapping(PoolId => Raid) public raids;
    mapping(PoolId => mapping(uint32 => Kill)) public kills;
    mapping(PoolId => mapping(uint32 => mapping(address => uint256))) public damage;
    mapping(PoolId => mapping(uint32 => mapping(address => bool))) public claimedRound;
    mapping(PoolId => mapping(address => address)) public inviterOf;

    error BadConfig();
    error InviterSet();

    event BossSpawned(PoolId indexed id, uint32 round, uint256 hp);
    event Hit(PoolId indexed id, uint32 round, address indexed raider, uint256 dmg, uint256 remaining);
    event BossKilled(PoolId indexed id, uint32 round, address indexed lastHit, uint256 payout);
    event BossEscaped(PoolId indexed id, uint32 round);
    event LootClaimed(PoolId indexed id, address indexed raider, uint256 amount, uint256 toInviter);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.AFTER | PluginCaps.SINK;
    }

    /// @param data abi.encode(uint256 hp, uint16 growthBps, uint256 ceiling, uint16 walletCapBps,
    ///             uint16 lastHitBps, uint32 timeout, uint256 minBuy); zeros take the defaults
    ///             (x1.25, no ceiling, 20% per wallet, 10% last hit, 1 day)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        Raid storage r = raids[a.id];
        if (r.quote != address(0)) return; // re-plugged: the raid and its chest carry on
        (uint256 hp, uint16 growthBps, uint256 ceiling, uint16 walletCapBps, uint16 lastHitBps, uint32 timeout, uint256 minBuy)
        = abi.decode(data, (uint256, uint16, uint256, uint16, uint16, uint32, uint256));
        if (hp == 0) revert BadConfig();
        if (growthBps == 0) growthBps = 12_500;
        if (walletCapBps == 0) walletCapBps = 2_000;
        if (lastHitBps == 0) lastHitBps = 1_000;
        if (timeout == 0) timeout = 1 days;
        if (ceiling == 0) ceiling = type(uint256).max;
        if (growthBps < 10_000 || growthBps > 30_000 || walletCapBps > 10_000 || lastHitBps > 5_000 || ceiling < hp) {
            revert BadConfig();
        }
        r.quote = a.quote;
        r.round = 1;
        r.timeout = timeout;
        r.growthBps = growthBps;
        r.walletCapBps = walletCapBps;
        r.lastHitBps = lastHitBps;
        r.deadline = uint40(block.timestamp + timeout);
        r.hp = hp;
        r.remaining = hp;
        r.ceiling = ceiling;
        r.minBuy = minBuy;
        emit BossSpawned(a.id, 1, hp);
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        raids[id].chest += amount;
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16) {
        Raid storage r = raids[c.id];
        if (r.hp == 0) return 0;
        _escape(c.id, r);
        if (!c.isBuy || a.poolQuote < r.minBuy || a.poolQuote == 0) return 0;

        uint32 round = r.round;
        uint256 cap = (r.hp * r.walletCapBps) / 10_000;
        uint256 done = damage[c.id][round][c.trader];
        uint256 dmg = a.poolQuote;
        if (done + dmg > cap) dmg = cap > done ? cap - done : 0;
        if (dmg > r.remaining) dmg = r.remaining;
        if (dmg == 0) return 0;
        damage[c.id][round][c.trader] = done + dmg;
        r.remaining -= dmg;
        emit Hit(c.id, round, c.trader, dmg, r.remaining);

        if (r.remaining == 0) {
            uint256 payout = (r.hp * KILL_PAY_BPS) / 10_000;
            if (payout > r.chest) payout = r.chest;
            uint256 bonus = (payout * r.lastHitBps) / 10_000;
            kills[c.id][round] = Kill({hp: r.hp, pool: payout - bonus, bonus: bonus, lastHit: c.trader});
            r.chest -= payout;
            emit BossKilled(c.id, round, c.trader, payout);
            uint256 next = (r.hp * r.growthBps) / 10_000;
            _spawn(c.id, r, next > r.ceiling ? r.ceiling : next);
        }
        return 0;
    }

    /// @notice A boss past its deadline walks away. Anyone can call it.
    function poke(PoolId id) external {
        _escape(id, raids[id]);
    }

    function _escape(PoolId id, Raid storage r) private {
        if (block.timestamp <= r.deadline) return;
        emit BossEscaped(id, r.round);
        _spawn(id, r, r.hp);
    }

    function _spawn(PoolId id, Raid storage r, uint256 hp) private {
        r.round += 1;
        r.hp = hp;
        r.remaining = hp;
        r.deadline = uint40(block.timestamp + r.timeout);
        emit BossSpawned(id, r.round, hp);
    }

    /// @notice Name the friend who invited you, once per coin: from then on they
    ///         receive 10% of every loot you win, taken from your share.
    function setInviter(PoolId id, address inviter) external {
        if (inviterOf[id][msg.sender] != address(0) || inviter == address(0) || inviter == msg.sender) revert InviterSet();
        inviterOf[id][msg.sender] = inviter;
    }

    function lootOf(PoolId id, uint32 round, address raider) public view returns (uint256 amount) {
        Kill storage k = kills[id][round];
        if (k.hp == 0 || claimedRound[id][round][raider]) return 0;
        amount = (k.pool * damage[id][round][raider]) / k.hp;
        if (k.lastHit == raider) amount += k.bonus;
    }

    function claim(PoolId id, uint32[] calldata rounds) external returns (uint256 amount) {
        for (uint256 i = 0; i < rounds.length; i++) {
            uint256 part = lootOf(id, rounds[i], msg.sender);
            if (part == 0) continue;
            claimedRound[id][rounds[i]][msg.sender] = true;
            amount += part;
        }
        if (amount == 0) return 0;
        address quote = raids[id].quote;
        address inviter = inviterOf[id][msg.sender];
        uint256 toInviter = inviter == address(0) ? 0 : (amount * ASSIST_BPS) / 10_000;
        if (toInviter > 0) bank.pay(quote, inviter, toInviter);
        bank.pay(quote, msg.sender, amount - toInviter);
        emit LootClaimed(id, msg.sender, amount - toInviter, toInviter);
    }
}
