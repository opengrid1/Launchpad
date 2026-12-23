/* eslint-disable no-console */
// Reads the deployed Inkbeat contracts on Ink and checks they are wired as deployments/ink-inkbeat.json says:
// who the admin is, that the deployer's setup rights are gone, that each contract points at the others, the
// hook's rules, and the approved pairs. Read-only.
//   RPC_URL=https://rpc-gel.inkonchain.com node scripts/inkbeat-check.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));

(async () => {
  const dep = JSON.parse(fs.readFileSync((process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json")), "utf8"));
  const provider = new ethers.JsonRpcProvider(process.env.RPC_URL ?? "https://rpc-gel.inkonchain.com", undefined, { staticNetwork: true });
  const c = dep.contracts;
  const hook = new ethers.Contract(c.hook, art("InkbeatHook").abi, provider);
  // The second set's factory is the one without collect, and its fee recipient is the fees contract.
  const V2 = !!c.fees, FACTORY = V2 ? "InkbeatFactoryV2" : "InkbeatFactory";
  const factory = new ethers.Contract(c.factory, art(FACTORY).abi, provider);
  const tokenDeployer = new ethers.Contract(c.tokenDeployer, art("InkbeatTokenDeployer").abi, provider);
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const checks = [];
  const check = (what, ok, shown) => { checks.push(ok); console.log(ok ? "  ok  " : "  FAIL", what, shown ?? ""); };

  // The deployed code is the code that was tested.
  for (const [name, addr] of [["InkbeatHook", c.hook], [FACTORY, c.factory], ["InkbeatTokenDeployer", c.tokenDeployer], ["InkbeatRouter", c.router], ...(V2 ? [["InkbeatFees", c.fees]] : [])]) {
    const code = await provider.getCode(addr), built = art(name).deployedBytecode;
    // Immutables are filled in at deploy, so compare lengths and the parts around them.
    check(`${name} is the tested build`, code.length === built.length && code.slice(0, 200) === built.slice(0, 200), `${(code.length - 2) / 2} bytes`);
  }
  check("factory admin", same(await factory.admin(), dep.admin), await factory.admin());
  check("factory owner renounced", (await factory.owner()) === ethers.ZeroAddress, await factory.owner());
  check("fee recipient", same(await factory.feeRecipient(), V2 ? c.fees : dep.admin), await factory.feeRecipient());
  if (V2) {
    const fees = new ethers.Contract(c.fees, art("InkbeatFees").abi, provider), first = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "ink-inkbeat.json"), "utf8"));
    check("no collect in the factory", !factory.interface.fragments.some((f) => f.name === "collect") && (await provider.call({ to: c.factory, data: "0x" + ethers.id("collect(address,uint16,address)").slice(2, 10) + "0".repeat(192) }).then(() => false, () => true)));
    check("fees: this factory and router", same(await fees.factory(), c.factory) && same(await fees.router(), c.router));
    check("fees: the official coin and its own set", same(await fees.official(), first.officialCoin.address) && same(await fees.officialRouter(), first.contracts.router) && same(await fees.officialFactory(), first.contracts.factory), await fees.official());
    check("fees: treasury is the admin, flywheel 50%", same(await fees.treasury(), dep.admin) && (await fees.flywheelBps()) === 5000n);
    check("fees: a buyback is 0.003 ETH at most, a minute apart", (await fees.BUYBACK_MAX()) === ethers.parseEther("0.003") && (await fees.BUYBACK_GAP()) === 60n);
  }
  check("factory hook", same(await factory.hook(), c.hook));
  check("factory router", same(await factory.converter(), c.router));
  check("hook factory", same(await hook.factory(), c.factory));
  check("hook admin", same(await hook.admin(), dep.admin));
  check("coin deployer factory", same(await tokenDeployer.factory(), c.factory));
  check("launches open", !(await factory.launchesPaused()));
  check("split 75 / 20 / 5", (await factory.RESERVE_BPS()) === 7500n && (await factory.PLATFORM_BPS()) === 2000n && (await factory.CREATOR_BPS()) === 500n);
  check("hook keeps 75%, a fifth of it to burn", (await hook.RESERVE_BPS()) === 7500n && (await hook.BURN_SHARE_BPS()) === 2000n);
  check("catch at 1.5% within 15 s, half of the sale", (await hook.CATCH_TRIGGER_BPS()) === 150n && (await hook.CATCH_WINDOW()) === 15n && (await hook.CATCH_SHARE_BPS()) === 5000n);
  check("reference prices: 600 s slow, 60 s fast, 1% band", (await hook.REF_SLOW()) === 600n && (await hook.REF_FAST()) === 60n && (await hook.REF_BAND_BPS()) === 100n);
  const perms = await hook.getHookPermissions();
  check("hook guards pool creation and liquidity", perms.beforeInitialize && perms.beforeAddLiquidity && perms.beforeSwap && perms.afterSwap);
  const eth = await factory.quoteAssets(ethers.ZeroAddress);
  check("ETH is the zero address, priced by Chainlink", eth.approved && eth.feed.toLowerCase() === "0x963d5d3ad2dfd3fe759d376ff62a0963176dbdf5", eth.feed);
  check("tick pace 1 / 5 / 30 / 1800 s", [await hook.TICK_ACTIVE(), await hook.TICK_RECENT(), await hook.TICK_HOUR(), await hook.TICK_IDLE()].join() === "1,5,30,1800");
  const n = Number(await factory.quoteCount());
  let approved = 0;
  for (let i = 0; i < n; i++) if ((await factory.quoteAssets(await factory.quoteList(i))).approved) approved++;
  check("pairs approved", approved === 14, `${approved} (ETH and 13 stocks)`);
  console.log("coins launched:", (await factory.totalTokens()).toString(), "| ETH price the factory reads: $" + Number(await factory.pairUsdPrice(ethers.ZeroAddress)) / 1e8);
  console.log(checks.every(Boolean) ? "all checks passed" : "SOME CHECKS FAILED");
  if (!checks.every(Boolean)) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
