/* eslint-disable no-console */
// Renders ink3d.html to transparent PNGs. Serve this folder (with three installed in it, so that
// ./node_modules/three resolves) and pass the server's address and an output folder:
//   node shoot.cjs http://localhost:4190 <out dir>
const path = require("path");
const { chromium } = require("playwright");
const [base, out] = process.argv.slice(2);

const jobs = [
  // name, query, width, height
  ["word-dark", "word=inkbeat&cols=pppwwww", 5200, 1560],
  ["word-light", "word=inkbeat&cols=pppkkkk", 5200, 1560],
  ["pulse-purple", "mode=pulse&col=p&acc=w", 2400, 2400],
  ["pulse-black", "mode=pulse&col=k&acc=p", 2400, 2400],
];
(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  for (const [name, q, w, h] of jobs) {
    const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`${base}/ink3d.html?${q}&w=${w}&h=${h}`);
    await p.waitForFunction(() => window.done === true, null, { timeout: 120000 }).catch(() => errs.push("did not finish"));
    await p.locator("canvas").screenshot({ path: path.join(out, name + ".png"), omitBackground: true });
    console.log(name, errs.length ? "ERRORS " + errs.join(" | ") : "ok");
    await p.close();
  }
  await browser.close();
})();
