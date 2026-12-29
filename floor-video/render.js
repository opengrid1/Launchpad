// Renders scene.html frame by frame and encodes it to out/floorlab-how-it-works.mp4.
// Needs Playwright with Chromium and ffmpeg on the PATH. Run: node render.js
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const FPS = 30;
(async () => {
  const frames = path.join(__dirname, "out", "frames");
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 })).newPage();
  await page.goto("file://" + path.join(__dirname, "scene.html"));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const total = Math.round((await page.evaluate(() => window.DURATION)) * FPS);
  for (let f = 0; f < total; f++) {
    await page.evaluate((t) => window.setTime(t), f / FPS);
    await page.screenshot({ path: path.join(frames, String(f).padStart(5, "0") + ".jpg"), type: "jpeg", quality: 96 });
    if (f % 300 === 0) console.log(`frame ${f}/${total}`);
  }
  await browser.close();
  const out = path.join(__dirname, "out", "floorlab-how-it-works.mp4");
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(FPS), "-i", path.join(frames, "%05d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]);
  fs.rmSync(frames, { recursive: true, force: true });
  console.log("wrote", out, (fs.statSync(out).size / 1e6).toFixed(1) + " MB");
})();
