// Read-only: lists every swap in a token's PancakeSwap Infinity pool, including trades that did
// not go through the launchpad.
//
//   NET=mainnet TOKEN=0x... npx hardhat run scripts/pool-swaps.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const RPCS = { mainnet: "https://bsc-rpc.publicnode.com", testnet: "https://bsc-testnet-rpc.publicnode.com" };
const ABI = ["event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee, uint16 protocolFee)"];

async function main() {
  const name = process.env.NET || "testnet";
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), "utf8"));
  const rec = dep.launched.find((t) => !process.env.TOKEN || t.token.toLowerCase() === process.env.TOKEN.toLowerCase());
  const provider = new ethers.JsonRpcProvider(RPCS[name]);
  const manager = new ethers.Contract(dep.manager, ABI, provider);
  const latest = await provider.getBlockNumber();
  let logs = [];
  for (let a = rec.block; a <= latest; a += 5000) logs = logs.concat(await manager.queryFilter(manager.filters.Swap(rec.poolId), a, Math.min(a + 4999, latest)));
  let bought = 0n, sold = 0n;
  console.log(`${logs.length} swaps in the ${rec.symbol} pool since launch (block ${rec.block} to ${latest})`);
  for (const l of logs) {
    const a0 = l.args.amount0, a1 = l.args.amount1;
    // currency0 is BNB. From the swapper's side, a negative amount is what they paid in.
    const isBuy = a0 < 0n;
    const bnb = isBuy ? -a0 : a0, tokens = isBuy ? a1 : -a1;
    if (isBuy) bought += bnb; else sold += bnb;
    const tx = await provider.getTransaction(l.transactionHash);
    console.log(`  block ${l.blockNumber} ${isBuy ? "BUY " : "SELL"} ${ethers.formatEther(bnb)} BNB for ${Number(ethers.formatEther(tokens)).toLocaleString("en-US", { maximumFractionDigits: 0 })} ${rec.symbol} | wallet ${tx.from} | via ${l.args.sender} | fee ${Number(l.args.fee) / 10000}%`);
  }
  console.log(`total bought ${ethers.formatEther(bought)} BNB | total paid out on sells ${ethers.formatEther(sold)} BNB`);
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
