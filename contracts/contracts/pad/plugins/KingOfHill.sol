// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {AttachCtx, SwapCtx, AfterCtx, PluginCaps, IPadHook, IPadFactory} from "../PadTypes.sol";
import {PluginBase, IPluginBank} from "./PluginBase.sol";

/// @title KingOfHill
/// @notice Each coin has a hill and a pot. A big enough buy (about $25 of quote
///         and 1% of the pot, counted on what entered the pool after fees)
///         takes the crown and restarts the countdown. When the countdown hits
///         zero the round is won: the last king takes the biggest share, the
///         last 4 other kings of the round share a part, and the rest seeds
///         the next round. Sells do nothing.
///
///         The pot is the coin's share of the hook pot. Nothing goes to the
///         team, the creator or the platform. No owner, no admin.
contract KingOfHill is PluginBase {
    uint256 public constant MIN_USD8 = 25e8;

    struct Hill {
        address quote;
        uint32 countdown;
        uint16 kingBps;
        uint16 prevBps;
        uint32 round;
        uint40 deadline;
        uint8 prevCount;
        address king;
        uint256 minQuote;
        uint256 pot;
        address[4] prev;
    }

    mapping(PoolId => Hill) internal _hills;
    mapping(PoolId => mapping(address => uint256)) public claimable;

    error BadConfig();

    event Crowned(PoolId indexed id, uint32 round, address indexed king, uint40 deadline);
    event RoundWon(PoolId indexed id, uint32 round, address indexed king, uint256 kingPrize, uint256 prevPrize, uint8 prevCount);
    event Claimed(PoolId indexed id, address indexed wallet, uint256 amount);

    constructor(IPadHook hook_, IPluginBank bank_) PluginBase(hook_, bank_) {}

    function caps() external pure returns (uint8) {
        return PluginCaps.AFTER | PluginCaps.SINK;
    }

    /// @param data abi.encode(uint32 countdown, uint8 split): countdown 300, 600 or 3600 seconds;
    ///             split 0 king takes all, 1 balanced (60/25/15), 2 community (40/40/20)
    function onAttach(AttachCtx calldata a, bytes calldata data) external override onlyHook {
        (uint32 countdown, uint8 split) = abi.decode(data, (uint32, uint8));
        if (countdown != 300 && countdown != 600 && countdown != 3600) revert BadConfig();
        Hill storage h = _hills[a.id];
        if (h.quote != address(0)) return; // re-plugged: the hill and its pot carry on
        h.quote = a.quote;
        h.countdown = countdown;
        if (split == 0) (h.kingBps, h.prevBps) = (10_000, 0);
        else if (split == 1) (h.kingBps, h.prevBps) = (6_000, 2_500);
        else if (split == 2) (h.kingBps, h.prevBps) = (4_000, 4_000);
        else revert BadConfig();
        h.round = 1;
        uint256 usd = IPadFactory(hook.factory()).quoteUsd8(a.quote);
        h.minQuote = usd == 0 ? 0 : (MIN_USD8 * 10 ** IERC20Metadata(a.quote).decimals()) / usd;
    }

    function onFunds(PoolId id, uint256 amount) external override onlyBank {
        _hills[id].pot += amount;
    }

    function afterSwap(SwapCtx calldata c, AfterCtx calldata a) external override onlyHook returns (uint16) {
        Hill storage h = _hills[c.id];
        if (h.countdown == 0) return 0;
        _settle(c.id, h);
        if (!c.isBuy || c.exempt) return 0;
        if (a.poolQuote < h.minQuote || a.poolQuote * 100 < h.pot) return 0;
        if (h.king != c.trader) {
            address old = h.king;
            _dropPrev(h, c.trader);
            if (old != address(0)) _pushPrev(h, old);
            h.king = c.trader;
        }
        h.deadline = uint40(block.timestamp + h.countdown);
        emit Crowned(c.id, h.round, c.trader, h.deadline);
        return 0;
    }

    /// @notice Pay a round whose countdown has run out. Anyone can call it.
    function poke(PoolId id) external {
        _settle(id, _hills[id]);
    }

    function _settle(PoolId id, Hill storage h) private {
        if (h.king == address(0) || block.timestamp < h.deadline) return;
        uint256 pot = h.pot;
        uint256 kingPrize = (pot * h.kingBps) / 10_000;
        uint256 prevPrize = h.prevCount == 0 ? 0 : (pot * h.prevBps) / 10_000;
        claimable[id][h.king] += kingPrize;
        if (prevPrize > 0) {
            uint256 each = prevPrize / h.prevCount;
            prevPrize = each * h.prevCount;
            for (uint256 i = 0; i < h.prevCount; i++) {
                claimable[id][h.prev[i]] += each;
            }
        }
        h.pot = pot - kingPrize - prevPrize; // what is left seeds the next round
        emit RoundWon(id, h.round, h.king, kingPrize, prevPrize, h.prevCount);
        h.king = address(0);
        h.prevCount = 0;
        h.deadline = 0;
        h.round += 1;
    }

    /// @dev Keeps the last 4 other wallets that held the crown this round, newest last.
    function _pushPrev(Hill storage h, address wallet) private {
        _dropPrev(h, wallet);
        if (h.prevCount == 4) {
            for (uint256 i = 0; i < 3; i++) {
                h.prev[i] = h.prev[i + 1];
            }
            h.prevCount = 3;
        }
        h.prev[h.prevCount++] = wallet;
    }

    function _dropPrev(Hill storage h, address wallet) private {
        for (uint256 i = 0; i < h.prevCount; i++) {
            if (h.prev[i] == wallet) {
                for (uint256 j = i; j + 1 < h.prevCount; j++) {
                    h.prev[j] = h.prev[j + 1];
                }
                h.prevCount -= 1;
                return;
            }
        }
    }

    function claim(PoolId id) external returns (uint256 amount) {
        Hill storage h = _hills[id];
        _settle(id, h);
        amount = claimable[id][msg.sender];
        if (amount == 0) return 0;
        claimable[id][msg.sender] = 0;
        bank.pay(h.quote, msg.sender, amount);
        emit Claimed(id, msg.sender, amount);
    }

    function hillOf(PoolId id)
        external
        view
        returns (address king, uint256 pot, uint40 deadline, uint32 round, uint256 minQuote, address[4] memory prev, uint8 prevCount)
    {
        Hill storage h = _hills[id];
        return (h.king, h.pot, h.deadline, h.round, h.minQuote, h.prev, h.prevCount);
    }
}
