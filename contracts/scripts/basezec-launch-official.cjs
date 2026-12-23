/* eslint-disable no-console */
// Launches the official coin of the ZEC launchpad on Base, paired with cbZEC, and records it in
// deployments/base-zec.json as `officialCoin`. Its name, ticker, fee and text cannot be changed afterwards, so they are
// printed and the launch is simulated before anything is sent. SUFFIX mines a launch salt that makes the coin's
// address end in the given hex (an address has no "z": "2ec" stands for ZEC).
//   RPC_URL=https://mainnet.base.org PRIVATE_KEY=... NAME="zbase.fun" SYMBOL=ZBASE CREATOR_FEE=50 [TO=creator|holders] [SUFFIX=2ec] [DESCRIPTION=..] [DRY=1]
//   node scripts/basezec-launch-official.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (dir, name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", dir, `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY, NAME, SYMBOL } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !NAME || !SYMBOL) throw new Error("RPC_URL, PRIVATE_KEY, NAME and SYMBOL are required");
  const depFile = path.join(__dirname, "..", "deployments", "base-zec.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  if (dep.officialCoin) throw new Error(`an official coin is already recorded: ${dep.officialCoin.address}`);
  const q = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "base-zec-quotes.json"), "utf8")).quotes[0];
  const provider = new ethers.JsonRpcProvider(RPC_URL, 8453, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const factory = new ethers.Contract(dep.contracts.factory, art("padz", "PadZFactory").abi, wallet);
  const creatorFee = Number(process.env.CREATOR_FEE ?? 50), to = process.env.TO ?? "creator", taxBps = 100 + creatorFee, part = Math.floor((creatorFee * 10_000) / taxBps);
  if (![0, 25, 50].includes(creatorFee)) throw new Error("CREATOR_FEE must be 0, 25 or 50");
  const suffix = (process.env.SUFFIX ?? "").toLowerCase();
  if (suffix && !/^[0-9a-f]{1,4}$/.test(suffix)) throw new Error("SUFFIX must be 1 to 4 hex characters");
  const p = {
    name: NAME, symbol: SYMBOL,
    metadataURI: JSON.stringify({ description: process.env.DESCRIPTION ?? "", image: "", x: "", website: "", telegram: "" }),
    pair: q.address, taxBps, creatorBps: to === "creator" ? part : 0, holderBps: to === "holders" ? part : 0, burnBps: 0, lpBps: 0, maxTxBps: 0, antiMev: false,
  };

  // The coin's address is CREATE2(coin deployer, salt, hash of its creation code and constructor arguments).
  const init = ethers.concat([art("pad2", "PadV2Token").bytecode, ethers.AbiCoder.defaultAbiCoder().encode(
    ["string", "string", "string", "uint256", "address", "address", "address", "address", "uint16", "uint16", "uint16", "uint16"],
    [p.name, p.symbol, p.metadataURI, ethers.parseEther("1000000000"), wallet.address, dep.contracts.factory, p.pair, dep.uniswap.poolManager, p.creatorBps, p.holderBps, 0, 0])]);
  const initHash = ethers.keccak256(init);
  let salt = ethers.hexlify(ethers.randomBytes(32)), predicted = ethers.getCreate2Address(dep.contracts.tokenDeployer, salt, initHash), tries = 1;
  const start = BigInt(ethers.hexlify(ethers.randomBytes(8)));
  for (let n = 0n; suffix && !predicted.toLowerCase().endsWith(suffix); n++, tries++) {
    if (n > 5_000_000n) throw new Error("no salt found");
    salt = ethers.zeroPadValue(ethers.toBeHex(start + n), 32);
    predicted = ethers.getCreate2Address(dep.contracts.tokenDeployer, salt, initHash);
  }

  console.log(`name "${p.name}" | ticker ${p.symbol} | pair cbZEC | fee ${taxBps / 100}% (platform 1%, ${to} ${creatorFee / 100}%) | no first buy | no picture`);
  console.log(`description: ${JSON.parse(p.metadataURI).description || "-"}`);
  console.log(`creator ${wallet.address} (balance ${ethers.formatEther(await provider.getBalance(wallet.address))} ETH) | factory ${dep.contracts.factory} | paused ${await factory.launchesPaused()}`);
  // The factory itself says which address this launch would create: it must be the one worked out here.
  const simulated = (await factory.launch.staticCall(p, salt, "0x"))[0];
  console.log(`address: ${predicted} (${tries} salts tried${suffix ? `, ends in "${suffix}"` : ""}) | the factory says ${simulated}`);
  if (simulated !== predicted) throw new Error("the factory would create a different address");
  const gas = await factory.launch.estimateGas(p, salt, "0x");
  console.log("gas needed:", gas.toString());
  if (process.env.DRY) return console.log("dry run: nothing sent");

  const rc = await (await factory.launch(p, salt, "0x", { gasLimit: (gas * 12n) / 10n })).wait(1, 180_000);
  if (!rc || rc.status !== 1) throw new Error("the launch failed");
  const token = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Launched").args.token;
  dep.officialCoin = { name: p.name, symbol: p.symbol, address: token, taxBps, creatorBps: p.creatorBps, holderBps: p.holderBps, pair: "cbZEC", creator: wallet.address, salt, tx: rc.hash, block: rc.blockNumber, firstBuyEth: "0", launchedAt: new Date().toISOString() };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  console.log("LAUNCHED", token, "| tx", rc.hash, "| gas", rc.gasUsed.toString());
  await sleep(4000);
  const coin = new ethers.Contract(token, art("pad2", "PadV2Token").abi, provider);
  console.log(`on chain: name "${await coin.name()}", symbol ${await coin.symbol()}, supply ${ethers.formatEther(await coin.totalSupply())}, creator ${await coin.creator()}, creator share ${await coin.creatorBps()} bps of the fee | wallet ${ethers.formatEther(await provider.getBalance(wallet.address))} ETH`);
})().catch((e) => { console.error(e.shortMessage ?? e.message ?? e); process.exit(1); });
