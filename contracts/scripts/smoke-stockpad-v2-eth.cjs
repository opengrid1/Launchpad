/* eslint-disable no-console */
// Smoke test of a stockpad v2 deployment on a LOCAL FORK (never mainnet: it
// trades with the fork's funded test accounts): launches an ETH-paired coin
// with a first buy, has other wallets buy and sell through the router and
// checks that holders are sent ETH in those same transactions.
//   RPC_URL=http://127.0.0.1:8546 DEPLOY_FILE=... node scripts/smoke-stockpad-v2-eth.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "eth", `${name}.sol`, `${name}.json`), "utf8")).abi;
const KEYS = [
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
];
const assert = (ok, what) => { if (!ok) throw new Error("FAILED: " + what); console.log("  ok:", what); };
(async () => {
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL, undefined, { staticNetwork: true });
  if (!/127\.0\.0\.1|localhost/.test(process.env.RPC_URL)) throw new Error("local fork only");
  const dep = JSON.parse(fs.readFileSync(process.env.DEPLOY_FILE, "utf8"));
  const [creator, alice, bob] = KEYS.map((k) => new ethers.Wallet(k, provider));
  const factory = new ethers.Contract(dep.contracts.factory, art("StockPadFactory"), creator);
  const router = new ethers.Contract(dep.contracts.router, art("StockPadRouter"), provider);
  const sent = async (coin, rc) => (await coin.queryFilter(coin.filters.RewardsSent(), rc.blockNumber, rc.blockNumber)).filter((l) => l.transactionHash === rc.hash).map((l) => ({ holder: l.args.holder, amount: l.args.amount, asEth: l.args.asEth }));

  assert((await factory.TAX_BPS()) === 200n && (await factory.CREATOR_BPS()) === 0n && (await factory.HOLDER_BPS()) === 7500n, "factory: 2% fee, 0% creator, 75% holders");
  assert((await factory.owner()) === ethers.ZeroAddress && (await factory.admin()) === dep.admin, "factory: ownership renounced, admin set");

  const n = Number(await factory.totalTokens());
  const salt = ethers.zeroPadValue(ethers.toBeHex(BigInt(Date.now())), 32);
  const rcL = await (await factory.launch({ name: "Smoke", symbol: "SMOKE", metadataURI: '{"description":"smoke"}', pair: ethers.ZeroAddress }, salt, "0x", { value: ethers.parseEther("0.05") })).wait();
  const coin = new ethers.Contract(await factory.allTokens(n), art("StockPadToken"), provider);
  console.log("  launch gas", rcL.gasUsed.toString(), "coin", coin.target);
  assert(await coin.paysEth(), "coin pays native ETH");
  assert((await coin.balanceOf(creator.address)) > 0n, "creator got the first buy");
  console.log("  minAutoSend", ethers.formatEther(await coin.minAutoSend()), "ETH");

  await provider.send("evm_increaseTime", [30]);
  for (let i = 0; i < 3; i++) await provider.send("evm_mine", []);

  const c0 = await provider.getBalance(creator.address);
  const rcB = await (await router.connect(alice).buy(coin.target, "0x", 0, { value: ethers.parseEther("0.2") })).wait();
  const s1 = await sent(coin, rcB);
  console.log("  buy gas", rcB.gasUsed.toString(), "sent", s1.map((x) => `${x.holder.slice(0, 8)} ${ethers.formatEther(x.amount)} ${x.asEth ? "ETH" : "WETH"}`).join(", "));
  assert(s1.length === 1 && s1[0].holder === creator.address && s1[0].asEth, "the creator (only holder) was sent ETH in Alice's buy");
  assert((await provider.getBalance(creator.address)) - c0 === s1[0].amount, "creator's ETH balance rose by exactly that");
  const expected = (ethers.parseEther("0.2") * 200n / 10_000n) * 7500n / 10_000n;
  assert(s1[0].amount > expected * 99n / 100n && s1[0].amount <= expected, "amount is 75% of the 2% fee");

  const bal = await coin.balanceOf(alice.address);
  await (await coin.connect(alice).approve(router.target, bal)).wait();
  const rcB2 = await (await router.connect(bob).buy(coin.target, "0x", 0, { value: ethers.parseEther("0.2") })).wait();
  const s2 = await sent(coin, rcB2);
  assert(s2.length === 2 && s2.every((x) => x.asEth), "creator and Alice were both sent ETH in Bob's buy");
  const rcS = await (await router.connect(alice).sell(coin.target, bal, "0x", 0)).wait();
  const s3 = await sent(coin, rcS);
  console.log("  sell gas", rcS.gasUsed.toString(), "sent", s3.length);
  assert((await coin.pendingRewards(alice.address)) === 0n && (await coin.balanceOf(alice.address)) === 0n, "Alice sold out and is owed nothing");
  const weth = new ethers.Contract(dep.uniswap.weth, ["function balanceOf(address) view returns (uint256)"], provider);
  let pending = 0n;
  for (const w of [creator, alice, bob]) pending += await coin.pendingRewards(w.address);
  const left = (await weth.balanceOf(coin.target)) - (await coin.platformFees()) - pending;
  assert(left >= 0n && left < 10_000n, "coin holds exactly the platform share plus what is still pending");
  assert((await coin.creatorFees()) === 0n && (await coin.totalCreatorFees()) === 0n, "no creator share");
  const a0 = await weth.balanceOf(dep.admin);
  const pf = await coin.platformFees();
  await (await factory.connect(bob).pushPlatformFees([coin.target])).wait();
  assert((await weth.balanceOf(dep.admin)) - a0 === pf, "platform share pushed to the admin wallet");
  console.log("smoke test passed");
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
