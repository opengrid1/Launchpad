#!/usr/bin/env node
/* Launches a coin on Launchport (Base), or on Cradle (Ethereum) with SITE, RPC, RECORD, CHAIN_ID=1 and TIP_GWEI, from the key in KEYFILE, paired with ETH, the way the site does: the logo and
   details go through the site's /api/launch-meta, then the factory's launch. Dry run by default (simulation); --send sends.
     KEYFILE=<key file> COIN_NAME=.. COIN_SYMBOL=.. [COIN_DESC COIN_LOGO(png file) COIN_X COIN_SITE CREATOR_FEE_BPS(0|100|200|300|500|900)
       FEE_TO(address, default the sender) FIRST_BUY_ETH] node launch-base-token.cjs <out.json> [--send] */
const { ethers } = require('ethers'); const fs = require('fs'), path = require('path');
const E_REC = () => process.env.RECORD || path.join(__dirname, 'deployments', 'launchport-base.json');
const SITE = process.env.SITE || 'https://www.launchport.fun', RPC = process.env.RPC || 'https://mainnet.base.org';
const rec = JSON.parse(fs.readFileSync(E_REC(), 'utf8'));
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'duos-base', 'contracts', 'out', `${n}.sol`, `${n}.json`), 'utf8')).abi;
const OUT = process.argv[2], send = process.argv.includes('--send'), E = process.env;
(async () => {
  if (!OUT || !E.COIN_NAME || !E.COIN_SYMBOL) throw new Error('usage: COIN_NAME=.. COIN_SYMBOL=.. KEYFILE=.. node launch-base-token.cjs <out.json> [--send]');
  const provider = new ethers.JsonRpcProvider(RPC, Number(E.CHAIN_ID || 8453), { staticNetwork: true });
  const key = fs.readFileSync(E.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)[1];
  const w = new ethers.Wallet(key, provider), me = w.address;
  const fee = Number(E.CREATOR_FEE_BPS || 0); if (![0, 100, 200, 300, 500, 900].includes(fee)) throw new Error('CREATOR_FEE_BPS must be 0, 100, 200, 300, 500 or 900');
  const feeTo = E.FEE_TO ? ethers.getAddress(E.FEE_TO) : me, dev = ethers.parseEther(E.FIRST_BUY_ETH || '0');
  console.log(`from ${me} · ${ethers.formatEther(await provider.getBalance(me))} ETH | ${E.COIN_NAME} ($${E.COIN_SYMBOL}) · creator fee ${fee / 100}% to ${feeTo} · first buy ${ethers.formatEther(dev)} ETH`);
  const img = 'data:image/png;base64,' + fs.readFileSync(E.COIN_LOGO || path.join(__dirname, 'brands', 'basepad', 'img', 'token.png')).toString('base64');
  const F = new ethers.Contract(rec.contracts.factory, art('PairV4Factory'), w);
  const b = await provider.getBlock('latest'), tip = ethers.parseUnits(E.TIP_GWEI || '0.002', 'gwei');
  const params = (m) => ({ name: E.COIN_NAME, symbol: E.COIN_SYMBOL, metadataURI: m.uri, metadataHash: m.hash, quoteAsset: ethers.ZeroAddress, quoteDecimals: 18, quotePerETH: ethers.parseEther('1'), creatorTaxBps: fee, creatorRecipient: feeTo, salt: ethers.hexlify(ethers.randomBytes(32)), devBuyAmount: dev, minTokensOut: dev > 0n ? 1n : 0n, deadline: b.timestamp + 600, exemptions: [], economicsSignature: '0x' });
  if (!send) { await F.launch.staticCall(params({ uri: 'https://example.invalid/dry-run.json', hash: ethers.id('dry run') }), { value: dev }); return console.log('simulates; dry run only (the metadata is uploaded on --send)'); }
  const r = await fetch(SITE + '/api/launch-meta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: E.COIN_NAME, symbol: E.COIN_SYMBOL, description: E.COIN_DESC || '', image: img, x: E.COIN_X || '', website: E.COIN_SITE || '' }) });
  const m = await r.json(); if (!r.ok) throw new Error('launch-meta: ' + (m.error || r.status)); console.log('metadata', m.uri);
  const p = params(m); await F.launch.staticCall(p, { value: dev });
  const rc = await (await F.launch(p, { value: dev, maxPriorityFeePerGas: tip, maxFeePerGas: b.baseFeePerGas * 2n + tip })).wait();
  for (const l of rc.logs) { try { const e = F.interface.parseLog(l); if (e && e.name === 'CurveLaunched') { const out = { name: E.COIN_NAME, symbol: E.COIN_SYMBOL, token: e.args.token, poolId: e.args.poolId, creator: me, creatorTaxBps: Number(e.args.creatorTaxBps), creatorRecipient: e.args.creatorRecipient, firstBuyEth: ethers.formatEther(dev), tx: rc.hash, block: rc.blockNumber, metadataURI: m.uri }; fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n'); console.log(JSON.stringify(out, null, 1)); return; } } catch (x) { /* other */ } }
  throw new Error('no CurveLaunched in ' + rc.hash);
})().catch((e) => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
