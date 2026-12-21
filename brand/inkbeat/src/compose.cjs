/* eslint-disable no-console */
// Lays the 3D renders (from shoot.cjs, trimmed to their ink) onto backgrounds: profile pictures, the X banner,
// the share image and the site's icons.
//   node compose.cjs <dir with word-dark.png, word-light.png, pulse-purple.png, pulse-black.png> <out dir>
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const [src, out] = process.argv.slice(2);
const d = (f) => "data:image/png;base64," + fs.readFileSync(path.join(src, f)).toString("base64");
const WD = d("word-dark.png"), WL = d("word-light.png"), PP = d("pulse-purple.png"), PK = d("pulse-black.png");

// Ink-black with a purple glow behind the mark: the site's own colours.
const dark = "background:radial-gradient(ellipse 62% 58% at 50% 50%, rgba(113,50,245,.42), rgba(113,50,245,0) 72%), radial-gradient(ellipse 90% 90% at 50% 45%, #1A1033 0%, #0D0A1A 55%, #07060C 100%);";
// White fading to soft purple at the corners, as on Octink.
const light = "background:radial-gradient(ellipse 60% 70% at 0% 100%, rgba(146,92,255,.55), rgba(146,92,255,0) 70%), radial-gradient(ellipse 55% 65% at 100% 0%, rgba(124,58,237,.45), rgba(124,58,237,0) 70%), radial-gradient(ellipse 70% 80% at 50% 48%, #FFFFFF 35%, #F3ECFF 65%, #DCCBFF 100%);";
const box = (w, h, bg, inner, extra = "") => `<div style="${bg}width:${w}px;height:${h}px;display:grid;place-items:center;${extra}">${inner}</div>`;

const jobs = [
  // name, width, height, scale, html
  ["inkbeat-pfp-2048.png", 1024, 1024, 2, box(1024, 1024, dark, `<img src="${PP}" style="width:700px;transform:translateY(34px)">`)],
  ["inkbeat-pfp-light-2048.png", 1024, 1024, 2, box(1024, 1024, light, `<img src="${PK}" style="width:700px;transform:translateY(34px)">`)],
  ["inkbeat-banner-3000x1000.png", 1500, 500, 2, box(1500, 500, dark, `<img src="${WD}" style="width:860px;transform:translateY(18px)">`)],
  ["inkbeat-banner-light-3000x1000.png", 1500, 500, 2, box(1500, 500, light, `<img src="${WL}" style="width:860px;transform:translateY(18px)">`)],
  ["inkbeat-share-1200x630.png", 1200, 630, 1, box(1200, 630, dark, `<img src="${WD}" style="width:760px;transform:translateY(16px)">`)],
  ["inkbeat-icon-512.png", 512, 512, 1, box(512, 512, dark, `<img src="${PP}" style="width:372px;transform:translateY(18px)">`)],
  ["inkbeat-icon-192.png", 192, 192, 1, box(192, 192, dark, `<img src="${PP}" style="width:144px;transform:translateY(7px)">`)],
  ["inkbeat-icon-180.png", 180, 180, 1, box(180, 180, dark, `<img src="${PP}" style="width:134px;transform:translateY(6px)">`)],
];
(async () => {
  const browser = await chromium.launch();
  for (const [name, w, h, scale, html] of jobs) {
    const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await p.setContent(`<body style="margin:0">${html}</body>`);
    await p.screenshot({ path: path.join(out, name) });
    await p.close();
    console.log("wrote", name);
  }
  await browser.close();
})();
