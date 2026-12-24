import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, launchParams, buy, sell, warp, expectInnerRevert, M, SINK, E, coder, Pad } from "./fixture";

const enc = (types: string[], values: any[]) => coder.encode(types, values);

/** The hook's Traded event of a swap receipt. */
function traded(p: Pad, rc: any) {
  for (const l of rc.logs) {
    try {
      const e = p.hook.interface.parseLog(l);
      if (e && e.name === "Traded") return e.args;
    } catch {}
  }
  throw new Error("no Traded event");
}

describe("Pad plugins", function () {
  this.timeout(900_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad();
  });

  const wethOf = (who: string) => p.weth.balanceOf(who);

  it("Gated Buy: only listed wallets buy during the window, with a wallet cap; sells stay open", async () => {
    const g = p.plugins.GatedBuy;
    const { coin, addr, id } = await launch(p, {
      plugins: [{ module: M.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [900, E(0.5), [p.alice.address]]) }],
      devBuy: E(0.05),
    });
    expect(await coin.balanceOf(p.creator.address)).to.be.gt(0n); // the dev buy went through
    expect(await g.canBuy(id, p.alice.address)).to.equal(true);
    expect(await g.canBuy(id, p.bob.address)).to.equal(false);

    await expectInnerRevert(p.router.connect(p.bob).buy(addr, 0, p.bob.address, { value: E(0.1) }), g, "NotEligible");
    await buy(p, p.alice, addr, E(0.3));
    await expectInnerRevert(p.router.connect(p.alice).buy(addr, 0, p.alice.address, { value: E(0.3) }), g, "CapExceeded");
    await expectInnerRevert(p.router.connect(p.alice).buyExactOut(addr, E(1000), p.alice.address, { value: E(0.1) }), g, "ExactInputOnly");
    await buy(p, p.creator, addr, E(1)); // the creator is always allowed
    await sell(p, p.alice, coin, (await coin.balanceOf(p.alice.address)) / 2n); // sells are never blocked

    // the creator can add wallets until the list is sealed
    await g.connect(p.creator).addWallets(id, [p.bob.address]);
    await buy(p, p.bob, addr, E(0.1));
    await g.connect(p.creator).seal(id);
    await expect(g.connect(p.creator).addWallets(id, [p.carol.address])).to.be.revertedWithCustomError(g, "Sealed");
    await expect(g.connect(p.alice).seal(id)).to.be.revertedWithCustomError(g, "NotCreator");

    await warp(901);
    await buy(p, p.carol, addr, E(2)); // the gate never closes again, no cap
  });

  it("AI agent only: Agent Pass holders and validated agents buy during the window", async () => {
    const g = p.plugins.AgentGate;
    const { addr } = await launch(p, { plugins: [{ module: M.AGENT_ONLY, potBps: 0, data: enc(["uint32"], [3600]) }] });
    await expectInnerRevert(p.router.connect(p.alice).buy(addr, 0, p.alice.address, { value: E(0.1) }), g, "NotAnAgent");

    // alice passes the agent check: the attester signs, she claims
    const deadline = (await ethers.provider.getBlock("latest"))!.timestamp + 600;
    const digest = await p.agentPass.digest(p.alice.address, deadline);
    const sig = await p.keeper.signMessage(ethers.getBytes(digest));
    await expect(p.agentPass.connect(p.bob).claim(deadline, sig)).to.be.revertedWithCustomError(p.agentPass, "BadSignature");
    await p.agentPass.connect(p.alice).claim(deadline, sig);
    await buy(p, p.alice, addr, E(0.1));

    await p.agentPass.connect(p.admin).setValidated(p.carol.address, true);
    await buy(p, p.carol, addr, E(0.1));
    await p.agentPass.connect(p.admin).setRevoked(p.alice.address, true);
    await expectInnerRevert(p.router.connect(p.alice).buy(addr, 0, p.alice.address, { value: E(0.1) }), g, "NotAnAgent");

    // a coin picks one gate or the other
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      plugins: [
        { module: M.AGENT_ONLY, potBps: 0, data: enc(["uint32"], [3600]) },
        { module: M.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [900, 0, []]) },
      ],
    }))).to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(6);
    await warp(3601);
    await buy(p, p.bob, addr, E(0.1));
  });

  it("Fee Forward: a share of the pot goes to up to 4 addresses", async () => {
    const f = p.plugins.FeeForward;
    const { addr } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200,
      plugins: [{ module: M.FEE_FORWARD, potBps: 10000, data: enc(["address[]", "uint16[]"], [[p.bob.address, p.carol.address], [7000, 3000]]) }],
    });
    await buy(p, p.alice, addr, E(1));
    expect(await f.booked(p.bob.address, p.WETH)).to.equal(E(0.014));
    expect(await f.booked(p.carol.address, p.WETH)).to.equal(E(0.006));
    await f.connect(p.alice).flush(p.bob.address, p.WETH); // anyone can push it
    expect(await wethOf(p.bob.address)).to.equal(E(0.014));
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200,
      plugins: [{ module: M.FEE_FORWARD, potBps: 10000, data: enc(["address[]", "uint16[]"], [[p.bob.address], [9000]]) }],
    }))).to.be.revertedWithCustomError(f, "BadTargets");
  });

  it("Builder Code: books the coin's share and donates it under the creator's code", async () => {
    const b = p.plugins.BuilderCode;
    const { addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500,
      sinks: [{ kind: SINK.CREATOR, bps: 6000 }],
      plugins: [{ module: M.BUILDER_CODE, potBps: 4000, data: enc(["uint256"], [777]) }],
    });
    await buy(p, p.alice, addr, E(1));
    expect(await b.booked(id)).to.equal(E(0.02));
    await expect(b.flush(id)).to.be.revertedWithCustomError(b, "NoVenue");
    const venue = await p.d("MockVenue");
    await expect(b.connect(p.alice).setVenue(await venue.getAddress())).to.be.revertedWithCustomError(b, "NotAdmin");
    await b.connect(p.admin).setVenue(await venue.getAddress());
    await expect(b.connect(p.admin).setVenue(p.alice.address)).to.be.revertedWithCustomError(b, "VenueSet");
    await b.connect(p.bob).flush(id);
    expect(await venue.donatedTo(777)).to.equal(E(0.02));
    expect(await b.booked(id)).to.equal(0n);
  });

  it("Boss Raid: buys hit the boss, the kill pays raiders pro rata with a last-hit bonus", async () => {
    const r = p.plugins.BossRaid;
    const { addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500,
      plugins: [{
        module: M.BOSS_RAID, potBps: 10000,
        data: enc(["uint256", "uint16", "uint256", "uint16", "uint16", "uint32", "uint256"], [E(1), 0, 0, 0, 0, 0, 0]),
      }],
    });
    const raiders = [p.alice, p.bob, p.carol, p.keeper, p.deployer];
    await r.connect(p.bob).setInviter(id, p.admin.address);
    for (const w of raiders) await buy(p, w, addr, E(0.25)); // each capped at 20% of the HP
    const raid = await r.raids(id);
    expect(raid.round).to.equal(2);
    expect(raid.hp).to.equal(E(1.25));
    // chest: 5 x 0.25 x 5% = 0.0625; the kill pays min(chest, 1.5% of 1 ETH) = 0.015
    expect(raid.chest).to.equal(E(0.0475));
    expect(await r.lootOf(id, 1, p.alice.address)).to.equal(E(0.0027));
    expect(await r.lootOf(id, 1, p.deployer.address)).to.equal(E(0.0042)); // last hit: share + 10% bonus

    await r.connect(p.alice).claim(id, [1]);
    expect(await wethOf(p.alice.address)).to.equal(E(0.0027));
    await r.connect(p.alice).claim(id, [1]); // nothing twice
    expect(await wethOf(p.alice.address)).to.equal(E(0.0027));
    await r.connect(p.bob).claim(id, [1]); // 10% of bob's loot goes to who invited him
    expect(await wethOf(p.bob.address)).to.equal(E(0.00243));
    expect(await wethOf(p.admin.address)).to.equal(E(0.00027));

    // a sell deals no damage; a boss nobody kills in time escapes, the chest rolls over
    await warp(86401);
    await r.poke(id);
    const after = await r.raids(id);
    expect(after.round).to.equal(3);
    expect(after.hp).to.equal(E(1.25));
    expect(after.remaining).to.equal(E(1.25));
    expect(after.chest).to.equal(E(0.0475));
  });

  it("King of the Hill: a big enough buy takes the crown; the countdown pays the round", async () => {
    const k = p.plugins.KingOfHill;
    const { addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500,
      plugins: [{ module: M.KING_OF_HILL, potBps: 10000, data: enc(["uint32", "uint8"], [300, 1]) }],
    });
    await buy(p, p.alice, addr, E(0.5));
    await buy(p, p.bob, addr, E(0.5));
    await buy(p, p.carol, addr, E(0.001)); // under ~$25: no crown
    let h = await k.hillOf(id);
    expect(h.king).to.equal(p.bob.address);
    expect(h.prevCount).to.equal(1);
    expect(h.prev[0]).to.equal(p.alice.address);
    const pot = h.pot;
    expect(pot).to.equal(E(0.05005));

    await k.poke(id); // too early: nothing happens
    expect((await k.hillOf(id)).king).to.equal(p.bob.address);
    await warp(301);
    await k.poke(id);
    h = await k.hillOf(id);
    expect(h.king).to.equal(ethers.ZeroAddress);
    expect(h.round).to.equal(2);
    expect(await k.claimable(id, p.bob.address)).to.equal((pot * 6000n) / 10000n);
    expect(await k.claimable(id, p.alice.address)).to.equal((pot * 2500n) / 10000n);
    expect(h.pot).to.equal(pot - (pot * 6000n) / 10000n - (pot * 2500n) / 10000n); // 15% seeds the next round
    await k.connect(p.bob).claim(id);
    expect(await wethOf(p.bob.address)).to.equal((pot * 6000n) / 10000n);
  });

  it("ATH Breaker: a buy that sets a high enough new ATH wins a prime, paid if it still holds", async () => {
    const a = p.plugins.AthBreaker;
    const { coin, addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500,
      plugins: [{ module: M.ATH_BREAKER, potBps: 10000, data: enc(["uint8"], [2]) }],
    });
    await buy(p, p.carol, addr, E(1)); // doubles the price and funds the pot; the pot was empty, no prime
    expect((await a.pending(id)).winner).to.equal(ethers.ZeroAddress);
    const s0 = await a.states(id);
    expect(s0.pot).to.equal(E(0.05));
    expect(s0.ath).to.be.gte(s0.launchTick + 6932n);

    const rc = await buy(p, p.alice, addr, E(0.5));
    const t = traded(p, rc);
    const pend = await a.pending(id);
    expect(pend.winner).to.equal(p.alice.address);
    // 30% of the pot, never more than 1.5% of the quote that entered the pool
    const poolQuote = t.grossQuote - t.fee;
    expect(pend.amount).to.equal((poolQuote * 150n) / 10000n);
    expect(pend.mustHold).to.equal(await coin.balanceOf(p.alice.address));

    await a.settle(id); // too early
    expect((await a.pending(id)).winner).to.equal(p.alice.address);
    await warp(1801);
    await a.settle(id);
    expect(await a.claimable(id, p.alice.address)).to.equal(pend.amount);
    await a.connect(p.alice).claim(id);
    expect(await wethOf(p.alice.address)).to.equal(pend.amount);

    // bob wins the next prime, then sells: it goes back to the pot
    await buy(p, p.bob, addr, E(1));
    const pb = await a.pending(id);
    expect(pb.winner).to.equal(p.bob.address);
    const potBefore = (await a.states(id)).pot;
    await sell(p, p.bob, coin, (await coin.balanceOf(p.bob.address)) / 2n);
    await warp(1801);
    await a.settle(id);
    expect(await a.claimable(id, p.bob.address)).to.equal(0n);
    expect((await a.states(id)).pot).to.be.gte(potBefore + pb.amount);
  });

  it("Velocity Fee: a dump below the 4 h average pays a malus; a dip buy earns its hook tax back", async () => {
    const v = p.plugins.VelocityFee;
    const { coin, addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200,
      sinks: [{ kind: SINK.CREATOR, bps: 9000 }],
      plugins: [{ module: M.VELOCITY_FEE, potBps: 1000, data: enc(["uint8", "uint16"], [2, 300]) }],
    });
    await buy(p, p.alice, addr, E(2));
    await warp(48 * 3600); // the average catches up with the price
    const small = await sell(p, p.alice, coin, E(1000));
    expect(traded(p, small).surchargeBps).to.equal(0n); // near the average: no malus
    const st = await v.states(id);
    expect(st.started).to.equal(true);

    // a dump: far below the average
    const bal = await coin.balanceOf(p.alice.address);
    const dump = traded(p, await sell(p, p.alice, coin, (bal * 6n) / 10n));
    expect(dump.surchargeBps).to.be.gt(0n).and.lte(300n);
    expect(dump.taxBps).to.equal(200n);
    // fee = 1% base + 2% tax + malus, all in quote
    expect(dump.fee).to.equal((dump.grossQuote * (300n + dump.surchargeBps)) / 10000n);

    // selling again while already deep pays the full malus
    const deep = traded(p, await sell(p, p.alice, coin, await coin.balanceOf(p.alice.address)));
    expect(deep.surchargeBps).to.equal(300n);

    // bob buys the dip: he gets hook tax back as cashback, from Velocity's 10% of the pot
    const reserve = (await v.states(id)).reserve;
    expect(reserve).to.be.gt(0n);
    const dip = traded(p, await buy(p, p.bob, addr, E(0.2)));
    const back = await v.cashback(id, p.bob.address);
    expect(back).to.be.gt(0n);
    expect(back).to.be.lte((dip.grossQuote * 200n) / 10000n);
    await v.connect(p.bob).claim(id);
    expect(await wethOf(p.bob.address)).to.equal(back);

    // with a hook tax, Velocity's share of the pot is fixed at 10%
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.CREATOR, bps: 9500 }],
      plugins: [{ module: M.VELOCITY_FEE, potBps: 500, data: enc(["uint8", "uint16"], [1, 300]) }],
    }))).to.be.revertedWithCustomError(p.factory, "BadPlugin");
    // base + tax + malus must fit in 10%
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500, sinks: [{ kind: SINK.CREATOR, bps: 9000 }],
      plugins: [{ module: M.VELOCITY_FEE, potBps: 1000, data: enc(["uint8", "uint16"], [1, 500]) }],
    }))).to.be.revertedWithCustomError(v, "BadConfig");
  });

  it("Velocity Fee alone (no hook tax): the malus runs and goes to the creator", async () => {
    const { coin, addr, id } = await launch(p, {
      plugins: [{ module: M.VELOCITY_FEE, potBps: 0, data: enc(["uint8", "uint16"], [2, 900]) }],
      sinks: [{ kind: SINK.CREATOR, bps: 10000 }],
    });
    await buy(p, p.alice, addr, E(2));
    await warp(48 * 3600);
    const before = await p.bank.creatorFees(id);
    const dump = traded(p, await sell(p, p.alice, coin, await coin.balanceOf(p.alice.address)));
    expect(dump.surchargeBps).to.be.gt(300n).and.lte(900n);
    const creatorGot = (await p.bank.creatorFees(id)) - before;
    // 80% of the 1% base + the whole malus
    expect(creatorGot).to.equal((dump.grossQuote * 100n) / 10000n - ((dump.grossQuote * 100n) / 10000n * 2000n) / 10000n + (dump.fee - (dump.grossQuote * 100n) / 10000n));
  });

  it("a halted plugin is skipped and the pool keeps trading", async () => {
    const g = p.plugins.GatedBuy;
    const { addr } = await launch(p, {
      plugins: [{ module: M.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [900, 0, []]) }],
    });
    await expectInnerRevert(p.router.connect(p.bob).buy(addr, 0, p.bob.address, { value: E(0.1) }), g, "NotEligible");
    await expect(p.factory.connect(p.alice).setPluginHalted(await g.getAddress(), true)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
    await p.factory.connect(p.admin).setPluginHalted(await g.getAddress(), true);
    await buy(p, p.bob, addr, E(0.1));
  });

  it("NFT Strategy: fees sweep the floor under a cap, and each NFT is raffled to a holder", async () => {
    const n = p.plugins.NftStrategy;
    const NFT = await p.mockNft.getAddress();
    const market = await p.d("MockMarket", NFT, E(0.03));
    const MARKET = await market.getAddress();
    await p.mockNft.mint(MARKET);
    await p.mockNft.mint(MARKET);
    await n.connect(p.admin).setKeeper(p.keeper.address);
    await n.connect(p.admin).listCollection(NFT, true);
    await n.connect(p.admin).setMarket(MARKET, true);

    const { coin, addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 500,
      plugins: [{ module: M.NFT_STRATEGY, potBps: 10000, data: enc(["address", "uint8"], [NFT, 0]) }],
    });
    await buy(p, p.alice, addr, E(1));
    await buy(p, p.bob, addr, E(1));
    expect((await n.coins(id)).credit).to.equal(E(0.1));

    const N = await n.getAddress();
    const buyCall = (tokenId: number) => market.interface.encodeFunctionData("buy", [tokenId, N]);
    await expect(n.connect(p.alice).sweep(id, MARKET, buyCall(1), E(0.04), [1])).to.be.revertedWithCustomError(n, "NotKeeper");
    await expect(n.connect(p.keeper).sweep(id, MARKET, buyCall(1), E(0.04), [1])).to.be.revertedWithCustomError(n, "CapExpired");
    await n.connect(p.keeper).setFloorCap(NFT, E(0.025));
    await expect(n.connect(p.keeper).sweep(id, MARKET, buyCall(1), E(0.04), [1])).to.be.revertedWithCustomError(n, "OverCap");
    await n.connect(p.keeper).setFloorCap(NFT, E(0.035));
    await expect(n.connect(p.keeper).sweep(id, p.alice.address, "0x", E(0.04), [1])).to.be.revertedWithCustomError(n, "NotAllowed");
    await expect(n.connect(p.keeper).sweep(id, MARKET, buyCall(1), E(1), [1])).to.be.revertedWithCustomError(n, "OverCredit");
    await n.connect(p.keeper).sweep(id, MARKET, buyCall(1), E(0.04), [1]);
    expect(await p.mockNft.ownerOf(1)).to.equal(N);
    expect((await n.coins(id)).credit).to.equal(E(0.07)); // only what was spent left the coin's credit
    expect((await n.nfts(NFT, 1)).cost).to.equal(E(0.03));

    // raffle: one whole coin = one ticket
    const ta = (await coin.balanceOf(p.alice.address)) / E(1);
    const tb = (await coin.balanceOf(p.bob.address)) / E(1);
    const leaf = (h: string, s: bigint, e: bigint) =>
      ethers.keccak256(ethers.keccak256(enc(["address", "uint256", "uint256"], [h, s, e])));
    const la = leaf(p.alice.address, 0n, ta);
    const lb = leaf(p.bob.address, ta, ta + tb);
    const root = ethers.keccak256(BigInt(la) < BigInt(lb) ? ethers.concat([la, lb]) : ethers.concat([lb, la]));
    await n.connect(p.keeper).postSnapshot(NFT, 1, root, ta + tb);
    await expect(n.requestDraw(NFT, 1)).to.be.revertedWithCustomError(n, "TooEarly");
    await warp(901);
    await n.requestDraw(NFT, 1);
    await expect(n.winningTicket(NFT, 1)).to.be.revertedWithCustomError(n, "NoDraw");
    for (let i = 0; i < 6; i++) await ethers.provider.send("evm_mine", []);
    const win: bigint = await n.winningTicket(NFT, 1);
    const [winner, loser] = win < ta ? [p.alice, p.bob] : [p.bob, p.alice];
    const args = (w: any): [string, bigint, bigint, string[]] =>
      w === p.alice ? [p.alice.address, 0n, ta, [lb]] : [p.bob.address, ta, ta + tb, [la]];
    await expect(n.claimRaffle(NFT, 1, ...args(loser))).to.be.revertedWithCustomError(n, "NotWinner");
    await n.connect(p.carol).claimRaffle(NFT, 1, ...args(winner)); // anyone can deliver it to the winner
    expect(await p.mockNft.ownerOf(1)).to.equal(winner.address);
  });
});
