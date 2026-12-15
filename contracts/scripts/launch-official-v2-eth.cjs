/* eslint-disable no-console */
// Launches the official STONKREUM on the second Stonkreum factory, paired
// with ETH, with the seal logo and description stored on-chain (taken from
// the first official coin). An optional first buy is made in the launch
// transaction; the coins it buys are then sent to COINS_TO, and the ETH that
// is left goes to SWEEP_TO.
//   RPC_URL=... PRIVATE_KEY=... [COIN_NAME=Stonkreum.fun] [RELAUNCH=1] [FIRST_BUY_ETH=0.05 COINS_TO=0x...] [SWEEP_TO=0x...] node scripts/launch-official-v2-eth.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const NAME = process.env.COIN_NAME ?? "Stonkreum.fun", SYMBOL = "STONKREUM";
const FIRST_OFFICIAL = "0x89587D36065CB81b49b783bd3CD3C210C4ccd210";
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "eth", `${n}.sol`, `${n}.json`), "utf8")).abi;

(async () => {
  const { RPC_URL, PRIVATE_KEY } = process.env;
  if (!RPC_URL || !PRIVATE_KEY) throw new Error("RPC_URL and PRIVATE_KEY are required");
  const depFile = process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ethereum-stockpad-v2.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const factory = new ethers.Contract(dep.contracts.factory, art("StockPadFactory"), wallet);
  const firstBuy = ethers.parseEther(process.env.FIRST_BUY_ETH ?? "0");
  const coinsTo = process.env.COINS_TO ? ethers.getAddress(process.env.COINS_TO) : null;
  if (firstBuy > 0n && !coinsTo) throw new Error("COINS_TO is required with a first buy");
  // A relaunch (RELAUNCH=1) retires the recorded official coin; without it a second launch is refused.
  if (dep.official && process.env.RELAUNCH !== "1") throw new Error(`already launched: ${dep.official.address}`);
  if (dep.official) { (dep.retired ??= []).push({ ...dep.official, retiredAt: new Date().toISOString(), reason: process.env.RELAUNCH_REASON ?? "relaunched" }); delete dep.official; }

  // Same seal and links as the first official coin; the description says how this one pays.
  const old = JSON.parse(await new ethers.Contract(FIRST_OFFICIAL, ["function metadataURI() view returns (string)"], provider).metadataURI());
  const metadataURI = JSON.stringify({
    description: "Certificate of Stonk Ownership. The official coin of Stonkreum. Holders are paid on every trade, straight to their wallets, for as long as they hold. Redeemable in vibes.",
    website: "https://www.stonkreum.fun", twitter: "https://x.com/stonkreum", logo: old.logo,
  });

  const fees = async () => {
    const f = await provider.getFeeData();
    const floor = ethers.parseUnits(process.env.TIP_GWEI ?? "0.05", "gwei");
    const tip = (f.maxPriorityFeePerGas ?? floor) > floor ? f.maxPriorityFeePerGas : floor;
    return { maxPriorityFeePerGas: tip, maxFeePerGas: (await provider.getBlock("latest")).baseFeePerGas * 2n + tip };
  };
  const bal0 = await provider.getBalance(wallet.address);
  console.log("creator", wallet.address, "balance", ethers.formatEther(bal0), "first buy", ethers.formatEther(firstBuy), "ETH");
  const n = Number(await factory.totalTokens());
  const salt = ethers.hexlify(ethers.randomBytes(32));
  const args = [{ name: NAME, symbol: SYMBOL, metadataURI, pair: ethers.ZeroAddress }, salt, "0x"];
  const gas = await factory.launch.estimateGas(...args, { value: firstBuy });
  const fee = await fees();
  if (bal0 < firstBuy + (gas * 13n / 10n + 200_000n) * fee.maxFeePerGas) throw new Error("not enough ETH for the first buy plus gas");
  const tx = await factory.launch(...args, { value: firstBuy, gasLimit: (gas * 13n) / 10n, ...fee, type: 2 });
  console.log("launch tx", tx.hash);
  const rc = await tx.wait(1, 600_000);
  if (rc.status !== 1) throw new Error("launch reverted");
  const address = await factory.allTokens(n);
  const coin = new ethers.Contract(address, art("StockPadToken"), wallet);
  if ((await coin.name()) !== NAME || (await coin.symbol()) !== SYMBOL || (await coin.creator()) !== wallet.address) throw new Error("the coin at that index is not ours");
  const listing = await factory.listings(address);
  dep.official = { address, name: NAME, symbol: SYMBOL, pair: "ETH", creator: wallet.address, poolId: listing.poolId, block: rc.blockNumber, tx: tx.hash, firstBuyEth: ethers.formatEther(firstBuy) };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  console.log("official coin", address, "block", rc.blockNumber, "gas", rc.gasUsed.toString(), "paysEth", await coin.paysEth());

  const bought = await coin.balanceOf(wallet.address);
  if (bought > 0n) {
    const t = await coin.transfer(coinsTo, bought, { ...(await fees()), type: 2 });
    await t.wait(1, 600_000);
    dep.official.firstBuyCoins = ethers.formatEther(bought); dep.official.firstBuyCoinsTo = coinsTo;
    fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
    console.log("first buy:", ethers.formatEther(bought), SYMBOL, `(${(Number(bought / 10n ** 18n) / 1e7).toFixed(3)}% of supply) sent to`, coinsTo, t.hash);
  }
  if (process.env.SWEEP_TO) {
    const to = ethers.getAddress(process.env.SWEEP_TO);
    const bal = await provider.getBalance(wallet.address), f2 = await fees(), cost = 21_000n * f2.maxFeePerGas;
    if (bal > cost) { const s = await wallet.sendTransaction({ to, value: bal - cost, gasLimit: 21_000n, ...f2, type: 2 }); await s.wait(1, 600_000); console.log("swept", ethers.formatEther(bal - cost), "ETH to", to); }
  }
})().catch((e) => { console.error(e.shortMessage ?? e.message ?? e); process.exit(1); });
