/* eslint-disable no-console */
// Launch Inkreum's official coin on the live Inkreum factory (Ink), paired with
// ETH: 1% fee, 80% of it buys back and burns the coin, 20% to the platform
// (the Furnace, which also buys back and burns it). No first buy, no anti-MEV.
// The logo (stockpad/public-ink/brand/pfp.png, as a small WebP) and links are
// stored on-chain. Records it as `officialCoin` in deployments/ink-pad2.json.
//   RPC_URL=https://rpc-gel.inkonchain.com PRIVATE_KEY=... LOGO_WEBP=<path> node scripts/launch-inkreum.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");

(async () => {
  const { RPC_URL, PRIVATE_KEY, LOGO_WEBP } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !LOGO_WEBP) throw new Error("RPC_URL, PRIVATE_KEY and LOGO_WEBP are required");
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  if (Number((await provider.getNetwork()).chainId) !== 57073) throw new Error("expected Ink (57073)");
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const depFile = path.join(__dirname, "..", "deployments", "ink-pad2.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  if (dep.officialCoin) throw new Error(`already launched: ${dep.officialCoin.address}`);
  const abi = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "pad2", "PadV2Factory.sol", "PadV2Factory.json"), "utf8")).abi;
  const factory = new ethers.Contract(dep.contracts.factory, abi, wallet);

  const meta = JSON.stringify({
    description: "The official coin of Inkreum, the launchpad on Ink. Every trade's 1% fee buys back and burns it.",
    twitter: "https://x.com/inkreum",
    website: "https://www.inkreum.fun",
    logo: "data:image/webp;base64," + fs.readFileSync(LOGO_WEBP).toString("base64"),
  });
  const p = { name: "inkreum.fun", symbol: "INKREUM", metadataURI: meta, pair: dep.uniswap.weth, taxBps: 100, creatorBps: 0, holderBps: 0, burnBps: 8000, lpBps: 0, maxTxBps: 0, antiMev: false };
  const salt = ethers.hexlify(ethers.randomBytes(32));
  console.log("launcher", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "metadata", meta.length, "bytes");
  const gas = await factory.launch.estimateGas(p, salt, "0x");
  const tx = await factory.launch(p, salt, "0x", { gasLimit: (gas * 12n) / 10n });
  console.log("tx", tx.hash);
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Launched");
  const token = ev.args.token;
  console.log("INKREUM", token, "block", rc.blockNumber);
  dep.officialCoin = { name: p.name, symbol: p.symbol, address: token, tx: tx.hash, block: rc.blockNumber, fees: "1%: 80% buyback and burn, 20% platform (the Furnace buys back and burns it too); no anti-MEV; no first buy" };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
