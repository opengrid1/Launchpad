import { HardhatUserConfig } from "hardhat/config";
// Pad-only config: compiles contracts/pad (the modular hook launchpad) and runs
// test/pad against a real Uniswap v4 PoolManager deployed on the local chain.
import "@nomicfoundation/hardhat-ethers";
import "@nomicfoundation/hardhat-network-helpers";
import "@nomicfoundation/hardhat-chai-matchers";
import * as dotenv from "dotenv";

dotenv.config();
dotenv.config({ path: ".env.deployer" });
dotenv.config({ path: ".env.deployer.base" }); // Base deploys from a wallet of its own
dotenv.config({ path: ".env.deployer.lab" }); // and so does Launchlab, on Ink
dotenv.config({ path: ".env.deployer.dokex" }); // and Dokex, on X Layer

const INK_RPC_URL = process.env.INK_RPC_URL ?? "https://rpc-gel.inkonchain.com";
const BASE_RPC_URL = process.env.BASE_RPC_URL ?? "https://base-rpc.publicnode.com";
// FORK=1 forks Ink; FORK=1 FORK_CHAIN=base forks Base; FORK=1 FORK_CHAIN=xlayer forks X Layer
const FORK_BASE = process.env.FORK_CHAIN === "base";
const FORK_XLAYER = process.env.FORK_CHAIN === "xlayer";
const XLAYER_RPC_URL = process.env.XLAYER_RPC_URL ?? "https://rpc.xlayer.tech";
const DOKEX_PRIVATE_KEY = process.env.DOKEX_PRIVATE_KEY;
const PRIVATE_KEY = process.env.PRIVATE_KEY;
const BASE_PRIVATE_KEY = process.env.BASE_PRIVATE_KEY ?? PRIVATE_KEY;
const LAB_PRIVATE_KEY = process.env.LAB_PRIVATE_KEY;

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.26",
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun" },
  },
  paths: { sources: "./contracts/pad", tests: "./test/pad", cache: "./cache-pad", artifacts: "./artifacts-pad" },
  networks: {
    hardhat: {
      hardfork: "cancun",
      allowUnlimitedContractSize: false,
      // FORK=1: a fork of Ink mainnet, for test/pad/ink.fork.test.ts. Pin a block
      // with INK_FORK_BLOCK so runs repeat and state is cached.
      ...(process.env.FORK === "1"
        ? {
            chainId: FORK_XLAYER ? 196 : FORK_BASE ? 8453 : 57073,
            chains: { 57073: { hardforkHistory: { cancun: 0 } }, 8453: { hardforkHistory: { cancun: 0 } }, 196: { hardforkHistory: { cancun: 0 } } },
            forking: {
              url: FORK_XLAYER ? XLAYER_RPC_URL : FORK_BASE ? BASE_RPC_URL : INK_RPC_URL,
              ...(process.env.INK_FORK_BLOCK ? { blockNumber: Number(process.env.INK_FORK_BLOCK) } : {}),
            },
          }
        : {}),
    },
    ink: { url: INK_RPC_URL, chainId: 57073, accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [] },
    base: { url: BASE_RPC_URL, chainId: 8453, accounts: BASE_PRIVATE_KEY ? [BASE_PRIVATE_KEY] : [] },
    // Ink again, signed by Launchlab's own deployer: its contracts are a separate deployment from Origink's
    inklab: { url: INK_RPC_URL, chainId: 57073, accounts: LAB_PRIVATE_KEY ? [LAB_PRIVATE_KEY] : [] },
    // X Layer, signed by Dokex's deployer
    xlayer: { url: XLAYER_RPC_URL, chainId: 196, accounts: DOKEX_PRIVATE_KEY ? [DOKEX_PRIVATE_KEY] : [] },
    // a local `hardhat node` started with FORK=1 on another port, for rehearsals
    inkfork: { url: process.env.INK_FORK_NODE ?? "http://127.0.0.1:8546", chainId: 57073 },
  },
  mocha: { timeout: 600_000 },
};

export default config;
