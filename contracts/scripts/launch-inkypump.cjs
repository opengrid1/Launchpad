/* eslint-disable no-console */
// Launch a coin on the Inkypump factory (Ink): ETH pair, no first buy. HOLDER_REWARDS=1 with BASKET
// (comma-separated stock addresses, up to 4) pays holders in stocks; without it the holder share goes to the creator.
//   RPC_URL=... PRIVATE_KEY=... NAME=... SYMBOL=... LOGO_WEBP=... [DESCRIPTION=...] [X=...] [WEBSITE=...] node scripts/launch-inkypump.cjs
const fs = require("fs");
const { ethers } = require("ethers");
const FACTORY = "0x0E4C3A944d86243c4463045Ba704645608C865f4", WETH = "0x4200000000000000000000000000000000000006";
const ABI = [
  "function launch((string name, string symbol, string metadataURI, address pair, uint256 minPairOut, address[] basket, bool holderRewards) p, bytes32 salt, bytes route) payable returns (address token, bytes32 poolId)",
  "event Launched(address indexed token, address indexed creator, address indexed pair, uint16 taxBps, bytes32 poolId, uint256 pairUsdPrice8, bool holderRewards)",
];
(async () => {
  const { RPC_URL, PRIVATE_KEY, NAME, SYMBOL, LOGO_WEBP } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !NAME || !SYMBOL || !LOGO_WEBP) throw new Error("RPC_URL, PRIVATE_KEY, NAME, SYMBOL and LOGO_WEBP are required");
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  if (Number((await provider.getNetwork()).chainId) !== 57073) throw new Error("expected Ink (57073)");
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const f = new ethers.Contract(FACTORY, ABI, wallet);
  const meta = { description: process.env.DESCRIPTION ?? "", image: "data:image/webp;base64," + fs.readFileSync(LOGO_WEBP).toString("base64") };
  if (process.env.WEBSITE) meta.website = process.env.WEBSITE;
  if (process.env.X) meta.x = process.env.X;
  const holderRewards = process.env.HOLDER_REWARDS === "1";
  const basket = holderRewards && process.env.BASKET ? process.env.BASKET.split(",").map((a) => ethers.getAddress(a.trim())) : [];
  const p = { name: NAME, symbol: SYMBOL, metadataURI: JSON.stringify(meta), pair: WETH, minPairOut: 0, basket, holderRewards };
  const salt = ethers.hexlify(ethers.randomBytes(32));
  console.log("launcher", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "metadata", p.metadataURI.length, "bytes", "holderRewards", holderRewards, "basket", basket);
  const gas = await f.launch.estimateGas(p, salt, "0x");
  const tx = await f.launch(p, salt, "0x", { gasLimit: (gas * 12n) / 10n });
  console.log("tx", tx.hash);
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return f.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Launched");
  console.log(SYMBOL, ev.args.token, "block", rc.blockNumber, "taxBps", String(ev.args.taxBps));
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
