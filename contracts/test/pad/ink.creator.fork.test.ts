import { expect } from "chai";
import { ethers, network } from "hardhat";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

// A coin launched through CreatorProxy on the deployed Ink launchpad: the proxy is its creator, and its
// creator fees reach the proxy's owner. FORK=1, against the addresses in deployments/ink-pad.json.
// PARAMS points at a JSON file holding the launch parameters to rehearse (default: a plain Max Tx coin).
const E = (n: number) => ethers.parseEther(String(n));
const d = JSON.parse(readFileSync(join(__dirname, "../../deployments/ink-pad.json"), "utf8"));

(process.env.FORK === "1" ? describe : describe.skip)("CreatorProxy on a fork of Ink mainnet", function () {
  it("launches as the creator and passes the creator fees to its owner", async () => {
    const [launcher, alice, bob] = await ethers.getSigners();
    // calls on the fork's own block have no hardfork history: step past it first
    await ethers.provider.send("evm_mine", []);
    for (const s of [launcher, alice, bob]) await network.provider.send("hardhat_setBalance", [s.address, "0x56BC75E2D63100000"]);
    const factory: any = await ethers.getContractAt("PadFactory", d.contracts.factory);
    const router: any = await ethers.getContractAt("PadRouter", d.contracts.router);
    const bank: any = await ethers.getContractAt("PadBank", d.contracts.bank);
    const weth: any = new ethers.Contract(await factory.weth(), ["function balanceOf(address) view returns (uint256)"], ethers.provider);
    const owner = ethers.getAddress(d.admin);

    const proxy: any = await (await ethers.getContractFactory("CreatorProxy")).deploy(owner, d.contracts.factory, d.contracts.bank);
    await proxy.waitForDeployment();
    expect(await proxy.owner()).to.equal(owner);

    const file = process.env.PARAMS;
    const p = file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).params : {
      name: "Proxy Test", symbol: "PXT", metadataURI: "", quote: await factory.weth(), markets: [], modules: 1 << 2, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0,
      snipeBps: 0, snipeWindow: 0, maxTxBps: 200, maxTxLiftTicks: 0, sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0,
    };

    // only the launcher or the owner may launch through it, and never with a dev buy
    await expect(proxy.connect(alice).launch(p)).to.be.revertedWithCustomError(proxy, "NotLauncher");
    await expect(proxy.connect(launcher).launch({ ...p, devBuy: 1 }, { value: 1 })).to.be.revertedWithCustomError(proxy, "NoDevBuy");

    const rc = await (await proxy.connect(launcher).launch(p)).wait();
    const ev = rc.logs.map((l: any) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
    const coinAddr = ev.args.token;
    const coin: any = await ethers.getContractAt("PadCoinPlus", coinAddr);
    expect(await coin.name()).to.equal(p.name);
    expect(await coin.symbol()).to.equal(p.symbol);
    expect(ev.args.creator).to.equal(await proxy.getAddress());
    expect((await factory.listings(coinAddr))[0]).to.equal(await proxy.getAddress());

    // trades: a buy, a sell, and one over the cap
    await (await router.connect(alice).buy(coinAddr, 0, alice.address, { value: E(0.01) })).wait();
    await ethers.provider.send("evm_mine", []);
    const got: bigint = await coin.balanceOf(alice.address);
    expect(got).to.be.gt(0n);
    await (await coin.connect(alice).approve(d.contracts.router, got)).wait();
    await (await router.connect(alice).sell(coinAddr, got / 2n, 0, alice.address)).wait();
    if (Number(p.maxTxBps) > 0) await expect(router.connect(bob).buy(coinAddr, 0, bob.address, { value: E(0.2) })).to.be.reverted;

    // nobody else can take the creator's fees
    await expect(bank.connect(alice).claimCreatorFees(coinAddr)).to.be.revertedWithCustomError(bank, "NotCreator");

    // anyone can trigger the collection; the money goes to the owner and nothing stays in the proxy
    const before: bigint = await weth.balanceOf(owner);
    await (await proxy.connect(bob).collect(coinAddr, await factory.weth())).wait();
    const paid: bigint = (await weth.balanceOf(owner)) - before;
    // the base fee is 1% of each trade, and the creator's share of it is 80%
    expect(paid).to.be.gt(E(0.01) * 80n / 10_000n);
    expect(paid).to.be.lt(E(0.02) * 80n / 10_000n + 1n);
    expect(await weth.balanceOf(await proxy.getAddress())).to.equal(0n);

    // ETH sent to it by mistake also goes to the owner
    await (await bob.sendTransaction({ to: await proxy.getAddress(), value: E(0.5) })).wait();
    const ethBefore = await ethers.provider.getBalance(owner);
    await (await proxy.connect(bob).sweepEth()).wait();
    expect((await ethers.provider.getBalance(owner)) - ethBefore).to.equal(E(0.5));
    console.log(`      creator fees passed to the owner: ${ethers.formatEther(paid)} WETH; deploy gas ${(await proxy.deploymentTransaction().wait()).gasUsed}, launch gas ${rc.gasUsed}`);
  });
});
