/* eslint-disable no-console */
// A real test launch of an LP coin on Base: launch with a first position,
// wait out the 20 s launch window, buy a second position, claim its rewards
// after a sell, and exit it to ETH. Records the coin as `testCoin`.
//   DEPLOY_FILE=deployments/base-lp.json RPC_URL=... PRIVATE_KEY=... node scripts/test-launch-lp.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
// The record says which set it is: Reservo's contracts (X Layer, paid in OKB) or the Eqty LP ones (Base, paid in ETH).
const art = (n, dep) => { const r = dep.set === "Reservo"; const name = r ? n.replace("EqtyLp", "Reservo") : n; return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", r ? "v4/reservo" : "v4/lp", `${name}.sol`, `${name}.json`))).abi; };
(async () => {
  const depFile = process.env.DEPLOY_FILE; const dep = JSON.parse(fs.readFileSync(depFile));
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
  const wallet = new ethers.NonceManager(new ethers.Wallet(process.env.PRIVATE_KEY, provider)); const me = await wallet.getAddress();
  const hook = new ethers.Contract(dep.contracts.hook, art("EqtyLpHook", dep), wallet);
  const fees = async () => { const base = (await provider.getBlock("latest")).baseFeePerGas; const tip = ethers.parseUnits(process.env.TIP_GWEI ?? (dep.set === "Reservo" ? "0.001" : "0.002"), "gwei"); return { maxFeePerGas: base * 2n + tip, maxPriorityFeePerGas: tip }; };
  const far = () => Math.floor(Date.now() / 1000) + 1200;
  console.log("wallet", me, "ETH", ethers.formatEther(await provider.getBalance(me)));
  const name = process.env.COIN_NAME ?? (dep.set === "Reservo" ? "Reservo Test" : "Eqty LP Inu"), symbol = process.env.COIN_SYMBOL ?? (dep.set === "Reservo" ? "RTEST" : "LPINU");
  const uri = JSON.stringify({ description: process.env.DESCRIPTION ?? "Test launch of an LP coin. Not an official coin." });
  const first = ethers.parseEther(process.env.FIRST_BUY_ETH ?? "0.0002");
  const n = await hook.coinCount();
  const est = await hook.launch.estimateGas(name, symbol, uri, 0, { value: first });
  const rc = await (await hook.launch(name, symbol, uri, 0, { value: first, gasLimit: est * 13n / 10n, ...(await fees()) })).wait();
  const coin = await hook.allCoins(n);
  console.log("launched", coin, "tx", rc.hash, "block", rc.blockNumber, "gas", rc.gasUsed.toString());
  dep.testCoin = { name, symbol, address: coin, block: rc.blockNumber, tx: rc.hash, note: "test launch, hidden from the feed" };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
  const firstId = (await new ethers.Contract(dep.contracts.positions, art("EqtyLpPositions", dep), provider).idsOf(me)).at(-1);
  console.log("first position", firstId.toString(), "value", (await hook.positionValue(firstId)).map(String).join(" "));

  console.log("waiting out the 20 s launch window..."); await new Promise((r) => setTimeout(r, 26_000));
  const buy = ethers.parseEther(process.env.BUY_ETH ?? "0.0002");
  const brc = await (await hook.buy(coin, me, 0, far(), { value: buy, gasLimit: 900_000, ...(await fees()) })).wait();
  const ev = brc.logs.map((l) => { try { return hook.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "Bought");
  const id = ev.args.id;
  console.log("bought position", id.toString(), "swapped", ethers.formatEther(ev.args.ethSwapped), "refund", ev.args.refund.toString(), "wei, gas", brc.gasUsed.toString());
  console.log("first position's reward from that buy:", ethers.formatEther(await hook.pendingReward(firstId)), "ETH");
  // exit the second position to ETH (its coins are sold: a sell that pays the first position)
  const e0 = await provider.getBalance(me);
  const xrc = await (await hook.exit(id, true, 0, 0, far(), { gasLimit: 900_000, ...(await fees()) })).wait();
  const back = (await provider.getBalance(me)) - e0 + xrc.gasUsed * xrc.gasPrice;
  console.log("exited", id.toString(), "to ETH: got", ethers.formatEther(back), "gas", xrc.gasUsed.toString());
  const reward = await hook.pendingReward(firstId);
  console.log("first position reward now", ethers.formatEther(reward));
  if (reward > 0n) { const crc = await (await hook.claim(firstId, { gasLimit: 200_000, ...(await fees()) })).wait(); console.log("claimed", ethers.formatEther(reward), "tx", crc.hash); }
  console.log("platform fees", ethers.formatEther(await hook.platformFees()), "wallet ETH left", ethers.formatEther(await provider.getBalance(me)));
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
