/* eslint-disable no-console */
// The ZEC launchpad on Base: launch a coin paired with cbZEC with a first buy in ETH, then buy it, sell part of it, and
// read back the fees it took, all against the real cbZEC (which a fork cannot run). Records the coin in
// deployments/base-zec.json under `testCoins`.
//   RPC_URL=https://mainnet.base.org PRIVATE_KEY=... [NAME=..] [SYMBOL=..] [CREATOR_FEE=25] [TO=creator|holders] [FIRST_ETH=0.0003] [BUY_ETH=0.0003] [DRY=1] [COIN=0x.. to trade an existing one]
//   node scripts/basezec-testcoin.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (dir, name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", dir, `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const coder = ethers.AbiCoder.defaultAbiCoder();

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const depFile = path.join(__dirname, "..", "deployments", "base-zec.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  const q = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "base-zec-quotes.json"), "utf8")).quotes[0];
  const provider = new ethers.JsonRpcProvider(RPC_URL, 8453, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider), f = ethers.formatEther, z = (v) => ethers.formatUnits(v, 8);
  const factory = new ethers.Contract(dep.contracts.factory, art("padz", "PadZFactory").abi, wallet);
  const router = new ethers.Contract(dep.contracts.router, art("pad2", "PadV2Router").abi, wallet);
  const zec = new ethers.Contract(q.address, ["function balanceOf(address) view returns (uint256)"], provider);
  // ETH -> cbZEC: the Uniswap V3 path from the pair file, no Aerodrome or V4 leg.
  const v3 = ethers.solidityPacked(q.route.v3.map((_, i) => (i % 2 ? "uint24" : "address")), q.route.v3);
  const route = coder.encode(["bytes", "address[]", "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)[]"], [v3, [], []]);
  const send = async (what, tx) => { const rc = await (await tx).wait(1, 120_000); if (!rc || rc.status !== 1) throw new Error(`${what} failed`); console.log(`  ${what}: ${rc.hash} (gas ${rc.gasUsed})`); await sleep(3000); return rc; };
  const settled = async (read, was) => { for (let i = 0; i < 8; i++) { const v = await read(); if (v !== was) return v; await sleep(1500); } return read(); };

  const creatorFee = Number(process.env.CREATOR_FEE ?? 25), to = process.env.TO ?? "creator", taxBps = 100 + creatorFee, part = Math.floor((creatorFee * 10_000) / taxBps);
  const first = ethers.parseEther(process.env.FIRST_ETH ?? "0.0003"), buyEth = ethers.parseEther(process.env.BUY_ETH ?? "0.0003");
  console.log(`wallet ${wallet.address} | balance ${f(await provider.getBalance(wallet.address))} ETH | factory ${dep.contracts.factory} | cbZEC priced at $${Number((await factory.pairUsdPrice(q.address))) / 1e8} | paused ${await factory.launchesPaused()}`);

  let addr = process.env.COIN;
  if (!addr) {
    const p = { name: process.env.NAME ?? "ZEC Test", symbol: process.env.SYMBOL ?? "ZTEST", metadataURI: JSON.stringify({ description: "A test coin of the ZEC launchpad on Base.", image: "", x: "", website: "", telegram: "" }), pair: q.address, taxBps, creatorBps: to === "creator" ? part : 0, holderBps: to === "holders" ? part : 0, burnBps: 0, lpBps: 0, maxTxBps: 0, antiMev: false };
    const args = [p, ethers.hexlify(ethers.randomBytes(32)), first > 0n ? route : "0x"];
    console.log(`launching "${p.name}" $${p.symbol}: pair cbZEC, fee ${taxBps / 100}% (platform 1%, ${to} ${creatorFee / 100}%), first buy ${f(first)} ETH`);
    const gas = await factory.launch.estimateGas(...args, { value: first });
    console.log("  gas needed:", gas.toString());
    if (process.env.DRY) return console.log("dry run: nothing sent");
    const rc = await send("launch", factory.launch(...args, { value: first, gasLimit: (gas * 12n) / 10n }));
    addr = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Launched").args.token;
    dep.testCoins = [...(dep.testCoins ?? []), { name: p.name, symbol: p.symbol, address: addr, taxBps, creatorBps: p.creatorBps, holderBps: p.holderBps, pair: "cbZEC", creator: wallet.address, tx: rc.hash, block: rc.blockNumber, firstBuyEth: f(first) }];
    fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
    console.log("LAUNCHED", addr);
  }
  const coin = new ethers.Contract(addr, art("pad2", "PadV2Token").abi, wallet);
  console.log(`coin: "${await coin.name()}" $${await coin.symbol()}, supply ${f(await coin.totalSupply())}, creator share ${await coin.creatorBps()} bps of the fee, holders ${await coin.holderBps()} | the wallet holds ${f(await coin.balanceOf(wallet.address))} coins | the coin holds ${z(await zec.balanceOf(addr))} cbZEC of fees`);
  if (process.env.DRY || buyEth === 0n) return;

  // The first seconds of a coin carry a sniper surcharge: wait them out before measuring the plain fee.
  await sleep(35_000);
  const p0 = await coin.platformFees(), c0 = await coin.creatorFees(), held0 = await zec.balanceOf(addr), pm0 = await zec.balanceOf(dep.uniswap.poolManager), k0 = await coin.balanceOf(wallet.address);
  const quote = await router.buy.staticCall(addr, route, 0n, { value: buyEth });
  await send(`buy with ${f(buyEth)} ETH`, router.buy(addr, route, (quote * 95n) / 100n, { value: buyEth }));
  const got = (await settled(() => coin.balanceOf(wallet.address), k0)) - k0;
  const fee = (await zec.balanceOf(addr)) - held0, zecIn = (await zec.balanceOf(dep.uniswap.poolManager)) - pm0 + fee;
  const platform = (await coin.platformFees()) - p0, creator = (await coin.creatorFees()) - c0;
  const pct = (v) => ((Number(v) / Number(zecIn)) * 100).toFixed(3) + "%";
  console.log(`  bought ${f(got)} coins; ${z(zecIn)} cbZEC entered: fee ${z(fee)} (${pct(fee)}), platform ${z(platform)} (${pct(platform)}), creator ${z(creator)} (${pct(creator)})`);

  const sellAmount = got / 2n, e0 = await provider.getBalance(wallet.address);
  await send("approve the router", coin.approve(dep.contracts.router, sellAmount));
  for (let i = 0; i < 8 && (await coin.allowance(wallet.address, dep.contracts.router)) < sellAmount; i++) await sleep(1500);
  const out = await router.sell.staticCall(addr, sellAmount, route, 0n);
  await send(`sell ${f(sellAmount)} coins`, router.sell(addr, sellAmount, route, (out * 95n) / 100n));
  console.log(`  sold for about ${f(out)} ETH | wallet ${f(e0)} -> ${f(await settled(() => provider.getBalance(wallet.address), e0))} ETH`);

  const due = await coin.creatorFees();
  if (due > 0n && (await coin.creator()) === wallet.address) {
    const z0 = await zec.balanceOf(wallet.address);
    await send("claim the creator fee in cbZEC", coin.claimCreatorFees(false, 0n, "0x"));
    console.log(`  creator received ${z((await settled(() => zec.balanceOf(wallet.address), z0)) - z0)} cbZEC (was owed ${z(due)})`);
  }
  console.log(`END: platform fee waiting ${z(await coin.platformFees())} cbZEC | wallet ${f(await provider.getBalance(wallet.address))} ETH, ${z(await zec.balanceOf(wallet.address))} cbZEC, ${f(await coin.balanceOf(wallet.address))} coins`);
})().catch((e) => { console.error(e.shortMessage ?? e.message ?? e); process.exit(1); });
