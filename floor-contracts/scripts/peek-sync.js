// Read-only: shows what a `sync` on a token would collect right now. Nothing is sent; the call
// runs against live state with eth_call.
//
//   NET=mainnet npx hardhat run scripts/peek-sync.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const RPCS = { mainnet: "https://bsc-rpc.publicnode.com", testnet: "https://bsc-testnet-rpc.publicnode.com" };
const PEEK = ethers.getAddress("0x00000000000000000000000000000000f100f1ee");

async function main() {
  const name = process.env.NET || "testnet";
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), "utf8"));
  const token = process.env.TOKEN || dep.launched[dep.launched.length - 1].token;
  const peek = await ethers.getContractFactory("PeekSync");
  const code = (await hre.artifacts.readArtifact("PeekSync")).deployedBytecode;
  const body = { jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: PEEK, data: peek.interface.encodeFunctionData("peek", [dep.floorlab, token]), gas: ethers.toBeHex(10_000_000) }, "latest", { [PEEK]: { code } }] };
  const res = await (await fetch(RPCS[name], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (res.error) { console.log("sync would revert:", res.error.message, res.error.data || ""); process.exitCode = 1; return; }
  const r = peek.interface.decodeFunctionResult("peek", res.result);
  const f = (x) => ethers.formatEther(x);
  console.log(`token ${token}: a sync now would not revert`);
  console.log(`  platform fees   ${f(r.platformBefore)} -> ${f(r.platformAfter)} BNB`);
  console.log(`  creator fees    ${f(r.creatorBefore)} -> ${f(r.creatorAfter)} BNB`);
  console.log(`  BNB for the floor (not yet in the wall)  ${f(r.idleBefore)} -> ${f(r.idleAfter)} BNB`);
  console.log(`  fee tokens still to be sold  ${Number(f(r.feeTokensAfter)).toLocaleString("en-US", { maximumFractionDigits: 0 })}`);
  console.log(`  floor step after  ${r.rungAfter}`);
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
