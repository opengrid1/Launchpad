// Launches one token on a pad deployment the way Launchlab's form does: paired with ETH, the snipe tax on
// (90% falling to nothing over ten seconds), and every other option off. Then it reads the token back.
//
//   PAD_RECORD=deployments/inklab-pad.lab-test.json TOKEN_NAME="Launchlab Test" TOKEN_SYMBOL=LTEST \
//     npx hardhat --config hardhat.config.pad.ts run scripts/launch-pad-token.ts --network inklab
import { ethers, network } from "hardhat";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

const M_ANTI_SNIPE = 1 << 0;

async function main() {
  const file = join(__dirname, "..", process.env.PAD_RECORD ?? "deployments/inklab-pad.lab-test.json");
  const record = JSON.parse(readFileSync(file, "utf8"));
  const c = record.contracts;
  // a rehearsal on a fork: reads at the fork's own block fail until the local chain has a block of its own
  if (network.name === "hardhat") await network.provider.send("evm_mine");
  const [me] = await ethers.getSigners();
  const factory = await ethers.getContractAt("PadFactory", c.factory);
  const router = await ethers.getContractAt("PadRouter", c.router);
  const name = process.env.TOKEN_NAME ?? "Launchlab Test";
  const symbol = process.env.TOKEN_SYMBOL ?? "LTEST";
  const meta = { description: process.env.TOKEN_ABOUT ?? "A test token on Launchlab's test contracts. It has no value." };
  const metadataURI = "data:application/json;base64," + Buffer.from(JSON.stringify(meta), "utf8").toString("base64");

  const params = {
    name, symbol, metadataURI, quote: c.weth, markets: [],
    modules: M_ANTI_SNIPE, hookTaxBps: Number(process.env.CREATOR_FEE_BPS ?? "0"), dynMaxBps: 0, dynSigmaBps: 0,
    snipeBps: 9000, snipeWindow: 10, maxTxBps: 0, maxTxLiftTicks: 0,
    sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
  };
  const fee: bigint = await factory.LAUNCH_FEE();
  console.log("launching", name, "$" + symbol, "from", me.address, "on factory", c.factory, "| launch fee", ethers.formatEther(fee), "ETH");
  const tx = await factory.launch(params, { value: fee });
  const rc = await tx.wait();
  const ev = rc!.logs.map((l: any) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e && e.name === "Launched");
  const token: string = ev!.args.token;
  // a public RPC answers from more than one node, and one of them may not have the new block yet
  if (network.name !== "hardhat") await new Promise((r) => setTimeout(r, 6000));
  const coin = await ethers.getContractAt("PadCoinPlus", token);
  const block = await ethers.provider.getBlock(rc!.blockNumber);
  console.log("token", token);
  console.log("tx", tx.hash, "| block", rc!.blockNumber, "| gas", rc!.gasUsed.toString());
  console.log("name", await coin.name(), "| symbol", await coin.symbol(), "| supply", ethers.formatEther(await coin.totalSupply()));
  const unlock = Number(await factory.lpUnlockAt(token));
  console.log("liquidity unlocks at", unlock, "| launched at", block!.timestamp, "| locked for", unlock - block!.timestamp, "seconds");
  // what a small buy would give, without making one: the pool answers and the trade goes through
  try {
    const out: bigint = await router.buy.staticCall(token, 0, me.address, { value: ethers.parseEther("0.0001") });
    console.log("a buy of 0.0001 ETH would give", ethers.formatEther(out), symbol, "(not made)");
  } catch (e: any) {
    console.log("a trial buy could not be simulated:", String(e?.shortMessage ?? e).slice(0, 140));
  }
  record.testTokens = [...(record.testTokens ?? []), { name, symbol, token, tx: tx.hash, block: rc!.blockNumber }];
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  console.log("recorded in", file);
}

main().catch((e) => { console.error(e); process.exit(1); });
