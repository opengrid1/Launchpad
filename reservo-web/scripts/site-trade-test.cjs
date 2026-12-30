// Buys Reservo Liquidity through the live Reservo site as a visitor would: a browser with a wallet in it. The wallet is
// a small stand-in for a browser wallet extension; what the site asks it to send is signed here with the Reservo
// deployer wallet's key and sent to X Layer for real. Then the position the buy made is closed from the site.
//   node reservo_trade.cjs [amount in OKB] [base url]
const fs = require("fs");
const { chromium } = require("playwright");
const { ethers } = require("/home/user/Launchpad/node_modules/ethers");

const RPC = "https://rpc.xlayer.tech";
const key = fs.readFileSync("/tmp/claude-0/s/243683842930/scratchpad/reservo-deployer-wallet.txt", "utf8").match(/Private key: (0x[0-9a-fA-F]{64})/)[1];
const provider = new ethers.JsonRpcProvider(RPC, 196, { staticNetwork: true });
const wallet = new ethers.Wallet(key, provider);
const dep = require("/home/user/Launchpad/contracts/deployments/xlayer-reservo.json");
const COIN = dep.officialCoin.address;
const amountIn = process.argv[2] ?? "0.003";
const base = process.argv[3] ?? "https://reservo-bay.vercel.app";
const hook = new ethers.Contract(dep.contracts.hook, ["function positionValue(uint256 id) view returns (address coin, uint128 liquidity, uint256 eth, uint256 coinAmount, uint256 reward)"], provider);
const positions = new ethers.Contract(dep.contracts.positions, ["function idsOf(address) view returns (uint256[])"], provider);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const before = await provider.getBalance(wallet.address), ids0 = (await positions.idsOf(wallet.address)).map(String);
  console.log("wallet", wallet.address, "holds", ethers.formatEther(before), "OKB and positions", ids0.join(",") || "none");
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  const sent = [];
  await page.exposeFunction("__send", async (tx) => {
    const res = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : 0n, gasLimit: tx.gas ? BigInt(tx.gas) : undefined });
    sent.push(res.hash); console.log("  the site sent:", res.hash);
    return res.hash;
  });
  await page.exposeFunction("__sign", async (message) => wallet.signMessage(ethers.isHexString(message) ? ethers.getBytes(message) : message));
  page.on("pageerror", (e) => console.log("  page error:", e.message.slice(0, 160)));
  await page.addInitScript(({ address, rpc }) => {
    const call = async (method, params) => {
      const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] }) });
      const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; } return j.result;
    };
    const eth = {
      isMetaMask: true, on() {}, removeListener() {},
      async request({ method, params }) {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [address];
        if (method === "eth_chainId") return "0xc4";
        if (method === "net_version") return "196";
        if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
        if (method === "wallet_requestPermissions" || method === "wallet_getPermissions") return [{ parentCapability: "eth_accounts" }];
        if (method === "wallet_getCapabilities") { const e = new Error("unsupported"); e.code = 4200; throw e; }
        if (method === "personal_sign") return window.__sign(params[0]);
        if (method === "eth_sendTransaction") return window.__send(params[0]);
        return call(method, params);
      },
    };
    window.ethereum = eth;
    const info = { uuid: "7d1f1c1e-0000-4000-8000-000000000002", name: "Test Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Crect width='8' height='8' fill='%23fff'/%3E%3C/svg%3E", rdns: "test.wallet" };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider: eth }) }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, { address: wallet.address, rpc: RPC });

  await page.goto(`${base}/launchpad/${COIN}`, { waitUntil: "domcontentloaded" });
  const dockBuy = page.getByRole("button", { name: /^Buy$/ }).last();
  await dockBuy.waitFor({ timeout: 60000 });
  await page.waitForTimeout(4000);
  const shot = (n) => page.screenshot({ path: `/tmp/claude-0/s/243683842930/scratchpad/reservo-trade-${n}.png` });

  // Connect through the site's own wallet picker.
  await page.locator(".lab-wallet").first().click();
  await page.waitForTimeout(9000);
  await shot("0-connect");
  console.log("sign-in window says:", (await page.locator("w3m-modal").innerText().catch(() => "(no window)")).replace(/\n+/g, " | ").slice(0, 400));
  if (process.env.LOOK) { await b.close(); return; }
  // with one wallet in the browser the site connects it at once; with several it asks which
  if (!/0x/i.test(await page.locator(".lab-wallet").first().innerText())) { await page.getByText(/Test Wallet/).first().click({ timeout: 20000 }); await page.waitForTimeout(6000); }
  console.log("header after connecting:", (await page.locator(".lab-wallet").first().innerText()).replace(/\n+/g, " "));

  // Buy.
  await dockBuy.click();
  const input = page.locator('input[aria-label^="Amount in"]').first();
  await input.waitFor({ timeout: 20000 });
  await input.fill(amountIn);
  await page.waitForTimeout(3500);
  console.log("the form says:", (await page.locator(".lt-get").innerText()).replace(/\n+/g, " "), "|", (await page.locator(".lt-lp").innerText().catch(() => "(no position note)")).slice(0, 90));
  console.log("terms:", (await page.locator(".lt-terms").innerText()).replace(/\n+/g, " | "));
  await shot("1-quote");
  const n0 = sent.length;
  await page.locator(".lt-go").click();
  for (let i = 0; i < 60 && sent.length === n0; i++) await sleep(1000);
  if (sent.length === n0) { await shot("x-nobuy"); throw new Error("the site sent no buy: " + (await page.locator(".lt-go").innerText())); }
  const rc = await provider.waitForTransaction(sent[sent.length - 1], 1, 120000);
  console.log("buy:", rc.status === 1 ? "confirmed" : "FAILED", "gas", rc.gasUsed.toString());
  await sleep(6000);
  const ids1 = (await positions.idsOf(wallet.address)).map(String), made = ids1.filter((x) => !ids0.includes(x));
  console.log("new position on chain:", made.join(",") || "NONE");
  for (const id of made) { const v = await hook.positionValue(id); console.log(`  #${id} holds ${ethers.formatEther(v[2])} OKB + ${ethers.formatEther(v[3])} RLIQ, earned ${ethers.formatEther(v[4])}`); }

  // The positions panel on the token's page.
  await page.reload({ waitUntil: "domcontentloaded" }); await page.getByRole("button", { name: /^Buy$/ }).last().waitFor({ timeout: 60000 }); await page.waitForTimeout(10000);
  const panel = page.locator(".lab-poss");
  console.log("positions panel:", (await panel.innerText().catch(() => "NOT SHOWN")).replace(/\n+/g, " | ").slice(0, 330));
  await panel.scrollIntoViewIfNeeded().catch(() => {}); await shot("2-position");

  if (process.env.CLOSE !== "0" && made.length) {
    const n1 = sent.length, okb1 = await provider.getBalance(wallet.address);
    await panel.getByRole("button", { name: /Close to OKB/ }).first().click();
    for (let i = 0; i < 60 && sent.length === n1; i++) await sleep(1000);
    if (sent.length === n1) throw new Error("the site sent no close");
    const rc2 = await provider.waitForTransaction(sent[sent.length - 1], 1, 120000);
    await sleep(5000);
    const okb2 = await provider.getBalance(wallet.address);
    console.log("close:", rc2.status === 1 ? "confirmed" : "FAILED", "| came back:", ethers.formatEther(okb2 - okb1 + rc2.gasUsed * rc2.gasPrice), "OKB | positions now:", (await positions.idsOf(wallet.address)).map(String).join(",") || "none");
  }
  console.log("wallet now", ethers.formatEther(await provider.getBalance(wallet.address)), "OKB (was", ethers.formatEther(before) + ")");
  await b.close();
})().catch((e) => { console.error("ERR", e.message.slice(0, 300)); process.exit(1); });
