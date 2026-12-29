// Read-only: reads a deployed Floorlab's settings from the chain, finds the transaction that
// created it, and writes deployments/bnb-<net>.json.
//
//   NET=mainnet FLOORLAB=0x... npx hardhat run scripts/readback.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const NETS = {
  mainnet: { rpc: "https://bsc-rpc.publicnode.com", explorer: "https://bscscan.com" },
  testnet: { rpc: "https://bsc-testnet-rpc.publicnode.com", explorer: "https://testnet.bscscan.com" },
};

async function main() {
  const name = process.env.NET || "testnet";
  const net = NETS[name];
  const provider = new ethers.JsonRpcProvider(net.rpc);
  const address = ethers.getAddress(process.env.FLOORLAB);
  const pad = (await ethers.getContractFactory("Floorlab")).attach(address).connect(provider);
  const local = (await hre.artifacts.readArtifact("Floorlab")).deployedBytecode;
  const code = await provider.getCode(address);
  const settings = {
    admin: await pad.admin(), feeRecipient: await pad.feeRecipient(), vault: await pad.vault(), manager: await pad.manager(), factory: await pad.factory(),
    startTick: Number(await pad.startTick()), lpFee: Number(await pad.LP_FEE()), hookBitmap: Number(await pad.getHooksRegistrationBitmap()),
    launchesPaused: await pad.launchesPaused(), lpLock: Number(await pad.lpLock()), tokens: Number(await pad.count()), fees: (await pad.fees()).toString(),
  };
  // The deployer's nonce went from 0 to 1 in the block that holds the creating transaction.
  let creation = null;
  const deployer = process.env.DEPLOYER && ethers.getAddress(process.env.DEPLOYER);
  if (deployer) {
    let hi = await provider.getBlockNumber(), lo = hi - 20000;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((await provider.getTransactionCount(deployer, mid)) >= 1) hi = mid; else lo = mid + 1; }
    const block = await provider.getBlock(lo, true);
    const tx = block.prefetchedTransactions.find((t) => t.from === deployer && t.to === null);
    if (tx) { const rc = await provider.getTransactionReceipt(tx.hash); creation = { deployTx: tx.hash, block: lo, timestamp: new Date(block.timestamp * 1000).toISOString(), gasUsed: rc.gasUsed.toString(), status: rc.status, created: rc.contractAddress }; }
  }
  const out = { network: name, chainId: Number((await provider.getNetwork()).chainId), floorlab: address, codeBytes: (code.length - 2) / 2, deployer, ...creation, ...settings };
  // Immutables differ between a local build and the deployed code, so compare sizes, not bytes.
  console.log(`code on chain ${out.codeBytes} bytes | local build ${(local.length - 2) / 2} bytes`);
  console.log(JSON.stringify(out, null, 1));
  console.log(`${net.explorer}/address/${address}`);
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), JSON.stringify(out, null, 2) + "\n");
}
main().catch((e) => { console.error(e.shortMessage || e); process.exitCode = 1; });
