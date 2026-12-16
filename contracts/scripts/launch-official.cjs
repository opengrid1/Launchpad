/* eslint-disable no-console */
// Launches a launchpad's official coin, paired with ETH, with its logo and
// links stored on-chain, and records it in the deployment file. The creator
// wallet (PRIVATE_KEY) can be topped up first from FUNDER_KEY.
//   RPC_URL=... DEPLOY_FILE=deployments/base-stockpad.json PRIVATE_KEY=... COIN_NAME=... COIN_SYMBOL=... \
//   DESCRIPTION=... WEBSITE=... TWITTER=... LOGO_FILE=<data-url file> [FUNDER_KEY=... FUND_ETH=0.0004] [FIRST_BUY_ETH=0] [RELAUNCH=1 RELAUNCH_REASON=...] node scripts/launch-official.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "eth", `${n}.sol`, `${n}.json`), "utf8")).abi;
const need = (k) => { if (!process.env[k]) throw new Error(`${k} is required`); return process.env[k]; };

(async () => {
  const depFile = path.resolve(need("DEPLOY_FILE"));
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  // A relaunch (RELAUNCH=1) retires the recorded official coin; without it a second launch is refused.
  if (dep.official && process.env.RELAUNCH !== "1") throw new Error(`already launched: ${dep.official.address}`);
  if (dep.official) { (dep.retired ??= []).push({ ...dep.official, retiredAt: new Date().toISOString(), reason: process.env.RELAUNCH_REASON ?? "relaunched" }); delete dep.official; }
  const NAME = need("COIN_NAME"), SYMBOL = need("COIN_SYMBOL");
  const provider = new ethers.JsonRpcProvider(need("RPC_URL"), dep.chainId, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(need("PRIVATE_KEY"), provider);
  const factory = new ethers.Contract(dep.contracts.factory, art("StockPadFactory"), wallet);
  const firstBuy = ethers.parseEther(process.env.FIRST_BUY_ETH ?? "0");
  const fees = async () => {
    const base = (await provider.getBlock("latest")).baseFeePerGas, tip = ethers.parseUnits(process.env.TIP_GWEI ?? "0.002", "gwei");
    return { maxPriorityFeePerGas: tip, maxFeePerGas: base * 2n + tip, type: 2 };
  };
  if (process.env.FUNDER_KEY) {
    const funder = new ethers.Wallet(process.env.FUNDER_KEY, provider);
    const t = await funder.sendTransaction({ to: wallet.address, value: ethers.parseEther(process.env.FUND_ETH ?? "0.0004"), ...(await fees()) });
    await t.wait(1, 300_000);
    console.log("funded the creator wallet from", funder.address, t.hash);
  }
  const meta = { description: need("DESCRIPTION") };
  if (process.env.WEBSITE) meta.website = process.env.WEBSITE;
  if (process.env.TWITTER) meta.twitter = process.env.TWITTER;
  if (process.env.LOGO_FILE) meta.logo = fs.readFileSync(process.env.LOGO_FILE, "utf8").trim();
  console.log("creator", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "name", NAME, "symbol", SYMBOL, "first buy", ethers.formatEther(firstBuy));
  const n = Number(await factory.totalTokens());
  const args = [{ name: NAME, symbol: SYMBOL, metadataURI: JSON.stringify(meta), pair: ethers.ZeroAddress }, ethers.hexlify(ethers.randomBytes(32)), "0x"];
  const gas = await factory.launch.estimateGas(...args, { value: firstBuy });
  const tx = await factory.launch(...args, { value: firstBuy, gasLimit: (gas * 13n) / 10n, ...(await fees()) });
  console.log("launch tx", tx.hash);
  const rc = await tx.wait(1, 600_000);
  if (rc.status !== 1) throw new Error("launch reverted");
  const address = await factory.allTokens(n);
  const coin = new ethers.Contract(address, art("StockPadToken"), provider);
  if ((await coin.name()) !== NAME || (await coin.symbol()) !== SYMBOL || (await coin.creator()) !== wallet.address) throw new Error("the coin at that index is not ours");
  const listing = await factory.listings(address);
  dep.official = { address, name: NAME, symbol: SYMBOL, pair: "ETH", creator: wallet.address, poolId: listing.poolId, block: rc.blockNumber, tx: tx.hash, firstBuyEth: ethers.formatEther(firstBuy) };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  console.log("official coin", address, "block", rc.blockNumber, "gas", rc.gasUsed.toString(), "paysEth", await coin.paysEth(), "supply", ethers.formatEther(await coin.totalSupply()));
})().catch((e) => { console.error(e.shortMessage ?? e.message ?? e); process.exit(1); });
