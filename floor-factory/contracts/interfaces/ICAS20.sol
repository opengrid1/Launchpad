// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// The parts of BNB Chain's CAS20 standard (BEP-702) that FloorFactory uses. CAS20 tokens are run by
// the chain itself, not by deployed bytecode, and are created only through the CAS20Factory at
// 0xCA5F000000000000000000000000000000000000.

/// @dev `params` of createCAS20 for the Asset variant is abi.encode of this struct.
struct CAS20AssetCreateParams {
    uint8 version; // 1
    string name;
    string symbol;
    address initialAdmin; // the zero address makes a token with no admin, ever
    uint8 decimals; // 6 to 18
}

interface ICAS20Factory {
    enum Variant { ASSET, STABLECOIN }

    /// @notice Creates a CAS20 token. `initCalls` run against the new token with the creator's
    ///         authority, once, inside the creation; afterwards nobody holds any privilege the
    ///         calls did not grant.
    function createCAS20(Variant variant, bytes32 salt, bytes calldata params, bytes[] calldata initCalls) external returns (address token);
    function getCAS20Address(Variant variant, address creator, bytes32 salt) external view returns (address);
    function isCAS20Initialized(address token) external view returns (bool);
}

interface ICAS20 {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function totalSupply() external view returns (uint256);
    function contractURI() external view returns (string memory);
    function supplyCap() external view returns (uint256);
    function mint(address to, uint256 value) external;
    function updateSupplyCap(uint256 newCap) external;
    function updateContractURI(string calldata newURI) external;
}
