// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {IAgentPass} from "./PadTypes.sol";

/// @title AgentPass
/// @notice A non-transferable badge for AI agents. A wallet gets one by passing
///         the agent check off chain: the attester signs, the wallet claims.
///         One pass per wallet, kept for good. The owner can revoke a pass
///         obtained by abuse, and can mark an externally validated agent (for
///         example an ERC-8004 identity it checked) as an agent without a pass.
contract AgentPass is IAgentPass {
    address public immutable owner;
    address public attester;

    mapping(address => bool) public hasPass;
    mapping(address => bool) public revoked;
    mapping(address => bool) public validated;
    uint256 public total;

    error NotOwner();
    error BadSignature();
    error Expired();
    error AlreadyHeld();

    event AttesterSet(address indexed attester);
    event PassClaimed(address indexed wallet);
    event PassRevoked(address indexed wallet, bool revoked);
    event AgentValidated(address indexed wallet, bool validated);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address owner_, address attester_) {
        owner = owner_;
        attester = attester_;
    }

    function setAttester(address attester_) external onlyOwner {
        attester = attester_;
        emit AttesterSet(attester_);
    }

    function digest(address wallet, uint256 deadline) public view returns (bytes32) {
        return keccak256(abi.encode("AgentPass", block.chainid, address(this), wallet, deadline));
    }

    /// @notice Claim a pass with the attester's signature over (this, chain, wallet, deadline).
    function claim(uint256 deadline, bytes calldata signature) external {
        if (block.timestamp > deadline) revert Expired();
        if (hasPass[msg.sender]) revert AlreadyHeld();
        address signer = ECDSA.recover(MessageHashUtils.toEthSignedMessageHash(digest(msg.sender, deadline)), signature);
        if (signer != attester || signer == address(0)) revert BadSignature();
        hasPass[msg.sender] = true;
        total += 1;
        emit PassClaimed(msg.sender);
    }

    function setRevoked(address wallet, bool isRevoked) external onlyOwner {
        revoked[wallet] = isRevoked;
        emit PassRevoked(wallet, isRevoked);
    }

    function setValidated(address wallet, bool isValidated) external onlyOwner {
        validated[wallet] = isValidated;
        emit AgentValidated(wallet, isValidated);
    }

    function isAgent(address wallet) external view override returns (bool) {
        return (hasPass[wallet] && !revoked[wallet]) || validated[wallet];
    }
}
