/* eslint-disable no-console */
// A small real run of Inkbeat on Ink: launch a test coin, buy a little, sell it all (caught by the reserve only
// if it moves the price 1.5%, which takes about 0.02 ETH on a fresh pool), and send a tick. Everything it reports comes from the transactions' own events. The coin it launches
// stays on chain; its address is added to deployments/ink-inkbeat.json as `testCoin` so the site can leave it out.
//   RPC_URL=https://rpc-gel.inkonchain.com PRIVATE_KEY=... [BUY_ETH=0.0004] node scripts/inkbeat-smoke.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (rel, name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", rel, `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const depFile = path.join(__dirname, "..", "deployments", "ink-inkbeat.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const hook = new ethers.Contract(dep.contracts.hook, art("v4/inkbeat", "InkbeatHook").abi, wallet);
  const factory = new ethers.Contract(dep.contracts.factory, art("v4/inkbeat", "InkbeatFactory").abi, wallet);
  const router = new ethers.Contract(dep.contracts.router, art("v4/inkbeat", "InkbeatRouter").abi, wallet);
  const coinAbi = art("v4/inkbeat", "InkbeatToken").abi;
  const start = await provider.getBalance(wallet.address);
  console.log("wallet", wallet.address, "balance", ethers.formatEther(start));
  let nonce = await provider.getTransactionCount(wallet.address, "pending");
  const send = async (what, tx) => {
    const res = await wallet.sendTransaction({ ...tx, nonce: nonce++ });
    const rc = await res.wait(1, 120_000);
    if (!rc || rc.status !== 1) throw new Error(`${what} failed: ${res.hash}`);
    console.log(" ", what, rc.hash, "gas", rc.gasUsed.toString());
    return rc;
  };
  const logs = (rc, c) => rc.logs.filter((l) => l.address.toLowerCase() === c.target.toLowerCase()).map((l) => { try { return c.interface.parseLog(l); } catch { return null; } }).filter(Boolean);
  const call = (c, fn, args, extra = {}) => ({ to: c.target, data: c.interface.encodeFunctionData(fn, args), ...extra });
  const eth = ethers.formatEther;

  // 1. Launch, with no first buy.
  let token = dep.testCoin?.address;
  if (!token) {
    const p = { name: "Inkbeat Test", symbol: "IBTEST", metadataURI: JSON.stringify({ description: "A test launch of the Inkbeat contracts. Not a coin to buy." }), pair: ethers.ZeroAddress, taxBps: 200 };
    const rc = await send("launch", call(factory, "launch", [p, ethers.hexlify(ethers.randomBytes(32)), "0x"], { gasLimit: 3_500_000n }));
    token = logs(rc, factory).find((e) => e.name === "Launched").args.token;
    dep.testCoin = { name: p.name, symbol: p.symbol, address: token, tx: rc.hash, block: rc.blockNumber, note: "test launch (2% fee), left out of the site" };
    fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  }
  const coin = new ethers.Contract(token, coinAbi, wallet);
  console.log("test coin", token);

  // 2. Past the anti-snipe fee (99% falling to the coin's fee over 20 seconds).
  console.log("  waiting 25 s for the launch fee to fall");
  await sleep(25_000);

  // 3. Buy.
  const value = ethers.parseEther(process.env.BUY_ETH ?? "0.0004");
  const bought = await send("buy", call(router, "buy", [token, "0x", 0], { value, gasLimit: 1_200_000n }));
  const fee = logs(bought, hook).find((e) => e.name === "FeeTaken").args;
  const got = logs(bought, router).find((e) => e.name === "Bought").args.coinOut;
  console.log("    paid", eth(value), "ETH for", eth(got), "coins; fee", eth(fee.fee + fee.extra), "of which to the reserve", eth(fee.toReserve), "and to its burn budget", eth(fee.toBurnBudget));
  if (fee.extra !== 0n) throw new Error("the launch surcharge was still on");
  const expectFee = (value * 200n) / 10_000n;
  if (fee.fee !== expectFee || fee.toReserve + fee.toBurnBudget !== (expectFee * 7_500n) / 10_000n) throw new Error("the fee is not 2% with 75% kept");

  // 4. Sell everything.
  await send("approve", call(coin, "approve", [router.target, got], { gasLimit: 100_000n }));
  const sold = await send("sell", call(router, "sell", [token, got, "0x", 0], { gasLimit: 1_500_000n }));
  const caught = logs(sold, hook).find((e) => e.name === "Caught"), burned = logs(sold, hook).find((e) => e.name === "Burned");
  const out = logs(sold, router).find((e) => e.name === "Sold").args;
  console.log("    sold for", eth(out.ethOut), "ETH");
  // A sale this small on a fresh pool moves the price far less than 1.5%, and is rightly left alone.
  if (!caught) console.log("    not caught: the sale moved the price less than 1.5%");
  else console.log("    caught: price fell", Number(caught.args.fellBps) / 100 + "%; the reserve bought", eth(caught.args.coinsBought), "coins for", eth(caught.args.pairSpent), "ETH");
  if (burned) console.log("    burned:", eth(burned.args.pairSpent), "ETH of budget bought", eth(burned.args.coinsBought), "coins;", eth(burned.args.burned), "destroyed in this transaction");

  // 5. A tick, from this wallet as anyone.
  const ticked = await send("tick", call(hook, "tick", [token], { gasLimit: 900_000n }));
  const t = logs(ticked, hook).find((e) => e.name === "Ticked"), refund = logs(ticked, hook).find((e) => e.name === "TickRefunded");
  console.log("    tick:", t ? `${t.args.buy ? "bought" : "sold"} ${eth(t.args.coinAmount)} coins for ${eth(t.args.pairAmount)} ETH` : "no trade (the reserve had nothing that size to trade)", "| refund", refund ? eth(refund.args.amount) + " ETH" : "none");

  await sleep(6_000);
  const [r, coinValue] = await hook.reserveOf(token);
  const end = await provider.getBalance(wallet.address);
  console.log("reserve now:", eth(r.cash), "ETH,", eth(r.coins), "coins worth", eth(coinValue), "ETH; burn budget", eth(r.burnBudget), "| supply", eth(await coin.totalSupply()));
  console.log("this run cost the wallet", eth(start - end), "ETH in all (fees, the price it moved, and gas)");
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
