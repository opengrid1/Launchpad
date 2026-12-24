// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook, IPadFactory} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title AthBreaker
/// @notice Remembers the coin's all-time high: the highest price at the end of
///         a buy, starting at the launch price. Sells never lower it. A buy
///         that ends far enough above the last level that won a prime, once
///         the coin trades at 2x its launch price, wins a prime from the pot:
///         a share of the pot, never more than 1.5% of the winning buy. The
///         prime is set aside for 30 minutes and paid only if the winner still
///         holds what it had plus what it bought; otherwise it returns to the
///         pot. One prime at a time, then a cooldown.
///
///         Presets: Gentle (+10%, 10% of the pot, 4 h), Standard (+5%, 20%,
///         1 h), Aggressive (+3%, 30%, 30 min). No owner, no admin.
contract AthBreaker is PluginBase {
    int24 public constant DOUBLE_TICKS = 6_932; // 2x the launch price
    uint256 public constant MAX_PRIME_OF_BUY_BPS = 150;
    uint256 public constant HOLD_TIME = 30 minutes;
    uint256 public constant MIN_USD8 = 15e8;

    struct State {
        address coin;
        address quote;
        int24 launchTick;
        int24 ath;
        int24 lastWin;
        int24 margin;
        uint16 shareBps;
        uint32 cooldown;
        uint40 cooldownUntil;
        uint256 minQuote;
        uint256 pot;
    }

    struct Pending {
        address winner;
        uint40 readyAt;
        uint256 amount;
        uint256 mustHold;
    }

    mapping(PoolId => State) public states;
    mapping(PoolId => Pending) public pending;
    mapping(PoolId => mapping(address => uint256)) public claimable;

    error BadConfig();

    event NewAth(PoolId indexed id, int24 tick);
    event PrimeSetAside(PoolId indexed id, address indexed winner, uint256 amount, uint40 readyAt);
    event PrimeSettled(PoolId indexed id, address indexed winner, uint256 amount, bool paid);
    event Claimed(PoolId indexed id, address indexed wallet, uint256 amount);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.AFTER | PluginCaps.SINK;
    }

    /// @param data abi.encode(uint8 preset): 0 Gentle, 1 Standard, 2 Aggressive
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        uint8 preset = abi.decode(data, (uint8));
        State storage s = states[a.id];
        if (s.coin != address(0)) return; // re-plugged: the ATH, the pot and the preset carry on
        s.coin = a.coin;
        s.quote = a.quote;
        s.launchTick = a.launchTick;
        s.ath = a.launchTick;
        s.lastWin = a.launchTick;
        if (preset == 0) (s.margin, s.shareBps, s.cooldown) = (953, 1_000, 4 hours);
        else if (preset == 1) (s.margin, s.shareBps, s.cooldown) = (488, 2_000, 1 hours);
        else if (preset == 2) (s.margin, s.shareBps, s.cooldown) = (296, 3_000, 30 minutes);
        else revert BadConfig();
        uint256 usd = IPadFactory(hook.factory()).quoteUsd8(a.quote);
        s.minQuote = usd == 0 ? 0 : (MIN_USD8 * 10 ** IERC20Metadata(a.quote).decimals()) / usd;
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        states[id].pot += amount;
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16) {
        State storage s = states[c.id];
        if (s.coin == address(0)) return 0;
        _settle(c.id, s);
        if (!c.isBuy) return 0;
        if (a.tickAfter > s.ath) {
            s.ath = a.tickAfter;
            emit NewAth(c.id, a.tickAfter);
        }
        if (
            c.exempt || pending[c.id].winner != address(0) || block.timestamp < s.cooldownUntil || s.pot == 0
                || a.poolQuote < s.minQuote || a.tickAfter < s.lastWin + s.margin
                || a.tickAfter < s.launchTick + DOUBLE_TICKS
        ) return 0;

        uint256 prime = (s.pot * s.shareBps) / 10_000;
        uint256 capOfBuy = (a.poolQuote * MAX_PRIME_OF_BUY_BPS) / 10_000;
        if (prime > capOfBuy) prime = capOfBuy;
        if (prime == 0) return 0;
        s.pot -= prime;
        s.lastWin = a.tickAfter;
        s.cooldownUntil = uint40(block.timestamp + s.cooldown);
        // the coins of this buy are delivered after the swap: the balance read here is the one before it
        uint40 readyAt = uint40(block.timestamp + HOLD_TIME);
        pending[c.id] = Pending({
            winner: c.trader,
            readyAt: readyAt,
            amount: prime,
            mustHold: IERC20(s.coin).balanceOf(c.trader) + a.coinAmount
        });
        emit PrimeSetAside(c.id, c.trader, prime, readyAt);
        return 0;
    }

    /// @notice Settle a prime whose 30 minutes have passed. Anyone can call it.
    function settle(PoolId id) external {
        _settle(id, states[id]);
    }

    function _settle(PoolId id, State storage s) private {
        Pending memory p = pending[id];
        if (p.winner == address(0) || block.timestamp < p.readyAt) return;
        delete pending[id];
        bool paid = IERC20(s.coin).balanceOf(p.winner) >= p.mustHold;
        if (paid) claimable[id][p.winner] += p.amount;
        else s.pot += p.amount;
        emit PrimeSettled(id, p.winner, p.amount, paid);
    }

    function claim(PoolId id) external returns (uint256 amount) {
        State storage s = states[id];
        _settle(id, s);
        amount = claimable[id][msg.sender];
        if (amount == 0) return 0;
        claimable[id][msg.sender] = 0;
        bank.pay(s.quote, msg.sender, amount);
        emit Claimed(id, msg.sender, amount);
    }
}
