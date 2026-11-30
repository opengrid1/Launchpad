// GET /api/state: every Launchport launch, trade and holder on Base, indexed from the contracts' events.
// The index is a snapshot in the Blob store (state/snapshot.json) that each call advances from its last block, at most
// MAX_CHUNKS ranges of CHUNK blocks per call (a long gap catches up over a few calls). Events are keyed by transaction
// and log index, so a range read twice is merged once. The response is cached at the edge for a few seconds.
const { ethers } = require('ethers');
const RPCS = (process.env.BASE_RPC || 'https://base-rpc.publicnode.com,https://mainnet.base.org').split(',');
const C = {
  factory: '0x565Df44f2Db093d8F6B0f39502DEAA4C1EFB1188', hook: '0x3B2037d25A6Fb565670806b06706DFE4fE03E8CC',
  router: '0x616De5ed24C3e1562c53c9a507b4D1B0391EF702', startBlock: 64297964,
};
const CHUNK = 5000, MAX_CHUNKS = 24, SNAPSHOT = 'state/snapshot.json';
const iface = new ethers.Interface([
  'event CurveLaunched(address indexed token, address indexed curve, address indexed creator, bytes32 poolId, address quoteAsset, uint8 quoteDecimals, uint256 quotePerETH, uint256 phantomQuote, uint256 graduationThreshold, uint16 creatorTaxBps, address creatorRecipient, string metadataURI, bytes32 metadataHash)',
  'event PoolGraduated(address indexed token, bytes32 indexed poolId, uint256 quoteLiquidity, uint256 poolTokens, uint256 excessTokensLocked, uint160 sqrtPriceX96, uint128 liquidity)',
  'event PairSwap(bytes32 indexed poolId, address indexed router, bool buy, uint256 tokenAmount, uint256 poolQuoteAmount, uint256 fee, uint16 totalFeeBps, uint16 bonusFeeBps)',
  'event TradeExecuted(bytes32 indexed poolId, address indexed payer, address indexed recipient, address inputAsset, address outputAsset, uint256 input, uint256 output)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
const T = (n) => iface.getEvent(n).topicHash;

let provider;
async function rpc() {
  if (provider) return provider;
  for (const url of RPCS) { try { const p = new ethers.JsonRpcProvider(url, 8453, { staticNetwork: true }); await within(8000, p.getBlockNumber()); return (provider = p); } catch (e) { /* next */ } }
  throw new Error('no RPC answered');
}
const within = (ms, pr) => Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error('RPC timed out')), ms))]);
async function logs(p, filter) { for (let i = 0; i < 3; i++) { try { return await within(15000, p.getLogs(filter)); } catch (e) { if (i === 2) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } } }

async function loadSnapshot() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { block: C.startBlock - 1, launches: {}, swaps: [], trades: {}, holders: {}, graduated: {} };
  try { const { head } = require('@vercel/blob'); const h = await head(SNAPSHOT); const r = await fetch(h.url + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) { /* none yet */ }
  return { block: C.startBlock - 1, launches: {}, swaps: [], trades: {}, holders: {}, graduated: {} };
}
async function saveSnapshot(s) { if (!process.env.BLOB_READ_WRITE_TOKEN) return; const { put } = require('@vercel/blob'); await put(SNAPSHOT, JSON.stringify(s), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 }); }

async function readMeta(uri) {
  try { const r = await fetch(uri, { signal: AbortSignal.timeout(4000) }); if (!r.ok) return {}; const j = await r.json(); const s = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    return { name: s(j.name, 64), symbol: s(j.symbol, 16), description: s(j.description, 300), image: s(j.image, 400), x: s(j.x, 200), telegram: s(j.telegram, 200), website: s(j.website, 200) };
  } catch (e) { return {}; }
}

async function advance(s) {
  const p = await rpc(), latest = await p.getBlockNumber();
  const tip = await p.getBlock(latest);
  // each event's time is its own block's timestamp (an estimate from the tip goes wrong when RPC backends disagree)
  const times = {}; const at = async (b) => { if (times[b] == null) times[b] = (await within(8000, p.getBlock(b))).timestamp; return times[b]; };
  // records indexed before that change get their block's time once
  for (const x of [...Object.values(s.launches), ...s.swaps, ...Object.values(s.graduated)]) if (!x.tsb) { x.ts = await at(x.block); x.tsb = 1; }
  let from = s.block + 1, chunks = 0;
  while (from <= latest && chunks < MAX_CHUNKS) {
    const to = Math.min(latest, from + CHUNK - 1);
    // launches and graduations from the factory
    for (const l of await logs(p, { address: C.factory, fromBlock: from, toBlock: to, topics: [[T('CurveLaunched'), T('PoolGraduated')]] })) {
      const e = iface.parseLog(l);
      if (e.name === 'CurveLaunched') {
        const a = e.args, token = a.token.toLowerCase();
        if (!s.launches[token]) s.launches[token] = { token: a.token, creator: a.creator, poolId: a.poolId, quoteAsset: a.quoteAsset, quoteDecimals: Number(a.quoteDecimals), quotePerETH: a.quotePerETH.toString(), phantomQuote: a.phantomQuote.toString(), graduationThreshold: a.graduationThreshold.toString(), creatorTaxBps: Number(a.creatorTaxBps), creatorRecipient: a.creatorRecipient, metadataURI: a.metadataURI, block: l.blockNumber, ts: await at(l.blockNumber), tsb: 1, tx: l.transactionHash, meta: await readMeta(a.metadataURI) };
      } else s.graduated[e.args.poolId] = { block: l.blockNumber, ts: await at(l.blockNumber), tsb: 1 };
    }
    // trades: the hook's swap record, with the payer from the router when it routed the trade
    const swaps = await logs(p, { address: [C.hook, C.router], fromBlock: from, toBlock: to, topics: [[T('PairSwap'), T('TradeExecuted')]] });
    const payers = {};
    for (const l of swaps) if (l.topics[0] === T('TradeExecuted')) { const e = iface.parseLog(l); payers[l.transactionHash + e.args.poolId] = e.args.payer; }
    for (const l of swaps) {
      if (l.topics[0] !== T('PairSwap')) continue;
      const key = l.transactionHash + ':' + l.index; if (s.trades[key]) continue;
      const e = iface.parseLog(l), a = e.args;
      s.trades[key] = 1;
      s.swaps.push({ pool: a.poolId, buy: a.buy, token: a.tokenAmount.toString(), quote: a.poolQuoteAmount.toString(), fee: a.fee.toString(), feeBps: Number(a.totalFeeBps), block: l.blockNumber, ts: await at(l.blockNumber), tsb: 1, tx: l.transactionHash, trader: payers[l.transactionHash + a.poolId] || a.router });
    }
    // holders: transfers of every launched token
    const tokens = Object.values(s.launches).map((x) => x.token);
    for (let i = 0; i < tokens.length; i += 50) {
      for (const l of await logs(p, { address: tokens.slice(i, i + 50), fromBlock: from, toBlock: to, topics: [T('Transfer')] })) {
        const key = l.transactionHash + ':' + l.index; if (s.trades[key]) continue; s.trades[key] = 1;
        const e = iface.parseLog(l), t = l.address.toLowerCase(), h = (s.holders[t] = s.holders[t] || {}), v = e.args.value;
        const add = (who, d) => { const k = who.toLowerCase(); if (k === ethers.ZeroAddress) return; const n = BigInt(h[k] || '0') + d; if (n === 0n) delete h[k]; else h[k] = n.toString(); };
        add(e.args.from, -v); add(e.args.to, v);
      }
    }
    s.block = to; from = to + 1; chunks++;
  }
  s.swaps.sort((a, b) => a.block - b.block);
  s.tipBlock = latest; s.tipTs = tip.timestamp;
  return s;
}

module.exports = async (req, res) => {
  try {
    const before = await loadSnapshot(), start = before.block;
    const unfixed = before.swaps.some((x) => !x.tsb) || Object.values(before.launches).some((x) => !x.tsb);
    const s = await advance(before);
    if (s.block !== start || unfixed) await saveSnapshot(s).catch(() => {});
    const holders = {};
    for (const [t, m] of Object.entries(s.holders)) { const list = Object.entries(m).sort((a, b) => (BigInt(b[1]) > BigInt(a[1]) ? 1 : -1)); holders[t] = { count: list.length, top: list.slice(0, 20) }; }
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'public, s-maxage=8, stale-while-revalidate=30');
    res.end(JSON.stringify({ chainId: 8453, block: s.block, tipBlock: s.tipBlock, ts: s.tipTs, launches: Object.values(s.launches), swaps: s.swaps.slice(-5000), graduated: s.graduated, holders, contracts: C }));
  } catch (e) {
    res.statusCode = 503; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ error: 'index unavailable', detail: String(e.message || e).slice(0, 200) }));
  }
};
