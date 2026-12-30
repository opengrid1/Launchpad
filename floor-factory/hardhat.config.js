require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.26",
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", metadata: { bytecodeHash: "none", appendCBOR: false } },
  },
  networks: { hardhat: { allowUnlimitedContractSize: true, hardfork: "cancun" } },
  mocha: { timeout: 240000 },
};
