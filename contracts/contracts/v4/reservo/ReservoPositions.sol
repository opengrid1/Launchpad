// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC721} from "@uniswap/v4-core/lib/solmate/src/tokens/ERC721.sol";

/// @title ReservoPositions
/// @notice One NFT per LP position bought through the Reservo hook. Only the
///         hook mints (on a buy) and burns (on an exit); the holder of the NFT
///         owns the position and its rewards, and can transfer it. Keeps a list
///         of each wallet's ids so a site can show them without an indexer.
contract ReservoPositions is ERC721 {
    address public immutable hook;
    uint256 public nextId = 1;

    mapping(address => uint256[]) internal _owned;
    mapping(uint256 => uint256) internal _slot;

    error NotHook();

    constructor(address hook_) ERC721("Reservo Position", "RESERVO-LP") {
        hook = hook_;
    }

    function mint(address to) external returns (uint256 id) {
        if (msg.sender != hook) revert NotHook();
        id = nextId++;
        _mint(to, id);
        _add(to, id);
    }

    function burn(uint256 id) external {
        if (msg.sender != hook) revert NotHook();
        _drop(_ownerOf[id], id);
        _burn(id);
    }

    /// @dev safeTransferFrom goes through here too.
    function transferFrom(address from, address to, uint256 id) public override {
        super.transferFrom(from, to, id);
        _drop(from, id);
        _add(to, id);
    }

    function idsOf(address owner) external view returns (uint256[] memory) {
        return _owned[owner];
    }

    function tokenURI(uint256) public pure override returns (string memory) {
        return "";
    }

    function _add(address to, uint256 id) internal {
        _slot[id] = _owned[to].length;
        _owned[to].push(id);
    }

    function _drop(address from, uint256 id) internal {
        uint256[] storage list = _owned[from];
        uint256 i = _slot[id];
        uint256 last = list[list.length - 1];
        list[i] = last;
        _slot[last] = i;
        list.pop();
        delete _slot[id];
    }
}
