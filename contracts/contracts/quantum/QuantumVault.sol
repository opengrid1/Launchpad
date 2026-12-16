// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title QuantumVault
/// @notice Holds ETH and tokens that only a hash-based (Lamport) one-time
///         signature can move. Breaking it means inverting keccak256, which a
///         quantum computer does not do; an ordinary wallet key, which one
///         could derive, cannot move the funds on its own.
///
///         Keys are used once and chained: the vault stores the hash of the
///         current one-time public key, and every signed action names the hash
///         of the next one. The public key itself stays off the chain until
///         the moment it is used. Anyone may submit a signed action; what it
///         does is fixed by the signature.
///
///         Safety net: an optional guardian (an ordinary wallet) can ask for
///         everything to be sent to an address it names, but only after
///         RECOVERY_DELAY, and any action signed with the one-time key cancels
///         the request. A lost secret is then not lost money, and a stolen or
///         broken guardian key cannot empty the vault quickly.
contract QuantumVault {
    uint256 public constant RECOVERY_DELAY = 30 days;
    uint8 internal constant OP_SEND = 1;
    uint8 internal constant OP_CANCEL = 2;

    /// @notice May only start and finish a delayed recovery. Zero for none.
    address public immutable guardian;
    /// @notice keccak256 of the current one-time public key (512 words: for
    ///         each of the 256 digest bits, the hash for a 0 then for a 1).
    bytes32 public keyHash;
    /// @notice Number of one-time keys used so far.
    uint256 public nonce;
    /// @notice Pending recovery: where to, and from when it can be finished (0 = none).
    address public recoveryTo;
    uint64 public recoveryReadyAt;

    event KeyRotated(uint256 indexed nonce, bytes32 keyHash);
    event Sent(address indexed token, address indexed to, uint256 amount, bool ok);
    event RecoveryStarted(address indexed to, uint64 readyAt);
    event RecoveryCancelled();
    event Recovered(address indexed token, address indexed to, uint256 amount, bool ok);

    error ZeroKey();
    error BadSignature();
    error NotGuardian();
    error NoRecovery();
    error TooEarly();
    error ZeroAddress();

    constructor(bytes32 firstKeyHash, address guardian_) {
        if (firstKeyHash == bytes32(0)) revert ZeroKey();
        keyHash = firstKeyHash;
        guardian = guardian_;
        emit KeyRotated(0, firstKeyHash);
    }

    receive() external payable {}

    /// @notice What the current one-time key must sign for an action: it is
    ///         bound to this chain, this vault, this key's turn, the action
    ///         and the next key.
    function digest(uint8 op, address token, address to, uint256 amount, bytes32 nextKeyHash) public view returns (bytes32) {
        return keccak256(abi.encode("QuantumVault v1", block.chainid, address(this), nonce, op, token, to, amount, nextKeyHash));
    }

    /// @notice Send `amount` of `token` (zero address for ETH) to `to`.
    /// @param sig  For each digest bit, the secret value for that bit.
    /// @param rest For each digest bit, the public hash of the other value.
    /// @dev A transfer that fails does not undo the call: the key is spent
    ///      either way, so a signed action can never be left half used.
    function send(address token, address to, uint256 amount, bytes32 nextKeyHash, bytes32[256] calldata sig, bytes32[256] calldata rest) external {
        if (to == address(0)) revert ZeroAddress();
        _authorize(digest(OP_SEND, token, to, amount, nextKeyHash), nextKeyHash, sig, rest);
        emit Sent(token, to, amount, _pay(token, to, amount));
    }

    /// @notice Cancel a pending recovery without moving anything. (Any signed
    ///         action cancels it; this one does nothing else.)
    function cancelRecovery(bytes32 nextKeyHash, bytes32[256] calldata sig, bytes32[256] calldata rest) external {
        _authorize(digest(OP_CANCEL, address(0), address(0), 0, nextKeyHash), nextKeyHash, sig, rest);
    }

    /// @notice Guardian: ask for everything to be sent to `to` after the delay.
    function startRecovery(address to) external {
        if (msg.sender != guardian) revert NotGuardian();
        if (to == address(0)) revert ZeroAddress();
        recoveryTo = to;
        recoveryReadyAt = uint64(block.timestamp + RECOVERY_DELAY);
        emit RecoveryStarted(to, recoveryReadyAt);
    }

    /// @notice Guardian: after the delay, send the ETH and the listed tokens
    ///         held here to the address named when the recovery was started.
    function finishRecovery(address[] calldata tokens) external {
        if (msg.sender != guardian) revert NotGuardian();
        address to = recoveryTo;
        if (to == address(0)) revert NoRecovery();
        if (block.timestamp < recoveryReadyAt) revert TooEarly();
        recoveryTo = address(0);
        recoveryReadyAt = 0;
        uint256 eth = address(this).balance;
        if (eth != 0) emit Recovered(address(0), to, eth, _pay(address(0), to, eth));
        for (uint256 i; i < tokens.length; ++i) {
            uint256 bal = _balance(tokens[i]);
            if (bal != 0) emit Recovered(tokens[i], to, bal, _pay(tokens[i], to, bal));
        }
    }

    /// @dev Rebuild the one-time public key from the signature and check it
    ///      against the stored hash, then move on to the next key.
    function _authorize(bytes32 d, bytes32 nextKeyHash, bytes32[256] calldata sig, bytes32[256] calldata rest) private {
        if (nextKeyHash == bytes32(0)) revert ZeroKey();
        bytes32[512] memory pub;
        for (uint256 i; i < 256; ++i) {
            uint256 bit = (uint256(d) >> (255 - i)) & 1;
            pub[2 * i + bit] = keccak256(abi.encodePacked(sig[i]));
            pub[2 * i + 1 - bit] = rest[i];
        }
        if (keccak256(abi.encodePacked(pub)) != keyHash) revert BadSignature();
        keyHash = nextKeyHash;
        emit KeyRotated(++nonce, nextKeyHash);
        if (recoveryTo != address(0)) {
            recoveryTo = address(0);
            recoveryReadyAt = 0;
            emit RecoveryCancelled();
        }
    }

    function _balance(address token) private view returns (uint256 amount) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", address(this)));
        if (ok && ret.length >= 32) amount = abi.decode(ret, (uint256));
    }

    function _pay(address token, address to, uint256 amount) private returns (bool ok) {
        if (token == address(0)) {
            (ok,) = to.call{value: amount}("");
        } else {
            bytes memory ret;
            (ok, ret) = token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
            ok = ok && token.code.length != 0 && (ret.length == 0 || (ret.length >= 32 && uint256(bytes32(ret)) == 1));
        }
    }
}
