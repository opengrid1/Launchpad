/* eslint-disable no-console */
// Deploys the stockpad (2% trade fee, 75% sent to holders by the coin itself,
// 25% platform, no creator share) on the chain named by CHAIN: hook (CREATE2
// at a flag-encoding address), coin deployer, factory, router; wires them;
// approves every priced pair asset from the chain's quotes file; renounces
// factory ownership so only the immutable ADMIN keeps control; optionally
// sends the deployer's unspent ETH to SWEEP_TO.
//
// The router is set before the factory can launch anything, so no coin can be
// created without it. Plain ethers, resumable: every step is recorded in
// DEPLOY_FILE and skipped when already done. Build first with the size config:
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat compile
//   CHAIN=ink|inkbeat|inkbeat2|base|basepad|basezec [STOCKS=0] [RENOUNCE=0] RPC_URL=... PRIVATE_KEY=... ADMIN=0x... [SWEEP_TO=0x...] node scripts/deploy-stockpad.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");

const CHAINS = {
  ink: {
    chainId: 57073,
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x177778F19E89dD1012BdBe603F144088A95C4B53",
    ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5", // Chainlink ETH/USD
    // Rotation per swap: holders looked at, holders paid, smallest reward in USD (8 decimals). Gas is cheap here.
    payoutLimits: [50, 25, 1_000_000],
    quotes: "ink-stock-quotes.json",
    // Inkreum runs the second contract set (contracts/v4/pad2): each coin's creator picks its
    // fee (1 to 3%) and divides it between creator, holders and buyback-and-burn; the platform keeps 20%.
    set: "pad2",
    platformBps: 2000,
    record: "ink-pad2.json",
    tipGwei: "0.001",
  },
  // Inkbeat, on Ink: the third contract set (contracts/v4/inkbeat). Every coin keeps 75% of its fee as a
  // reserve that trades the coin by fixed rules; the platform keeps 20% and the creator 5%.
  inkbeat: {
    chainId: 57073,
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x177778F19E89dD1012BdBe603F144088A95C4B53",
    ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5", // Chainlink ETH/USD
    payoutLimits: [0, 0, 0], // not used: an Inkbeat coin pays nothing to holders
    quotes: "ink-inkbeat-quotes.json",
    set: "inkbeat",
    record: "ink-inkbeat.json",
    tipGwei: "0.001",
  },
  // Inkbeat's second set: the same hook, coin and router with a factory that cannot take liquidity out
  // (InkbeatFactoryV2), and the fees contract (InkbeatFees) as the platform's fee recipient from the start. The
  // official coin stays on the first set; the fees contract buys it through that set's router.
  inkbeat2: {
    chainId: 57073,
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x177778F19E89dD1012BdBe603F144088A95C4B53",
    ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5", // Chainlink ETH/USD
    payoutLimits: [0, 0, 0],
    quotes: "ink-inkbeat-quotes.json",
    set: "inkbeat2",
    record: "ink-inkbeat-v2.json",
    firstSet: "ink-inkbeat.json",
    flywheelBps: 5000,
    tipGwei: "0.001",
  },
  base: {
    chainId: 8453,
    poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x2626664c2603336E57B271c5C0b26F421741e481",
    ethUsdFeed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70", // Chainlink ETH/USD
    // Gas is cheap but not free: up to 15 holders paid per swap, from $0.05, so a
    // payout stays worth more than the gas it adds to a swap even if Base gas rises 50x.
    payoutLimits: [40, 15, 5_000_000],
    quotes: "base-stock-quotes.json",
    record: "base-stockpad.json",
    tipGwei: "0.002",
  },
  // The new Base launchpad (not Stonkyard): the second contract set, where each coin's
  // creator picks its fee (1 to 3%) and what it does; the platform keeps 20%. ETH pairs only.
  basepad: {
    chainId: 8453,
    // cbBTC (Chainlink-priced) and Coinbase's tokenized stocks with a pool on Base; routes in stockpad/src/lib/stocks-base.ts.
    poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x2626664c2603336E57B271c5C0b26F421741e481",
    ethUsdFeed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70", // Chainlink ETH/USD
    payoutLimits: [40, 15, 5_000_000],
    quotes: "basepad-quotes.json",
    set: "pad2",
    platformBps: 2000,
    record: "base-pad2.json",
    tipGwei: "0.002",
  },
  // The ZEC launchpad on Base: the flat-fee launcher (contracts/v4/padz) with PadV2's hook, coin and router. Coins pair
  // with Coinbase Wrapped ZEC; every trade pays 1% to the platform and the creator's own 0%, 0.25% or 0.5%, in ZEC.
  basezec: {
    chainId: 8453,
    poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
    weth: "0x4200000000000000000000000000000000000006",
    swapRouter02: "0x2626664c2603336E57B271c5C0b26F421741e481",
    ethUsdFeed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70", // Chainlink ETH/USD
    payoutLimits: [40, 15, 5_000_000],
    quotes: "base-zec-quotes.json",
    set: "padz",
    record: "base-zec.json",
    tipGwei: "0.002",
  },
};
const C = CHAINS[process.env.CHAIN ?? ""];
if (!C) throw new Error(`CHAIN must be one of: ${Object.keys(CHAINS).join(", ")}`);
const POOL_MANAGER = C.poolManager, WETH = C.weth, ROUTER02 = C.swapRouter02, ETH_USD_FEED = C.ethUsdFeed, PAYOUT_LIMITS = C.payoutLimits;
const TAX_BPS = 200; // 2% of the pair side on every swap
const CREATOR_BPS = 0;
const HOLDER_BPS = 7500; // the rest (25%) is the platform's
// beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const SWAP_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const BATCH = Number(process.env.BATCH ?? 20);

const art = (rel, name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", rel, `${name}.sol`, `${name}.json`), "utf8"));
const PADZ = C.set === "padz";
const PAD2 = C.set === "pad2" || PADZ;
const BEAT2 = C.set === "inkbeat2";
const BEAT = C.set === "inkbeat" || BEAT2;
// Inkbeat's hook also answers beforeInitialize and beforeAddLiquidity: only its factory starts a pool or adds liquidity.
const HOOK_FLAGS = BEAT ? SWAP_FLAGS | (1n << 13n) | (1n << 11n) : SWAP_FLAGS;
// Inkbeat pairs a coin with native ETH, which is the zero address in the factory and in a pool key.
const ETH_KEY = BEAT ? "0x0000000000000000000000000000000000000000" : null;
const A = {
  HookDeployer: art("v4/test", "HookDeployer"),
  Hook: BEAT ? art("v4/inkbeat", "InkbeatHook") : PAD2 ? art("v4/pad2", "PadV2Hook") : art("v4/eth", "StockPadHook"),
  TokenDeployer: BEAT ? art("v4/inkbeat", "InkbeatTokenDeployer") : PAD2 ? art("v4/pad2", "PadV2TokenDeployer") : art("v4/eth", "StockPadTokenDeployer"),
  Factory: BEAT2 ? art("v4/inkbeat", "InkbeatFactoryV2") : BEAT ? art("v4/inkbeat", "InkbeatFactory") : PADZ ? art("v4/padz", "PadZFactory") : PAD2 ? art("v4/pad2", "PadV2Factory") : art("v4/eth", "StockPadFactory"),
  Router: BEAT ? art("v4/inkbeat", "InkbeatRouter") : PAD2 ? art("v4/pad2", "PadV2Router") : art("v4/eth", "StockPadRouter"), // pad2 and inkbeat: v3, Aerodrome and v4 legs
};

(async () => {
  const { RPC_URL, PRIVATE_KEY, ADMIN } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !ADMIN) throw new Error("RPC_URL, PRIVATE_KEY and ADMIN are required");
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const net = await provider.getNetwork();
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const admin = ethers.getAddress(ADMIN);
  if (Number(net.chainId) !== C.chainId) throw new Error(`RPC is chain ${net.chainId}, expected ${C.chainId}`);
  const depFile = process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", C.record);
  const dep = fs.existsSync(depFile) ? JSON.parse(fs.readFileSync(depFile, "utf8")) : { contracts: {}, quotes: [] };
  dep.contracts ??= {}; dep.quotes ??= [];
  const save = () => fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  const startBal = await provider.getBalance(wallet.address);
  console.log("chain", net.chainId.toString(), "deployer", wallet.address, "balance", ethers.formatEther(startBal), "admin", admin);

  let nonce = await provider.getTransactionCount(wallet.address, "pending");
  let gasUsed = 0n, gasCost = 0n;
  async function fees() {
    const f = await provider.getFeeData();
    // TIP_GWEI sets a floor under the suggested tip (the suggestion can be near zero, which is slow to be included).
    const floor = ethers.parseUnits(process.env.TIP_GWEI ?? C.tipGwei, "gwei");
    const suggested = f.maxPriorityFeePerGas ?? floor;
    const tip = suggested > floor ? suggested : floor;
    const base = (await provider.getBlock("latest")).baseFeePerGas ?? f.gasPrice ?? 1_000_000_000n;
    return { maxPriorityFeePerGas: tip, maxFeePerGas: base * 2n + tip };
  }
  /** Send transactions with consecutive nonces, then wait for all of them. */
  async function sendAll(list) {
    const fee = await fees();
    const sent = [];
    for (const { what, tx } of list) {
      const gasLimit = tx.gasLimit ?? ((await provider.estimateGas({ ...tx, from: wallet.address })) * 12n) / 10n;
      const res = await wallet.sendTransaction({ ...tx, ...fee, gasLimit, nonce: nonce++, type: 2 });
      sent.push({ what, res });
    }
    const out = [];
    for (const { what, res } of sent) {
      const rc = await res.wait(1, 600_000);
      if (!rc || rc.status !== 1) throw new Error(`${what} failed: ${res.hash}`);
      gasUsed += rc.gasUsed; gasCost += rc.gasUsed * rc.gasPrice;
      out.push(rc);
    }
    return out;
  }
  const send = async (what, tx) => { const [rc] = await sendAll([{ what, tx }]); console.log(" ", what, rc.hash, "gas", rc.gasUsed.toString()); return rc; };
  const deploy = async (what, a, args = []) => {
    const f = new ethers.ContractFactory(a.abi, a.bytecode, wallet);
    const rc = await send(`deploy ${what}`, await f.getDeployTransaction(...args));
    if (!(await hasCode(rc.contractAddress))) throw new Error(`${what}: no code`);
    return rc.contractAddress;
  };
  /** Whether `addr` has code. The RPC can answer from a node a block behind, so a "no" is asked again for a while. */
  async function hasCode(addr) {
    for (let i = 0; i < 15; i++) {
      if ((await provider.getCode(addr)).length > 2) return true;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  }
  const at = (a, addr) => new ethers.Contract(addr, a.abi, wallet);
  const data = (c, fn, args) => ({ to: c.target, data: c.interface.encodeFunctionData(fn, args) });

  const feed = new ethers.Contract(ETH_USD_FEED, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], provider);
  const price = process.env.ETH_USD8 ? BigInt(process.env.ETH_USD8) : BigInt((await feed.latestRoundData())[1]);
  console.log("ETH usd8", price.toString());

  // 1. Hook at a flag-encoding address. Its constructor records tx.origin (this wallet) as the one allowed to wire the factory.
  if (!dep.contracts.hook) {
    if (!dep.contracts.hookDeployer) { dep.contracts.hookDeployer = await deploy("HookDeployer", A.HookDeployer); save(); }
    const c2 = at(A.HookDeployer, dep.contracts.hookDeployer);
    const init = ethers.concat([A.Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, admin])]);
    const hash = ethers.keccak256(init);
    let hookAddr = "", salt = "";
    for (let i = 0n; i < 5_000_000n; i++) {
      const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
      const a = ethers.getCreate2Address(dep.contracts.hookDeployer, s, hash);
      if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
    }
    if (!hookAddr) throw new Error("no hook salt");
    // A run that stopped after the hook was mined finds it here and goes on.
    if ((await provider.getCode(hookAddr)).length <= 2) await send("deploy hook", data(c2, "deploy", [salt, init]));
    if (!(await hasCode(hookAddr))) throw new Error("hook: no code");
    dep.contracts.hookSalt = salt; dep.contracts.hook = hookAddr; save();
  }
  const hook = at(A.Hook, dep.contracts.hook);
  if ((await hook.deployer()) !== wallet.address && (await hook.factory()) === ethers.ZeroAddress) throw new Error("hook was not deployed by this wallet");
  console.log("hook", dep.contracts.hook);

  // 2. Coin deployer, then the factory (this wallet owns it until renounce; admin is immutable).
  if (!dep.contracts.tokenDeployer) { dep.contracts.tokenDeployer = await deploy("StockPadTokenDeployer", A.TokenDeployer); save(); }
  if (!dep.contracts.factory) {
    const args = BEAT
      ? [wallet.address, admin, POOL_MANAGER, dep.contracts.hook, dep.contracts.tokenDeployer, price]
      : PADZ
      ? [wallet.address, admin, POOL_MANAGER, dep.contracts.hook, dep.contracts.tokenDeployer, WETH, price, ...PAYOUT_LIMITS]
      : PAD2
      ? [wallet.address, admin, POOL_MANAGER, dep.contracts.hook, dep.contracts.tokenDeployer, WETH, price, C.platformBps, ...PAYOUT_LIMITS]
      : [wallet.address, admin, POOL_MANAGER, dep.contracts.hook, dep.contracts.tokenDeployer, WETH, price, TAX_BPS, CREATOR_BPS, HOLDER_BPS, ...PAYOUT_LIMITS];
    dep.contracts.factory = await deploy("factory", A.Factory, args);
    dep.deployBlock = await provider.getBlockNumber(); dep.deployedAt = new Date().toISOString(); save();
  }
  const factory = at(A.Factory, dep.contracts.factory);
  const tokenDeployer = at(A.TokenDeployer, dep.contracts.tokenDeployer);
  console.log("tokenDeployer", dep.contracts.tokenDeployer, "factory", dep.contracts.factory);

  // 3. Router (ETH routing + fee conversion), set as the factory's converter before anything can be launched.
  if (!dep.contracts.router) { dep.contracts.router = await deploy(BEAT ? "InkbeatRouter" : PAD2 ? "PadV2Router" : "StockPadRouter", A.Router, [POOL_MANAGER, dep.contracts.factory, WETH, ROUTER02]); save(); }
  console.log("router", dep.contracts.router);
  if ((await factory.converter()) === ethers.ZeroAddress) await send("factory.setConverter", data(factory, "setConverter", [dep.contracts.router]));
  if ((await factory.converter()) !== dep.contracts.router) throw new Error("converter is not the router");
  // Only now can the factory create coins and register pools.
  if ((await tokenDeployer.factory()) === ethers.ZeroAddress) await send("tokenDeployer.setFactory", data(tokenDeployer, "setFactory", [dep.contracts.factory]));
  if ((await hook.factory()) === ethers.ZeroAddress) await send("hook.setFactory", data(hook, "setFactory", [dep.contracts.factory]));
  if ((await tokenDeployer.factory()) !== dep.contracts.factory || (await hook.factory()) !== dep.contracts.factory) throw new Error("wiring does not point at the factory");

  // 3b. Second Inkbeat set: the fees contract, made the platform's fee recipient while this wallet still may.
  if (BEAT2) {
    const first = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", C.firstSet), "utf8"));
    const Fees = art("v4/inkbeat", "InkbeatFees");
    if (!dep.contracts.fees) {
      dep.contracts.fees = await deploy("InkbeatFees", Fees, [dep.contracts.factory, dep.contracts.router, first.officialCoin.address, first.contracts.router, admin, C.flywheelBps]);
      dep.feesSetup = { official: first.officialCoin.address, officialRouter: first.contracts.router, treasury: admin, flywheelBps: C.flywheelBps };
      save();
    }
    console.log("fees", dep.contracts.fees);
    if ((await factory.feeRecipient()) !== dep.contracts.fees && (await factory.owner()) === wallet.address) await send("factory.setFeeRecipient(fees)", data(factory, "setFeeRecipient", [dep.contracts.fees]));
  }

  // 4. Pair assets. WETH follows the Chainlink ETH/USD feed; stocks get the listed USD price.
  const stillOwner = (await factory.owner()) === wallet.address;
  if (process.env.QUOTES !== "0" && stillOwner) {
    const ethKey = ETH_KEY ?? WETH;
    if (((await factory.quoteAssets(ethKey)).feed).toLowerCase() !== ETH_USD_FEED.toLowerCase()) await send("ETH priced by Chainlink", data(factory, "setQuoteAsset", [ethKey, true, price, ETH_USD_FEED]));
    // STOCKS=0: only WETH now; stock pairs are approved later, once their routes are checked.
    const quotes = process.env.STOCKS === "0" ? [] : JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", C.quotes), "utf8")).quotes;
    const todo = [];
    for (const q of quotes) {
      if (!(q.usd > 0)) continue;
      if ((await factory.quoteAssets(q.address)).approved) continue;
      todo.push(q);
    }
    console.log("pair assets to approve:", todo.length, "of", quotes.length);
    for (let i = 0; i < todo.length; i += BATCH) {
      const part = todo.slice(i, i + BATCH);
      // A stock the factory refuses (not 18 decimals, no contract) is skipped, not fatal.
      const ok = [];
      for (const q of part) {
        // A Chainlink feed (8 decimals) when the asset has one, else the listed price.
        const tx = data(factory, "setQuoteAsset", [q.address, true, BigInt(Math.round(q.usd * 1e8)), q.feed ?? ethers.ZeroAddress]);
        try { await provider.estimateGas({ ...tx, from: wallet.address }); ok.push({ q, tx }); } catch (e) { console.log("  ! skipped", q.symbol, String(e.shortMessage ?? e.message).slice(0, 100)); }
      }
      await sendAll(ok.map(({ q, tx }) => ({ what: `approve ${q.symbol}`, tx: { ...tx, gasLimit: 200_000n } })));
      console.log(`  approved ${Math.min(i + BATCH, todo.length)}/${todo.length}`);
    }
    dep.quotes = [];
    for (const q of quotes) {
      const qa = await factory.quoteAssets(q.address);
      if (qa.approved) dep.quotes.push({ symbol: q.symbol, address: q.address, usd: q.usd, usd8: qa.usdPrice8.toString() });
    }
    save();
    console.log("approved on chain:", dep.quotes.length, "stocks; quoteCount", (await factory.quoteCount()).toString());
  }

  // 5. Renounce: only the immutable admin keeps control.
  if (process.env.RENOUNCE !== "0" && (await factory.owner()) === wallet.address) {
    await send("renounceOwnership", data(factory, "renounceOwnership", []));
  }
  console.log("factory owner", await factory.owner(), "admin", await factory.admin(), "feeRecipient", await factory.feeRecipient());

  Object.assign(dep, {
    chainId: Number(net.chainId), admin, feeRecipient: await factory.feeRecipient(), deployer: wallet.address, ethUsd8: price.toString(),
    uniswap: { poolManager: POOL_MANAGER, weth: WETH, swapRouter02: ROUTER02 },
    fees: BEAT ? { reserveBps: 7500, platformBps: 2000, creatorBps: 500, perCoin: "trade fee 1, 2 or 3%, chosen by the coin's creator; its division is the same for every coin" } : PAD2 ? { platformBps: C.platformBps, perCoin: "trade fee 1 to 3% and its division between creator, holders and buyback-and-burn, chosen by each coin's creator" } : { taxBps: TAX_BPS, creatorBps: CREATOR_BPS, holderBps: HOLDER_BPS, platformBps: 10000 - CREATOR_BPS - HOLDER_BPS },
    ...(PADZ ? { fees: { platformBpsOfTrade: 100, creatorBpsOfTrade: "0, 25 or 50, chosen at launch, paid to the creator or to the holders", paidIn: "the pair (ZEC)" } } : {}),
    ...(BEAT2 ? { liquidity: "launch liquidity cannot be taken out: the factory has no collect" } : {}),
    ...(BEAT
      ? { pair: "native ETH (the zero address), or an approved stock", reserve: "kept by the hook for each coin and traded by fixed rules (tick, catch, burn, release); anyone may send a tick" }
      : { payoutLimits: { visits: PAYOUT_LIMITS[0], sends: PAYOUT_LIMITS[1], minSendUsd8: PAYOUT_LIMITS[2] }, rewards: "sent to holders' wallets by the coin: on the holder's own move and in rotation on every swap" }),
  });
  save();

  // 6. Hand back what was not spent.
  if (process.env.SWEEP_TO) {
    const to = ethers.getAddress(process.env.SWEEP_TO);
    const bal = await provider.getBalance(wallet.address);
    const fee = await fees();
    const cost = 21_000n * fee.maxFeePerGas;
    if (bal > cost) {
      const res = await wallet.sendTransaction({ to, value: bal - cost, gasLimit: 21_000n, ...fee, nonce: nonce++, type: 2 });
      await res.wait(1, 600_000);
      console.log("swept", ethers.formatEther(bal - cost), "ETH to", to, res.hash);
    }
  }
  console.log("gas used", gasUsed.toString(), "cost", ethers.formatEther(gasCost), "ETH; wrote", depFile);
})().catch((e) => { console.error(e); process.exit(1); });
