/* eslint-disable no-console */
// Reprices deployments/ethereum-stock-quotes.json: USD per whole token for
// every listed tokenized stock, from its DexScreener pool where a pool with
// real liquidity exists, else from the underlying share price (Yahoo).
// A stock that cannot be priced keeps its previous price and is reported.
//   node scripts/refresh-eth-stock-quotes.cjs
const fs = require("fs"), path = require("path");
const file = path.join(__dirname, "..", "deployments", "ethereum-stock-quotes.json");
const MIN_POOL_LIQ_USD = 50_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
      if (r.ok) return await r.json();
    } catch { /* retry */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}
const yahooTicker = (symbol) => symbol.replace(/on$/, "").replace(/\./g, "-");

(async () => {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const quotes = data.quotes;
  // Pools, 30 addresses a request.
  const pools = new Map();
  for (let i = 0; i < quotes.length; i += 30) {
    const batch = quotes.slice(i, i + 30).map((q) => q.address).join(",");
    const rows = (await getJson(`https://api.dexscreener.com/tokens/v1/ethereum/${batch}`)) ?? [];
    for (const p of rows) {
      const a = p.baseToken?.address?.toLowerCase();
      const liq = Number(p.liquidity?.usd ?? 0), usd = Number(p.priceUsd ?? 0);
      if (!a || !(usd > 0)) continue;
      const best = pools.get(a);
      if (!best || liq > best.liq) pools.set(a, { usd, liq, vol: Number(p.volume?.h24 ?? 0), pair: p.pairAddress, quote: p.quoteToken?.symbol ?? "" });
    }
    await sleep(400);
  }
  const report = { pool: 0, yahoo: 0, kept: [], moved: [] };
  for (const q of quotes) {
    const before = q.usd;
    const pool = pools.get(q.address.toLowerCase());
    const y = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooTicker(q.symbol))}?range=1d&interval=1d`, 3);
    const share = Number(y?.chart?.result?.[0]?.meta?.regularMarketPrice ?? 0);
    // A pool price is used only when the pool is deep and agrees with the share price (or no share price is known).
    const poolOk = pool && pool.liq >= MIN_POOL_LIQ_USD && (!(share > 0) || Math.abs(pool.usd / share - 1) < 0.15);
    if (poolOk) {
      Object.assign(q, { usd: Number(pool.usd.toFixed(2)), source: `pool:${pool.pair}  ${pool.quote}`, poolLiqUsd: Math.round(pool.liq), poolVol24Usd: Math.round(pool.vol) });
      report.pool++;
    } else if (share > 0) {
      Object.assign(q, { usd: Number(share.toFixed(2)), source: "yahoo", poolLiqUsd: Math.round(pool?.liq ?? 0), poolVol24Usd: Math.round(pool?.vol ?? 0) });
      report.yahoo++;
    } else {
      report.kept.push(q.symbol);
    }
    if (before > 0 && Math.abs(q.usd / before - 1) > 0.5) report.moved.push(`${q.symbol} ${before} -> ${q.usd}`);
    await sleep(120);
  }
  data.builtAt = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(data, null, 1));
  console.log(`${quotes.length} stocks: ${report.pool} from pools, ${report.yahoo} from share prices, ${report.kept.length} kept`);
  if (report.kept.length) console.log("kept the previous price:", report.kept.join(", "));
  if (report.moved.length) console.log("moved more than 50%:", report.moved.join("; "));
})();
