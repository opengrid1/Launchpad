// Read-only: prints a launched token's pool state and recent trades.
//
//   NET=mainnet TOKEN=0x... npx hardhat run scripts/token-state.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const RPCS = { mainnet: "https://bsc-rpc.publicnode.com", testnet: "https://bsc-testnet-rpc.publicnode.com" };

async function main() {
  const name = process.env.NET || "testnet";
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), "utf8"));
  const provider = new ethers.JsonRpcProvider(RPCS[name]);
  const pad = (await ethers.getContractFactory("Floorlab")).attach(dep.floorlab).connect(provider);
  const token = ethers.getAddress(process.env.TOKEN || dep.launched[dep.launched.length - 1].token);
  const [p, sqrtPrice] = await pad.state(token);
  const Q96 = 2n ** 96n;
  const capBnb = (10n ** 27n * Q96 * Q96) / (sqrtPrice * sqrtPrice);
  const erc = new ethers.Contract(token, ["function balanceOf(address) view returns (uint256)"], provider);
  const held = 10n ** 27n - (await erc.balanceOf(dep.vault)) - (await erc.balanceOf(dep.floorlab));
  const latest = await provider.getBlockNumber();
  const from = dep.launched.find((t) => t.token === token)?.block ?? latest - 5000;
  let trades = [];
  for (let a = from; a <= latest; a += 5000) trades = trades.concat(await pad.queryFilter(pad.filters.Trade(token), a, Math.min(a + 4999, latest)));
  console.log(`token ${token}`);
  console.log(`market cap ${ethers.formatEther(capBnb)} BNB | floor step ${p.rung} | held outside the pool ${ethers.formatEther(held)} tokens`);
  console.log(`platform fees ${ethers.formatEther(await pad.fees())} BNB | creator fees ${ethers.formatEther(p.creatorFunds)} BNB | trades through the launchpad: ${trades.length}`);
  for (const t of trades.slice(-10)) console.log(`  ${t.args.isBuy ? "buy " : "sell"} ${ethers.formatEther(t.args.eth)} BNB by ${t.args.user} in block ${t.blockNumber}`);
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
