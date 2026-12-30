// Launches a token on the deployed FloorFactory, from the wallet in .deployer.key.
//
//   NET=mainnet NAME=floor SYMBOL=FLOOR URI=https://... npx hardhat run scripts/launch.js
//
// The wallet that sends this is the token's creator for good: only it can withdraw the creator's
// share of the fees. DRY_RUN=1 simulates the launch on live state and sends nothing.
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const NETS = {
  mainnet: { rpc: "https://bsc-rpc.publicnode.com", explorer: "https://bscscan.com" },
  testnet: { rpc: "https://bsc-testnet-rpc.publicnode.com", explorer: "https://testnet.bscscan.com" },
};
const SEED = 10n ** 12n;
const TOKEN_ABI = ["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)", "function supplyCap() view returns (uint256)", "function contractURI() view returns (string)", "function balanceOf(address) view returns (uint256)"];
const FACTORY_ABI = ["function isCAS20Initialized(address) view returns (bool)"];

async function main() {
  const name = process.env.NET || "testnet";
  const net = NETS[name];
  const file = path.join(__dirname, "..", "deployments", `bnb-${name}.json`);
  const dep = JSON.parse(fs.readFileSync(file, "utf8"));
  const provider = new ethers.JsonRpcProvider(net.rpc);
  const wallet = new ethers.Wallet(fs.readFileSync(path.join(__dirname, "..", ".deployer.key"), "utf8").trim(), provider);
  const pad = (await ethers.getContractFactory("FloorFactory")).attach(dep.pad).connect(wallet);
  const firstBuy = ethers.parseEther(process.env.FIRST_BUY || "0");
  const args = [process.env.NAME, process.env.SYMBOL, process.env.URI, 0n];
  const value = SEED + firstBuy;

  // Simulate first, on live state, from the same wallet with the same value.
  const predicted = await pad.create.staticCall(...args, { value });
  const gas = await pad.create.estimateGas(...args, { value });
  const { gasPrice } = await provider.getFeeData();
  const balance = await provider.getBalance(wallet.address);
  console.log(`creator ${wallet.address} | balance ${ethers.formatEther(balance)} BNB`);
  console.log(`dry run ok: token would be ${predicted} | gas ${gas} = ${ethers.formatEther(gas * gasPrice)} BNB at ${ethers.formatUnits(gasPrice, "gwei")} gwei`);
  if (process.env.DRY_RUN) return;

  // Sign locally and broadcast, so the hash is known even if the RPC's reply gets lost.
  const tx = await pad.create.populateTransaction(...args, { value });
  const signed = await wallet.signTransaction({ ...tx, type: 0, chainId: dep.chainId, nonce: await provider.getTransactionCount(wallet.address, "latest"), gasLimit: (gas * 13n) / 10n, gasPrice });
  const hash = ethers.keccak256(signed);
  console.log(`sending ${hash}`);
  try { await provider.send("eth_sendRawTransaction", [signed]); } catch (e) { console.log(`broadcast reply: ${e.shortMessage || e.message} (checking the chain for the hash)`); }
  let rc = null;
  for (let i = 0; i < 40 && !rc; i++) { await new Promise((r) => setTimeout(r, 1500)); rc = await provider.getTransactionReceipt(hash).catch(() => null); }
  if (!rc) throw new Error(`no receipt for ${hash} after a minute; check ${net.explorer}/tx/${hash} before trying again`);
  if (rc.status !== 1) throw new Error(`launch reverted: ${net.explorer}/tx/${hash}`);

  const ev = rc.logs.map((l) => { try { return pad.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Created");
  const tokenAddress = ev.args.token;
  const token = new ethers.Contract(tokenAddress, TOKEN_ABI, provider);
  const [p, sqrtPrice] = await pad.state(tokenAddress);
  const record = {
    token: tokenAddress, name: await token.name(), symbol: await token.symbol(), decimals: Number(await token.decimals()),
    totalSupply: (await token.totalSupply()).toString(), supplyCap: (await token.supplyCap()).toString(), contractURI: await token.contractURI(),
    isCAS20: await new ethers.Contract(dep.factory, FACTORY_ABI, provider).isCAS20Initialized(tokenAddress),
    creator: p.creator, poolId: ev.args.id, launchTx: hash, block: rc.blockNumber, gasUsed: rc.gasUsed.toString(),
    floorStep: Number(p.rung), sqrtPriceX96: sqrtPrice.toString(), lpUnlockAt: Number(p.unlockAt), creatorBalance: (await token.balanceOf(wallet.address)).toString(),
  };
  dep.tokens = Number(await pad.count());
  dep.launched = [...(dep.launched || []), record];
  fs.writeFileSync(file, JSON.stringify(dep, null, 2) + "\n");
  console.log(JSON.stringify(record, null, 1));
  console.log(`${net.explorer}/token/${tokenAddress}`);
  console.log(`${net.explorer}/tx/${hash}`);
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
