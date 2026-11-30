#!/usr/bin/env node
/* Smoke test of a Launchport deployment on a Base fork (anvil): a fresh wallet launches an ETH-paired coin, buys it
   through the native router, sells half back, and the treasury's fee share is checked in the vault.
     RPC=http://localhost:8549 RECORD=deployments/launchport-base.json node smoke-launchport.cjs
   Uses anvil_setBalance and evm_increaseTime, so it only runs against anvil. */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const RPC = process.env.RPC || 'http://localhost:8549';
const rec = JSON.parse(fs.readFileSync(process.env.RECORD, 'utf8'));
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'duos-base', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')).abi;
const MIN_SQRT = 4295128740n, MAX_SQRT = 1461446703485210103287273052203988822378723970341n;
(async () => {
  const provider = new ethers.JsonRpcProvider(RPC);
  const trader = new ethers.NonceManager(ethers.Wallet.createRandom().connect(provider)), me = await trader.getAddress();
  await provider.send('anvil_setBalance', [me, ethers.toBeHex(ethers.parseEther('1'))]);
  const F = new ethers.Contract(rec.contracts.factory, art('PairV4Factory'), trader);
  const R = new ethers.Contract(rec.contracts.nativeRouter, art('PairNativeRouter'), trader);
  const V = new ethers.Contract(rec.contracts.feeVault, art('PairFeeVault'), provider);
  const L = new ethers.Contract(rec.contracts.locker, art('PairPositionLocker'), provider);
  const now = (await provider.getBlock('latest')).timestamp;
  const p = { name: 'Smoke Test', symbol: 'SMOKE', metadataURI: 'https://example.invalid/smoke.json', metadataHash: ethers.id('smoke'), quoteAsset: ethers.ZeroAddress, quoteDecimals: 18, quotePerETH: ethers.parseEther('1'), creatorTaxBps: 100, creatorRecipient: me, salt: ethers.hexlify(ethers.randomBytes(32)), devBuyAmount: 0, minTokensOut: 0, deadline: now + 600, exemptions: [], economicsSignature: '0x' };
  const out = await F.launch.staticCall(p); const token = out[0], id = out[2];
  const lr = await (await F.launch(p)).wait(); console.log(`launched ${token} · pool ${id} · gas ${lr.gasUsed}`);
  console.log(`  liquidity held by the locker: ${await L.lockedLiquidity(id)}`);
  await provider.send('evm_increaseTime', [5]); await provider.send('evm_mine', []);
  const key = await F.poolKey(token, ethers.ZeroAddress), k = { currency0: key[0], currency1: key[1], fee: key[2], tickSpacing: key[3], hooks: key[4] };
  const ethIs0 = k.currency0 === ethers.ZeroAddress, dl = (await provider.getBlock('latest')).timestamp + 600;
  const T = new ethers.Contract(token, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], trader);
  // buy with 0.01 ETH
  const buyIn = ethers.parseEther('0.01');
  const buy = { key: k, params: { zeroForOne: ethIs0, amountSpecified: -buyIn, sqrtPriceLimitX96: ethIs0 ? MIN_SQRT : MAX_SQRT }, payer: me, recipient: me, maxInput: buyIn, minOutput: 1, deadline: dl, hookData: '0x' };
  const br = await (await R.swap(buy, { value: buyIn })).wait(); const got = await T.balanceOf(me);
  console.log(`bought ${ethers.formatEther(got)} SMOKE for 0.01 ETH · gas ${br.gasUsed}`);
  // sell half back
  const half = got / 2n; await (await T.approve(rec.contracts.nativeRouter, half)).wait();
  const sellQuote = await R.quote.staticCall({ key: k, params: { zeroForOne: !ethIs0, amountSpecified: -half, sqrtPriceLimitX96: ethIs0 ? MAX_SQRT : MIN_SQRT }, payer: me, recipient: me, maxInput: half, minOutput: 1, deadline: dl, hookData: '0x' }).catch((e) => ['quote failed: ' + (e.shortMessage || e.message)]);
  console.log('  sell quote (input, output):', sellQuote.map(String));
  const before = await provider.getBalance(me, 'latest');
  const sell = { key: k, params: { zeroForOne: !ethIs0, amountSpecified: -half, sqrtPriceLimitX96: ethIs0 ? MAX_SQRT : MIN_SQRT }, payer: me, recipient: me, maxInput: half, minOutput: 1, deadline: dl, hookData: '0x' };
  const sr = await (await R.swap(sell)).wait(); const after = await provider.getBalance(me, sr.blockNumber);
  const gasCost = sr.gasUsed * sr.gasPrice; console.log(`  balance before ${ethers.formatEther(before)} · after ${ethers.formatEther(after)} · gas cost ${ethers.formatEther(gasCost)} · ETH events:`, sr.logs.length, 'logs');
  console.log(`sold ${ethers.formatEther(half)} SMOKE · ETH back (net of gas) ${ethers.formatEther(after - before)} · gas ${sr.gasUsed}`);
  const tre = await V.claimable(id, rec.settings.treasury), cre = await V.claimable(id, me);
  console.log(`fees: treasury ${ethers.formatEther(tre)} ETH · creator ${ethers.formatEther(cre)} ETH`);
  if (got === 0n || tre === 0n || cre === 0n) { console.error('SMOKE FAILED'); process.exit(1); }
  console.log('SMOKE OK');
})().catch((e) => { console.error('SMOKE FAILED:', e.shortMessage || e.message); process.exit(1); });
