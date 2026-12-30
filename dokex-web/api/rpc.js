// A way to the chain that leaves from this site and not from the visitor's own connection. Runs as a Vercel function.
//
// The site reads X Layer through its public RPCs, straight from the browser. Those RPCs limit each address, and
// many people on one mobile network share an address: for them the RPC can look down when it is not. When the
// browser's own requests fail, the site sends the same question here, and it goes on from Vercel.
//
// Reading only. A short list of methods is passed on; nothing that sends a transaction or signs. One question
// at a time, tried on each RPC in turn.
const RPCS = ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com", "https://xlayer.drpc.org"];
const READS = new Set([
  "eth_call", "eth_blockNumber", "eth_chainId", "eth_getBalance", "eth_getCode", "eth_getStorageAt", "eth_getBlockByNumber",
  "eth_getBlockByHash", "eth_getTransactionByHash", "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_getLogs",
  "eth_estimateGas", "eth_gasPrice", "eth_maxPriorityFeePerGas", "eth_feeHistory", "net_version",
]);
const BIGGEST = 64 * 1024;

async function body(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  const parts = []; let size = 0;
  for await (const part of req) { size += part.length; if (size > BIGGEST) throw new Error("too large"); parts.push(part); }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST one JSON-RPC question." });
  let call;
  try { call = await body(req); } catch { return res.status(400).json({ error: "The question is not JSON, or is too large." }); }
  if (!call || Array.isArray(call) || typeof call.method !== "string" || !READS.has(call.method) || JSON.stringify(call).length > BIGGEST) {
    return res.status(400).json({ jsonrpc: "2.0", id: call && call.id !== undefined ? call.id : null, error: { code: -32601, message: "This address passes on single reading questions only." } });
  }
  const ask = { jsonrpc: "2.0", id: call.id === undefined ? 1 : call.id, method: call.method, params: Array.isArray(call.params) ? call.params : [] };
  let last = null;
  for (let round = 0; round < 6; round++) {
    if (round >= RPCS.length) await new Promise((r) => setTimeout(r, 200 * (round - RPCS.length + 1)));
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 7000);
    try {
      const r = await fetch(RPCS[round % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ask), signal: ctl.signal });
      const a = await r.json();
      // an answer, or the chain's own verdict on the question (a revert, say): both are passed back as they are
      if (a && (a.result !== undefined || (a.error && !/rate limit|too many/i.test(String(a.error.message || ""))))) return res.status(200).json(a);
      last = a;
    } catch { /* this RPC did not answer: the next one is asked */ } finally { clearTimeout(timer); }
  }
  return res.status(502).json(last || { jsonrpc: "2.0", id: ask.id, error: { code: -32000, message: "The chain did not answer." } });
};
