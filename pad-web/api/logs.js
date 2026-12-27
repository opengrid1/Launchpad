// Event history for a chain whose public RPCs answer only a little at a time. Runs as a Vercel function.
//
// X Layer's RPCs return events for 100 blocks a request, and a day there is 86,400 blocks. This end reads one
// whole window of 5,000 blocks (fifty requests, sent one by one and side by side: those RPCs answer only half
// of what arrives bundled in a batch) and answers with all of its events. A window that is finished
// never changes, so the answer is marked to be kept for a year: Vercel's edge serves it from then on, and the
// chain is asked once for each window, whoever is looking.
//
//   GET /api/logs?address=0x…&topics=[…]&from=<start of a window>&to=<its last block>
//
// It reads and nothing else. The address and topics are passed to eth_getLogs as they are; the window must be
// a whole one, and must already be behind the chain's latest block.
const RPCS = ["https://xlayerrpc.okx.com", "https://rpc.xlayer.tech"];
const WINDOW = 5000, STEP = 100, AT_ONCE = 25, BEHIND = 12;

const hex = (n) => "0x" + n.toString(16);
const isAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);
const isTopic = (t) => t === null || (typeof t === "string" && /^0x[0-9a-fA-F]{64}$/.test(t)) || (Array.isArray(t) && t.length <= 8 && t.every((x) => typeof x === "string" && /^0x[0-9a-fA-F]{64}$/.test(x)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One call to an RPC; undefined when it was refused or did not answer. */
async function ask(url, call) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(call), signal: ctl.signal });
    const a = await res.json();
    return a && a.result !== undefined && a.result !== null ? a.result : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Every call answered, side by side, asking again for the ones that were refused: a little later each time, on the other RPC. */
async function all(calls) {
  const done = new Map();
  let left = calls;
  for (let round = 0; round < 8 && left.length; round++) {
    if (round) await sleep(150 * round);
    const url = RPCS[round % RPCS.length];
    const got = await Promise.all(left.map((c) => ask(url, c)));
    left.forEach((c, i) => { if (got[i] !== undefined) done.set(c.id, got[i]); });
    left = left.filter((c) => !done.has(c.id));
  }
  return left.length ? null : done;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const from = Number(q.from), to = Number(q.to), address = String(q.address || "");
  let topics;
  try { topics = q.topics ? JSON.parse(String(q.topics)) : []; } catch { topics = null; }
  const whole = Number.isInteger(from) && from >= 0 && from % WINDOW === 0 && to === from + WINDOW - 1;
  if (req.method !== "GET" || !isAddress(address) || !whole || !Array.isArray(topics) || topics.length > 4 || !topics.every(isTopic)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: `Ask for one whole window: from a multiple of ${WINDOW} to ${WINDOW - 1} blocks later, with an address.` });
  }
  try {
    // is the chain past this window?
    const head = await all([{ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }]);
    if (!head) throw new Error("The chain did not answer.");
    if (to > parseInt(head.get(1), 16) - BEHIND) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(409).json({ error: "This window is not finished yet." });
    }
    const calls = [];
    for (let a = from, id = 1; a <= to; a += STEP, id++) calls.push({ jsonrpc: "2.0", id, method: "eth_getLogs", params: [{ address, topics, fromBlock: hex(a), toBlock: hex(Math.min(a + STEP - 1, to)) }] });
    const logs = [];
    for (let i = 0; i < calls.length; i += AT_ONCE) {
      const part = calls.slice(i, i + AT_ONCE), got = await all(part);
      if (!got) throw new Error("The chain refused part of the window.");
      for (const c of part) logs.push(...got.get(c.id));
    }
    // a finished window never changes: keep it at the edge for a year, and in the browser for a day
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=31536000, immutable");
    return res.status(200).json(logs);
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 200) });
  }
};
