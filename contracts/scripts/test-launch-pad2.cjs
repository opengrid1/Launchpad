/* eslint-disable no-console */
// A real test launch on the second contract set (Eqty on Base): launches a coin
// paired with PAIR (a symbol from deployments/basepad-quotes.json, or ETH), makes
// a first buy, waits out the 20 s launch window, buys through the router and
// sells half back to ETH. Records the coin as `testCoin` in DEPLOY_FILE.
//   DEPLOY_FILE=deployments/base-pad2.json RPC_URL=... PRIVATE_KEY=... PAIR=NVDAc node scripts/test-launch-pad2.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (rel, n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", rel, `${n}.sol`, `${n}.json`))).abi;
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)[]";
const coder = ethers.AbiCoder.defaultAbiCoder();
const enc = (r) => coder.encode(["bytes", "address[]", KEY_T], [r.v3.length ? ethers.solidityPacked(r.v3.map((_, i) => (i % 2 ? "uint24" : "address")), r.v3) : "0x", r.cl, r.v4]);
(async () => {
  const depFile = process.env.DEPLOY_FILE; const dep = JSON.parse(fs.readFileSync(depFile));
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
  const wallet = new ethers.NonceManager(new ethers.Wallet(process.env.PRIVATE_KEY, provider)); const me = await wallet.getAddress();
  const factory = new ethers.Contract(dep.contracts.factory, art("v4/pad2", "PadV2Factory"), wallet);
  const router = new ethers.Contract(dep.contracts.router, art("v4/pad2", "PadV2Router"), wallet);
  const WETH = "0x4200000000000000000000000000000000000006";
  let pair = WETH, route = "0x";
  if ((process.env.PAIR ?? "ETH") !== "ETH") {
    const q = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "basepad-quotes.json"))).quotes.find((x) => x.symbol === process.env.PAIR);
    if (!q) throw new Error("unknown PAIR"); pair = q.address; route = enc(q.route);
  }
  const fees = async () => { const base = (await provider.getBlock("latest")).baseFeePerGas; const tip = ethers.parseUnits("0.002", "gwei"); return { maxFeePerGas: base * 2n + tip, maxPriorityFeePerGas: tip }; };
  console.log("wallet", me, "ETH", ethers.formatEther(await provider.getBalance(me)), "pair", process.env.PAIR ?? "ETH");
  const p = {
    name: process.env.COIN_NAME ?? "Eqty Inu", symbol: process.env.COIN_SYMBOL ?? "INU",
    metadataURI: JSON.stringify({ description: process.env.DESCRIPTION ?? "Test launch. Not an official coin." }),
    pair, taxBps: 200, creatorBps: 2000, holderBps: 2000, burnBps: 2000, lpBps: 2000, maxTxBps: 0, antiMev: true,
  };
  const n = await factory.totalTokens();
  const firstBuy = ethers.parseEther(process.env.FIRST_BUY_ETH ?? "0.0003");
  const est = await factory.launch.estimateGas(p, ethers.hexlify(ethers.randomBytes(32)), route, { value: firstBuy });
  const tx = await factory.launch(p, ethers.hexlify(ethers.randomBytes(32)), route, { value: firstBuy, gasLimit: est * 13n / 10n, ...(await fees()) });
  const rc = await tx.wait();
  const coinAddr = await factory.allTokens(n); const coin = new ethers.Contract(coinAddr, art("v4/pad2", "PadV2Token"), wallet);
  console.log("launched", coinAddr, "tx", rc.hash, "block", rc.blockNumber, "gas", rc.gasUsed.toString(), "creator coins", ethers.formatEther(await coin.balanceOf(me)));
  dep.testCoin = { name: p.name, symbol: p.symbol, address: coinAddr, pair: process.env.PAIR ?? "ETH", block: rc.blockNumber, tx: rc.hash, note: "test launch, hidden from the feed" };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 1));
  console.log("waiting out the 20 s launch window..."); await new Promise((r) => setTimeout(r, 26_000));
  const buy = ethers.parseEther(process.env.BUY_ETH ?? "0.0003");
  const b0 = await coin.balanceOf(me);
  const btx = await router.buy(coinAddr, route, 0, { value: buy, gasLimit: 2_500_000, ...(await fees()) }); const brc = await btx.wait();
  const got = (await coin.balanceOf(me)) - b0;
  console.log("bought", ethers.formatEther(got), "coins for", ethers.formatEther(buy), "ETH, gas", brc.gasUsed.toString());
  const sellAmt = got / 2n;
  await (await coin.approve(dep.contracts.router, sellAmt, await fees())).wait();
  const e0 = await provider.getBalance(me);
  const stx = await router.sell(coinAddr, sellAmt, route, 0, { gasLimit: 2_500_000, ...(await fees()) }); const src = await stx.wait();
  const e1 = await provider.getBalance(me);
  console.log("sold", ethers.formatEther(sellAmt), "coins; ETH back after gas", ethers.formatEther(e1 - e0), "gas", src.gasUsed.toString());
  console.log("totals: burned", ethers.formatEther(await coin.totalBurned()), "LP added", (await coin.totalLpAdded()).toString(), "creator fees", (await coin.creatorFees()).toString(), "holder rewards", (await coin.totalHolderRewards()).toString());
  console.log("wallet ETH left", ethers.formatEther(e1));
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
