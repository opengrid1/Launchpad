/* eslint-disable no-console */
// Deploy the LP coin set on Base (contracts/v4/lp): the hook at a CREATE2
// address whose low bits are its V4 permission flags, the position NFTs and
// the coin deployer, then wire them. Resumable: steps already in the record
// are skipped.
//   RPC_URL=... PRIVATE_KEY=... ADMIN=0x... [HOOK_DEPLOYER=0x...] node scripts/deploy-lp.cjs
// SET=reservo deploys the same set under Reservo's name (contracts/v4/reservo) on X Layer, where the native asset is
// OKB and the price feed is OKB / USD:
//   SET=reservo RPC_URL=https://rpc.xlayer.tech PRIVATE_KEY=... ADMIN=0x... node scripts/deploy-lp.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");

const SETS = {
  eqty: { chainId: 8453, chain: "Base", native: "ETH", dir: "v4/lp", prefix: "EqtyLp", record: "base-lp.json", tip: "0.002",
    poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b", feed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70" }, // Chainlink ETH/USD on Base
  reservo: { chainId: 196, chain: "X Layer", native: "OKB", dir: "v4/reservo", prefix: "Reservo", record: "xlayer-reservo.json", tip: "0.001",
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32", feed: "0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE" }, // OKB / USD on X Layer, 8 decimals
};
const S = SETS[process.env.SET ?? "eqty"];
if (!S) throw new Error(`SET must be one of: ${Object.keys(SETS).join(", ")}`);
const POOL_MANAGER = S.poolManager;
const ETH_USD_FEED = S.feed; // the native asset's price in USD
// beforeInitialize | beforeAddLiquidity | beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const HOOK_FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const art = (rel, n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", rel, `${n}.sol`, `${n}.json`), "utf8"));
const A = { HookDeployer: art("v4/test", "HookDeployer"), Hook: art(S.dir, `${S.prefix}Hook`), Positions: art(S.dir, `${S.prefix}Positions`), CoinDeployer: art(S.dir, `${S.prefix}CoinDeployer`) };

(async () => {
  const { RPC_URL, PRIVATE_KEY, ADMIN } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !ADMIN) throw new Error("RPC_URL, PRIVATE_KEY and ADMIN are required");
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== S.chainId) throw new Error(`RPC is chain ${net.chainId}, expected ${S.chain}`);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const admin = ethers.getAddress(ADMIN);
  const depFile = process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", S.record);
  const dep = fs.existsSync(depFile) ? JSON.parse(fs.readFileSync(depFile, "utf8")) : { contracts: {}, txs: {} };
  dep.contracts ??= {}; dep.txs ??= {};
  const save = () => fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
  console.log("deployer", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)), "admin", admin);

  let gasCost = 0n;
  const fees = async () => {
    const tip = ethers.parseUnits(process.env.TIP_GWEI ?? S.tip, "gwei");
    const base = (await provider.getBlock("latest")).baseFeePerGas ?? 10_000_000n;
    return { maxPriorityFeePerGas: tip, maxFeePerGas: base * 2n + tip };
  };
  const send = async (what, tx) => {
    const gasLimit = ((await provider.estimateGas({ ...tx, from: wallet.address })) * 12n) / 10n;
    const res = await wallet.sendTransaction({ ...tx, ...(await fees()), gasLimit, type: 2 });
    const rc = await res.wait(1, 600_000);
    if (!rc || rc.status !== 1) throw new Error(`${what} failed: ${res.hash}`);
    gasCost += rc.gasUsed * rc.gasPrice;
    console.log(" ", what, rc.hash, "gas", rc.gasUsed.toString());
    return rc;
  };
  const deploy = async (what, a, args) => {
    const rc = await send(`deploy ${what}`, await new ethers.ContractFactory(a.abi, a.bytecode, wallet).getDeployTransaction(...args));
    if ((await provider.getCode(rc.contractAddress)).length <= 2) throw new Error(`${what}: no code`);
    dep.txs[what] = rc.hash;
    return rc.contractAddress;
  };

  // 1. The hook, through a CREATE2 deployer, at an address carrying its flags.
  if (!dep.contracts.hookDeployer) {
    dep.contracts.hookDeployer = process.env.HOOK_DEPLOYER ? ethers.getAddress(process.env.HOOK_DEPLOYER) : await deploy("hookDeployer", A.HookDeployer, []);
    save();
  }
  if (!dep.contracts.hook) {
    const feed = new ethers.Contract(ETH_USD_FEED, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], provider);
    const ethUsd8 = BigInt((await feed.latestRoundData())[1]);
    const args = ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "address", "address", "uint64"], [POOL_MANAGER, admin, admin, ETH_USD_FEED, ethUsd8]);
    const init = ethers.concat([A.Hook.bytecode, args]);
    const hash = ethers.keccak256(init);
    let salt, addr;
    for (let i = BigInt(process.env.SALT_FROM ?? 0); i < 20_000_000n; i++) {
      const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
      const a = ethers.getCreate2Address(dep.contracts.hookDeployer, s, hash);
      if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS && (await provider.getCode(a)).length <= 2) { salt = s; addr = a; break; }
    }
    if (!addr) throw new Error("no hook salt");
    const c2 = new ethers.Contract(dep.contracts.hookDeployer, A.HookDeployer.abi, wallet);
    const rc = await send("deploy hook", { to: c2.target, data: c2.interface.encodeFunctionData("deploy", [salt, init]) });
    if ((await provider.getCode(addr)).length <= 2) throw new Error("hook: no code");
    Object.assign(dep.contracts, { hook: addr, hookSalt: salt });
    dep.txs.hook = rc.hash; dep.hookArgs = { poolManager: POOL_MANAGER, admin, feeRecipient: admin, ethUsdFeed: ETH_USD_FEED, ethUsdFallback8: ethUsd8.toString() };
    dep.startBlock = rc.blockNumber;
    save();
  }
  const hook = new ethers.Contract(dep.contracts.hook, A.Hook.abi, wallet);
  if ((await hook.deployer()) !== wallet.address && (await hook.positions()) === ethers.ZeroAddress) throw new Error("hook was not deployed by this wallet");

  // 2. Position NFTs and the coin deployer, both bound to the hook; then wire.
  if (!dep.contracts.positions) { dep.contracts.positions = await deploy("positions", A.Positions, [dep.contracts.hook]); save(); }
  if (!dep.contracts.coinDeployer) { dep.contracts.coinDeployer = await deploy("coinDeployer", A.CoinDeployer, [dep.contracts.hook]); save(); }
  if ((await hook.positions()) === ethers.ZeroAddress) {
    const rc = await send("hook.wire", { to: hook.target, data: hook.interface.encodeFunctionData("wire", [dep.contracts.positions, dep.contracts.coinDeployer]) });
    dep.txs.wire = rc.hash; save();
  }
  if ((await hook.positions()) !== dep.contracts.positions || (await hook.coinDeployer()) !== dep.contracts.coinDeployer) throw new Error("wiring mismatch");
  Object.assign(dep, { chainId: S.chainId, set: S.prefix, native: S.native, admin, feeRecipient: await hook.feeRecipient(), deployer: wallet.address, deployedAt: dep.deployedAt ?? new Date().toISOString(),
    fees: `3% of the ${S.native} side of every trade: 1% to the coin's LP positions, 2% to the platform (anti-snipe surcharge in the first 20 s to the platform)` });
  save();
  console.log("hook", dep.contracts.hook, "positions", dep.contracts.positions, "coinDeployer", dep.contracts.coinDeployer, "cost", ethers.formatEther(gasCost), `${S.native}; wrote`, depFile);
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
