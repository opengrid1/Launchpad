/* eslint-disable no-console */
// Runs the fees contract by hand for one coin of the second set, as the bot does on its own once the amounts are worth
// the gas: pay out the coin's creator fee as programmed, bring in and divide its platform fee, then spend the official
// coin's pot on a buyback that is burned. Anyone may call each step; the money goes only where the contract says.
//   RPC_URL=... PRIVATE_KEY=... COIN=0x... node scripts/inkbeat-fees-run.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { RPC_URL, PRIVATE_KEY, COIN } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !COIN) throw new Error("RPC_URL, PRIVATE_KEY and COIN are required");
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "ink-inkbeat-v2.json"), "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider), f = ethers.formatEther;
  const fees = new ethers.Contract(dep.contracts.fees, art("InkbeatFees").abi, wallet);
  const factory = new ethers.Contract(dep.contracts.factory, art("InkbeatFactoryV2").abi, wallet);
  const coin = new ethers.Contract(COIN, art("InkbeatToken").abi, provider);
  const official = await fees.official(), off = new ethers.Contract(official, art("InkbeatToken").abi, provider);
  // A read just after a transaction can still show the block before it: ask until it has moved.
  const settled = async (read, was) => { for (let i = 0; i < 10; i++) { const v = await read(); if (v !== was) return v; await sleep(1500); } return read(); };
  const send = async (what, go) => { const rc = await (await go()).wait(1, 120_000); if (!rc || rc.status !== 1) throw new Error(`${what} failed`); console.log(`  ${what}: tx ${rc.hash}`); await sleep(2500); return rc; };
  const parsed = (rc, name) => rc.logs.map((l) => { try { return fees.interface.parseLog(l); } catch { return null; } }).filter((e) => e && e.name === name).map((e) => e.args);

  const creatorFees = await coin.creatorFees(), platformFees = await coin.platformFees();
  console.log(`${await coin.symbol()}: creator fee waiting ${f(creatorFees)} ETH, platform fee waiting ${f(platformFees)} ETH | official pot ${f(await fees.burnPot(official))} ETH`);
  if (creatorFees > 0n) await send("pay out the creator fee as programmed", () => fees.distribute(COIN));
  if (platformFees > 0n) await send("bring in the platform fee", () => factory.pushPlatformFees([COIN]));
  const arrived = await settled(() => fees.platformIn(COIN), platformFees > 0n ? 0n : -1n);
  if (arrived > 0n) {
    const s = parsed(await send("divide the platform fee", () => fees.settle(COIN)), "PlatformSettled")[0];
    if (s) console.log(`    partner ${f(s.toPartner ?? 0n)} | flywheel ${f(s.toFlywheel ?? 0n)} | treasury ${f(s.toTreasury ?? 0n)}`);
  }
  let pot = await fees.burnPot(official), spent = 0n, burned = 0n;
  const supply0 = await off.totalSupply();
  console.log(`official pot now ${f(pot)} ETH`);
  while (pot > 0n) {
    const wait = Number(await fees.lastBuyback(official)) + 61 - Math.floor(Date.now() / 1000);
    if (wait > 0) { console.log(`  a buyback is allowed once a minute: waiting ${wait} s`); await sleep(wait * 1000); }
    const b = parsed(await send("buy the official coin and burn it", () => fees.buyback(official)), "BoughtAndBurned")[0];
    spent += b.ethSpent; burned += b.coinsBurned;
    pot = await settled(() => fees.burnPot(official), pot);
  }
  console.log(`DONE: spent ${f(spent)} ETH, burned ${f(burned)} ${await off.symbol()} | supply ${f(supply0)} -> ${f(await settled(() => off.totalSupply(), supply0))} | official pot left ${f(pot)} ETH`);
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
