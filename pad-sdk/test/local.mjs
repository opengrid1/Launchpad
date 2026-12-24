// Runs the SDK against a local test chain seeded by contracts/scripts/pad-dev.ts.
//   npx hardhat --config hardhat.config.pad.ts node          (in contracts/)
//   npx hardhat --config hardhat.config.pad.ts run scripts/pad-dev.ts --network localhost
//   npm run build && npm test                                 (in pad-sdk/)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mnemonicToAccount } from "viem/accounts";
import { OriginkError, createOrigink, ink } from "../dist/index.js";

const deployment = JSON.parse(readFileSync(new URL("../../pad-web/src/deployments/local.json", import.meta.url), "utf8"));
// the last of the test chain's stock accounts: it holds test ETH and nothing else
const account = mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: 19 });
const ori = createOrigink({ deployment, account });
const eth = (wei) => (Number(wei) / 1e18).toFixed(6);
let n = 0;
const step = async (name, fn) => { await fn(); console.log(`ok ${++n}  ${name}`); };

await step("a deployment with no addresses refuses to read", async () => {
  const off = createOrigink({ deployment: ink });
  if (off.live) return; // Ink is deployed: nothing to check here
  await assert.rejects(off.coins(), OriginkError);
});

await step("hooks and terms", async () => {
  assert.equal(ori.hooks().length, 27);
  const t = await ori.terms();
  assert.ok(t.pairs.some((p) => p.isEth), "ETH is a pair");
  assert.equal(t.startMarketCapUsd, 5000);
  assert.equal(t.paused, false);
});

let coins;
await step("coins and one coin's detail", async () => {
  const page = await ori.coins({ limit: 100 });
  coins = page.coins;
  assert.equal(coins.length, page.total);
  assert.ok(coins.length >= 11);
  const d = await ori.coin(coins[0].address);
  assert.equal(d.address, coins[0].address);
  assert.ok(d.markets[0].priceUsd > 0);
  await assert.rejects(ori.coin("0x000000000000000000000000000000000000dEaD"), OriginkError);
});

const plain = () => coins.find((c) => c.markets.length === 1 && c.markets[0].pairSymbol === "ETH" && c.hooks.length === 0) ?? coins.find((c) => c.symbol === "PLAIN");
await step("quote, buy and sell with ETH", async () => {
  const c = plain();
  const q = await ori.quote("buy", { coin: c.address, amount: "0.01" });
  assert.ok(q.amountOut > 0n && q.minOut < q.amountOut);
  const before = (await ori.holdings()).find((h) => h.coin === c.address)?.balance ?? 0n;
  const bought = await ori.buy({ coin: c.address, amount: "0.01" });
  const after = (await ori.holdings()).find((h) => h.coin === c.address).balance;
  assert.ok(after - before >= bought.quote.minOut, "received at least the minimum");
  const sold = await ori.sell({ coin: c.address, amount: (after - before) / 2n });
  assert.ok(sold.quote.amountOut > 0n);
  console.log(`      ${c.symbol}: 0.01 ETH bought ${eth(after - before)} coins; half sold for ${eth(sold.quote.amountOut)} ETH`);
});

await step("a coin paired with a dollar, traded with ETH along its route", async () => {
  const c = coins.find((x) => x.markets.some((m) => m.pairSymbol === "USDG"));
  assert.ok(c, "the seed has a coin with a USDG pair");
  const q = await ori.quote("buy", { coin: c.address, amount: "0.01", pair: "USDG" });
  assert.equal(q.settle, "eth");
  const r = await ori.buy({ coin: c.address, amount: "0.01", pair: "USDG" });
  assert.ok(r.quote.amountOut > 0n);
});

await step("unsigned transactions", async () => {
  const c = plain();
  const { steps, quote } = await ori.prepare.buy({ coin: c.address, amount: "0.02" }, account.address);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].to.toLowerCase(), deployment.contracts.router.toLowerCase());
  assert.equal(steps[0].value, 20000000000000000n);
  assert.ok(quote.minOut > 0n);
});

await step("a launch that would fail is caught before it is sent", async () => {
  const c = await ori.checkLaunch({ name: "", symbol: "toolongsymbol!!" });
  assert.ok(c.problems.length > 0);
  await assert.rejects(ori.launch({ name: "", symbol: "" }), OriginkError);
});

let made;
await step("launch a plain coin", async () => {
  made = await ori.launch({ name: "Sdk Plain", symbol: "SDKP", description: "Launched by the SDK test." });
  const d = await ori.coin(made.coin);
  assert.equal(d.name, "Sdk Plain");
  assert.equal(d.description, "Launched by the SDK test.");
  assert.deepEqual(d.hooks, []);
  assert.ok(Math.abs(d.marketCapUsd - 5000) < 100, `opens near $5,000, got ${d.marketCapUsd}`);
});

await step("launch a coin with hooks and a dev buy", async () => {
  const r = await ori.launch({
    name: "Sdk Hooks", symbol: "SDKH",
    antiSnipe: true, snipePct: "20", snipeSeconds: "120",
    maxTx: true, maxTxPct: "2",
    feeMode: "fixed", fixedPct: "3", burnPct: "60", deepenPct: "40",
    devBuy: "0.05",
  });
  const d = await ori.coin(r.coin);
  assert.deepEqual([...d.hooks].sort(), ["ANTI_SNIPE", "AUTO_BURN", "DEEPEN_LPS", "FIXED_FEES", "MAX_TX"]);
  assert.equal(d.markets[0].hookTaxBps, 300);
  assert.equal(d.maxTxBps, 200);
  assert.deepEqual(d.pot.map((p) => `${p.kind}:${p.bps}`).sort(), ["burn:6000", "deepen:4000"]);
  const mine = (await ori.holdings()).find((h) => h.coin === r.coin);
  assert.ok(mine && mine.balance > 0n, "the dev buy arrived");
  console.log(`      hooks: ${d.hooks.join(", ")}`);
});

console.log(`\n${n} checks passed`);
