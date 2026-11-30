// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";

/**
 * @title PadLockerPermanent
 * @notice Holds the Uniswap V4 position NFT of every Pad launch for good: one
 * single-sided position from the opening price to the top of the range.
 * PadLocker without `collect`. This contract has no function that removes
 * liquidity, moves a position NFT, approves anyone to, or calls the position
 * manager at all, and nobody else can act on a position it owns. Once the
 * factory has minted a launch's position here, that liquidity stays in the pool.
 * The owner's only power is the one-time `setFactory`.
 * @dev Positions accrue no LP fees (the pools charge an LP fee of zero; the
 * hook takes every fee), so nothing is left to collect from them either.
 */
contract PadLockerPermanent is Ownable2Step {
    error NotFactory();
    error AlreadyInitialized();
    error ZeroAddress();
    error PositionAlreadyLocked();
    error PositionNotHeld();
    error NotPositionManager();
    error OwnershipCannotBeRenounced();

    event FactorySet(address factory);
    event PositionLocked(address indexed token, uint256 tokenId);

    IPositionManager public immutable positionManager;
    address public factory;

    mapping(address token => uint256 tokenId) private _positions;
    mapping(address token => bool locked) public isLocked;

    constructor(address initialOwner, IPositionManager positionManager_) Ownable(initialOwner) {
        if (address(positionManager_) == address(0)) revert ZeroAddress();
        positionManager = positionManager_;
    }

    modifier onlyFactory() {
        if (msg.sender != factory) revert NotFactory();
        _;
    }

    /**
     * @notice One-time wiring of the factory, set after both are deployed.
     */
    function setFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert AlreadyInitialized();
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
        emit FactorySet(factory_);
    }

    /**
     * @notice Permanently disabled, as in PadLocker: an ownerless locker could never be
     * wired to a factory.
     */
    function renounceOwnership() public pure override {
        revert OwnershipCannotBeRenounced();
    }

    /**
     * @notice Accepts a safe transfer of a canonical position NFT only.
     * The factory mints straight to this address, which fires no callback.
     */
    function onERC721Received(address, address, uint256, bytes calldata) external view returns (bytes4) {
        if (msg.sender != address(positionManager)) revert NotPositionManager();
        return this.onERC721Received.selector;
    }

    /**
     * @notice Records custody of a launch's position, called once by the
     * factory right after it minted it to this address.
     */
    function lockPosition(address token, uint256 tokenId) external onlyFactory {
        if (isLocked[token]) revert PositionAlreadyLocked();
        if (IERC721(address(positionManager)).ownerOf(tokenId) != address(this)) revert PositionNotHeld();
        isLocked[token] = true;
        _positions[token] = tokenId;
        emit PositionLocked(token, tokenId);
    }

    function positionOf(address token) external view returns (uint256) {
        return _positions[token];
    }
}
