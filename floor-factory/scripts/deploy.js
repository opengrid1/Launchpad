// Deploys FloorFactory to BNB Chain.
//
//   NET=testnet ADMIN=0x... FEE_RECIPIENT=0x... OPENING_CAP_USD=5000 npx hardhat run scripts/deploy.js
//
// The deployer key is read from the file .deployer.key (never committed). The deployer only pays
// gas: it gets no role in the contract. ADMIN is permanent and is the address that can call
// pause, resume, setFeeRecipient, setLpLock and collect, so it must be a wallet you control.
//
// PLAN_ONLY=1 prints the opening price and start tick and stops before touching a key.
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const NETS = {
  mainnet: { chainId: 56n, rpc: "https://bsc-rpc.publicnode.com", vault: "0x238a358808379702088667322f80aC48bAd5e6c4", manager: "0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b", explorer: "https://bscscan.com" },
  testnet: { chainId: 97n, rpc: "https://bsc-testnet-rpc.publicnode.com", vault: "0x2CdB3EC82EE13d341Dc6E73637BE0Eab79cb79dD", manager: "0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4", explorer: "https://testnet.bscscan.com" },
};
const FACTORY = ethers.getAddress("0xca5f000000000000000000000000000000000000");
// Chainlink BNB / USD on BNB mainnet, read for the opening price on either network.
const BNB_USD_FEED = "0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE";
const SUPPLY = 1_000_000_000;

/** The tick at which the whole supply is worth `capBnb`, rounded to the pool's spacing of 60. */
function startTickFor(capBnb) {
  const tokensPerBnb = SUPPLY / capBnb;
  return Math.round(Math.log(tokensPerBnb) / Math.log(1.0001) / 60) * 60;
}

async function bnbUsd() {
  const main = new ethers.JsonRpcProvider(NETS.mainnet.rpc);
  const feed = new ethers.Contract(BNB_USD_FEED, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function decimals() view returns (uint8)"], main);
  const [, answer, , updatedAt] = await feed.latestRoundData();
  return { price: Number(answer) / 10 ** Number(await feed.decimals()), updatedAt: Number(updatedAt) };
}

async function plan() {
  const name = process.env.NET || "testnet";
  const net = NETS[name];
  if (!net) throw new Error("NET must be testnet or mainnet");
  const capUsd = Number(process.env.OPENING_CAP_USD || 5000);
  const { price, updatedAt } = await bnbUsd();
  const capBnb = capUsd / price;
  return { name, net, capUsd, price, updatedAt, capBnb, startTick: startTickFor(capBnb) };
}

async function main() {
  const p = await plan();
  console.log(`BNB / USD ${p.price.toFixed(2)} (Chainlink, updated ${new Date(p.updatedAt * 1000).toISOString()})`);
  console.log(`Opening market cap $${p.capUsd} = ${p.capBnb.toFixed(3)} BNB -> start tick ${p.startTick}`);
  if (process.env.PLAN_ONLY) return;

  const admin = ethers.getAddress(process.env.ADMIN);
  const feeRecipient = ethers.getAddress(process.env.FEE_RECIPIENT || process.env.ADMIN);
  const key = fs.readFileSync(path.join(__dirname, "..", ".deployer.key"), "utf8").trim();
  const provider = new ethers.JsonRpcProvider(p.net.rpc);
  const { chainId } = await provider.getNetwork();
  if (chainId !== p.net.chainId) throw new Error(`RPC is chain ${chainId}, expected ${p.net.chainId}`);
  const deployer = new ethers.Wallet(key, provider);
  console.log(`Network ${p.name} (chain ${chainId}) | deployer ${deployer.address} has ${ethers.formatEther(await provider.getBalance(deployer.address))} BNB`);
  console.log(`admin ${admin} | fee recipient ${feeRecipient}`);

  const F = (await ethers.getContractFactory("FloorFactory")).connect(deployer);
  const pad = await F.deploy(p.net.vault, p.net.manager, FACTORY, p.startTick, feeRecipient, admin);
  const rc = await pad.deploymentTransaction().wait(3);
  const address = await pad.getAddress();
  // Read everything back from the chain before calling it done.
  const check = { admin: await pad.admin(), feeRecipient: await pad.feeRecipient(), vault: await pad.vault(), manager: await pad.manager(), factory: await pad.factory(), startTick: Number(await pad.startTick()), launchesPaused: await pad.launchesPaused() };
  const out = { network: p.name, chainId: Number(chainId), pad: address, deployTx: rc.hash, block: rc.blockNumber, gasUsed: rc.gasUsed.toString(), openingCapUsd: p.capUsd, bnbUsdAtDeploy: p.price, ...check };
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", `bnb-${p.name}.json`), JSON.stringify(out, null, 2) + "\n");
  console.log(`Deployed FloorFactory at ${address}`);
  console.log(`${p.net.explorer}/address/${address}`);
  console.log(JSON.stringify(check, null, 1));
}
main().catch((e) => { console.error(e.shortMessage || e); process.exitCode = 1; });
