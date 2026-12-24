// Drives the built server over stdio with a real MCP client, against a local test chain
// seeded by contracts/scripts/pad-dev.ts (see ../pad-sdk/test/local.mjs for how to start one).
//   npm run build && npm test
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mnemonicToAccount } from "viem/accounts";
import { bytesToHex } from "viem";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const wallet = mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: 18 });
const key = bytesToHex(wallet.getHdKey().privateKey);

async function connect(env) {
  const client = new Client({ name: "origink-mcp-test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [here("../dist/server.js")],
    env: { PATH: process.env.PATH ?? "", ORIGINK_DEPLOYMENT: here("../../pad-web/src/deployments/local.json"), ...env },
  }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content[0].text;
    return r.isError ? { error: text } : JSON.parse(text);
  };
  return { client, call };
}
let n = 0;
const step = async (name, fn) => { await fn(); console.log(`ok ${++n}  ${name}`); };

// ---- with a wallet ----
const a = await connect({ ORIGINK_PRIVATE_KEY: key, ORIGINK_MAX_ETH: "0.1" });

await step("the server lists its tools", async () => {
  const { tools } = await a.client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["buy_coin", "check_launch", "get_coin", "get_holdings", "launch_coin", "launchpad_info", "list_coins", "list_hooks", "quote_trade", "sell_coin"]);
  assert.match(a.client.getInstructions(), /not locked/);
});

await step("info, hooks and coins", async () => {
  const info = await a.call("launchpad_info");
  assert.equal(info.live, true);
  assert.equal(info.wallet, wallet.address);
  assert.equal(info.opening_market_cap_usd, 5000);
  assert.equal((await a.call("list_hooks")).length, 27);
  assert.equal((await a.call("list_hooks", { group: "Protection" })).length, 7);
  const page = await a.call("list_coins", { limit: 5 });
  assert.equal(page.coins.length, 5);
  const one = await a.call("get_coin", { coin: page.coins[0].address });
  assert.equal(one.symbol, page.coins[0].symbol);
  assert.ok((await a.call("get_coin", { coin: "0x000000000000000000000000000000000000dEaD" })).error);
});

let coin;
await step("check a launch, then launch", async () => {
  const bad = await a.call("check_launch", { name: "Mcp Coin", symbol: "MCP", hook_tax_pct: "3" });
  assert.equal(bad.ok, false, "a tax with nowhere to go is refused");
  const settings = { name: "Mcp Coin", symbol: "MCP", description: "Launched through the MCP server.", anti_snipe: { start_pct: "25", seconds: 90 }, max_tx: { pct: "2" }, hook_tax_pct: "3", pot: { burn_pct: "70", creator_pct: "30" }, dev_buy: "0.02" };
  const good = await a.call("check_launch", settings);
  assert.equal(good.ok, true, JSON.stringify(good.problems));
  const made = await a.call("launch_coin", settings);
  assert.equal(made.sent, true, JSON.stringify(made));
  coin = made.coin;
  const got = await a.call("get_coin", { coin });
  assert.equal(got.name, "Mcp Coin");
  assert.equal(got.markets[0].hook_tax_pct, 3);
  assert.equal(got.max_trade_pct_of_supply, 2);
  assert.deepEqual(got.pot.map((p) => `${p.goes_to}:${p.pct}`).sort(), ["burn:70", "creator:30"]);
  console.log(`      ${coin} with ${got.hooks.join(", ")}`);
});

await step("quote, buy, holdings, sell", async () => {
  const q = await a.call("quote_trade", { side: "buy", coin, amount: "0.01" });
  assert.match(q.receives, / MCP$/);
  const bought = await a.call("buy_coin", { coin, amount: "0.01", slippage_bps: 300 });
  assert.equal(bought.sent, true, JSON.stringify(bought));
  const mine = (await a.call("get_holdings")).holdings.find((h) => h.coin === coin);
  assert.ok(Number(mine.balance) > 0);
  const sold = await a.call("sell_coin", { coin, amount: String(Math.floor(Number(mine.balance) / 4)), slippage_bps: 300 });
  assert.equal(sold.sent, true, JSON.stringify(sold));
});

await step("the spending limit holds", async () => {
  const r = await a.call("buy_coin", { coin, amount: "0.5" });
  assert.match(r.error, /over this server's limit of 0\.1 ETH/);
});
await a.client.close();

// ---- without a wallet ----
const b = await connect({});
await step("with no wallet nothing is sent: unsigned transactions come back", async () => {
  assert.equal((await b.call("launchpad_info")).wallet, null);
  assert.match((await b.call("buy_coin", { coin, amount: "0.01" })).error, /no wallet/);
  const r = await b.call("buy_coin", { coin, amount: "0.01", from: wallet.address });
  assert.equal(r.sent, false);
  assert.equal(r.transactions.length, 1);
  assert.equal(r.transactions[0].value, "10000000000000000");
  const l = await b.call("launch_coin", { name: "Unsigned", symbol: "UNS", from: wallet.address });
  assert.equal(l.sent, false);
  assert.equal(l.transactions.at(-1).label, "Launch UNS");
});
await b.client.close();

console.log(`\n${n} checks passed`);
