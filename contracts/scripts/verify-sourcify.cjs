/* eslint-disable no-console */
// Publishes a deployed contract's source on Sourcify (no API key needed), so
// explorers and token scanners read the real code instead of decompiling it.
// Uses the exact compiler input hardhat recorded for the size build.
//   CHAIN_ID=8453 node scripts/verify-sourcify.cjs <ContractName> <address> [creationTxHash]
const fs = require("fs"), path = require("path");
const [name, address, creationTx] = process.argv.slice(2);
const chainId = process.env.CHAIN_ID;
if (!name || !address || !chainId) throw new Error("usage: CHAIN_ID=<id> node scripts/verify-sourcify.cjs <ContractName> <address> [creationTxHash]");
const root = path.join(__dirname, "..", "artifacts-size");
const find = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (e.name === `${name}.dbg.json`) return p; } return null; };
const dbg = find(path.join(root, "contracts"));
if (!dbg) throw new Error(`no artifact for ${name}`);
const build = JSON.parse(fs.readFileSync(path.resolve(path.dirname(dbg), JSON.parse(fs.readFileSync(dbg, "utf8")).buildInfo), "utf8"));
const source = Object.keys(build.output.contracts).find((s) => build.output.contracts[s][name]);
const api = process.env.SOURCIFY_URL ?? "https://sourcify.dev/server";
(async () => {
  const res = await fetch(`${api}/v2/verify/${chainId}/${address}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ stdJsonInput: build.input, compilerVersion: build.solcLongVersion, contractIdentifier: `${source}:${name}`, ...(creationTx ? { creationTransactionHash: creationTx } : {}) }),
  });
  const job = await res.json();
  if (!job.verificationId) { console.log(name, address, res.status, JSON.stringify(job).slice(0, 300)); process.exit(res.status === 409 ? 0 : 1); }
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const s = await (await fetch(`${api}/v2/verify/${job.verificationId}`)).json();
    if (s.isJobCompleted) {
      const c = s.contract ?? {};
      console.log(name, address, s.error ? `FAILED: ${JSON.stringify(s.error).slice(0, 300)}` : `verified: runtime ${c.runtimeMatch}, creation ${c.creationMatch}, match ${c.match}`);
      process.exit(s.error ? 1 : 0);
    }
  }
  console.log(name, address, "still pending:", job.verificationId); process.exit(1);
})().catch((e) => { console.error(e.message ?? e); process.exit(1); });
