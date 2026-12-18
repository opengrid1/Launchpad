/* eslint-disable no-console */
// Inkreum flywheel keeper: push the platform share of INU into the Furnace and run one buyback-and-burn.
//   KEY_FILE=<keeper key file> node scripts/furnace-keeper.cjs
const { ethers } = require("ethers");
const fs = require("fs");
(async () => {
  const p = new ethers.JsonRpcProvider("https://rpc-gel.inkonchain.com", undefined, { staticNetwork: true, batchMaxCount: 1 });
  const w = new ethers.Wallet(fs.readFileSync(process.env.KEY_FILE, "utf8").trim(), p);
  const F = "0x549f3CE544cc4fd64B8aA581A830dFc3AA4D7b8c", FACT = "0x1a08a4624E291F376447e325D17a46615ED1433b", INU = "0xfd92e22ddcE44137B848cDC64DF3323203Cfd839";
  const fac = new ethers.Contract(FACT, ["function feeRecipient() view returns(address)", "function pushPlatformFees(address[])"], w);
  const fur = new ethers.Contract(F, ["function pending() view returns(uint256)", "function burn(uint256,uint256) returns(uint256)", "function totalBurned() view returns(uint256)", "function totalEthSpent() view returns(uint256)"], w);
  const inu = new ethers.Contract(INU, ["function totalSupply() view returns(uint256)", "function platformFeesAccrued() view returns(uint256)"], p);
  const rec = await fac.feeRecipient();
  console.log("feeRecipient", rec, rec.toLowerCase() === F.toLowerCase() ? "= Furnace ✓" : "≠ Furnace");
  if (rec.toLowerCase() !== F.toLowerCase()) return;
  console.log("pending before push", ethers.formatEther(await fur.pending()));
  const tx = await fac.pushPlatformFees([INU]); console.log("push tx", tx.hash); await tx.wait();
  const pend = await fur.pending();
  console.log("pending after push", ethers.formatEther(pend), "ETH");
  if (pend === 0n) { console.log("nothing to burn yet"); return; }
  const est = await fur.burn.staticCall(0, 1);
  const min = est * 95n / 100n;
  const s0 = await inu.totalSupply();
  const b = await fur.burn(0, min); console.log("burn tx", b.hash); await b.wait();
  console.log("burned", ethers.formatEther(await fur.totalBurned()), "INU for", ethers.formatEther(await fur.totalEthSpent()), "ETH; supply", ethers.formatEther(s0), "->", ethers.formatEther(await inu.totalSupply()));
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
