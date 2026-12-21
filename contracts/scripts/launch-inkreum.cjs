/* eslint-disable no-console */
// Launch Inkreum's official coin on the live Inkreum factory (Ink), paired with
// ETH: 1% fee, 80% of it buys back and burns the coin, 20% to the platform
// (the Furnace, which also buys back and burns it). No first buy, no anti-MEV.
// The logo (stockpad/public-ink/brand/pfp.png, as a small WebP) and links are
// stored on-chain. Records it as `officialCoin` in deployments/ink-pad2.json.
// TAX_BPS sets the trade fee (100, 200 or 300; default 100) and CREATOR_BPS the creator's share of it.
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
  // RELAUNCH=1 retires the recorded official coin (kept on-chain, hidden on the site).
  if (dep.officialCoin && process.env.RELAUNCH !== "1") throw new Error(`already launched: ${dep.officialCoin.address}`);
  if (dep.officialCoin) { (dep.retiredOfficialCoins ??= []).push({ ...dep.officialCoin, retiredAt: new Date().toISOString() }); delete dep.officialCoin; }
  const CREATOR_BPS = Number(process.env.CREATOR_BPS ?? "0"), BURN_BPS = 8000 - CREATOR_BPS, TAX_BPS = Number(process.env.TAX_BPS ?? "100");
  if (![100, 200, 300].includes(TAX_BPS)) throw new Error("TAX_BPS must be 100, 200 or 300");
  // The compiled artifact when the contracts are built here; otherwise the two entries this script uses.
  const artifact = path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "pad2", "PadV2Factory.sol", "PadV2Factory.json");
  const abi = fs.existsSync(artifact) ? JSON.parse(fs.readFileSync(artifact, "utf8")).abi : [
    "function launch((string name,string symbol,string metadataURI,address pair,uint16 taxBps,uint16 creatorBps,uint16 holderBps,uint16 burnBps,uint16 lpBps,uint16 maxTxBps,bool antiMev) p, bytes32 salt, bytes route) payable returns (address token, bytes32 poolId)",
    "event Launched(address indexed token, address indexed creator, address indexed pair, uint16 taxBps, bytes32 poolId, uint256 pairUsdPrice8)",
  ];
  const factory = new ethers.Contract(dep.contracts.factory, abi, wallet);

  const meta = JSON.stringify({
    description: process.env.DESCRIPTION ?? "The official coin of Inkreum, the launchpad on Ink. Every trade's 1% fee buys back and burns it.",
    twitter: process.env.TWITTER ?? "https://x.com/inkreum",
    website: process.env.WEBSITE ?? "https://www.inkreum.fun",
    logo: "data:image/webp;base64," + fs.readFileSync(LOGO_WEBP).toString("base64"),
  });
  const p = { name: process.env.COIN_NAME ?? "inkreum.fun", symbol: process.env.SYMBOL ?? "INKREUM", metadataURI: meta, pair: dep.uniswap.weth, taxBps: TAX_BPS, creatorBps: CREATOR_BPS, holderBps: 0, burnBps: BURN_BPS, lpBps: 0, maxTxBps: 0, antiMev: false };
  const salt = ethers.hexlify(ethers.randomBytes(32));
  console.log("launcher", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "metadata", meta.length, "bytes");
  const gas = await factory.launch.estimateGas(p, salt, "0x");
  const tx = await factory.launch(p, salt, "0x", { gasLimit: (gas * 12n) / 10n });
  console.log("tx", tx.hash);
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Launched");
  const token = ev.args.token;
  console.log(p.symbol, token, "block", rc.blockNumber);
  dep.officialCoin = { name: p.name, symbol: p.symbol, address: token, tx: tx.hash, block: rc.blockNumber, creator: wallet.address, fees: `${TAX_BPS / 100}%: ${CREATOR_BPS / 100}% creator, ${BURN_BPS / 100}% buyback and burn, 20% platform (the Furnace); no anti-MEV; no first buy` };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
