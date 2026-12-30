// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Test-only stand-ins. CAS20 is native code inside BNB Chain nodes, so a local test network
// cannot run it. These imitate the parts FloorFactory touches: creation through a factory, a
// one-time privileged setup, and a token that nobody can administer afterwards. They prove
// nothing about the real CAS20; scripts/simulate-bnb.js checks that against the live chain.
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {CAS20AssetCreateParams} from "../interfaces/ICAS20.sol";

contract MockCAS20 is ERC20, ERC20Permit {
    address immutable factory;
    bool booting = true;
    uint256 public supplyCap = type(uint128).max;
    string public contractURI;

    error AccessControlUnauthorizedAccount(address account, bytes32 neededRole);

    constructor(string memory n, string memory s) ERC20(n, s) ERC20Permit(n) { factory = msg.sender; }

    modifier setupOnly() {
        if (msg.sender != factory || !booting) revert AccessControlUnauthorizedAccount(msg.sender, bytes32(0));
        _;
    }
    function mint(address to, uint256 value) external setupOnly { require(totalSupply() + value <= supplyCap, "cap"); _mint(to, value); }
    function updateSupplyCap(uint256 cap) external setupOnly { require(cap >= totalSupply() && cap <= type(uint128).max, "cap"); supplyCap = cap; }
    function updateContractURI(string calldata u) external setupOnly { contractURI = u; }
    function endSetup() external { require(msg.sender == factory); booting = false; }
}

contract MockCAS20Factory {
    enum Variant { ASSET, STABLECOIN }

    function createCAS20(Variant variant, bytes32 salt, bytes calldata params, bytes[] calldata initCalls) external returns (address token) {
        require(variant == Variant.ASSET, "variant");
        CAS20AssetCreateParams memory p = abi.decode(params, (CAS20AssetCreateParams));
        require(p.version == 1 && p.decimals == 18 && p.initialAdmin == address(0), "params");
        token = address(new MockCAS20{salt: keccak256(abi.encode(msg.sender, salt))}(p.name, p.symbol));
        for (uint256 i; i < initCalls.length; i++) { (bool ok,) = token.call(initCalls[i]); require(ok, "InitCallFailed"); }
        MockCAS20(token).endSetup();
    }
}
