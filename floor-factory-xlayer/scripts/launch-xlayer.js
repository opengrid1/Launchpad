// Launches a token on the deployed FloorFactory on X Layer, from the wallet in .deployer.key.
//
//   NAME="..." SYMBOL=... URI=... npx hardhat run scripts/launch-xlayer.js
//
// The wallet that sends this is the token's creator for good: only it can withdraw the creator's
// share of the fees. FIRST_BUY is an amount of OKB to buy with in the launch transaction (at most
// 3% of the supply comes back). DRY_RUN=1 simulates the launch on live state and sends nothing.
const hre = require("hardhat");
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { XLAYER } = require("./lib");

const SEED = 10n ** 12n;
const TOKEN_ABI = ["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)", "function uri() view returns (string)", "function pad() view returns (address)", "function balanceOf(address) view returns (uint256)"];

async function main() {
  const file = path.join(__dirname, "..", "deployments", "xlayer.json");
  const dep = JSON.parse(fs.readFileSync(file, "utf8"));
  const provider = new ethers.JsonRpcProvider(XLAYER.rpc, Number(XLAYER.chainId), { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(fs.readFileSync(path.join(__dirname, "..", ".deployer.key"), "utf8").trim(), provider);
  const art = await hre.artifacts.readArtifact("FloorFactory");
  const pad = new ethers.Contract(dep.pad, art.abi, wallet);
  const firstBuy = ethers.parseEther(process.env.FIRST_BUY || "0");
  const args = [process.env.NAME, process.env.SYMBOL, process.env.URI, 0n];
  if (!args[0] || !args[1] || !args[2]) throw new Error("NAME, SYMBOL and URI are all needed");
  const value = SEED + firstBuy;

  // Simulate first, on live state, from the same wallet with the same value.
  const predicted = await pad.create.staticCall(...args, { value });
  const gas = await pad.create.estimateGas(...args, { value });
  const { gasPrice } = await provider.getFeeData();
  const balance = await provider.getBalance(wallet.address);
  console.log(`creator ${wallet.address} | balance ${ethers.formatEther(balance)} OKB`);
  console.log(`dry run ok: token would be ${predicted} | gas ${gas} = ${ethers.formatEther(gas * gasPrice)} OKB at ${ethers.formatUnits(gasPrice, "gwei")} gwei`);
  if (process.env.DRY_RUN) return;

  // Sign locally and broadcast, so the hash is known even if the RPC's reply gets lost.
  const tx = await pad.create.populateTransaction(...args, { value });
  const signed = await wallet.signTransaction({ ...tx, type: 0, chainId: dep.chainId, nonce: await provider.getTransactionCount(wallet.address, "latest"), gasLimit: (gas * 13n) / 10n, gasPrice });
  const hash = ethers.keccak256(signed);
  console.log(`sending ${hash}`);
  try { await provider.send("eth_sendRawTransaction", [signed]); } catch (e) { console.log(`broadcast reply: ${e.shortMessage || e.message} (checking the chain for the hash)`); }
  let rc = null;
  for (let i = 0; i < 60 && !rc; i++) { await new Promise((r) => setTimeout(r, 1500)); rc = await provider.getTransactionReceipt(hash).catch(() => null); }
  if (!rc) throw new Error(`no receipt for ${hash} after 90 seconds; check ${XLAYER.explorer}/tx/${hash} before trying again`);
  if (rc.status !== 1) throw new Error(`launch reverted: ${XLAYER.explorer}/tx/${hash}`);

  const ev = rc.logs.map((l) => { try { return pad.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Created");
  const tokenAddress = ev.args.token;
  const token = new ethers.Contract(tokenAddress, TOKEN_ABI, provider);
  const [p, sqrtPrice] = await pad.state(tokenAddress);
  const record = {
    token: tokenAddress, name: await token.name(), symbol: await token.symbol(), decimals: Number(await token.decimals()),
    totalSupply: (await token.totalSupply()).toString(), uri: await token.uri(), madeBy: await token.pad(),
    creator: p.creator, poolId: ev.args.id, launchTx: hash, block: rc.blockNumber, gasUsed: rc.gasUsed.toString(),
    floorStep: Number(p.rung), sqrtPriceX96: sqrtPrice.toString(), lpUnlockAt: Number(p.unlockAt), creatorBalance: (await token.balanceOf(wallet.address)).toString(),
  };
  dep.tokens = Number(await pad.count());
  dep.launched = [...(dep.launched || []), record];
  fs.writeFileSync(file, JSON.stringify(dep, null, 2) + "\n");
  console.log(JSON.stringify(record, null, 1));
  console.log(`${XLAYER.explorer}/address/${tokenAddress}`);
  console.log(`${XLAYER.explorer}/tx/${hash}`);
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
