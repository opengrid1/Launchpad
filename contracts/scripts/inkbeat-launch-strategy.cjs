/* eslint-disable no-console */
// Launches a coin on Inkbeat's second set through the fees contract, with all of its creator fee programmed to buy the
// official coin and burn it, and locks that division for good. Records it in deployments/ink-inkbeat-v2.json as
// `strategyCoin`. The coin's name, ticker, fee, picture, text and (once locked) fee division cannot be changed
// afterwards, so they are printed and checked before anything is sent.
//   RPC_URL=... PRIVATE_KEY=... NAME="Inkbeat Strategy" SYMBOL=INKSTR TAX_BPS=300 FIRST_ETH=0.0001 META=/path/to/metadata.json [LOCK=1] [DRY=1] node scripts/inkbeat-launch-strategy.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));
const BURN_OFFICIAL = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY, NAME, SYMBOL, META } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !NAME || !SYMBOL || !META) throw new Error("RPC_URL, PRIVATE_KEY, NAME, SYMBOL and META are required");
  const taxBps = Number(process.env.TAX_BPS ?? 300), first = ethers.parseEther(process.env.FIRST_ETH ?? "0"), lock = process.env.LOCK === "1";
  const depFile = path.join(__dirname, "..", "deployments", "ink-inkbeat-v2.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  const meta = JSON.parse(fs.readFileSync(META, "utf8"));
  if (meta.image && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(meta.image)) throw new Error("the picture is not a base64 image");
  const metadataURI = JSON.stringify({ description: meta.description ?? "", image: meta.image ?? "", x: meta.x ?? "", website: meta.website ?? "", telegram: meta.telegram ?? "" });
  if (![100, 200, 300].includes(taxBps)) throw new Error("TAX_BPS must be 100, 200 or 300");

  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const fees = new ethers.Contract(dep.contracts.fees, art("InkbeatFees").abi, wallet);
  const factory = new ethers.Contract(dep.contracts.factory, art("InkbeatFactoryV2").abi, provider);
  const official = await fees.official();
  const retry = async (what, go) => { for (let i = 0; ; i++) { try { return await go(); } catch (e) { if (i >= 5) throw e; console.log(`  ${what}: ${(e.shortMessage ?? e.message ?? "").slice(0, 80)}; again`); await sleep(4000); } } };

  // A launch that went through but was not finished (the lock, the record) is picked up here.
  let token = dep.strategyCoin?.address;
  if (!token) {
    const p = { name: NAME, symbol: SYMBOL, metadataURI, pair: ethers.ZeroAddress, taxBps };
    const args = [p, ethers.hexlify(ethers.randomBytes(32)), [{ to: ethers.ZeroAddress, bps: 10_000, kind: BURN_OFFICIAL }], ethers.ZeroAddress];
    console.log(`name "${p.name}" | ticker ${p.symbol} | fee ${taxBps / 100}% | pair ETH | first buy ${ethers.formatEther(first)} ETH | lock the division: ${lock}`);
    console.log(`creator fee: 100% buys the official coin ${official} and burns it`);
    console.log(`launcher ${wallet.address} (balance ${ethers.formatEther(await provider.getBalance(wallet.address))} ETH) | fees contract ${dep.contracts.fees} | factory ${dep.contracts.factory} | launches paused: ${await factory.launchesPaused()}`);
    console.log(`description: ${meta.description} | website: ${meta.website || "-"} | picture: ${(meta.image ?? "").length} characters | metadata ${metadataURI.length} characters`);
    const gas = await fees.launch.estimateGas(...args, { value: first });
    console.log("gas needed:", gas.toString());
    if (process.env.DRY) return console.log("dry run: nothing sent");
    const rc = await (await fees.launch(...args, { value: first, gasLimit: (gas * 12n) / 10n })).wait(1, 180_000);
    if (!rc || rc.status !== 1) throw new Error("the launch failed");
    const made = rc.logs.map((l) => { try { return fees.interface.parseLog(l); } catch { return null; } }).filter((e) => e && e.name === "Launched")[0];
    token = made.args.coin;
    dep.strategyCoin = { name: p.name, symbol: p.symbol, address: token, taxBps, pair: "ETH", launcher: wallet.address, creatorOfRecord: dep.contracts.fees, creatorFee: "100% buys the official coin and burns it", burns: official, tx: rc.hash, block: rc.blockNumber, firstBuyEth: ethers.formatEther(first), launchedAt: new Date().toISOString() };
    fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
    console.log("LAUNCHED", token, "| tx", rc.hash, "| gas", rc.gasUsed.toString());
    await sleep(5000);
  }
  if (lock && !(await retry("read lock", () => fees.locked(token)))) {
    const rc = await retry("lock", async () => (await fees.lockShares(token)).wait(1, 120_000));
    dep.strategyCoin.lockTx = rc.hash;
    fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
    console.log("LOCKED | tx", rc.hash);
    await sleep(5000);
  }
  const coin = new ethers.Contract(token, art("InkbeatToken").abi, provider);
  const shares = await retry("read shares", () => fees.sharesOf(token)), locked = await retry("read lock", () => fees.locked(token));
  console.log(`on chain: name "${await coin.name()}", symbol ${await coin.symbol()}, supply ${ethers.formatEther(await coin.totalSupply())}, creator of record ${await coin.creator()}, fee owner ${await fees.feeOwner(token)}`);
  console.log(`division: ${shares.map((s) => `${Number(s.bps) / 100}% kind ${s.kind}`).join(", ")} | locked: ${locked} | launcher holds ${ethers.formatEther(await coin.balanceOf(wallet.address))} coins | launcher balance ${ethers.formatEther(await provider.getBalance(wallet.address))} ETH`);
  dep.strategyCoin.locked = locked;
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
