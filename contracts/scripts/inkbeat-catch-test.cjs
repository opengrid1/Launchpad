/* eslint-disable no-console */
// Steps of a real test of catch, burn and release on Ink, on the test coin, from the wallet that holds it.
// A catch needs a price that has stood for a while, so the steps are run half an hour apart:
//   node scripts/inkbeat-catch-test.cjs buy 0.022     lift the price about 2%
//   node scripts/inkbeat-catch-test.cjs state         the reserve, its reference prices and the price now
//   node scripts/inkbeat-catch-test.cjs sell          sell every coin the wallet holds: a fall of more than 1.5%
// Needs RPC_URL and PRIVATE_KEY (not for `state`). Reports what the hook's own events say happened.
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));
const eth = ethers.formatEther;

(async () => {
  const [step, amount] = process.argv.slice(2);
  const dep = JSON.parse(fs.readFileSync((process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json")), "utf8"));
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL ?? "https://rpc-gel.inkonchain.com", undefined, { staticNetwork: true, batchMaxCount: 1 });
  const signer = process.env.PRIVATE_KEY ? new ethers.Wallet(process.env.PRIVATE_KEY, provider) : provider;
  const hook = new ethers.Contract(dep.contracts.hook, art("InkbeatHook").abi, signer);
  const router = new ethers.Contract(dep.contracts.router, art("InkbeatRouter").abi, signer);
  const token = dep.testCoin.address, coin = new ethers.Contract(token, art("InkbeatToken").abi, signer);
  // The coin's price in ETH at a sqrt price of its pool (ETH is the pool's first currency).
  const price = (sqrt) => { const s = Number(sqrt) / 2 ** 96; return 1 / (s * s); };
  const state = async (label) => {
    const [[r, coinValue], [sqrt]] = await Promise.all([hook.reserveOf(token), hook.sqrtPriceOf(token)]);
    const p = price(sqrt), lo = price(r.refLo), hi = price(r.refHi);
    console.log(`${label}: price ${(p * 1e9).toFixed(5)} gwei a coin | low reference ${((lo / p - 1) * 100).toFixed(3)}% from it, high reference ${((hi / p - 1) * 100).toFixed(3)}%`);
    console.log(`  reserve ${eth(r.cash)} ETH + ${eth(r.coins)} coins (worth ${eth(coinValue)} ETH) | burn budget ${eth(r.burnBudget)} | ticks ${r.ticks} | last catch ${Number(r.caughtAt) ? new Date(Number(r.caughtAt) * 1000).toISOString().slice(11, 19) : "never"} | supply ${eth(await coin.totalSupply())}`);
    return { p, r };
  };
  const events = (rc) => rc.logs.filter((l) => l.address.toLowerCase() === dep.contracts.hook.toLowerCase()).map((l) => hook.interface.parseLog(l)).filter(Boolean);
  const report = (rc) => {
    for (const e of events(rc)) {
      if (e.name === "Caught") console.log(`  CATCH: the price had fallen ${Number(e.args.fellBps) / 100}%; the reserve spent ${eth(e.args.pairSpent)} ETH and bought ${eth(e.args.coinsBought)} coins`);
      if (e.name === "Burned") console.log(`  BURN: ${eth(e.args.pairSpent)} ETH of the budget bought ${eth(e.args.coinsBought)} coins; ${eth(e.args.burned)} destroyed in this transaction`);
      if (e.name === "Released") console.log(`  RELEASE: the reserve sold ${eth(e.args.coinsSold)} coins for ${eth(e.args.pairReceived)} ETH`);
      if (e.name === "FeeTaken") console.log(`  fee ${eth(e.args.fee)} ETH: ${eth(e.args.toReserve)} to the reserve, ${eth(e.args.toBurnBudget)} to its burn budget`);
    }
  };

  if (step === "state") return void (await state("now"));
  if (!process.env.PRIVATE_KEY) throw new Error("PRIVATE_KEY is required");
  const before = await state("before");
  if (step === "buy") {
    const value = ethers.parseEther(amount ?? "0.022");
    const rc = await (await router.buy(token, "0x", 0, { value, gasLimit: 1_500_000n })).wait(1, 120_000);
    console.log("bought with", eth(value), "ETH:", rc.hash, "gas", rc.gasUsed.toString());
    report(rc);
  } else if (step === "sell") {
    const all = await coin.balanceOf(signer.address);
    if ((await coin.allowance(signer.address, router.target)) < all) await (await coin.approve(router.target, all, { gasLimit: 100_000n })).wait(1, 120_000);
    await new Promise((r) => setTimeout(r, 4000));
    const rc = await (await router.sell(token, all, "0x", 0, { gasLimit: 2_000_000n })).wait(1, 120_000);
    const out = rc.logs.map((l) => { try { return router.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Sold");
    console.log("sold", eth(all), "coins for", eth(out.args.ethOut), "ETH:", rc.hash, "gas", rc.gasUsed.toString());
    report(rc);
    if (!events(rc).some((e) => e.name === "Caught")) console.log("  no catch in this sale");
  } else throw new Error("step must be buy, sell or state");
  await new Promise((r) => setTimeout(r, 5000));
  const after = await state("after");
  console.log(`the price moved ${((after.p / before.p - 1) * 100).toFixed(3)}% | wallet: ${eth(await provider.getBalance(signer.address))} ETH, ${eth(await coin.balanceOf(signer.address))} coins`);
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
