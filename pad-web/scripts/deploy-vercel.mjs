// Deploys a built static site to Vercel as a production deployment of one project.
// Files are uploaded one by one under their SHA-1, then the deployment names them: this has no size limit
// in one request, unlike sending every file inline. It calls curl, which must be able to reach api.vercel.com
// with your credentials.   node scripts/deploy-vercel.mjs <dir> <project>
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { execFile, execFileSync } from "node:child_process";
const [dir, name] = process.argv.slice(2);
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else { const data = readFileSync(p); files.push({ path: p, file: relative(dir, p), sha: createHash("sha1").update(data).digest("hex"), size: data.length }); } } })(dir);
const upload = (f) => new Promise((resolve) => {
  execFile("curl", ["-sS", "-m", "120", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", "https://api.vercel.com/v2/files", "-H", "content-type: application/octet-stream", "-H", `x-vercel-digest: ${f.sha}`, "--data-binary", `@${f.path}`], (err, out) => resolve(err ? "ERR" : out.trim()));
});
// one upload per distinct content, a dozen at a time, with one retry
const unique = [...new Map(files.map((f) => [f.sha, f])).values()];
let done = 0, failed = [];
const queue = [...unique];
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let f; (f = queue.shift()); ) {
    let code = await upload(f);
    if (code !== "200") code = await upload(f);
    if (code !== "200") failed.push(`${f.file} ${code}`);
    if (++done % 400 === 0) console.error(`uploaded ${done}/${unique.length}`);
  }
}));
if (failed.length) { console.log("UPLOAD FAILED", failed.length, failed.slice(0, 5)); process.exit(1); }
const vercelJson = Buffer.from(JSON.stringify({ rewrites: [{ source: "/((?!api/|assets/|.*\\..*).*)", destination: "/index.html" }] }));
const body = JSON.stringify({ name, target: "production", files: [...files.map(({ file, sha, size }) => ({ file, sha, size })), { file: "vercel.json", data: vercelJson.toString("base64"), encoding: "base64" }], projectSettings: { framework: null, buildCommand: null, installCommand: null, outputDirectory: null } });
const bodyPath = join(tmpdir(), "vercel-deploy-body.json");
writeFileSync(bodyPath, body);
const out = execFileSync("curl", ["-sS", "-m", "180", "-X", "POST", "https://api.vercel.com/v13/deployments?skipAutoDetectionConfirmation=1", "-H", "content-type: application/json", "--data-binary", `@${bodyPath}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const j = JSON.parse(out);
if (j.error) { console.log("ERROR", JSON.stringify(j.error).slice(0, 600)); process.exit(1); }
console.log(JSON.stringify({ id: j.id, url: j.url, readyState: j.readyState, files: files.length, uploaded: unique.length }));
