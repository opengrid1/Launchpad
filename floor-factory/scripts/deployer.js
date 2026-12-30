// Creates the deployer wallet if there is none yet, and prints its address, its balance and what
// the deployment is expected to cost. The key is written to .deployer.key, which is not committed,
// and is never printed. The deployer only pays gas; it gets no role in the contract.
//
//   NET=mainnet ADMIN=0x... OPENING_CAP_USD=5000 START_TICK=183360 npx hardhat run scripts/deployer.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const NETS = {
  mainnet: { rpc: "https://bsc-rpc.publicnode.com", vault: "0x238a358808379702088667322f80aC48bAd5e6c4", manager: "0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b" },
  testnet: { rpc: "https://bsc-testnet-rpc.publicnode.com", vault: "0x2CdB3EC82EE13d341Dc6E73637BE0Eab79cb79dD", manager: "0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4" },
};
const FACTORY = ethers.getAddress("0xca5f000000000000000000000000000000000000");

async function main() {
  const name = process.env.NET || "testnet";
  const net = NETS[name];
  const file = path.join(__dirname, "..", ".deployer.key");
  if (!fs.existsSync(file)) fs.writeFileSync(file, ethers.Wallet.createRandom().privateKey + "\n", { mode: 0o600 });
  const provider = new ethers.JsonRpcProvider(net.rpc);
  const deployer = new ethers.Wallet(fs.readFileSync(file, "utf8").trim(), provider);
  const balance = await provider.getBalance(deployer.address);
  console.log(`deployer address ${deployer.address}`);
  console.log(`balance on ${name}  ${ethers.formatEther(balance)} BNB`);

  const admin = ethers.getAddress(process.env.ADMIN);
  const F = await ethers.getContractFactory("FloorFactory");
  const tx = await F.getDeployTransaction(net.vault, net.manager, FACTORY, Number(process.env.START_TICK), admin, admin);
  let gas;
  try { gas = await provider.estimateGas({ from: deployer.address, data: tx.data }); } catch (e) { gas = null; console.log("estimateGas on the live network failed:", e.shortMessage || e.message); }
  const { gasPrice } = await provider.getFeeData();
  if (gas) {
    const cost = gas * gasPrice;
    console.log(`deploy gas ${gas} at ${ethers.formatUnits(gasPrice, "gwei")} gwei = ${ethers.formatEther(cost)} BNB`);
    console.log(`enough to deploy now: ${balance >= cost}`);
  }
}
main().catch((e) => { console.error(e.shortMessage || e); process.exitCode = 1; });
