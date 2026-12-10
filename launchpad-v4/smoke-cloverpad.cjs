#!/usr/bin/env node
/* Smoke test of a Cloverpad deployment on a mainnet fork (anvil), against Uniswap's own pool and position managers:
   a wallet launches an ETH-paired coin; a buy in the launch block's minute pays the anti-snipe fee; after the minute two
   wallets buy at the plain 1%; the holders' share is pulled into the coin's rewards distributor and, a day later, each
   holder claims their part in ETH.
     RPC=http://localhost:8551 RECORD=deployments/cloverpad-ethereum.json node smoke-cloverpad.cjs
   Uses anvil_setBalance and evm_increaseTime, so it only runs against anvil. */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const RPC = process.env.RPC || 'http://localhost:8551';
const rec = JSON.parse(fs.readFileSync(process.env.RECORD, 'utf8'));
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'clover', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')).abi;
const MIN_SQRT = 4295128740n, MAX_SQRT = 1461446703485210103287273052203988822378723970341n;
const f = (x) => ethers.formatEther(x);
(async () => {
  const provider = new ethers.JsonRpcProvider(RPC);
  const mk = async () => { const w = new ethers.NonceManager(ethers.Wallet.createRandom().connect(provider)); await provider.send('anvil_setBalance', [await w.getAddress(), ethers.toBeHex(ethers.parseEther('5'))]); return w; };
  const creator = await mk(), alice = await mk(), bob = await mk(), sniper = await mk();
  const F = new ethers.Contract(rec.contracts.factory, art('PairV4Factory'), creator);
  const V = new ethers.Contract(rec.contracts.feeVault, art('PairFeeVault'), provider);
  const H = new ethers.Contract(rec.contracts.launchHook, art('PairLaunchHook'), provider);
  const now = async () => (await provider.getBlock('latest')).timestamp;
  const skip = async (s) => { await provider.send('evm_increaseTime', [s]); await provider.send('evm_mine', []); };
  const p = { name: 'Clover Smoke', symbol: 'CSMOKE', metadataURI: 'https://example.invalid/smoke.json', metadataHash: ethers.id('smoke'), quoteAsset: ethers.ZeroAddress, quoteDecimals: 18, quotePerETH: ethers.parseEther('1'), creatorTaxBps: 0, creatorRecipient: await creator.getAddress(), salt: ethers.hexlify(ethers.randomBytes(32)), devBuyAmount: 0, minTokensOut: 0, deadline: (await now()) + 600, exemptions: [], economicsSignature: '0x' };
  const out = await F.launch.staticCall(p); const token = out[0], id = out[2];
  const lr = await (await F.launch(p)).wait();
  const rewardsAddr = await F.rewardsOf(token); const RW = new ethers.Contract(rewardsAddr, art('PairLaunchToken'), provider); if (rewardsAddr !== token) throw new Error('the coin is not its own rewards contract');
  console.log(`launched ${token} · rewards ${rewardsAddr} · gas ${lr.gasUsed}`);
  const key = await F.poolKey(token, ethers.ZeroAddress), k = { currency0: key[0], currency1: key[1], fee: key[2], tickSpacing: key[3], hooks: key[4] }, ethIs0 = k.currency0 === ethers.ZeroAddress;
  const T = new ethers.Contract(token, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], provider);
  const buy = async (w, eth) => { const me = await w.getAddress(), amt = ethers.parseEther(eth); const R = new ethers.Contract(rec.contracts.nativeRouter, art('PairNativeRouter'), w);
    const r = await (await R.swap({ key: k, params: { zeroForOne: ethIs0, amountSpecified: -amt, sqrtPriceLimitX96: ethIs0 ? MIN_SQRT : MAX_SQRT }, payer: me, recipient: me, maxInput: amt, minOutput: 1, deadline: (await now()) + 600, hookData: '0x' }, { value: amt })).wait(); return r.gasUsed; };
  const fees = async () => [await V.claimable(id, rec.settings.treasury), await V.claimable(id, rewardsAddr)];
  // a sniper in the first minute
  const rate = (await H.currentFees(id, await sniper.getAddress(), true))[2];
  await buy(sniper, '0.1'); let [pl, ho] = await fees();
  console.log(`sniper bought with 0.1 ETH at a ${Number(rate) / 100}% fee: platform ${f(pl)} · holders ${f(ho)} ETH`);
  if (Number(rate) < 5000 || pl + ho < ethers.parseEther('0.05')) throw new Error('the anti-snipe fee did not apply');
  await skip(70);
  if (Number((await H.currentFees(id, await alice.getAddress(), true))[2]) !== 100) throw new Error('the fee is not 1% after the minute');
  const g = await buy(alice, '0.3'); await buy(bob, '0.1');
  const [pl2, ho2] = await fees();
  console.log(`after the minute, 0.4 ETH of buys at 1%: platform +${f(pl2 - pl)} · holders +${f(ho2 - ho)} ETH · buy gas ${g}`);
  const a = await T.balanceOf(await alice.getAddress()), b = await T.balanceOf(await bob.getAddress()), s = await T.balanceOf(await sniper.getAddress());
  if ((await RW.eligibleSupply()) !== a + b + s) throw new Error('eligible supply is not the holders\' balances');
  await (await RW.connect(alice).pull()).wait();
  console.log(`pulled ${f(await RW.totalReceived())} ETH into the distributor; streaming until ${new Date(Number(await RW.periodFinish()) * 1000).toISOString()}`);
  await skip(12 * 3600);
  console.log(`after 12 hours: alice ${f(await RW.earned(await alice.getAddress()))} · bob ${f(await RW.earned(await bob.getAddress()))} · sniper ${f(await RW.earned(await sniper.getAddress()))} ETH`);
  await skip(12 * 3600 + 60);
  let paid = 0n;
  for (const [n, w] of [['alice', alice], ['bob', bob], ['sniper', sniper]]) {
    const me = await w.getAddress(), owed = await RW.earned(me);
    const r = await (await RW.connect(w).claim()).wait(); // balances by block, so a lagging "latest" cannot skew them
    const got = (await provider.getBalance(me, r.blockNumber)) - (await provider.getBalance(me, r.blockNumber - 1)) + r.gasUsed * r.gasPrice;
    console.log(`  ${n} claimed ${f(got)} ETH (owed ${f(owed)}) · gas ${r.gasUsed}`); if (got !== owed || got === 0n) throw new Error(n + ' was not paid what was owed'); paid += got;
  }
  const received = await RW.totalReceived();
  console.log(`paid ${f(paid)} of ${f(received)} ETH received; pool manager earned ${f(await RW.earned(rec.uniswap.poolManager))}`);
  if (paid > received || paid < received * 999n / 1000n) throw new Error('holders were not paid the whole stream');
  console.log('SMOKE OK');
})().catch((e) => { console.error('SMOKE FAILED:', e.shortMessage || e.message); process.exit(1); });
