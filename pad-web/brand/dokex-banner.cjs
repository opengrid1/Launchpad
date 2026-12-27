// Turns the pages brand/dokex-banner.py writes into PNGs.
// Run: python3 pad-web/brand/dokex-banner.py <dir> && node pad-web/brand/dokex-banner.cjs <dir> <out dir>
const { chromium } = require("playwright");
(async () => {
  const [dir, out] = process.argv.slice(2);
  const b = await chromium.launch();
  for (const [page, file, w, h, scale] of [["dokex-banner.html", "dokex-banner.png", 1500, 500, 2], ["dokex-banner-notext.html", "dokex-banner-notext.png", 1500, 500, 2], ["dokex-pfp.html", "dokex-pfp.png", 800, 800, 1]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await p.goto("file://" + dir + "/" + page); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    if (page === "dokex-banner.html") console.log(JSON.stringify(await p.evaluate(() => { const g = document.querySelector("svg > g").getBoundingClientRect(); return { lockup: { left: Math.round(g.left), right: Math.round(g.right), top: Math.round(g.top), bottom: Math.round(g.bottom) }, squares: (() => { const r = [...document.querySelectorAll("svg > rect[fill-opacity]")].map((e) => e.getBoundingClientRect()); return { left: Math.min(...r.map((x) => x.left)), right: Math.max(...r.map((x) => x.right)), top: Math.min(...r.map((x) => x.top)), bottom: Math.max(...r.map((x) => x.bottom)) }; })() }; })));
    await p.screenshot({ path: out + "/" + file });
    await p.close();
  }
  await b.close(); console.log("rendered");
})();
