// Prints deployed bytecode size of every pad contract (limit 24576 bytes).
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../artifacts-pad/contracts/pad");
const out = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (f.endsWith(".json") && !f.endsWith(".dbg.json")) {
      const a = JSON.parse(fs.readFileSync(p, "utf8"));
      const n = (a.deployedBytecode.length - 2) / 2;
      if (n > 0) out.push([a.contractName, n]);
    }
  }
})(root);
out.sort((a, b) => b[1] - a[1]);
for (const [n, s] of out) console.log(String(s).padStart(6), s > 24576 ? "OVER " : "     ", n);
