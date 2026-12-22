/* eslint-disable no-console */
// The creator's buyback and burn for the official coin: claim the creator's share of the trade fees, buy the coin
// with exactly what was claimed, and burn every coin the wallet then holds. Three transactions from the creator's
// wallet; none of it can be undone.
//   RPC_URL=... PRIVATE_KEY=<the creator's key> [DEPLOY_FILE=...] node scripts/inkbeat-buyback-burn.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const dep = JSON.parse(fs.readFileSync(process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json"), "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider), eth = ethers.formatEther;
  const token = dep.officialCoin.address;
  const coin = new ethers.Contract(token, art("InkbeatToken").abi, wallet);
  const router = new ethers.Contract(dep.contracts.router, art("InkbeatRouter").abi, wallet);
  if ((await coin.creator()).toLowerCase() !== wallet.address.toLowerCase()) throw new Error("this wallet is not the coin's creator");
  const due = await coin.creatorFees(), supply0 = await coin.totalSupply();
  console.log("creator", wallet.address, "| fees to claim", eth(due), "ETH | supply", eth(supply0));
  if (due === 0n) return console.log("nothing to claim");

  // 1. Claim. The coin is paired with ETH, so the fees arrive as ETH.
  const claimed = await (await coin.claimCreatorFees(true, 0, "0x", { gasLimit: 300_000n })).wait(1, 120_000);
  const got = claimed.logs.map((l) => { try { return coin.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "CreatorFeesClaimed").args.amount;
  console.log("claimed", eth(got), "ETH:", claimed.hash);
  await sleep(4000);

  // 2. Buy the coin with exactly what was claimed.
  const bought = await (await router.buy(token, "0x", 0, { value: got, gasLimit: 1_500_000n })).wait(1, 120_000);
  const out = bought.logs.map((l) => { try { return router.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Bought").args.coinOut;
  console.log("bought", eth(out), "coins with it:", bought.hash);
  await sleep(4000);

  // 3. Burn everything the wallet holds of the coin.
  const held = await coin.balanceOf(wallet.address);
  const burned = await (await coin.burn(held, { gasLimit: 120_000n })).wait(1, 120_000);
  await sleep(5000);
  const supply1 = await coin.totalSupply();
  console.log("burned", eth(held), "coins:", burned.hash);
  console.log("supply now", eth(supply1), "| wallet holds", eth(await coin.balanceOf(wallet.address)), "coins and", eth(await provider.getBalance(wallet.address)), "ETH");
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
