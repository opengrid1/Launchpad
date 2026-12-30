// Deploys a built static site to Vercel as a deployment of one project: a preview, or with TARGET=production the live site.
// The deployment is asked for first, naming every file by its SHA-1. Vercel answers with the ones it does not
// hold yet; only those are uploaded, and the deployment is asked for again. A site whose large parts have not
// changed sends a handful of files instead of thousands. It calls curl, which must be able to reach
// api.vercel.com with your credentials.   node scripts/deploy-vercel.mjs <dir> <project>
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { execFile, execFileSync } from "node:child_process";
const [dir, name] = process.argv.slice(2);
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else { const data = readFileSync(p); files.push({ path: p, file: relative(dir, p), sha: createHash("sha1").update(data).digest("hex"), size: data.length }); } } })(dir);
const bySha = new Map(files.map((f) => [f.sha, f]));

const vercelJson = Buffer.from(JSON.stringify({ rewrites: [{ source: "/((?!api/|assets/|.*\\..*).*)", destination: "/index.html" }] }));
const body = JSON.stringify({ name, ...(process.env.TARGET === "production" ? { target: "production" } : {}), files: [...files.map(({ file, sha, size }) => ({ file, sha, size })), { file: "vercel.json", data: vercelJson.toString("base64"), encoding: "base64" }], projectSettings: { framework: null, buildCommand: null, installCommand: null, outputDirectory: null } });
const bodyPath = join(tmpdir(), "vercel-deploy-body.json");
writeFileSync(bodyPath, body);
const ask = () => JSON.parse(execFileSync("curl", ["-sS", "-m", "180", "-X", "POST", "https://api.vercel.com/v13/deployments?skipAutoDetectionConfirmation=1", "-H", "content-type: application/json", "--data-binary", `@${bodyPath}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (f) => new Promise((resolve) => {
  execFile("curl", ["-sS", "-m", "120", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", "https://api.vercel.com/v2/files", "-H", "content-type: application/octet-stream", "-H", `x-vercel-digest: ${f.sha}`, "--data-binary", `@${f.path}`], (err, out) => resolve(err ? "ERR" : out.trim()));
});
// a few at a time; a refusal for sending too fast waits and tries again, a little longer each time
async function upload(list) {
  const queue = [...list], failed = [];
  let done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f; (f = queue.shift()); ) {
      let code = await send(f);
      for (let n = 1; code !== "200" && n <= 5; n++) { await sleep(code === "429" ? 4000 * n : 800); code = await send(f); }
      if (code !== "200") failed.push(`${f.file} ${code}`);
      if (++done % 200 === 0) console.error(`uploaded ${done}/${list.length}`);
    }
  }));
  return failed;
}

let sent = 0, j = ask();
for (let round = 0; j.error?.code === "missing_files" && round < 3; round++) {
  const missing = (j.error.missing ?? []).map((sha) => bySha.get(sha)).filter(Boolean);
  console.error(`${missing.length} of ${bySha.size} files to send`);
  const failed = await upload(missing);
  sent += missing.length - failed.length;
  if (failed.length) { console.log("UPLOAD FAILED", failed.length, failed.slice(0, 5)); process.exit(1); }
  j = ask();
}
if (j.error) { console.log("ERROR", JSON.stringify(j.error).slice(0, 600)); process.exit(1); }
console.log(JSON.stringify({ id: j.id, url: j.url, readyState: j.readyState, files: files.length, uploaded: sent }));
