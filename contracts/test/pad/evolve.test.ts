import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, launchParams, buy, sell, warp, expectInnerRevert, M, SINK, E, coder, Pad } from "./fixture";

const enc = (types: string[], values: any[]) => coder.encode(types, values);
const SPLIT = "tuple(uint16 burn,uint16 deepen,uint16 holders,uint16 creator)";
const evolveData = (cap: number, s: [number, number, number, number]) =>
  enc(["uint16", SPLIT], [cap, { burn: s[0], deepen: s[1], holders: s[2], creator: s[3] }]);
const split = (burn: number, deepen: number, holders: number, creator: number) => ({ burn, deepen, holders, creator });

function traded(p: Pad, rc: any) {
  for (const l of rc.logs) {
    try {
      const e = p.hook.interface.parseLog(l);
      if (e && e.name === "Traded") return e.args;
    } catch {}
  }
  throw new Error("no Traded event");
}

describe("Pad Evolve, DAO and Memory", function () {
  this.timeout(900_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad();
  });

  const evolveCoin = (over: Record<string, any> = {}) =>
    launch(p, { modules: M.EVOLVE, hookTaxBps: 100, evolve: evolveData(300, [2000, 8000, 0, 0]), ...over });

  it("Evolve: the decider moves the fee and the split inside the launch caps; raises wait 1 h", async () => {
    const { addr, id } = await evolveCoin();
    const cfg = await p.hook.poolCfg(id);
    expect(Number(cfg.modules) & M.HOLDER_AIRDROP).to.not.equal(0); // turned on with Evolve
    expect((await p.evolve.coins(id)).decider).to.equal(p.creator.address);

    await buy(p, p.alice, addr, E(1));
    // 1% Evolve fee: 20% burn, 80% Deepen LPs
    expect(await p.bank.burnSpent(id)).to.equal(E(0.002));
    expect((await p.bank.deepened(id)) + (await p.bank.pendingDeepen(id))).to.equal(E(0.008));
    // a buy that asks for an exact number of coins is refused on Evolve coins
    await expectInnerRevert(p.router.connect(p.alice).buyExactOut(addr, E(1000), p.alice.address, { value: E(1) }), p.hook, "ExactOutputBuy");

    await expect(p.evolve.connect(p.alice).decide(id, 100, split(6000, 2000, 2000, 0), "")).to.be.revertedWithCustomError(p.evolve, "NotDecider");
    await expect(p.evolve.connect(p.creator).decide(id, 400, split(6000, 2000, 2000, 0), "")).to.be.revertedWithCustomError(p.evolve, "FeeAboveCap");
    await expect(p.evolve.connect(p.creator).decide(id, 100, split(5000, 2000, 0, 3000), "")).to.be.revertedWithCustomError(p.evolve, "BadSplit");
    await expect(p.evolve.connect(p.creator).decide(id, 100, split(5000, 2000, 0, 0), "")).to.be.revertedWithCustomError(p.evolve, "BadSplit");

    // no raise: applies at once
    await p.evolve.connect(p.creator).decide(id, 100, split(6000, 2000, 2000, 0), "more burn");
    const sinks = await p.bank.sinksOf(id);
    expect(sinks.map((s: any) => [Number(s.kind), Number(s.bps)])).to.deep.equal([[SINK.BURN, 6000], [SINK.DEEPEN, 2000], [SINK.AIRDROP, 2000]]);

    // a fee raise is announced, live after the notice
    await p.evolve.connect(p.creator).decide(id, 200, split(6000, 2000, 2000, 0), "raise");
    expect((await p.hook.poolCfg(id)).hookTaxBps).to.equal(100n);
    await expect(p.evolve.applyDecision(id)).to.be.revertedWithCustomError(p.evolve, "NoticeRunning");
    await warp(3601);
    await p.evolve.connect(p.bob).applyDecision(id); // anyone can apply it
    expect((await p.hook.poolCfg(id)).hookTaxBps).to.equal(200n);
    const t = traded(p, await buy(p, p.bob, addr, E(1)));
    expect(t.taxBps).to.equal(200n);

    // a creator share raise also waits; a cancel drops it; a cut back applies at once
    await p.evolve.connect(p.creator).decide(id, 200, split(5000, 2000, 2000, 1000), "pay me");
    expect((await p.evolve.pendingDecision(id)).applyAt).to.be.gt(0n);
    await p.evolve.connect(p.creator).cancelDecision(id);
    await expect(p.evolve.applyDecision(id)).to.be.revertedWithCustomError(p.evolve, "NothingPending");
    await p.evolve.connect(p.creator).decide(id, 100, split(6000, 2000, 2000, 0), "cut");
    expect((await p.hook.poolCfg(id)).hookTaxBps).to.equal(100n);
  });

  it("Evolve hooks: plugged at launch they are live at once; later changes wait the notice", async () => {
    const raidData = enc(["uint256", "uint16", "uint256", "uint16", "uint16", "uint32", "uint256"], [E(1), 0, 0, 0, 0, 0, 0]);
    const RAID = await p.plugins.BossRaid.getAddress();
    const { addr, id } = await evolveCoin({ plugins: [{ module: M.BOSS_RAID, potBps: 3000, data: raidData }] });
    let sinks = await p.bank.sinksOf(id);
    // the raid takes 30% of Evolve's fee, the split spends the other 70%
    expect(sinks.map((s: any) => [Number(s.kind), Number(s.bps)])).to.deep.equal([[SINK.PLUGIN, 3000], [SINK.BURN, 1400], [SINK.DEEPEN, 5600]]);
    await buy(p, p.alice, addr, E(1));
    expect((await p.plugins.BossRaid.raids(id)).chest).to.equal(E(0.003));

    // plug Fee Forward in slot 1 with 20%: announced, live 1 h later
    const FWD = await p.plugins.FeeForward.getAddress();
    const fwdData = enc(["address[]", "uint16[]"], [[p.carol.address], [10000]]);
    await expect(p.evolve.connect(p.creator).plug(id, 1, p.alice.address, 2000, "0x", "")).to.be.revertedWithCustomError(p.evolve, "NotListed");
    await p.evolve.connect(p.creator).plug(id, 1, FWD, 2000, fwdData, "partner");
    await expect(p.evolve.applySlot(id, 1)).to.be.revertedWithCustomError(p.evolve, "NoticeRunning");
    await warp(3601);
    await p.evolve.applySlot(id, 1);
    expect(await p.hook.isPlugin(id, FWD)).to.equal(true);
    await buy(p, p.bob, addr, E(1));
    expect(await p.plugins.FeeForward.booked(p.carol.address, p.WETH)).to.equal(E(0.002));

    // a gate can never be plugged on a live coin: hooks only move money
    const gate = p.plugins.GatedBuy;
    await p.evolve.connect(p.creator).plug(id, 2, await gate.getAddress(), 0, coder.encode(["uint32", "uint256", "address[]"], [900, 0, []]), "");
    await warp(3601);
    await expect(p.evolve.applySlot(id, 2)).to.be.revertedWithCustomError(gate, "LaunchOnly");
    await p.evolve.connect(p.creator).cancelSlot(id, 2);

    // unplug the raid: its share returns to the split
    await p.evolve.connect(p.creator).plug(id, 0, ethers.ZeroAddress, 0, "0x", "raid over");
    await warp(3601);
    await p.evolve.applySlot(id, 0);
    expect(await p.hook.isPlugin(id, RAID)).to.equal(false);
    sinks = await p.bank.sinksOf(id);
    expect(sinks.map((s: any) => [Number(s.kind), Number(s.bps)])).to.deep.equal([[SINK.PLUGIN, 2000], [SINK.BURN, 1600], [SINK.DEEPEN, 6400]]);
    await buy(p, p.bob, addr, E(1)); // trades keep running
  });

  it("DAO: holders propose, vote with what they hold for 6 h, and Evolve runs what passes", async () => {
    const { coin, addr, id } = await launch(p, { modules: M.DAO, hookTaxBps: 100, evolve: evolveData(300, [2000, 8000, 0, 0]) });
    const DAO = await p.dao.getAddress();
    expect((await p.evolve.coins(id)).decider).to.equal(DAO);
    // not even the creator decides alone
    await expect(p.evolve.connect(p.creator).decide(id, 100, split(6000, 2000, 2000, 0), "")).to.be.revertedWithCustomError(p.evolve, "NotDecider");

    await buy(p, p.alice, addr, E(0.5));
    await buy(p, p.bob, addr, E(0.1));
    await buy(p, p.carol, addr, E(0.0001));
    const action = p.evolve.interface.encodeFunctionData("decide", [id, 100, split(6000, 2000, 2000, 0), "holders first"]);
    await expect(p.dao.connect(p.carol).propose(id, [action], "x")).to.be.revertedWithCustomError(p.dao, "BelowThreshold");
    // an action must be an Evolve call on this coin
    const other = p.evolve.interface.encodeFunctionData("decide", [ethers.ZeroHash, 100, split(6000, 2000, 2000, 0), ""]);
    await expect(p.dao.connect(p.alice).propose(id, [other], "x")).to.be.revertedWithCustomError(p.dao, "BadActions");
    await expect(p.dao.connect(p.alice).propose(id, [p.dao.interface.encodeFunctionData("withdraw", [0])], "x")).to.be.revertedWithCustomError(p.dao, "BadActions");

    await p.dao.connect(p.alice).propose(id, [action], "60 / 20 / 20");
    await expect(p.dao.connect(p.alice).propose(id, [action], "again")).to.be.revertedWithCustomError(p.dao, "HasOpenProposal");
    await p.dao.connect(p.alice).vote(0, true);
    await p.dao.connect(p.bob).vote(0, false);
    await expect(p.dao.connect(p.bob).vote(0, true)).to.be.revertedWithCustomError(p.dao, "AlreadyVoted");
    await expect(p.dao.execute(0)).to.be.revertedWithCustomError(p.dao, "VotingOpen");
    await warp(6 * 3600 + 1);
    await expect(p.dao.connect(p.carol).vote(0, true)).to.be.revertedWithCustomError(p.dao, "VotingClosed");
    await p.dao.connect(p.carol).execute(0); // anyone can execute a passed proposal
    const sinks = await p.bank.sinksOf(id);
    expect(sinks.map((s: any) => [Number(s.kind), Number(s.bps)])).to.deep.equal([[SINK.BURN, 6000], [SINK.DEEPEN, 2000], [SINK.AIRDROP, 2000]]);
    const pr = await p.dao.proposal(0);
    expect(pr.executed).to.equal(true);
    expect(pr.forVotes).to.equal(await coin.balanceOf(p.alice.address));

    // a vote counts what its wallet still holds at execution: selling after voting shrinks it
    const raise = p.evolve.interface.encodeFunctionData("decide", [id, 200, split(6000, 2000, 2000, 0), "raise"]);
    await p.dao.connect(p.alice).propose(id, [raise], "raise the fee");
    await p.dao.connect(p.alice).vote(1, true);
    await sell(p, p.alice, coin, ((await coin.balanceOf(p.alice.address)) * 99n) / 100n);
    await warp(6 * 3600 + 1);
    await expect(p.dao.execute(1)).to.be.revertedWithCustomError(p.dao, "NotPassed");

    // a passed raise still waits Evolve's own notice
    await buy(p, p.bob, addr, E(1));
    await p.dao.connect(p.bob).propose(id, [raise], "raise again");
    await p.dao.connect(p.bob).vote(2, true);
    await warp(6 * 3600 + 1);
    await p.dao.execute(2);
    expect((await p.hook.poolCfg(id)).hookTaxBps).to.equal(100n);
    await warp(3601);
    await p.evolve.applyDecision(id);
    expect((await p.hook.poolCfg(id)).hookTaxBps).to.equal(200n);

    // expired proposals cannot be executed; the proposer can withdraw
    await p.dao.connect(p.bob).propose(id, [action], "late");
    await p.dao.connect(p.bob).vote(3, true);
    await warp(55 * 3600);
    await expect(p.dao.execute(3)).to.be.revertedWithCustomError(p.dao, "Expired");
    await expect(p.dao.connect(p.alice).withdraw(3)).to.be.revertedWithCustomError(p.dao, "NotProposer");
    await p.dao.connect(p.bob).withdraw(3);
  });

  it("Memory: the agent's rules mark a dumper as an enemy and charge it more; friends get a give-back", async () => {
    const m = p.plugins.MemoryHook;
    const memData = enc(["uint16", "uint16", "uint8", "uint32"], [200, 5000, SINK.BURN, 0]);
    // only a coin whose decider is an AI agent can carry Memory
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.EVOLVE, hookTaxBps: 100, evolve: evolveData(300, [2000, 8000, 0, 0]),
      plugins: [{ module: M.MEMORY, potBps: 5000, data: memData }],
    }))).to.be.revertedWithCustomError(m, "NotAgentCoin");
    await p.agentPass.connect(p.admin).setValidated(p.creator.address, true);
    const { coin, addr, id } = await evolveCoin({ plugins: [{ module: M.MEMORY, potBps: 5000, data: memData }] });

    const rule = (o: Record<string, number>) => ({
      who: 0, when: 0, whenParam: 0, holdSeconds: 0, feeBps: 0, givebackBps: 0, status: 0, statusSeconds: 0, lastSeconds: 0, ...o,
    });
    const rules = [
      rule({ who: 0, when: 1, whenParam: 300, status: 1, statusSeconds: 86400, lastSeconds: 3600 }), // a sell that drops the price 3%: enemy for 24 h
      rule({ who: 2, when: 0, feeBps: 200 }), // enemies pay +2%
      rule({ who: 5, when: 0, givebackBps: 100 }), // everyone else gets 1% back
    ];
    await expect(m.connect(p.alice).setRules(id, rules)).to.be.revertedWithCustomError(m, "NotDecider");
    await expect(m.connect(p.creator).setRules(id, [rule({ who: 2, givebackBps: 100 })])).to.be.revertedWithCustomError(m, "BadRules");
    await m.connect(p.creator).setRules(id, rules); // raises the fee: announced
    expect((await m.rulesOf(id)).length).to.equal(0);
    await expect(m.applyRules(id)).to.be.revertedWithCustomError(m, "NoticeRunning");
    await warp(3601);
    await m.applyRules(id);
    expect((await m.rulesOf(id)).length).to.equal(3);

    // half of Memory's share is kept for give-backs, the rest is routed to the burn
    await buy(p, p.alice, addr, E(2));
    expect((await m.cfgs(id)).reserve).to.equal(E(0.005));
    await buy(p, p.bob, addr, E(0.5));
    const back = await m.cashback(id, p.bob.address);
    expect(back).to.be.gt(0n); // a give-back for a wallet that is nobody's enemy
    await m.connect(p.bob).claim(id);
    expect(await p.weth.balanceOf(p.bob.address)).to.equal(back);

    // alice dumps: the price drops more than 3%, she becomes an enemy
    const dump = traded(p, await sell(p, p.alice, coin, (await coin.balanceOf(p.alice.address)) / 2n));
    expect(dump.surchargeBps).to.equal(0n);
    const w = await m.wallets(id, p.alice.address);
    expect(w.enemyUntil).to.be.gt(0n);
    const again = traded(p, await buy(p, p.alice, addr, E(0.5)));
    expect(again.surchargeBps).to.equal(200n); // enemies pay Memory's extra fee
    expect(again.fee).to.equal((again.grossQuote * 400n) / 10000n); // 1% base + 1% Evolve + 2% Memory
    expect(traded(p, await buy(p, p.bob, addr, E(0.1))).surchargeBps).to.equal(0n);

    // the agent can pardon, never mark
    await m.connect(p.creator).pardon(id, p.alice.address);
    expect(traded(p, await buy(p, p.alice, addr, E(0.1))).surchargeBps).to.equal(0n);
    // dropping the fee rule applies at once
    await m.connect(p.creator).setRules(id, [rules[2]]);
    expect((await m.rulesOf(id)).length).to.equal(1);
  });

  it("NFT Strategy resale (Evolve coins): each NFT is listed at 1.2x and the sale buys back and burns", async () => {
    const n = p.plugins.NftStrategy;
    const NFT = await p.mockNft.getAddress();
    const N = await n.getAddress();
    const market = await p.d("MockMarket", NFT, E(0.01));
    const MARKET = await market.getAddress();
    for (let i = 0; i < 4; i++) await p.mockNft.mint(MARKET);
    await n.connect(p.admin).setKeeper(p.keeper.address);
    await n.connect(p.admin).listCollection(NFT, true);
    await n.connect(p.admin).setMarket(MARKET, true);
    const nftData = (mode: number) => enc(["address", "uint8"], [NFT, mode]);
    // resale needs an Evolve coin
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500, plugins: [{ module: M.NFT_STRATEGY, potBps: 10000, data: nftData(1) }],
    }))).to.be.revertedWithCustomError(n, "BadConfig");

    const { coin, addr, id } = await evolveCoin({ hookTaxBps: 300, plugins: [{ module: M.NFT_STRATEGY, potBps: 10000, data: nftData(1) }] });
    await buy(p, p.alice, addr, E(2));
    expect((await n.coins(id)).credit).to.equal(E(0.06));
    await n.connect(p.keeper).setFloorCap(NFT, E(0.011));
    const buyCall = (t: number) => market.interface.encodeFunctionData("buy", [t, N]);
    for (const t of [1, 2, 3]) await n.connect(p.keeper).sweep(id, MARKET, buyCall(t), E(0.01), [t]);
    await expect(n.connect(p.keeper).sweep(id, MARKET, buyCall(4), E(0.01), [4])).to.be.revertedWithCustomError(n, "ListFull");
    expect(await n.resalePrice(NFT, 1)).to.equal(E(0.012));

    await expect(n.connect(p.bob).buy(NFT, 1, { value: E(0.01) })).to.be.revertedWithCustomError(n, "WrongPrice");
    const supply = await coin.totalSupply();
    await n.connect(p.bob).buy(NFT, 1, { value: E(0.012) });
    expect(await p.mockNft.ownerOf(1)).to.equal(p.bob.address);
    // the sale waits in the coin's burn queue; anyone can run it
    expect(await p.bank.pendingBurn(id)).to.equal(E(0.012));
    await p.bank.connect(p.carol).poke(id);
    expect(await p.bank.pendingBurn(id)).to.equal(0n);
    expect(await coin.totalSupply()).to.be.lt(supply);

    // full for 7 days: anyone sends the unspent ETH to the buyback
    await n.connect(p.keeper).setFloorCap(NFT, E(0.011));
    await n.connect(p.keeper).sweep(id, MARKET, buyCall(4), E(0.01), [4]);
    await expect(n.releaseToBurn(id)).to.be.revertedWithCustomError(n, "NotFull");
    await warp(7 * 86400 + 1);
    const credit = (await n.coins(id)).credit;
    await n.releaseToBurn(id);
    expect((await n.coins(id)).credit).to.equal(0n);
    expect(await p.bank.pendingBurn(id)).to.equal(credit);
  });
});
