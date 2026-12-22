/* eslint-disable no-console */
// The short film that explains Inkbeat: the wordmark, where the fee goes, then a price chart on which the
// reserve's four moves happen one after another, and a closing card. Every frame is drawn from the time alone
// (window.at(seconds)), photographed, and the frames are encoded as an MP4.
//   node explainer-video.cjs <out dir> [fps]
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const out = process.argv[2] ?? path.join(__dirname, ".."), FPS = Number(process.argv[3] ?? 30);
const img = (f) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", f)).toString("base64");
const LENGTH = 21;

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1280px; height: 720px; overflow: hidden; font-family: Geist, system-ui, sans-serif; color: #F4F3F8; background: #07060C; }
  .bg { position: absolute; inset: 0; background: radial-gradient(ellipse 60% 70% at 50% 46%, rgba(113,50,245,.34), rgba(113,50,245,0) 72%), radial-gradient(ellipse 90% 90% at 50% 45%, #150E2A 0%, #0C0918 55%, #07060C 100%); }
  .scene { position: absolute; inset: 0; opacity: 0; }
  .center { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .mono { font-family: "Geist Mono", monospace; }
  #s1 img { width: 640px; } #s1 p { margin-top: 26px; font: 500 22px "Geist Mono", monospace; color: #C9B8FF; letter-spacing: .04em; }
  #s2 h1 { font-size: 66px; line-height: 1.04; font-weight: 700; letter-spacing: -0.035em; } #s2 em, #s4 em { font-style: normal; color: #A78BFF; }
  #s2 .say { margin-top: 22px; font-size: 25px; color: #B9B5CC; }
  .bar { margin-top: 44px; width: 980px; height: 54px; display: flex; gap: 6px; }
  .bar span { height: 100%; display: flex; align-items: center; padding: 0 18px; border-radius: 12px; font: 500 19px "Geist Mono", monospace; white-space: nowrap; overflow: hidden; }
  .b1 { background: #7132F5; color: #fff; } .b2 { background: #2A2636; color: #D6D2E6; } .b3 { background: #1B1924; color: #A9A5BC; }
  #s3 { padding: 44px 56px; }
  #s3 .logo { width: 190px; position: absolute; left: 50px; top: 34px; }
  .moves { position: absolute; left: 56px; top: 150px; width: 400px; }
  .move { padding: 16px 18px; border: 1px solid transparent; border-radius: 16px; margin-bottom: 10px; }
  .move h2 { display: flex; align-items: center; gap: 12px; font-size: 30px; font-weight: 600; color: #5F5B72; }
  .move h2 i { font-style: normal; width: 26px; text-align: center; font-size: 22px; }
  .move p { font-size: 19px; line-height: 1.4; color: #C4C0D6; overflow: hidden; }
  .chartbox { position: absolute; left: 496px; top: 132px; width: 728px; height: 470px; border: 1px solid #24212F; border-radius: 20px; background: rgba(13,11,20,.82); overflow: hidden; }
  .chartbox .head { position: absolute; left: 22px; top: 16px; right: 22px; display: flex; justify-content: space-between; font: 500 15px "Geist Mono", monospace; color: #8B879C; }
  .chartbox .head b { color: #F4F3F8; font-weight: 500; }
  .gauge { position: absolute; left: 496px; top: 620px; width: 728px; display: flex; align-items: center; gap: 14px; font: 500 15px "Geist Mono", monospace; color: #8B879C; }
  .gauge .g { flex: 1; height: 12px; border-radius: 6px; background: #A78BFF; overflow: hidden; display: flex; }
  .gauge .g i { display: block; height: 100%; background: #F4F3F8; }
  #s4 img { width: 520px; } #s4 h1 { margin-top: 30px; font-size: 54px; font-weight: 700; letter-spacing: -0.03em; } #s4 p { margin-top: 18px; font: 500 22px "Geist Mono", monospace; color: #C9B8FF; }
</style></head><body>
<div class="bg"></div>
<div class="scene center" id="s1"><img src="${img("inkbeat-wordmark-on-dark.png")}" alt=""><p>A LAUNCHPAD ON INK</p></div>
<div class="scene center" id="s2">
  <h1>Every coin has a reserve<br>that <em>trades it</em>.</h1>
  <p class="say">Every trade pays the coin's fee. Most of it stays with the coin.</p>
  <div class="bar"><span class="b1" id="b1">75% the coin's reserve</span><span class="b2" id="b2">20% platform</span><span class="b3" id="b3">5% creator</span></div>
</div>
<div class="scene" id="s3">
  <img class="logo" src="${img("inkbeat-wordmark-on-dark.png")}" alt="">
  <div class="moves" id="moves"></div>
  <div class="chartbox"><div class="head"><span>$COIN / ETH</span><span id="supply"></span></div><svg id="chart" width="728" height="470" viewBox="0 0 728 470"></svg></div>
  <div class="gauge"><span>Reserve</span><span style="color:#F4F3F8">ETH</span><div class="g"><i id="cash"></i></div><span style="color:#A78BFF">coin</span></div>
</div>
<div class="scene center" id="s4"><img src="${img("inkbeat-wordmark-on-dark.png")}" alt=""><h1>Launch a coin that <em>trades itself</em>.</h1><p>COMING SOON ON INK</p></div>
<script>
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
const MOVES = [
  ["tick", "•", "Tick", "#F4F3F8", "Small buys and sells keep the coin trading: up to one a second while people trade it."],
  ["catch", "▲", "Catch", "#A78BFF", "Sales drop the price 1.5%? The reserve buys back up to half of what was sold."],
  ["burn", "◆", "Burn", "#FF7A45", "A fifth of what the reserve earns buys coins and destroys them, for good."],
  ["release", "▼", "Release", "#3DD6B5", "Once most of the reserve is coin, it sells into the buys that follow."],
];
document.getElementById("moves").innerHTML = MOVES.map(([k, g, n, c, t]) => '<div class="move" id="m-' + k + '"><h2><i>' + g + '</i>' + n + '</h2><p>' + t + '</p></div>').join("");
// The price along the chart (u from 0 to 1): a rise, a sell-off, the catch, a rebound, the release.
const KEY = [[0,100],[0.1,102],[0.2,101],[0.3,106],[0.36,108],[0.40,97],[0.44,88],[0.47,97],[0.52,96],[0.6,98],[0.7,108],[0.78,118],[0.82,113],[0.9,116],[1,117]];
const price = (u) => { let i = 1; while (i < KEY.length - 1 && KEY[i][0] < u) i++; const [u0, p0] = KEY[i - 1], [u1, p1] = KEY[i]; return p0 + (p1 - p0) * clamp((u - u0) / (u1 - u0)) + Math.sin(u * 140) * 0.5 + Math.sin(u * 53) * 0.7; };
const X = (u) => 26 + u * 676, Y = (p) => 430 - (p - 82) * 9.2;
const MARKS = [[0.455, "catch", "▲", "#A78BFF", 26, "Catch"], [0.49, "burn", "◆", "#FF7A45", 26, "Burn"], [0.8, "release", "▼", "#3DD6B5", -22, "Release"]];
const TICKS = []; for (let u = 0.04; u < 0.98; u += 0.022) if (!(u > 0.36 && u < 0.57) && !(u > 0.77 && u < 0.84)) TICKS.push(u);
// Which part of the chart is drawn at each moment of the scene, and which move is being told.
const PLAN = [[0, 0, "tick"], [2.8, 0.36, "catch"], [5.6, 0.47, "burn"], [7.8, 0.60, "release"], [10.6, 0.93, "release"], [11.6, 0.93, "release"]];
function chart(s) {
  let i = 1; while (i < PLAN.length - 1 && PLAN[i][0] < s) i++;
  const [s0, u0, move] = PLAN[i - 1], [s1, u1] = PLAN[i];
  const u = u0 + (u1 - u0) * ease(s0, s1, s);
  let d = "", n = Math.max(2, Math.round(u * 300));
  for (let k = 0; k <= n; k++) { const v = (u * k) / n; d += (k ? "L" : "M") + X(v).toFixed(1) + " " + Y(price(v)).toFixed(1); }
  let svg = '<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7132F5" stop-opacity=".30"/><stop offset="1" stop-color="#7132F5" stop-opacity="0"/></linearGradient></defs>';
  for (let g = 0; g < 4; g++) svg += '<line x1="0" x2="728" y1="' + (120 + g * 90) + '" y2="' + (120 + g * 90) + '" stroke="#17151F"/>';
  svg += '<path d="' + d + 'L' + X(u).toFixed(1) + ' 470L' + X(0) + ' 470Z" fill="url(#fill)"/><path d="' + d + '" fill="none" stroke="#F4F3F8" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>';
  for (const t of TICKS) if (t <= u) svg += '<circle cx="' + X(t) + '" cy="' + (Y(price(t)) + 16) + '" r="2.6" fill="#8B879C"/>';
  for (const [mu, , glyph, color, dy, name] of MARKS) if (mu <= u) {
    const pop = ease(0, 0.03, u - mu), x = X(mu), y = Y(price(mu)) + dy;
    svg += '<g opacity="' + pop + '"><circle cx="' + x + '" cy="' + (y - 6) + '" r="' + (15 + (1 - pop) * 16) + '" fill="' + color + '" opacity=".16"/><text x="' + x + '" y="' + y + '" text-anchor="middle" font-size="19" fill="' + color + '">' + glyph + '</text><text x="' + (x + 20) + '" y="' + (y - 1) + '" font-family="Geist Mono, monospace" font-size="15" fill="' + color + '">' + name + '</text></g>';
  }
  svg += '<circle cx="' + X(u) + '" cy="' + Y(price(u)) + '" r="5.5" fill="#F4F3F8"/><circle cx="' + X(u) + '" cy="' + Y(price(u)) + '" r="11" fill="#F4F3F8" opacity=".18"/>';
  document.getElementById("chart").innerHTML = svg;
  for (const [k, , , color] of MOVES) {
    const el = document.getElementById("m-" + k), on = k === move;
    el.style.borderColor = on ? "#2E2A3D" : "transparent"; el.style.background = on ? "rgba(22,19,33,.9)" : "transparent";
    el.querySelector("h2").style.color = on ? color : "#5F5B72";
    el.querySelector("p").style.maxHeight = on ? "120px" : "0px"; el.querySelector("p").style.marginTop = on ? "10px" : "0px";
  }
  // The supply falls when the burn lands; the reserve turns ETH into coin at the catch and back at the release.
  const burned = 3_400_000 * ease(0.49, 0.56, u);
  document.getElementById("supply").innerHTML = 'Supply <b>' + Math.round(1e9 - burned).toLocaleString("en-US") + '</b>';
  const cash = 0.86 - 0.5 * ease(0.44, 0.5, u) + 0.34 * ease(0.78, 0.86, u);
  document.getElementById("cash").style.width = (cash * 100).toFixed(1) + "%";
}
window.at = (t) => {
  const show = (id, a, b, c, d) => { const o = ease(a, b, t) * (1 - ease(c, d, t)); document.getElementById(id).style.opacity = o; return o; };
  show("s1", 0.1, 0.9, 2.5, 3.0);
  document.querySelector("#s1 img").style.transform = "scale(" + (0.94 + 0.06 * ease(0.1, 2.6, t)) + ")";
  show("s2", 3.0, 3.6, 7.0, 7.5);
  const grow = ease(3.9, 5.2, t);
  document.getElementById("b1").style.flex = (75 * grow + 0.001) + " 0 0"; document.getElementById("b2").style.flex = (20 * ease(4.6, 5.6, t) + 0.001) + " 0 0"; document.getElementById("b3").style.flex = (15 * ease(5.0, 6.0, t) + 0.001) + " 0 0";
  for (const [id, a] of [["b1", 4.2], ["b2", 5.0], ["b3", 5.5]]) { const el = document.getElementById(id); el.style.opacity = ease(a, a + 0.5, t); el.style.padding = ease(a, a + 0.5, t) > 0.05 ? (id === "b3" ? "0 12px" : "0 18px") : "0"; }
  show("s3", 7.5, 8.1, 19.2, 19.7);
  chart(Math.max(0, t - 8.0));
  show("s4", 19.7, 20.2, 99, 100);
};
window.at(0);
</script></body></html>`;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inkbeat-film-"));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const only = process.env.STILLS;
  if (only) {
    for (const t of only.split(",").map(Number)) { await page.evaluate((x) => window.at(x), t); await page.screenshot({ path: path.join(out, `still-${t}.png`) }); }
    await browser.close();
    return console.log("stills written to", out);
  }
  const frames = LENGTH * FPS;
  for (let f = 0; f < frames; f++) {
    await page.evaluate((x) => window.at(x), f / FPS);
    await page.screenshot({ path: path.join(dir, `f${String(f).padStart(5, "0")}.png`) });
  }
  await browser.close();
  const file = path.join(out, "inkbeat-explainer.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "f%05d.png"), "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]);
  for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  fs.rmdirSync(dir);
  console.log("wrote", file, Math.round(fs.statSync(file).size / 1024) + " KB,", frames, "frames at", FPS, "fps");
})();
