// Dry run against live BNB Chain state. Nothing is sent and no key is needed.
//
// It places FloorFactory's code at an unused address with an eth_call state override, then runs one
// call that launches a token, buys, sells, syncs, sells out and collects. BNB Chain's real
// CAS20Factory and PancakeSwap Infinity's real Vault and pool manager execute it.
//
//   npx hardhat run scripts/simulate-bnb.js            (mainnet)
//   NET=testnet npx hardhat run scripts/simulate-bnb.js
const { ethers } = require("hardhat");

const NETS = {
  mainnet: { rpc: "https://bsc-rpc.publicnode.com", vault: "0x238a358808379702088667322f80aC48bAd5e6c4", manager: "0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b" },
  testnet: { rpc: "https://bsc-testnet-rpc.publicnode.com", vault: "0x2CdB3EC82EE13d341Dc6E73637BE0Eab79cb79dD", manager: "0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4" },
};
const FACTORY = ethers.getAddress("0xca5f000000000000000000000000000000000000");
const PAD = ethers.getAddress("0x00000000000000000000000000000000f100f10a");
const SCENARIO = ethers.getAddress("0x00000000000000000000000000000000f100f1ab");
const CALLER = ethers.getAddress("0x00000000000000000000000000000000f100f1ca");
const START_TICK = Number(process.env.START_TICK || 192900);

async function main() {
  const name = process.env.NET || "mainnet";
  const net = NETS[name];
  // Deploy locally only to get the runtime code with its immutables filled in.
  const local = await (await ethers.getContractFactory("FloorFactory")).deploy(net.vault, net.manager, FACTORY, START_TICK, CALLER, SCENARIO);
  const padCode = await ethers.provider.getCode(await local.getAddress());
  const scenario = await ethers.getContractFactory("BnbScenario");
  const scenarioCode = (await hre.artifacts.readArtifact("BnbScenario")).deployedBytecode;
  const data = scenario.interface.encodeFunctionData("run", [PAD, FACTORY]);
  const body = {
    jsonrpc: "2.0", id: 1, method: "eth_call",
    params: [
      { from: CALLER, to: SCENARIO, data, value: ethers.toBeHex(ethers.parseEther("1")), gas: ethers.toBeHex(30_000_000) },
      "latest",
      { [PAD]: { code: padCode }, [SCENARIO]: { code: scenarioCode }, [CALLER]: { balance: ethers.toBeHex(ethers.parseEther("10")) } },
    ],
  };
  const res = await (await fetch(net.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (res.error) {
    let why = res.error.message;
    try { why += " | " + (local.interface.parseError(res.error.data)?.name || res.error.data); } catch { if (res.error.data) why += " | " + res.error.data; }
    console.log(`BNB ${name}: REVERTED: ${why}`);
    process.exitCode = 1;
    return;
  }
  const [r] = scenario.interface.decodeFunctionResult("run", res.result);
  const bnb = (x) => ethers.formatEther(x);
  const tok = (x) => Number(ethers.formatEther(x)).toLocaleString("en-US", { maximumFractionDigits: 0 });
  console.log(`BNB ${name}: the whole run completed on live state`);
  console.log(`  token address            ${r.token}`);
  console.log(`  is a live CAS20 token    ${r.initialized}  (code size ${r.codeSize})`);
  console.log(`  total supply / cap       ${tok(r.totalSupply)} / ${tok(r.supplyCap)}`);
  console.log(`  metadata link            ${r.uri}`);
  console.log(`  minting after creation   ${r.mintBlocked ? "refused" : "ALLOWED (unexpected)"}`);
  console.log(`  creator's launch buy     ${tok(r.firstBuy)} tokens for 0.05 BNB`);
  console.log(`  buy of 0.5 BNB           ${tok(r.bought)} tokens`);
  console.log(`  sold half for            ${bnb(r.soldHalfFor)} BNB`);
  console.log(`  sold the rest for        ${bnb(r.soldRestFor)} BNB   (tokens left: ${r.left})`);
  console.log(`  back from 0.55 BNB in    ${bnb(r.soldHalfFor + r.soldRestFor)} BNB`);
  console.log(`  platform fees accrued    ${bnb(r.platformFees)} BNB`);
  console.log(`  collect of 100% returned ${tok(r.collectedTokens)} tokens and ${bnb(r.collectedNative)} BNB`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
