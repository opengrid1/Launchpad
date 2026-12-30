require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

// FORK=1 runs the tests against a copy of X Layer mainnet, with its real Uniswap v4 PoolManager and
// its real contract-size limit. Without it the tests run on a local chain with a PoolManager of their own.
const FORK = !!process.env.FORK;
const XLAYER_RPC = process.env.XLAYER_RPC_URL || "https://rpc.xlayer.tech";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.26",
    settings: { optimizer: { enabled: true, runs: 1 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    hardhat: FORK
      ? { hardfork: "cancun", chainId: 196, forking: { url: XLAYER_RPC }, chains: { 196: { hardforkHistory: { cancun: 0 } } } }
      : { allowUnlimitedContractSize: true, hardfork: "cancun" },
  },
  mocha: { timeout: 240000 },
};
