// Read-only: shows whether the deployer has sent a transaction and whether a FloorFactory contract
// exists at the address its first transaction would create.
//
//   NET=mainnet npx hardhat run scripts/status.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const RPCS = {
  mainnet: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org", "https://bsc-dataseed1.defibit.io"],
  testnet: ["https://bsc-testnet-rpc.publicnode.com"],
};

async function main() {
  const name = process.env.NET || "testnet";
  const key = fs.readFileSync(path.join(__dirname, "..", ".deployer.key"), "utf8").trim();
  const address = new ethers.Wallet(key).address;
  const expected = ethers.getCreateAddress({ from: address, nonce: 0 });
  console.log(`deployer ${address} | its first transaction would create ${expected}`);
  for (const rpc of RPCS[name]) {
    try {
      const p = new ethers.JsonRpcProvider(rpc);
      const [latest, pending, balance, code] = await Promise.all([p.getTransactionCount(address, "latest"), p.getTransactionCount(address, "pending"), p.getBalance(address), p.getCode(expected)]);
      console.log(`${rpc}: nonce ${latest} (pending ${pending}) | balance ${ethers.formatEther(balance)} BNB | code at ${expected}: ${(code.length - 2) / 2} bytes`);
    } catch (e) { console.log(`${rpc}: ${e.shortMessage || e.message}`); }
  }
}
main().catch((e) => { console.error(e.shortMessage || e); process.exitCode = 1; });
