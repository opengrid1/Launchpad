// Turns the pages brand/dokex-banner.py writes into PNGs, and measures the lockup in each: the mark against the
// capitals (same height, same baseline), and where the whole thing sits on the picture.
// Run: python3 pad-web/brand/dokex-banner.py <dir> && node pad-web/brand/dokex-banner.cjs <dir> <out dir>
const { chromium } = require("playwright");
(async () => {
  const [dir, out] = process.argv.slice(2);
  const b = await chromium.launch();
  const jobs = [["dokex-banner.html", "dokex-banner.png", 1500, 500, 2], ["dokex-banner-notext.html", "dokex-banner-notext.png", 1500, 500, 2], ["dokex-banner-plain.html", "dokex-banner-plain.png", 1500, 500, 2], ["dokex-og.html", "okpad-og.png", 1200, 630, 1], ["dokex-pfp.html", "dokex-pfp.png", 800, 800, 1]];
  for (const [page, file, w, h, scale] of jobs) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await p.goto("file://" + dir + "/" + page); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    const m = await p.evaluate(([W, H]) => {
      const lock = document.querySelector(".lock"); if (!lock) return null;
      const mark = lock.querySelector(".m").getBoundingClientRect();
      // the capitals' own box: the ink of the letters, measured on a canvas in the same font
      const cs = getComputedStyle(lock), c = document.createElement("canvas").getContext("2d");
      c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const t = c.measureText("DOKEX"), text = lock.textContent.trim();
      const range = document.createRange(); range.selectNodeContents(lock); const box = range.getBoundingClientRect();
      const right = text ? box.right - parseFloat(cs.letterSpacing) : mark.right;
      const sq = [...document.querySelectorAll(".sq")].map((e) => e.getBoundingClientRect());
      return {
        mark: { height: +mark.height.toFixed(1), top: Math.round(mark.top), bottom: Math.round(mark.bottom) }, capHeight: +t.actualBoundingBoxAscent.toFixed(1),
        lockup: { left: Math.round(mark.left), right: Math.round(right), top: Math.round(mark.top), bottom: Math.round(mark.bottom) },
        margins: { left: Math.round(mark.left), right: Math.round(W - right), top: Math.round(mark.top), bottom: Math.round(H - mark.bottom) },
        squares: sq.length ? { left: Math.min(...sq.map((x) => x.left)), right: Math.max(...sq.map((x) => x.right)), top: Math.min(...sq.map((x) => x.top)), bottom: Math.max(...sq.map((x) => x.bottom)) } : undefined,
      };
    }, [w, h]);
    if (m) console.log(file.padEnd(26), JSON.stringify(m));
    await p.screenshot({ path: out + "/" + file });
    await p.close();
  }
  await b.close(); console.log("rendered");
})();
