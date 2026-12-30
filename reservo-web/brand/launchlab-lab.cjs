// Turns the pages brand/launchlab-lab.py writes into PNGs.
// Run: python3 pad-web/brand/launchlab-lab.py <dir> && node pad-web/brand/launchlab-lab.cjs <dir> <out dir>
const { chromium } = require("playwright");
(async () => {
  const [dir, out] = process.argv.slice(2);
  const b = await chromium.launch();
  for (const [page, file] of [["lab-bench.html", "launchlab-lab.png"], ["lab-bench-notext.html", "launchlab-lab-notext.png"]]) {
    const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5 });
    await p.goto("file://" + dir + "/" + page); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: out + "/" + file });
    await p.close();
  }
  await b.close(); console.log("rendered");
})();
