import { ethers, network } from "hardhat";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { NETS, INK, BASE, BASE_LP, BIT, addr, deployStack, readFeedUsd8, seedable } from "./pad-lib";
import { inkPairsPriced } from "./ink-pair-prices";

// Deploys the pad launchpad: one Uniswap v4 hook, the fee bank, the vaults,
// Evolve + DAO, the 10 plugin modules, the factory, the router and the Furnace.
//
// Ink mainnet (chain 57073), with a funded deployer key in .env.deployer:
//   npx hardhat --config hardhat.config.pad.ts run scripts/deploy-pad.ts --network ink
//
// Dry run on a local chain (deploys a mock WETH and a real PoolManager first,
// then launches a coin and trades it to prove the wiring):
//   npx hardhat --config hardhat.config.pad.ts run scripts/deploy-pad.ts
//
// Rehearsal against a fork of Ink mainnet: see test/pad/ink.fork.test.ts.
//
// Env (all optional on Ink):
//   ADMIN            platform admin wallet (pause, fee recipient, pair assets, recover LP)
//   KEEPER           cron wallet the admin later makes the Furnace keeper
//   ATTESTER         wallet that signs Agent Pass claims (default: ADMIN)
//   START_MCAP_USD   opening market cap in USD (default 5000)
//   LAUNCH_FEE_ETH   flat launch fee in ETH (default 0)
//   PLATFORM_BPS     platform share of the 1% base fee (default 2000 = 20%)
//   SWAP_ROUTER      Uniswap V3 style router the Furnace uses for pair assets (default none)
//   ETH_USD          ETH price kept on file for when the feed is stale (default: the feed's
//                    price at deployment)

async function main() {
  const [signer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const local = chainId === 31337;
  const net = NETS[chainId] ?? NETS[57073];
  if (!local && !NETS[chainId]) throw new Error(`unexpected chain ${chainId}: this script knows ${Object.keys(NETS).join(" and ")}`);

  // a rehearsal on a fork: reads at the fork's own block fail until the local chain has a block of its own
  if (!local && network.name === "hardhat") await network.provider.send("evm_mine");

  let PM = net.poolManager, WETH = net.weth, feed = net.ethUsdFeed;
  if (local) {
    const weth = await (await ethers.getContractFactory("MockWETH")).deploy();
    await weth.waitForDeployment();
    WETH = await weth.getAddress();
    const art = JSON.parse(
      readFileSync(join(__dirname, "../../node_modules/@uniswap/v4-core/out/PoolManager.sol/PoolManager.json"), "utf8"),
    );
    const pm = await new ethers.ContractFactory(art.abi, art.bytecode.object, signer).deploy(signer.address);
    await pm.waitForDeployment();
    PM = await pm.getAddress();
    feed = ethers.ZeroAddress;
  }
  const admin = addr(process.env.ADMIN ?? (local ? signer.address : net.admin));
  const keeper = addr(process.env.KEEPER ?? (local ? signer.address : net.keeper));
  const startMcapUsd8 = BigInt(process.env.START_MCAP_USD ?? "5000") * 10n ** 8n;
  const launchFee = ethers.parseEther(process.env.LAUNCH_FEE_ETH ?? "0");
  const platformBps = Number(process.env.PLATFORM_BPS ?? "2000");
  // the price on file backs the feed up: start it at the feed's own price
  const wethUsd8 = process.env.ETH_USD ? BigInt(process.env.ETH_USD) * 10n ** 8n : (await readFeedUsd8(feed)) || 3000n * 10n ** 8n;
  console.log(`chain ${chainId}  deployer ${signer.address}  admin ${admin}  keeper ${keeper}  ETH on file $${Number(wethUsd8) / 1e8}`);

  const s = await deployStack({
    poolManager: PM, weth: WETH, wethFeed: feed, wethUsd8, admin, attester: process.env.ATTESTER ?? admin,
    startMcapUsd8, launchFee, platformBps, swapRouter: process.env.SWAP_ROUTER ?? ethers.ZeroAddress,
    // the deploy lists the pair assets itself, so the admin has nothing to approve one by one. On Ink each stock
    // goes in at what its pool trades at now. SEED_PAIRS=0 leaves the listing to the admin, as it used to be.
    pairs: !local && process.env.SEED_PAIRS !== "0" ? seedable(chainId === INK.chainId ? await inkPairsPriced(ethers.provider as any) : net.pairs) : [],
    // on Base, launch liquidity is a position NFT in a locker; the shortest lock is 30 days unless a trial sets PAD_MIN_LOCK (seconds)
    lp: !local && chainId === BASE.chainId && process.env.PAD_LP !== "0" ? BASE_LP : undefined,
    minLpLock: process.env.PAD_MIN_LOCK ? Number(process.env.PAD_MIN_LOCK) : local ? 180 : 30 * 86400,
    // PAD_FACTORY=PadFactoryPermanent deploys the factory with no way to take launch liquidity out
    factory: process.env.PAD_FACTORY === "PadFactoryPermanent" ? "PadFactoryPermanent" : "PadFactory",
    log: console.log,
  });
  const { factory, router, bank } = s.contracts;
  const seeded = Number(await factory.quoteCount()) - 1;
  console.log(`wired; factory ownership renounced. Gas used: ${s.gasUsed}. ETH/USD now: ${await factory.ethUsd8()}`);

  if (local) {
    // smoke test: launch a coin with a fixed tax and Velocity, buy, sell
    const enc = ethers.AbiCoder.defaultAbiCoder();
    const params = {
      name: "Smoke", symbol: "SMOKE", metadataURI: "", quote: WETH, markets: [], modules: 1 << 23, hookTaxBps: 200, dynMaxBps: 0,
      dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0, sinks: [{ kind: 0, bps: 9000 }],
      plugins: [{ module: BIT.VELOCITY_FEE, potBps: 1000, data: enc.encode(["uint8", "uint16"], [1, 300]) }],
      vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: ethers.parseEther("0.1"),
    };
    await (await factory.launch(params, { value: launchFee + params.devBuy })).wait();
    const coinAddr = await factory.allTokens(0);
    const coin: any = await ethers.getContractAt("PadCoin", coinAddr);
    await (await router.buy(coinAddr, 0, signer.address, { value: ethers.parseEther("1") })).wait();
    const bal: bigint = await coin.balanceOf(signer.address);
    await (await coin.approve(s.addresses.router, bal)).wait();
    await (await router.sell(coinAddr, bal / 2n, 0, signer.address)).wait();
    await (await factory.pushPlatformFees([coinAddr])).wait();
    console.log("smoke ok: coin", coinAddr, "burned", ethers.formatEther(await bank.burnedCoins(await bank.poolOf(coinAddr))),
      "furnace WETH", ethers.formatEther(await (await ethers.getContractAt("MockWETH", WETH)).balanceOf(s.addresses.furnace)));
    return;
  }

  const out = {
    chainId, model: `pad: one v4 hook, 25 modules + pool-only + multi-pair, 1% base split creator/platform, ${process.env.PAD_FACTORY === "PadFactoryPermanent" ? "launch liquidity cannot be taken out" : "admin-managed liquidity"}`,
    factory: process.env.PAD_FACTORY === "PadFactoryPermanent" ? "PadFactoryPermanent" : "PadFactory",
    admin, keeper, startBlock: await ethers.provider.getBlockNumber(), platformBps,
    startMcapUsd8: startMcapUsd8.toString(), launchFee: launchFee.toString(),
    contracts: s.addresses, plugins: s.plugins,
  };
  mkdirSync(join(__dirname, "../deployments"), { recursive: true });
  // PAD_TAG=test keeps a trial deployment apart: its record gets the tag, and the website's file is left alone
  const tag = process.env.PAD_TAG ?? "";
  const file = join(__dirname, `../deployments/${network.name}-pad${tag ? "." + tag : ""}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log("written", file);

  // the website reads its addresses from this file
  // PAD_SITE names the website's file when one chain carries more than one site (Launchlab beside Origink on Ink)
  if (!tag && NETS[chainId] && network.name !== "hardhat" && network.name !== "localhost") {
    const site = {
      chainId, chainName: net.name, rpcUrl: net.rpcUrl, logsRpcUrl: net.logsRpcUrl, explorerUrl: net.explorerUrl, blockTime: net.blockTime, logsRange: net.logsRange,
      ...(net.native ? { native: net.native } : {}),
      ...(net.rpcBatch ? { rpcBatch: net.rpcBatch } : {}), ...(net.multicall ? { multicall: net.multicall } : {}),
      ...(net.logsApi ? { logsApi: net.logsApi, logsWindow: net.logsWindow } : {}),
      ...(net.fallbackRpcUrls ? { fallbackRpcUrls: net.fallbackRpcUrls } : {}),
      // a factory that cannot take launch liquidity out: the website's docs say so
      ...(process.env.PAD_FACTORY === "PadFactoryPermanent" ? { liquidity: "permanent" } : {}),
      startBlock: out.startBlock, admin, cronWallet: keeper, officialCoin: ethers.ZeroAddress,
      contracts: s.addresses, plugins: s.plugins,
      routes: Object.fromEntries(Object.values(net.routes).map((r) => [r.asset.toLowerCase(), r.hops])),
    };
    const siteFile = join(__dirname, `../../pad-web/src/deployments/${process.env.PAD_SITE ?? network.name}.json`);
    writeFileSync(siteFile, JSON.stringify(site, null, 2) + "\n");
    console.log("written", siteFile, "(set officialCoin after launching it)");
  }
  console.log(`
Next, from the admin wallet (${admin}):
  1. Launch the official coin, then Furnace.setTarget(${s.addresses.router}, <official coin>)
  2. Furnace.setKeeper(${keeper})          turns the automatic burns on
  3. NftStrategy.setKeeper / listCollection / setMarket, if NFT Strategy is used
  4. BuilderCode.setVenue(<venue>), if Builder Code is used
  5. PadFactory.setQuoteAsset(<asset>, true, <usd8>, <feed>) for each extra pair asset${seeded ? `
     (${seeded} were listed by this deploy; nothing to do unless you add one)` : `
     (the Admin page of the website lists the known assets and fills these in):`}`);
  for (const q of seeded ? [] : net.pairs) {
    const usd8 = q.usd > 0 ? BigInt(Math.round(q.usd * 1e8)) : 0n;
    console.log(`       ${q.symbol.padEnd(7)} ${q.address}  usd8 ${usd8 === 0n && !q.feed ? "<current price * 1e8>" : usd8}  feed ${q.feed || ethers.ZeroAddress}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
