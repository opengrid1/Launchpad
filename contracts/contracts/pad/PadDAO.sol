// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {TransientStateLibrary} from "@uniswap/v4-core/src/libraries/TransientStateLibrary.sol";
import {Evolve} from "./Evolve.sol";

/// @title PadDAO
/// @notice Evolve where the coin's holders decide. This contract is the coin's
///         Evolve decider, for good. A holder with enough of the supply
///         proposes 1 to 8 Evolve actions; holders vote For or Against for 6
///         hours with what they hold (1 token = 1 vote, no stake, no lock); a
///         vote counts what its wallet still holds when the proposal is
///         executed, at most what it held when it voted. A proposal passes
///         when For reaches the quorum and beats Against; anyone can execute
///         it within 48 hours. Every action runs or none does, and each one is
///         an Evolve decision like any other: cuts at once, raises and hook
///         changes after Evolve's notice, always inside the launch caps.
///
///         No owner, no upgrade. Proposals, votes and executions are refused
///         inside a Uniswap v4 transaction, so coins borrowed from a pool for
///         free cannot vote.
contract PadDAO {
    using TransientStateLibrary for IPoolManager;

    uint256 public constant VOTING_PERIOD = 6 hours;
    uint256 public constant EXECUTION_WINDOW = 48 hours;
    uint256 public constant MAX_ACTIONS = 8;

    Evolve public immutable evolve;
    IPoolManager public immutable poolManager;
    address public immutable deployer;
    address public factory;

    struct Cfg {
        address coin;
        uint16 proposeBps;
        uint16 quorumBps;
    }

    struct Proposal {
        PoolId pool;
        address proposer;
        uint40 end;
        bool executed;
        bool withdrawn;
        uint256 quorum;
        uint256 forVotes;
        uint256 againstVotes;
        uint256 tallied; // voters counted so far
        bytes[] actions;
        string description;
    }

    struct Ballot {
        uint256 weight;
        bool support;
        bool voted;
    }

    mapping(PoolId => Cfg) public cfgOf;
    Proposal[] internal _proposals;
    mapping(uint256 => address[]) internal _voters;
    mapping(uint256 => mapping(address => Ballot)) public ballots;
    /// @notice One open proposal per wallet and coin (stored as id + 1).
    mapping(PoolId => mapping(address => uint256)) public openProposalOf;

    error NotFactory();
    error BadConfig();
    error InsideV4();
    error BelowThreshold();
    error BadActions();
    error HasOpenProposal();
    error VotingClosed();
    error VotingOpen();
    error AlreadyVoted();
    error NoWeight();
    error NotPassed();
    error Expired();
    error Done();
    error NotProposer();
    error ActionFailed(uint256 index);

    event Registered(PoolId indexed id, address indexed coin, uint16 proposeBps, uint16 quorumBps);
    event Proposed(uint256 indexed proposalId, PoolId indexed id, address indexed proposer, uint256 quorum, uint40 end, string description);
    event Voted(uint256 indexed proposalId, address indexed voter, bool support, uint256 weight);
    event Executed(uint256 indexed proposalId, uint256 forVotes, uint256 againstVotes);
    event Withdrawn(uint256 indexed proposalId);

    modifier outsideV4() {
        if (poolManager.isUnlocked()) revert InsideV4();
        _;
    }

    constructor(Evolve evolve_, IPoolManager poolManager_) {
        evolve = evolve_;
        poolManager = poolManager_;
        deployer = msg.sender;
    }

    function init(address factory_) external {
        require(msg.sender == deployer && factory == address(0) && factory_ != address(0), "init");
        factory = factory_;
    }

    /// @param data empty for the defaults (propose with 0.1%, quorum 3%), or
    ///        abi.encode(uint16 proposeBps, uint16 quorumBps)
    function register(PoolId id, address coin, bytes calldata data) external {
        if (msg.sender != factory) revert NotFactory();
        uint16 proposeBps = 10;
        uint16 quorumBps = 300;
        if (data.length != 0) {
            (proposeBps, quorumBps) = abi.decode(data, (uint16, uint16));
            if (proposeBps < 1 || proposeBps > 500 || quorumBps < 100 || quorumBps > 2_000) revert BadConfig();
        }
        cfgOf[id] = Cfg({coin: coin, proposeBps: proposeBps, quorumBps: quorumBps});
        emit Registered(id, coin, proposeBps, quorumBps);
    }

    /// @param actions calldata for Evolve: decide, plug, cancelDecision or cancelSlot, on this coin
    function propose(PoolId id, bytes[] calldata actions, string calldata description)
        external
        outsideV4
        returns (uint256 proposalId)
    {
        Cfg memory c = cfgOf[id];
        if (c.coin == address(0)) revert BadConfig();
        uint256 supply = IERC20(c.coin).totalSupply();
        if (IERC20(c.coin).balanceOf(msg.sender) * 10_000 < supply * c.proposeBps) revert BelowThreshold();
        if (actions.length == 0 || actions.length > MAX_ACTIONS) revert BadActions();
        for (uint256 i = 0; i < actions.length; i++) {
            _checkAction(id, actions[i]);
        }
        uint256 open = openProposalOf[id][msg.sender];
        if (open != 0) {
            Proposal storage o = _proposals[open - 1];
            if (!o.executed && !o.withdrawn && block.timestamp <= uint256(o.end) + EXECUTION_WINDOW) revert HasOpenProposal();
        }
        proposalId = _proposals.length;
        Proposal storage p = _proposals.push();
        p.pool = id;
        p.proposer = msg.sender;
        p.end = uint40(block.timestamp + VOTING_PERIOD);
        p.quorum = (supply * c.quorumBps + 9_999) / 10_000;
        p.actions = actions;
        p.description = description;
        openProposalOf[id][msg.sender] = proposalId + 1;
        emit Proposed(proposalId, id, msg.sender, p.quorum, p.end, description);
    }

    function _checkAction(PoolId id, bytes calldata action) private pure {
        if (action.length < 36) revert BadActions();
        bytes4 sel = bytes4(action[:4]);
        if (
            sel != Evolve.decide.selector && sel != Evolve.plug.selector && sel != Evolve.cancelDecision.selector
                && sel != Evolve.cancelSlot.selector
        ) revert BadActions();
        if (bytes32(action[4:36]) != PoolId.unwrap(id)) revert BadActions();
    }

    function vote(uint256 proposalId, bool support) external outsideV4 {
        Proposal storage p = _proposals[proposalId];
        if (block.timestamp > p.end || p.withdrawn) revert VotingClosed();
        Ballot storage b = ballots[proposalId][msg.sender];
        if (b.voted) revert AlreadyVoted();
        uint256 weight = IERC20(cfgOf[p.pool].coin).balanceOf(msg.sender);
        if (weight == 0) revert NoWeight();
        ballots[proposalId][msg.sender] = Ballot({weight: weight, support: support, voted: true});
        _voters[proposalId].push(msg.sender);
        emit Voted(proposalId, msg.sender, support, weight);
    }

    /// @notice Count up to `max` more votes at what their wallets hold now.
    ///         Only needed when a proposal has too many voters to count in one go.
    function tally(uint256 proposalId, uint256 max) public outsideV4 {
        Proposal storage p = _proposals[proposalId];
        if (block.timestamp <= p.end) revert VotingOpen();
        if (p.executed || p.withdrawn) revert Done();
        address[] storage voters = _voters[proposalId];
        address coin = cfgOf[p.pool].coin;
        uint256 i = p.tallied;
        uint256 stop = i + max > voters.length ? voters.length : i + max;
        for (; i < stop; i++) {
            Ballot storage b = ballots[proposalId][voters[i]];
            uint256 held = IERC20(coin).balanceOf(voters[i]);
            uint256 w = held < b.weight ? held : b.weight;
            if (b.support) p.forVotes += w;
            else p.againstVotes += w;
        }
        p.tallied = i;
    }

    /// @notice Execute a passed proposal. Anyone can, within 48 hours of the vote's end.
    function execute(uint256 proposalId) external outsideV4 {
        Proposal storage p = _proposals[proposalId];
        if (block.timestamp > uint256(p.end) + EXECUTION_WINDOW) revert Expired();
        tally(proposalId, type(uint256).max - p.tallied);
        if (p.forVotes < p.quorum || p.forVotes <= p.againstVotes) revert NotPassed();
        p.executed = true;
        for (uint256 i = 0; i < p.actions.length; i++) {
            (bool ok,) = address(evolve).call(p.actions[i]);
            if (!ok) revert ActionFailed(i);
        }
        emit Executed(proposalId, p.forVotes, p.againstVotes);
    }

    function withdraw(uint256 proposalId) external {
        Proposal storage p = _proposals[proposalId];
        if (msg.sender != p.proposer) revert NotProposer();
        if (p.executed) revert Done();
        p.withdrawn = true;
        emit Withdrawn(proposalId);
    }

    function proposalCount() external view returns (uint256) {
        return _proposals.length;
    }

    function proposal(uint256 proposalId)
        external
        view
        returns (PoolId pool, address proposer, uint40 end, bool executed, bool withdrawn, uint256 quorum, uint256 forVotes, uint256 againstVotes, uint256 voters, bytes[] memory actions, string memory description)
    {
        Proposal storage p = _proposals[proposalId];
        return (p.pool, p.proposer, p.end, p.executed, p.withdrawn, p.quorum, p.forVotes, p.againstVotes, _voters[proposalId].length, p.actions, p.description);
    }
}
