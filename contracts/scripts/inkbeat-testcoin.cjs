/* eslint-disable no-console */
// Launches a test coin on Inkbeat and trades it a little, so the site and the tick bot have something real to
// show: a launch with a first buy, a second buy once the launch fee has fallen, and a sale of half. It sends no
// tick: that is the bot's job, and this is how to see that the bot does it. The coin stays on chain and is
// recorded in deployments/ink-inkbeat.json as `testCoin`.
//   RPC_URL=https://rpc-gel.inkonchain.com PRIVATE_KEY=... [FIRST_ETH=0.0003] [BUY_ETH=0.0004] node scripts/inkbeat-testcoin.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const depFile = (process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json"));
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  if (dep.testCoin) throw new Error(`a test coin is already recorded: ${dep.testCoin.address}`);
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const hook = new ethers.Contract(dep.contracts.hook, art("InkbeatHook").abi, wallet);
  const factory = new ethers.Contract(dep.contracts.factory, art("InkbeatFactory").abi, wallet);
  const router = new ethers.Contract(dep.contracts.router, art("InkbeatRouter").abi, wallet);
  const eth = ethers.formatEther, start = await provider.getBalance(wallet.address);
  console.log("wallet", wallet.address, "balance", eth(start));
  let nonce = await provider.getTransactionCount(wallet.address, "pending");
  const send = async (what, c, fn, args, extra = {}) => {
    const res = await wallet.sendTransaction({ to: c.target, data: c.interface.encodeFunctionData(fn, args), nonce: nonce++, ...extra });
    const rc = await res.wait(1, 120_000);
    if (!rc || rc.status !== 1) throw new Error(`${what} failed: ${res.hash}`);
    console.log(" ", what, rc.hash, "gas", rc.gasUsed.toString());
    return rc;
  };
  const logs = (rc, c) => rc.logs.filter((l) => l.address.toLowerCase() === c.target.toLowerCase()).map((l) => { try { return c.interface.parseLog(l); } catch { return null; } }).filter(Boolean);

  const first = ethers.parseEther(process.env.FIRST_ETH ?? "0.0003");
  const p = { name: "Inkbeat Test", symbol: "IBTEST", metadataURI: JSON.stringify({ description: "A test coin of the Inkbeat launchpad, launched to check the site and the tick bot. It is not a coin to buy.", image: "", x: "", website: "", telegram: "" }), pair: ethers.ZeroAddress, taxBps: 200 };
  const made = await send("launch with a first buy", factory, "launch", [p, ethers.hexlify(ethers.randomBytes(32)), "0x"], { value: first, gasLimit: 3_500_000n });
  const token = logs(made, factory).find((e) => e.name === "Launched").args.token;
  dep.testCoin = { name: p.name, symbol: p.symbol, address: token, tx: made.hash, block: made.blockNumber, creator: wallet.address, note: "test launch (2% fee), shown on the site" };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  const coin = new ethers.Contract(token, art("InkbeatToken").abi, wallet);
  console.log("test coin", token, "| first buy gave", eth(await coin.balanceOf(wallet.address)), "coins");

  console.log("  waiting 25 s for the launch fee to fall");
  await sleep(25_000);
  const value = ethers.parseEther(process.env.BUY_ETH ?? "0.0004");
  const bought = await send("buy", router, "buy", [token, "0x", 0], { value, gasLimit: 1_200_000n });
  const fee = logs(bought, hook).find((e) => e.name === "FeeTaken").args;
  console.log("    paid", eth(value), "ETH; fee", eth(fee.fee + fee.extra), "(surcharge", eth(fee.extra) + ")");

  const half = ((await coin.balanceOf(wallet.address)) / 2n);
  await send("approve", coin, "approve", [router.target, half], { gasLimit: 100_000n });
  const sold = await send("sell half", router, "sell", [token, half, "0x", 0], { gasLimit: 1_500_000n });
  console.log("    sold", eth(half), "coins for", eth(logs(sold, router).find((e) => e.name === "Sold").args.ethOut), "ETH");

  await sleep(5_000);
  const [r, coinValue] = await hook.reserveOf(token);
  const [due, apart] = await hook.nextTick(token);
  console.log("reserve:", eth(r.cash), "ETH,", eth(r.coins), "coins worth", eth(coinValue), "ETH; burn budget", eth(r.burnBudget), "| ticks so far", r.ticks.toString());
  console.log("next tick due at", due.toString(), "every", apart.toString(), "s | this cost the wallet", eth(start - (await provider.getBalance(wallet.address))), "ETH; it still holds", eth(await coin.balanceOf(wallet.address)), "coins");
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
