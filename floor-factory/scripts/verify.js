// Publishes FloorFactory's source on Sourcify so anyone can read the code behind the address.
//
//   NET=mainnet npx hardhat run scripts/verify.js
const fs = require("fs");
const path = require("path");

async function main() {
  const name = process.env.NET || "testnet";
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), "utf8"));
  const dir = path.join(__dirname, "..", "artifacts", "build-info");
  // Several builds can be on disk; take the one whose bytecode is the current artifact's.
  const current = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts", "contracts", "FloorFactory.sol", "FloorFactory.json"), "utf8")).bytecode.slice(2);
  let info = null;
  for (const f of fs.readdirSync(dir)) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (j.output?.contracts?.["contracts/FloorFactory.sol"]?.FloorFactory?.evm?.bytecode?.object === current) info = j;
  }
  if (!info) throw new Error("no build info for FloorFactory; run `npx hardhat compile --force` first");
  const base = "https://sourcify.dev/server";
  const post = await fetch(`${base}/v2/verify/${dep.chainId}/${dep.pad}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ stdJsonInput: info.input, compilerVersion: info.solcLongVersion, contractIdentifier: "contracts/FloorFactory.sol:FloorFactory", creationTransactionHash: dep.deployTx }),
  });
  const started = await post.json();
  console.log("submitted:", post.status, JSON.stringify(started).slice(0, 300));
  if (!started.verificationId) return;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const job = await (await fetch(`${base}/v2/verify/${started.verificationId}`)).json();
    if (job.isJobCompleted) {
      console.log("result:", JSON.stringify({ contract: job.contract, error: job.error }).slice(0, 700));
      return;
    }
  }
  console.log("still running after two minutes; check again later");
}
main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
