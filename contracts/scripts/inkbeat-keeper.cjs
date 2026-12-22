/* eslint-disable no-console */
// Sends Inkbeat's ticks. A reserve cannot move by itself: something has to call InkbeatHook.tick(coin) when a tick
// is due. Anyone may; this is the bot that makes sure someone does. It decides nothing: the contract refuses a
// tick that is not due and chooses the trade itself, so this wallet's key controls only the ETH it holds for gas.
// The reserve repays part of each tick's gas in the pair (wrapped ETH, or the stock for a stock pair).
//
// It has to run all the time, on a machine that stays up (a serverless cron cannot tick every second):
//   RPC_URL=https://rpc-gel.inkonchain.com PRIVATE_KEY=... [DEPLOY_FILE=...] [POLL_MS=1000] [COINS=0x..,0x..] node scripts/inkbeat-keeper.cjs
// It reads the hook and factory from deployments/ink-inkbeat.json and follows every coin the factory has launched
// (or only COINS). Each second it asks the hook which coins are due and sends those ticks.
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");

const HOOK = ["function nextTick(address token) view returns (uint256 due, uint256 secondsApart)", "function tick(address token)"];
const FACTORY = ["function totalTokens() view returns (uint256)", "function allTokens(uint256) view returns (address)"];

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const dep = JSON.parse(fs.readFileSync(process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json"), "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const hook = new ethers.Contract(dep.contracts.hook, HOOK, wallet);
  const factory = new ethers.Contract(dep.contracts.factory, FACTORY, provider);
  const only = (process.env.COINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const poll = Number(process.env.POLL_MS ?? 1000);
  console.log("keeper", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "hook", dep.contracts.hook);

  let coins = only, known = 0, nonce = await provider.getTransactionCount(wallet.address, "pending");
  const waiting = new Set(); // coins with a tick already sent and not yet mined
  async function refresh() {
    if (only.length) return;
    const n = Number(await factory.totalTokens());
    for (let i = known; i < n; i++) coins = [...coins, await factory.allTokens(i)];
    if (n !== known) console.log("following", n, "coins");
    known = n;
  }

  for (let round = 0; ; round++) {
    try {
      if (round % 30 === 0) await refresh();
      const now = (await provider.getBlock("latest")).timestamp;
      for (const coin of coins) {
        if (waiting.has(coin)) continue;
        const [due] = await hook.nextTick(coin);
        // The tick lands in a later block, at least a second on.
        if (BigInt(now) + 1n < due) continue;
        waiting.add(coin);
        hook.tick(coin, { nonce: nonce++, gasLimit: 900_000n })
          .then((tx) => tx.wait(1, 60_000))
          .then((rc) => { if (rc && rc.status !== 1) console.log("tick reverted", coin, rc.hash); })
          .catch(async (e) => {
            // A refused tick (not due after all, or the nonce is off) is not an error: line the nonce up and go on.
            if (!/NotDue/.test(String(e.shortMessage ?? e.message))) console.log("tick failed", coin, String(e.shortMessage ?? e.message).slice(0, 120));
            nonce = await provider.getTransactionCount(wallet.address, "pending");
          })
          .finally(() => waiting.delete(coin));
      }
    } catch (e) {
      console.log("round failed:", String(e.shortMessage ?? e.message).slice(0, 160));
    }
    await new Promise((r) => setTimeout(r, poll));
  }
})().catch((e) => { console.error(e); process.exit(1); });
