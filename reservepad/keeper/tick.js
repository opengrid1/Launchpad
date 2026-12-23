// The bot that sends Inkbeat's ticks, as a function the host runs once a minute.
//
// A reserve cannot move by itself: someone has to call InkbeatHook.tick(coin) when a tick is due. Anyone may;
// this makes sure someone does. It decides nothing. The contract refuses a tick that is not due and chooses the
// trade itself, so the key here (KEEPER_KEY) controls only the ETH its wallet holds for gas, and the reserve
// repays part of that gas in ETH.
//
// Each run looks at every coin for just under a minute, about once a second, and sends the ticks that are due.
// It leaves at once when no coin has a tick due within the minute. The host calls it with CRON_SECRET, so
// nobody else can keep it running.
const { createPublicClient, createWalletClient, http, parseAbi } = require("viem");
const { privateKeyToAccount } = require("viem/accounts");
const dep = require("../src/chain/deployment.json");

const RPC = process.env.INK_RPC_URL || "https://rpc-gel.inkonchain.com";
const chain = { id: 57073, name: "Ink", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const HOOK = parseAbi([
  "function nextTick(address token) view returns (uint256 due, uint256 secondsApart)",
  "function tick(address token)",
  "function reserveOf(address token) view returns ((uint128 cash, uint128 coins, uint128 burnBudget, uint128 idleMin, uint64 lastTick, uint64 lastPeople, uint64 buyWindowUntil, uint64 lastCarry, uint64 nextBurnTrade, uint64 lastIdleMove, uint64 dropAt, uint64 seenAt, uint160 dropSqrtPrice, uint64 seen, uint32 ticks, uint128 dropSold, uint128 unburned, uint64 spendAt, uint96 spendNow, uint96 spendBefore, uint160 preSqrtPrice, uint160 refLo, uint160 refHi, uint64 refAt, uint64 caughtAt) r, uint256 coinValue)",
]);
const FACTORY = parseAbi(["function totalTokens() view returns (uint256)", "function allTokens(uint256) view returns (address)"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FEES = parseAbi([
  "function burnPot(address coin) view returns (uint256)", "function lastBuyback(address coin) view returns (uint64)", "function platformIn(address coin) view returns (uint256)",
  "function distribute(address coin) returns (uint256)", "function settle(address coin)", "function buyback(address coin) returns (uint256)",
]);
const COIN = parseAbi(["function creator() view returns (address)", "function creatorFees() view returns (uint256)", "function platformFees() view returns (uint256)"]);
const PLATFORM = parseAbi(["function feeRecipient() view returns (address)", "function pushPlatformFees(address[] tokens)", "function listings(address coin) view returns (address creator, address pair, uint16 taxBps, uint64 createdAt, bytes32 poolId)"]);
/** Fees are moved once they are worth far more than the gas of moving them. */
const WORTH = 300_000_000_000_000n; // 0.0003 ETH
const POT_WORTH = 200_000_000_000_000n; // 0.0002 ETH

/**
 * Programmed fees (InkbeatFees), once a run: pay out creator fees that have built up, send and divide the platform's
 * fee when it is pointed at the fees contract, and make the buybacks that are due. Every one of these is open to
 * anyone and moves money only where the contract says; this just makes sure someone does it.
 */
async function programmedFees(pub, wallet, account, coins, out) {
  if (!dep.fees) return;
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const read = (address, abi, functionName, args = []) => pub.readContract({ address, abi, functionName, args });
  const base = (await pub.getBlock()).baseFeePerGas ?? 0n;
  const price = { maxPriorityFeePerGas: TIP, maxFeePerGas: base * 2n + TIP };
  let nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
  const send = async (what, address, abi, functionName, args) => {
    try {
      const hash = await wallet.writeContract({ address, abi, functionName, args, nonce, ...price });
      nonce++;
      await pub.waitForTransactionReceipt({ hash, timeout: 20_000 });
      out.fees = (out.fees ?? 0) + 1;
    } catch (e) { out.feesWhy = `${what}: ${String(e.shortMessage || e.message || e).slice(0, 100)}`; }
  };
  const now = Math.floor(Date.now() / 1000), pointed = same(await read(dep.factory, PLATFORM, "feeRecipient"), dep.fees);
  const push = [];
  for (const coin of coins) {
    const [creator, creatorFees, platformFees, arrived] = await Promise.all([read(coin, COIN, "creator"), read(coin, COIN, "creatorFees"), read(coin, COIN, "platformFees"), read(dep.fees, FEES, "platformIn", [coin])]);
    if (same(creator, dep.fees) && creatorFees >= WORTH) await send("distribute", dep.fees, FEES, "distribute", [coin]);
    if (pointed && platformFees >= WORTH) push.push(coin);
    if (arrived >= WORTH) await send("settle", dep.fees, FEES, "settle", [coin]);
  }
  if (push.length) await send("push", dep.factory, PLATFORM, "pushPlatformFees", [push.slice(0, 20)]);
  // The buybacks: each coin's own pot, and the flywheel's (kept under the official coin, which may live on an earlier set).
  for (const coin of [...coins, ...(dep.official && !coins.some((c) => same(c, dep.official)) ? [dep.official] : [])]) {
    const [pot, last, listing] = await Promise.all([read(dep.fees, FEES, "burnPot", [coin]), read(dep.fees, FEES, "lastBuyback", [coin]), read(dep.factory, PLATFORM, "listings", [coin])]);
    if (pot >= POT_WORTH && now >= Number(last) + 60 && now >= Number(listing[3]) + 60) await send("buyback", dep.fees, FEES, "buyback", [coin]);
  }
}
/** Ink's blocks are far from full: a small tip is enough, and the library's default is a thousand times this. */
const TIP = 1_000_000n; // 0.001 gwei

/** Send due ticks until `deadline` (ms). Returns what it did. */
async function run(key, deadline) {
  const account = privateKeyToAccount(key);
  const transport = http(RPC, { batch: { wait: 10 } });
  const pub = createPublicClient({ chain, transport }), wallet = createWalletClient({ account, chain, transport });
  // Every contract set this bot serves: the one the site shows, and earlier ones that still have coins.
  const sets = [{ hook: dep.hook, factory: dep.factory }, ...(dep.earlier || []), ...(dep.also || [])];
  const coins = (await Promise.all(sets.map(async (set) => {
    const count = Number(await pub.readContract({ address: set.factory, abi: FACTORY, functionName: "totalTokens" }));
    const list = await Promise.all(Array.from({ length: count }, (_, i) => pub.readContract({ address: set.factory, abi: FACTORY, functionName: "allTokens", args: [BigInt(i)] })));
    return list.map((coin) => ({ coin, hook: set.hook }));
  }))).flat();
  const n = coins.length;
  const out0 = {};
  await programmedFees(pub, wallet, account, coins.filter((c) => c.hook === dep.hook).map((c) => c.coin), out0).catch((e) => { out0.feesWhy = String(e.shortMessage || e.message || e).slice(0, 100); });
  // The due time each coin was last ticked for: the same answer again is a node that has not caught up, not a new tick.
  const ticked = new Map();
  const waiting = new Set(), out = { keeper: account.address, coins: n, live: 0, sent: 0, refused: 0, rounds: 0, why: "", ...out0 };
  let nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
  while (Date.now() < deadline) {
    out.rounds++;
    const now = Math.floor(Date.now() / 1000);
    const base = (await pub.getBlock()).baseFeePerGas ?? 0n;
    const fees = { maxPriorityFeePerGas: TIP, maxFeePerGas: base * 2n + TIP };
    const state = await Promise.all(coins.map(async ({ coin, hook }) => {
      const [[due], [r]] = await Promise.all([
        pub.readContract({ address: hook, abi: HOOK, functionName: "nextTick", args: [coin] }),
        pub.readContract({ address: hook, abi: HOOK, functionName: "reserveOf", args: [coin] }),
      ]);
      // A reserve with nothing in it has nothing to do.
      return { coin, hook, due: Number(due), empty: r.cash === 0n && r.coins === 0n && r.burnBudget === 0n };
    }));
    const live = state.filter((s) => !s.empty);
    out.live = live.length;
    for (const s of live) {
      if (waiting.has(s.coin) || s.due > now + 1 || ticked.get(s.coin) === s.due) continue;
      waiting.add(s.coin);
      wallet.writeContract({ address: s.hook, abi: HOOK, functionName: "tick", args: [s.coin], nonce: nonce++, ...fees })
        .then((hash) => { out.sent++; return pub.waitForTransactionReceipt({ hash, timeout: 20_000 }); })
        .then((rc) => { if (rc.status === "success") ticked.set(s.coin, s.due); else out.reverted = (out.reverted ?? 0) + 1; })
        .catch(async (e) => {
          out.refused++; out.why = String(e.shortMessage || e.message || e).slice(0, 120);
          nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" }).catch(() => nonce);
          // A wallet that cannot pay, or a tick the contract keeps refusing, is not worth a minute of retries.
          await sleep(5_000);
        })
        .finally(() => waiting.delete(s.coin));
    }
    // Nothing due before this run ends: leave, and let the next run look again.
    const next = Math.min(...live.map((s) => s.due), Infinity);
    if (!waiting.size && next * 1000 > deadline) break;
    await sleep(700);
  }
  for (let i = 0; i < 20 && waiting.size; i++) await sleep(250);
  return out;
}

module.exports = async (req, res) => {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: "not the timer" });
  if (!process.env.KEEPER_KEY) return res.status(500).json({ error: "KEEPER_KEY is not set" });
  try { res.status(200).json(await run(process.env.KEEPER_KEY, Date.now() + 52_000)); }
  catch (e) { res.status(500).json({ error: String(e.shortMessage || e.message || e).slice(0, 200) }); }
};
module.exports.run = run;
