// Deploys FloorFactory to X Layer, on Uniswap v4.
//
//   ADMIN=0x... FEE_RECIPIENT=0x... OPENING_CAP_USD=5000 npx hardhat run scripts/deploy-xlayer.js
//
// The deployer key is read from the file .deployer.key (never committed). The deployer only pays
// gas: it gets no role in the contract. ADMIN is permanent and is the address that can call
// pause, resume, setFeeRecipient, setLpLock and collect, so it must be a wallet you control.
//
// A Uniswap v4 hook's address has to carry its permissions, so the contract is deployed through the
// deterministic deployment proxy with a salt found here. The address is known before anything is sent.
//
// PLAN_ONLY=1 prints the opening price, the start tick and the address, and stops before touching a key.
const hre = require("hardhat");
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { XLAYER, startTickFor, capAt, okbUsd, mine } = require("./lib");

async function main() {
  const provider = new ethers.JsonRpcProvider(XLAYER.rpc, Number(XLAYER.chainId), { staticNetwork: true, batchMaxCount: 1 });
  const capUsd = Number(process.env.OPENING_CAP_USD || 5000);
  const { price, updatedAt } = await okbUsd(provider);
  const startTick = process.env.START_TICK ? Number(process.env.START_TICK) : startTickFor(capUsd / price);
  console.log(`OKB / USD ${price.toFixed(2)} (feed, updated ${new Date(updatedAt * 1000).toISOString()})`);
  console.log(`Opening market cap $${capUsd} -> start tick ${startTick} = ${capAt(startTick).toFixed(3)} OKB ($${(capAt(startTick) * price).toFixed(0)})`);

  const admin = ethers.getAddress(process.env.ADMIN);
  const feeRecipient = ethers.getAddress(process.env.FEE_RECIPIENT || process.env.ADMIN);
  const art = await hre.artifacts.readArtifact("FloorFactory");
  const size = (art.deployedBytecode.length - 2) / 2;
  if (size > 24576) throw new Error(`the contract is ${size} bytes, over the 24576 a chain accepts`);
  const { salt, address, initcode } = mine(art.bytecode, XLAYER.manager, startTick, feeRecipient, admin);
  console.log(`admin ${admin} | fee recipient ${feeRecipient}`);
  console.log(`contract ${size} bytes | salt ${BigInt(salt)} | address ${address}`);
  if ((await provider.getCode(address)) !== "0x") throw new Error("there is already a contract at that address: these exact settings were deployed before");
  if (process.env.PLAN_ONLY) return;

  const key = fs.readFileSync(path.join(__dirname, "..", ".deployer.key"), "utf8").trim();
  const deployer = new ethers.Wallet(key, provider);
  console.log(`deployer ${deployer.address} has ${ethers.formatEther(await provider.getBalance(deployer.address))} OKB`);
  // Sign locally and broadcast, so the hash is known even if the RPC's reply gets lost.
  const data = ethers.concat([salt, initcode]);
  const gas = await provider.estimateGas({ from: deployer.address, to: XLAYER.create2, data });
  const { gasPrice } = await provider.getFeeData();
  const signed = await deployer.signTransaction({ to: XLAYER.create2, data, type: 0, chainId: Number(XLAYER.chainId), nonce: await provider.getTransactionCount(deployer.address, "latest"), gasLimit: (gas * 13n) / 10n, gasPrice });
  const hash = ethers.keccak256(signed);
  console.log(`sending ${hash}`);
  try { await provider.send("eth_sendRawTransaction", [signed]); } catch (e) { console.log(`broadcast reply: ${e.shortMessage || e.message} (checking the chain for the hash)`); }
  let rc = null;
  for (let i = 0; i < 60 && !rc; i++) { await new Promise((r) => setTimeout(r, 1500)); rc = await provider.getTransactionReceipt(hash).catch(() => null); }
  if (!rc) throw new Error(`no receipt for ${hash} after 90 seconds; check ${XLAYER.explorer}/tx/${hash} before trying again`);
  if (rc.status !== 1) throw new Error(`the deployment reverted: ${XLAYER.explorer}/tx/${hash}`);
  if ((await provider.getCode(address)) === "0x") throw new Error(`nothing was deployed at ${address} (tx ${rc.hash})`);

  // Read everything back from the chain before calling it done.
  const pad = new ethers.Contract(address, art.abi, provider);
  const check = { admin: await pad.admin(), feeRecipient: await pad.feeRecipient(), manager: await pad.manager(), startTick: Number(await pad.startTick()), fee: Number(await pad.FEE()), launchesPaused: await pad.launchesPaused(), lpLock: Number(await pad.lpLock()) };
  const out = { network: "xlayer", chainId: Number(XLAYER.chainId), pad: address, salt, deployer: deployer.address, deployTx: rc.hash, block: rc.blockNumber, gasUsed: rc.gasUsed.toString(), openingCapUsd: capUsd, okbUsdAtDeploy: price, codeBytes: size, ...check };
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", "xlayer.json"), JSON.stringify(out, null, 2) + "\n");
  console.log(`Deployed FloorFactory at ${address}`);
  console.log(`${XLAYER.explorer}/address/${address}`);
  console.log(JSON.stringify(check, null, 1));
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
