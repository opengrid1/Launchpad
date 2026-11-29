// Launches a coin on the Lootbag factory on Base from the key in KEYFILE, paired with ETH and paying its holders in
// ETH, bought with ETH in the launch itself. Dry run by default; --send sends.
//   KEYFILE=<key file> COIN_NAME=... COIN_SYMBOL=... node launch-coin.cjs <out.json> [--send] [--open] [--close]
// Env: COIN_DESC, COIN_IMAGE (a file holding a data: URI, or a URL), COIN_X, COIN_SITE, DEV_BUY (ETH, default the
// pair's minimum). --open opens launches first and --close closes them again afterwards: both only while the sender
// still owns the factory (before the owner wallet has accepted ownership).
const fs = require('fs'), path = require('path');
const { ethers } = require(path.join(__dirname, '../node_modules/ethers'));
const dep = JSON.parse(fs.readFileSync(path.join(__dirname, 'deployments/lootbag-base.json'), 'utf8'));
const abi = JSON.parse(fs.readFileSync(path.join(__dirname, 'out/LootbagFactory.sol/LootbagFactory.json'), 'utf8')).abi;
const OUT = process.argv[2], SEND = process.argv.includes('--send'), E = process.env;
(async () => {
  if (!OUT || !E.COIN_NAME || !E.COIN_SYMBOL) throw new Error('usage: COIN_NAME=... COIN_SYMBOL=... node launch-coin.cjs <out.json> [--send] [--open] [--close]');
  const P = new ethers.JsonRpcProvider(E.BASE_RPC || 'https://mainnet.base.org', 8453, { staticNetwork: true, batchMaxCount: 1 });
  const m = fs.readFileSync(E.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x)?([0-9a-fA-F]{64})/); if (!m) throw new Error('no PRIVATE_KEY in KEYFILE');
  const w = new ethers.Wallet('0x' + m[2], P), f = new ethers.Contract(dep.contracts.factory, abi, w), WETH = dep.tokens.weth;
  const owner = await f.owner(), mine = owner.toLowerCase() === w.address.toLowerCase();
  let paused = await f.paused();
  if (paused && process.argv.includes('--open')) {
    if (!mine) throw new Error('launches are paused and the sender does not own the factory: the owner opens them on the admin page');
    if (SEND) { const t = await f.setPaused(false); await t.wait(1); paused = false; console.log('launches opened in', t.hash); } else console.log('(would open launches first)');
  }
  const q = await f.quotes(WETH), fee = await f.launchFee(E.COIN_SYMBOL), dev = E.DEV_BUY ? ethers.parseEther(E.DEV_BUY) : q.minDevBuy;
  const image = E.COIN_IMAGE ? (fs.existsSync(E.COIN_IMAGE) ? fs.readFileSync(E.COIN_IMAGE, 'utf8').trim() : E.COIN_IMAGE) : '';
  const p = { name: E.COIN_NAME, symbol: E.COIN_SYMBOL, quote: WETH, rewards: [WETH], devBuy: 0, minCoinsOut: 1 };
  const meta = { image, description: E.COIN_DESC || '', x: E.COIN_X || '', telegram: '', website: E.COIN_SITE || '' };
  console.log(`creator ${w.address}, ${ethers.formatEther(await P.getBalance(w.address))} ETH | factory ${dep.contracts.factory} (owner ${owner}) | launches ${paused ? 'paused' : 'open'} | fee ${ethers.formatEther(fee)} ETH | dev buy ${ethers.formatEther(dev)} ETH (minimum ${ethers.formatEther(q.minDevBuy)})`);
  if (dev < q.minDevBuy) throw new Error('that dev buy is under the minimum');
  if (paused) return console.log('dry run stops here: launches are paused, so the launch cannot be simulated yet');
  const value = fee + dev;
  const coin = await f.launchWithEth.staticCall(p, meta, 0, { value }), gas = await f.launchWithEth.estimateGas(p, meta, 0, { value });
  console.log(`simulated: the coin will be ${coin}, about ${gas} gas`);
  if (!SEND) return console.log('Add --send to launch.');
  const sent = await f.launchWithEth(p, meta, 0, { value, gasLimit: (gas * 14n) / 10n + 200_000n }); console.log('sent', sent.hash);
  const rc = await sent.wait(1); if (rc.status !== 1) throw new Error('the launch reverted: ' + sent.hash);
  const ev = rc.logs.filter((l) => l.address.toLowerCase() === dep.contracts.factory.toLowerCase()).map((l) => { try { return f.interface.parseLog(l); } catch (e) { return null; } }).find((x) => x && x.name === 'Launched');
  const addr = ev ? ev.args.coin : coin;
  const bal = await new ethers.Contract(addr, ['function balanceOf(address) view returns (uint256)'], P).balanceOf(w.address);
  const out = { chainId: 8453, name: p.name, symbol: p.symbol, coin: addr, factory: dep.contracts.factory, pair: 'ETH', rewards: ['ETH'], creator: w.address, tx: sent.hash, block: rc.blockNumber, feeEth: ethers.formatEther(fee), devBuyEth: ethers.formatEther(dev), devCoins: ethers.formatEther(bal), gasUsed: rc.gasUsed.toString() };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n'); console.log(JSON.stringify(out, null, 1));
  if (process.argv.includes('--close') && mine) { const t = await f.setPaused(true); await t.wait(1); console.log('launches closed again in', t.hash); }
})().catch((e) => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
