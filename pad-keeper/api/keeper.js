// Pad flywheel keeper, run by Vercel Cron every 10 minutes. Same job as the
// Octink keeper: the pad contracts expose the same functions.
// 1. Push the platform share waiting in every coin into the Furnace (anyone may).
// 2. Swap any stock the Furnace holds to ETH along its admin-set route.
// 3. If the pace allows, buy back the platform coin and burn it.
// Each step simulates first and passes a minimum just under the simulated result.
// Env: KEEPER_KEY (the keeper wallet), CRON_SECRET (Vercel sends it), FURNACE,
// FACTORIES (comma-separated: the factories that pay into the Furnace), optional INK_RPC.
import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const ink = { id: 57073, name: "Ink", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc-gel.inkonchain.com"] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } };
// No defaults: set them from contracts/deployments/ink-pad.json after deploying.
const FURNACE = process.env.FURNACE;
const FACTORIES = (process.env.FACTORIES || "").split(",").map((s) => s.trim()).filter(Boolean);
const MIN_CONVERT_ETH = 10n ** 13n; // 0.00001 ETH: below this a stock waits

const fAbi = parseAbi([
  "function feeRecipient() view returns (address)",
  "function totalTokens() view returns (uint256)",
  "function allTokens(uint256) view returns (address)",
  "function quoteCount() view returns (uint256)",
  "function quoteList(uint256) view returns (address)",
  "function pushPlatformFees(address[])",
]);
const tAbi = parseAbi(["function platformFees() view returns (uint256)"]);
const eAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const uAbi = parseAbi([
  "function coin() view returns (address)",
  "function routeOf(address) view returns (bytes)",
  "function referenceEth(address,uint256) view returns (uint256)",
  "function convert(address,uint256,uint256) returns (uint256)",
  "function burn(uint256,uint256) returns (uint256)",
  "function pending() view returns (uint256)",
  "function lastBurn() view returns (uint256)",
  "function minInterval() view returns (uint256)",
  "function keeper() view returns (address)",
]);

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: "unauthorized" });
  if (!FURNACE || FACTORIES.length === 0 || !process.env.KEEPER_KEY) return res.status(500).json({ ok: false, error: "set FURNACE, FACTORIES and KEEPER_KEY" });
  const log = [];
  try {
    const transport = http(process.env.INK_RPC || ink.rpcUrls.default.http[0]);
    const pc = createPublicClient({ chain: ink, transport });
    const account = privateKeyToAccount(process.env.KEEPER_KEY);
    const wc = createWalletClient({ chain: ink, transport, account });
    if ((await pc.readContract({ address: FURNACE, abi: uAbi, functionName: "keeper" })).toLowerCase() !== account.address.toLowerCase()) {
      return res.status(200).json({ ok: false, note: `wallet ${account.address} is not the Furnace keeper yet` });
    }
    const send = async (what, req) => {
      const { request } = await pc.simulateContract({ ...req, account });
      const hash = await wc.writeContract(request);
      await pc.waitForTransactionReceipt({ hash });
      log.push(`${what}: ${hash}`);
    };

    // 1. push fees from every factory that pays the Furnace
    const pairs = new Set();
    for (const factory of FACTORIES) {
      const rec = await pc.readContract({ address: factory, abi: fAbi, functionName: "feeRecipient" });
      if (rec.toLowerCase() !== FURNACE.toLowerCase()) { log.push(`factory ${factory}: fee recipient is not the Furnace, skipped`); continue; }
      const n = Number(await pc.readContract({ address: factory, abi: fAbi, functionName: "totalTokens" }));
      const coins = n ? await pc.multicall({ allowFailure: false, contracts: Array.from({ length: n }, (_, i) => ({ address: factory, abi: fAbi, functionName: "allTokens", args: [BigInt(i)] })) }) : [];
      const fees = coins.length ? await pc.multicall({ allowFailure: false, contracts: coins.map((c) => ({ address: c, abi: tAbi, functionName: "platformFees" })) }) : [];
      const due = coins.filter((_, i) => fees[i] > 0n);
      for (let i = 0; i < due.length; i += 40) await send(`push ${due.slice(i, i + 40).length} coins`, { address: factory, abi: fAbi, functionName: "pushPlatformFees", args: [due.slice(i, i + 40)] });
      const q = Number(await pc.readContract({ address: factory, abi: fAbi, functionName: "quoteCount" }));
      const qs = q ? await pc.multicall({ allowFailure: false, contracts: Array.from({ length: q }, (_, i) => ({ address: factory, abi: fAbi, functionName: "quoteList", args: [BigInt(i)] })) }) : [];
      qs.forEach((a) => pairs.add(a));
    }

    // 2. stocks to ETH
    const coin = await pc.readContract({ address: FURNACE, abi: uAbi, functionName: "coin" });
    for (const pair of pairs) {
      if (pair.toLowerCase() === "0x4200000000000000000000000000000000000006" || pair.toLowerCase() === coin.toLowerCase()) continue;
      const bal = await pc.readContract({ address: pair, abi: eAbi, functionName: "balanceOf", args: [FURNACE] });
      if (bal === 0n) continue;
      const route = await pc.readContract({ address: FURNACE, abi: uAbi, functionName: "routeOf", args: [pair] });
      if (route === "0x") { log.push(`${pair}: no route set`); continue; }
      const ref = await pc.readContract({ address: FURNACE, abi: uAbi, functionName: "referenceEth", args: [pair, bal] }).catch(() => 0n);
      if (ref < MIN_CONVERT_ETH) continue;
      try {
        const { result } = await pc.simulateContract({ address: FURNACE, abi: uAbi, functionName: "convert", args: [pair, bal, 0n], account });
        await send(`convert ${pair} -> ${formatEther(result)} ETH`, { address: FURNACE, abi: uAbi, functionName: "convert", args: [pair, bal, (result * 99n) / 100n] });
      } catch (e) { log.push(`${pair}: convert skipped (${e.shortMessage || e.message})`); }
    }

    // 3. buy back and burn, when the pace allows
    const [pending, last, interval] = await Promise.all(["pending", "lastBurn", "minInterval"].map((fn) => pc.readContract({ address: FURNACE, abi: uAbi, functionName: fn })));
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (pending === 0n) log.push("nothing waiting to burn");
    else if (last !== 0n && now < last + interval) log.push(`next burn in ${Number(last + interval - now)}s`);
    else {
      // the burn also destroys coins already sitting in the Furnace; the minimum is for the buy alone
      try {
        const held = await pc.readContract({ address: coin, abi: eAbi, functionName: "balanceOf", args: [FURNACE] });
        const { result } = await pc.simulateContract({ address: FURNACE, abi: uAbi, functionName: "burn", args: [0n, 1n], account });
        const bought = result > held ? result - held : 0n;
        await send(`burn (~${formatEther(result)} coins)`, { address: FURNACE, abi: uAbi, functionName: "burn", args: [0n, (bought * 97n) / 100n || 1n] });
      } catch (e) { log.push(`burn waits: ${e.shortMessage || e.message}`.slice(0, 200)); } // e.g. the target pool cannot take the buy; the ETH stays for the next target
    }
    const gas = await pc.getBalance({ address: account.address });
    log.push(`keeper gas left ${formatEther(gas)} ETH`);
    return res.status(200).json({ ok: true, log });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.shortMessage || e.message, log });
  }
}
