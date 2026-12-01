#!/usr/bin/env node
/* End-to-end check of a Launchport deployment (Base, or Cradle on Ethereum with RECORD, CHAIN_ID=1 and TIP_GWEI), the way the site does it: the coin's image and details go to the site's
   /api/launch-meta, the deployer launches it with a small first buy, buys a little more through the native router,
   sells half of its coins back, and the site's /api/state is read until the launch and its trades show up.
     SITE=https://basepad-mocha.vercel.app KEYFILE=.env.deployer.basepad node e2e-launchport.cjs [name] [symbol] [image.png] */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const SITE = process.env.SITE || 'https://basepad-mocha.vercel.app';
const RPC = process.env.RPC || 'https://base-rpc.publicnode.com';
const rec = JSON.parse(fs.readFileSync(process.env.RECORD || path.join(__dirname, 'deployments', 'launchport-base.json'), 'utf8'));
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'duos-base', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')).abi;
const MIN_SQRT = 4295128740n, MAX_SQRT = 1461446703485210103287273052203988822378723970341n;
const [name = 'Launchport Test', symbol = 'LPTEST', imageFile] = process.argv.slice(2);
(async () => {
  const provider = new ethers.JsonRpcProvider(RPC, Number(process.env.CHAIN_ID || 8453), { staticNetwork: true });
  const key = fs.readFileSync(process.env.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)[1];
  const w = new ethers.NonceManager(new ethers.Wallet(key, provider)), me = await w.getAddress();
  const fees = async () => { const b = await provider.getBlock('latest'); const tip = ethers.parseUnits(process.env.TIP_GWEI || '0.002', 'gwei'); return { maxPriorityFeePerGas: tip, maxFeePerGas: b.baseFeePerGas * 2n + tip }; };
  console.log(`${me} · ${ethers.formatEther(await provider.getBalance(me))} ETH`);
  // 1. the image and details, through the site
  const img = 'data:image/png;base64,' + fs.readFileSync(imageFile || path.join(__dirname, 'brands', 'basepad', 'img', 'token.png')).toString('base64');
  const r = await fetch(SITE + '/api/launch-meta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, symbol, description: 'A test launch of Launchport on Base.', image: img }) });
  const m = await r.json(); if (!r.ok) throw new Error('launch-meta: ' + (m.error || r.status)); console.log('metadata', m.uri);
  // 2. the launch, with a first buy
  const F = new ethers.Contract(rec.contracts.factory, art('PairV4Factory'), w), R = new ethers.Contract(rec.contracts.nativeRouter, art('PairNativeRouter'), w);
  const dev = ethers.parseEther('0.0002');
  const p = { name, symbol, metadataURI: m.uri, metadataHash: m.hash, quoteAsset: ethers.ZeroAddress, quoteDecimals: 18, quotePerETH: ethers.parseEther('1'), creatorTaxBps: 100, creatorRecipient: me, salt: ethers.hexlify(ethers.randomBytes(32)), devBuyAmount: dev, minTokensOut: 1, deadline: Math.floor(Date.now() / 1000) + 600, exemptions: [], economicsSignature: '0x' };
  const lr = await (await F.launch(p, { value: dev, ...(await fees()) })).wait();
  let token, id; for (const l of lr.logs) { try { const e = F.interface.parseLog(l); if (e && e.name === 'CurveLaunched') { token = e.args.token; id = e.args.poolId; } } catch (x) { /* other */ } }
  console.log(`launched ${token} · pool ${id} · tx ${lr.hash}`);
  const T = new ethers.Contract(token, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], w);
  const key0 = await F.poolKey(token, ethers.ZeroAddress), k = { currency0: key0[0], currency1: key0[1], fee: key0[2], tickSpacing: key0[3], hooks: key0[4] }, ethIs0 = k.currency0 === ethers.ZeroAddress;
  // 3. a buy and a sell through the router
  const buyIn = ethers.parseEther('0.0002'), dl = Math.floor(Date.now() / 1000) + 600;
  const buy = { key: k, params: { zeroForOne: ethIs0, amountSpecified: -buyIn, sqrtPriceLimitX96: ethIs0 ? MIN_SQRT : MAX_SQRT }, payer: me, recipient: me, maxInput: buyIn, minOutput: 1, deadline: dl, hookData: '0x' };
  console.log('buy', (await (await R.swap(buy, { value: buyIn, ...(await fees()) })).wait()).hash);
  const bal = await T.balanceOf(me), half = bal / 2n;
  await (await T.approve(rec.contracts.nativeRouter, half, await fees())).wait();
  const sell = { key: k, params: { zeroForOne: !ethIs0, amountSpecified: -half, sqrtPriceLimitX96: ethIs0 ? MAX_SQRT : MIN_SQRT }, payer: me, recipient: me, maxInput: half, minOutput: 1, deadline: dl, hookData: '0x' };
  console.log('sell', (await (await R.swap(sell, await fees())).wait()).hash);
  console.log(`holding ${ethers.formatEther(await T.balanceOf(me))} ${symbol} · ${ethers.formatEther(await provider.getBalance(me))} ETH left`);
  // 4. the site's index
  for (let i = 0; i < 12; i++) {
    const s = await (await fetch(SITE + '/api/state?t=' + Date.now())).json();
    const L = s.launches.find((x) => x.token.toLowerCase() === token.toLowerCase()), n = s.swaps.filter((x) => x.pool === id).length;
    if (L && n >= 3) { console.log(`index: ${L.meta.name} ($${L.meta.symbol}) · ${n} trades · ${(s.holders[token.toLowerCase()] || {}).count} holders`); console.log('E2E OK ' + token); return; }
    await new Promise((ok) => setTimeout(ok, 10000));
  }
  console.log('E2E: the index has not shown the launch yet');
})().catch((e) => { console.error('E2E FAILED:', e.shortMessage || e.message); process.exit(1); });
