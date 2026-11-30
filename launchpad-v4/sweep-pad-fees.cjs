#!/usr/bin/env node
/* Sweeps a Kinex pool's pending fees (the hook converts its token-side fees to HYPE, then routes the creator and
   protocol shares to the fee escrow), then has the splitter pull the escrow and earmark its share for the buyback.
   The sweep is the pool creator's or the fee sweep operator's; distribute is anyone's. The buyback and burn itself
   stays with the splitter's owner or keeper (it carries the minimum output that protects it from a sandwich).
   Dry run by default (simulation); --send sends.
     KEYFILE=<creator key> node sweep-pad-fees.cjs <poolId> [--send] [--distribute] */
const fs = require('fs'), path = require('path');
const { ethers } = require(path.join(__dirname, 'node_modules/ethers'));
const ab = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts', n + '.json'), 'utf8')).abi;
const [pid] = process.argv.slice(2), send = process.argv.includes('--send'), dist = process.argv.includes('--distribute');
(async () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'deployments', 'pad-elysium.json'), 'utf8'));
  const p = new ethers.JsonRpcProvider(process.env.ELYSIUM_RPC || 'https://rpc.elysium.kinetiq.xyz', d.chainId, { staticNetwork: true, batchMaxCount: 1 });
  const k = fs.readFileSync(process.env.KEYFILE, 'utf8').match(/PRIVATE_KEY=(0x)?([0-9a-fA-F]{64})/);
  const w = new ethers.Wallet('0x' + k[2], p), H = new ethers.Contract(d.hook, ab('PadHook'), w), S = new ethers.Contract(d.splitter, ab('PadSplitter'), w), E = new ethers.Contract(d.feeEscrow, ab('PadFeeEscrow'), p);
  const f = (x) => ethers.formatEther(x);
  console.log(`from ${w.address} · ${f(await p.getBalance(w.address))} HYPE | pending in the hook: ${f(await H.pendingFees(pid, ethers.ZeroAddress))} HYPE`);
  const before = await E.balanceOf(d.splitter);
  // the floor for converting the token-side fees: what selling them into the pool would fetch at its current price
  // (one range, liquidity L), less 10%. The price and L come from the pool's latest Swap event.
  const SW = new ethers.Interface(['event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)']);
  const latest = await p.getBlockNumber(), logs = await p.getLogs({ address: d.poolManager, topics: [SW.getEvent('Swap').topicHash, pid], fromBlock: latest - 50000, toBlock: latest });
  if (!logs.length) throw new Error('no recent swap to price the conversion');
  const last = SW.parseLog(logs[logs.length - 1]).args, info = await H.launches(pid), token = info.memecoin;
  const tokFees = await H.pendingFees(pid, token), L = Number(last.liquidity), sp = Number(last.sqrtPriceX96) / 2 ** 96, t = Number(tokFees);
  const quoteIs0 = BigInt(info.quoteToken) < BigInt(token); // native HYPE (address 0) sorts first
  const out = quoteIs0 ? L * (1 / sp - 1 / (sp + t / L)) : L * (sp - L / (L / sp + t)); // sell token for the quote, inside the range
  const floor = BigInt(Math.floor(out * 0.9));
  console.log(`token-side fees ${f(tokFees)} → about ${f(BigInt(Math.floor(out)))} HYPE; floor ${f(floor)}`);
  await H.sweepPoolFees.staticCall(pid, floor, 0n);
  console.log('sweep simulates with that floor');
  if (!send) return console.log('dry run only');
  const tx = await H.sweepPoolFees(pid, floor, 0n); const rc = await tx.wait(1); if (rc.status !== 1) throw new Error('sweep reverted');
  const sw = rc.logs.map((l) => { try { return H.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === 'PoolFeesSwept');
  console.log(`swept in ${tx.hash}: protocol ${f(sw.args.protocolAmount)} · creator ${f(sw.args.creatorAmount)} · buyback ${f(sw.args.buybackAmount)} HYPE | the splitter's escrow ${f(before)} → ${f(await E.balanceOf(d.splitter))} HYPE`);
  if (!dist) return;
  const t2 = await S.distribute(); await t2.wait(1);
  console.log(`distributed in ${t2.hash}: earmarked for the buyback ${f(await S.pendingBuyback())} HYPE (splitter token ${await S.token()})`);
})().catch((e) => { console.error('FAILED:', e.shortMessage || e.message); process.exit(1); });
