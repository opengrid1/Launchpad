import { ethers, network } from "hardhat";
import { writeFileSync } from "fs";
import { INK, deployStack, readFeedUsd8 } from "./pad-lib";

// Prepares a fork of Ink for a run of the keeper cron function (pad-keeper/api/keeper.js):
// deploys the stack, has the admin make account #1 the Furnace keeper, launches the
// platform coin and another coin, and trades so platform fees are waiting.
//
//   FORK=1 INK_FORK_BLOCK=<n> npx hardhat --config hardhat.config.pad.ts node --port 8546
//   npx hardhat --config hardhat.config.pad.ts run scripts/pad-keeper-rehearsal.ts --network inkfork
async function main() {
  const [deployer, keeper, creator, alice] = await ethers.getSigners();
  await network.provider.send("evm_mine", []);
  const feed = await readFeedUsd8(INK.ethUsdFeed);
  const s = await deployStack({
    poolManager: INK.poolManager, weth: INK.weth, wethFeed: INK.ethUsdFeed, wethUsd8: feed, admin: INK.admin, attester: INK.admin,
    startMcapUsd8: 5000n * 10n ** 8n, launchFee: 0n, platformBps: 2000, swapRouter: ethers.ZeroAddress,
  });
  const { factory, router, furnace } = s.contracts;
  const adminAddr = ethers.getAddress(INK.admin);
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [adminAddr] });
  await network.provider.send("hardhat_setBalance", [adminAddr, "0x56BC75E2D63100000"]);
  const admin = await ethers.getSigner(adminAddr);

  const p = (name: string, symbol: string) => ({
    name, symbol, metadataURI: "", quote: ethers.getAddress(INK.weth), markets: [], modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0,
    snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0, sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
  });
  await (await factory.connect(creator).launch(p("Official", "OFF"))).wait();
  await (await factory.connect(creator).launch(p("Other", "OTH"))).wait();
  const official = await factory.allTokens(0);
  const other = await factory.allTokens(1);
  await (await furnace.connect(admin).setKeeper(keeper.address)).wait();
  await (await furnace.connect(admin).setTarget(s.addresses.router, official)).wait();
  await (await router.connect(alice).buy(other, 0, alice.address, { value: ethers.parseEther("2") })).wait();
  await (await router.connect(alice).buy(official, 0, alice.address, { value: ethers.parseEther("0.5") })).wait();

  const out = { furnace: s.addresses.furnace, factory: s.addresses.factory, official, other, keeper: keeper.address };
  writeFileSync(process.env.REHEARSAL_OUT ?? "/tmp/pad-keeper-rehearsal.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out));
}
main().catch((e) => { console.error(e); process.exit(1); });
