/* eslint-disable no-console */
// The picture for the post that explains Inkbeat: the wordmark, one sentence, the reserve's four moves and
// where the trade fee goes. 16:9, drawn at twice its size.
//   node explainer.cjs <out dir>
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const out = process.argv[2] ?? path.join(__dirname, "..");
const img = (f) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", f)).toString("base64");

const MOVES = [
  ["tick", "•", "Tick", "Small buys and sells that keep the coin trading: up to one a second while people trade it."],
  ["catch", "▲", "Catch", "Sales drop the price 1.5%? The reserve buys back up to half of what was sold."],
  ["burn", "◆", "Burn", "A fifth of what the reserve earns buys coins and destroys them, for good."],
  ["release", "▼", "Release", "Once most of the reserve is coin, it sells into the buys that follow."],
];

const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1600px; height: 900px; overflow: hidden; font-family: Geist, system-ui, sans-serif; color: #F4F3F8;
    background: radial-gradient(ellipse 46% 62% at 16% 20%, rgba(113,50,245,.38), rgba(113,50,245,0) 72%), radial-gradient(ellipse 90% 90% at 50% 45%, #150E2A 0%, #0C0918 55%, #07060C 100%); }
  .wrap { height: 100%; padding: 54px 72px 50px; display: flex; flex-direction: column; }
  .top { display: flex; align-items: flex-start; justify-content: space-between; }
  .top img { width: 400px; display: block; margin-left: -8px; }
  .where { margin-top: 26px; padding: 9px 18px; border: 1px solid rgba(167,139,255,.45); border-radius: 999px; font: 500 19px "Geist Mono", monospace; color: #C9B8FF; letter-spacing: .02em; }
  h1 { margin-top: 30px; font-size: 76px; line-height: 1.02; font-weight: 700; letter-spacing: -0.035em; }
  h1 em { font-style: normal; color: #A78BFF; }
  .say { margin-top: 20px; max-width: 1120px; font-size: 27px; line-height: 1.38; color: #B9B5CC; }
  .say b { color: #F4F3F8; font-weight: 600; }
  .moves { margin-top: auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; }
  .move { padding: 24px 24px 26px; border: 1px solid #24212F; border-radius: 18px; background: rgba(16,14,24,.78); }
  .move h2 { display: flex; align-items: center; gap: 12px; font-size: 30px; font-weight: 600; letter-spacing: -0.01em; }
  .move h2 i { font-style: normal; font-size: 24px; width: 26px; text-align: center; }
  .move p { margin-top: 12px; font-size: 20px; line-height: 1.4; color: #A9A5BC; }
  .tick h2 i { color: #F4F3F8; font-size: 34px; line-height: 20px; } .catch h2, .catch h2 i { color: #A78BFF; } .burn h2, .burn h2 i { color: #FF7A45; } .release h2, .release h2 i { color: #3DD6B5; }
  .fee { margin-top: 26px; display: flex; align-items: center; gap: 26px; }
  .fee .label { font: 500 18px "Geist Mono", monospace; color: #8B879C; white-space: nowrap; }
  .bar { flex: 1; display: flex; gap: 5px; height: 46px; }
  .bar span { display: flex; align-items: center; padding: 0 16px; border-radius: 10px; font: 500 18px "Geist Mono", monospace; white-space: nowrap; overflow: hidden; }
  .b1 { flex: 75; background: #7132F5; color: #fff; } .b2 { flex: 20; background: #2A2636; color: #D6D2E6; } .b3 { flex: 12; background: #1B1924; color: #A9A5BC; justify-content: center; padding: 0 !important; }
</style></head><body><div class="wrap">
  <div class="top"><img src="${img("inkbeat-wordmark-on-dark.png")}" alt=""><span class="where">A launchpad on Ink</span></div>
  <h1>Every coin has a reserve<br>that <em>trades it</em>.</h1>
  <p class="say"><b>75% of a coin's trade fees</b> stay with the coin, in a reserve no one can withdraw. The reserve trades its own coin by fixed rules, on chain:</p>
  <div class="moves">${MOVES.map(([k, g, n, t]) => `<div class="move ${k}"><h2><i>${g}</i>${n}</h2><p>${t}</p></div>`).join("")}</div>
  <div class="fee"><span class="label">Trade fee 1, 2 or 3%, in ETH</span><div class="bar"><span class="b1">75% the coin's reserve</span><span class="b2">20% platform</span><span class="b3">5% creator</span></div></div>
</div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 })).newPage();
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i));
  // Nothing may run past its box.
  const spill = await page.evaluate(() => [...document.querySelectorAll(".move, .bar span, .say, h1, .fee .label")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.className || e.tagName));
  const file = path.join(out, "inkbeat-explainer-3200x1800.png");
  await page.screenshot({ path: file });
  await browser.close();
  console.log("wrote", file, Math.round(fs.statSync(file).size / 1024) + " KB | fonts:", fonts.join(", ") || "fallback", "| spills:", JSON.stringify(spill));
})();
