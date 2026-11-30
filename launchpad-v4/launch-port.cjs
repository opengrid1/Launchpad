#!/usr/bin/env node
/* The official $PORT launch on Launchport (Base): name launchport.fun, ticker PORT, 2% creator fee paid to the treasury,
   no first buy. The logo and details go through the site's /api/launch-meta, like any launch.
     KEYFILE=.env.deployer.basepad RPC=https://mainnet.base.org node launch-port.cjs */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const SITE = process.env.SITE || 'https://www.launchport.fun', RPC = process.env.RPC || 'https://mainnet.base.org';
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, 'deployments', 'launchport-base.json'), 'utf8'));
const TREASURY = '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b';
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'duos-base', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')).abi;
(async () => {
  const provider = new ethers.JsonRpcProvider(RPC, 8453, { staticNetwork: true });
  const key = fs.readFileSync(process.env.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)[1];
  const w = new ethers.Wallet(key, provider);
  const img = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'brands', 'basepad', 'img', 'token.png')).toString('base64');
  const r = await fetch(SITE + '/api/launch-meta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    name: 'launchport.fun', symbol: 'PORT', image: img, x: 'https://x.com/launchport_fun', website: 'https://www.launchport.fun',
    description: 'The official token of Launchport, the Base launchpad where a coin can pair with ETH, any Base token, or a coin from 12 other chains.' }) });
  const m = await r.json(); if (!r.ok) throw new Error('launch-meta: ' + (m.error || r.status)); console.log('metadata', m.uri);
  const F = new ethers.Contract(rec.contracts.factory, art('PairV4Factory'), w);
  const b = await provider.getBlock('latest'), tip = ethers.parseUnits('0.002', 'gwei');
  const p = { name: 'launchport.fun', symbol: 'PORT', metadataURI: m.uri, metadataHash: m.hash, quoteAsset: ethers.ZeroAddress, quoteDecimals: 18, quotePerETH: ethers.parseEther('1'), creatorTaxBps: 200, creatorRecipient: TREASURY, salt: ethers.hexlify(ethers.randomBytes(32)), devBuyAmount: 0, minTokensOut: 0, deadline: b.timestamp + 600, exemptions: [], economicsSignature: '0x' };
  await F.launch.staticCall(p, { value: 0 });
  const rc = await (await F.launch(p, { value: 0, maxPriorityFeePerGas: tip, maxFeePerGas: b.baseFeePerGas * 2n + tip })).wait();
  for (const l of rc.logs) { try { const e = F.interface.parseLog(l); if (e && e.name === 'CurveLaunched') { console.log(JSON.stringify({ token: e.args.token, poolId: e.args.poolId, creatorTaxBps: Number(e.args.creatorTaxBps), creatorRecipient: e.args.creatorRecipient, tx: rc.hash, block: rc.blockNumber, metadataURI: m.uri }, null, 1)); return; } } catch (x) { /* other */ } }
  throw new Error('no CurveLaunched in ' + rc.hash);
})().catch((e) => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
