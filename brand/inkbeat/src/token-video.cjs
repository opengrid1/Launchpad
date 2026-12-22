/* eslint-disable no-console */
// The short film that announces Inkbeat's own coin before it is launched: the mark, the ticker, what the coin's
// reserve does for it, and a closing card that says there is no contract address yet. Every frame is drawn from
// the time alone (window.at(seconds)), photographed, and the frames are encoded as an MP4.
//   [TICKER=INKBEAT] [NAME=Inkbeat.fun] [STILLS=1,5,9,13] node token-video.cjs <out dir> [fps]
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const out = process.argv[2] ?? path.join(__dirname, ".."), FPS = Number(process.argv[3] ?? 30);
const TICKER = (process.env.TICKER ?? "INKBEAT").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const NAME = (process.env.NAME ?? "Inkbeat.fun").replace(/[<>&]/g, "");
// With CA set the coin is launched: the closing card gives its contract address and where to trade it.
const CA = /^0x[0-9a-fA-F]{40}$/.test(process.env.CA ?? "") ? process.env.CA : "";
const SITE = (process.env.SITE ?? "www.inkbeat.fun").replace(/[<>&]/g, "");
const img = (f) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", f)).toString("base64");
const LENGTH = 16;

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1280px; height: 720px; overflow: hidden; font-family: Geist, system-ui, sans-serif; color: #F4F3F8; background: #07060C; }
  .bg { position: absolute; inset: 0; background: radial-gradient(ellipse 90% 90% at 50% 45%, #150E2A 0%, #0C0918 55%, #07060C 100%); }
  #glow { position: absolute; inset: 0; background: radial-gradient(ellipse 46% 58% at 50% 44%, rgba(113,50,245,.50), rgba(113,50,245,0) 72%); }
  .scene { position: absolute; inset: 0; opacity: 0; }
  .center { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .kicker { font: 500 21px "Geist Mono", monospace; color: #C9B8FF; letter-spacing: .22em; }
  .ticker { font-size: 118px; line-height: 1; font-weight: 700; letter-spacing: -0.045em; }
  .ticker span { color: #A78BFF; }
  #s1 img { width: 270px; margin: 14px 0 4px; }
  .name { margin-top: 14px; font-size: 34px; font-weight: 600; letter-spacing: -0.02em; color: #D6D2E6; }
  #s2 { display: flex; align-items: center; padding: 0 84px; gap: 70px; }
  #s2 .coin { flex: none; width: 330px; height: 330px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 35% 28%, #2A1B55, #110B22 70%); border: 1px solid rgba(167,139,255,.35); box-shadow: 0 0 90px rgba(113,50,245,.45); }
  #s2 .coin img { width: 236px; transform: translateY(8px); }
  #s2 .say { flex: 1; min-width: 0; }
  #s2 h2 { font-size: 46px; line-height: 1.08; font-weight: 700; letter-spacing: -0.03em; }
  #s2 h2 span { color: #A78BFF; }
  .line { display: flex; align-items: baseline; gap: 16px; margin-top: 20px; font-size: 27px; line-height: 1.3; color: #D6D2E6; }
  .line i { font-style: normal; width: 28px; text-align: center; flex: none; font-size: 22px; }
  .line b { color: #F4F3F8; font-weight: 600; }
  .l1 i { color: #A78BFF; font-size: 30px; } .l2 i { color: #A78BFF; } .l3 i { color: #FF7A45; } .l4 i { color: #3DD6B5; }
  #pulse { position: absolute; left: 0; right: 0; bottom: 46px; height: 90px; }
  #s3 .ticker { font-size: 104px; } #s3 h3 { margin-top: 12px; font-size: 26px; font-weight: 500; color: #B9B5CC; }
  #s3 .soon { margin-top: 24px; font: 500 22px "Geist Mono", monospace; color: #C9B8FF; letter-spacing: .12em; }
  #s3 .ca { margin-top: 44px; padding: 14px 24px; border: 1px solid #2E2A3D; border-radius: 14px; background: rgba(16,14,24,.8); font-size: 21px; line-height: 1.45; color: #B9B5CC; }
  #s3 .ca b { color: #F4F3F8; font-weight: 600; }
</style></head><body>
<div class="bg"></div><div id="glow"></div>
<div class="scene center" id="s1"><p class="kicker">THE OFFICIAL COIN OF INKBEAT</p><img id="mark1" src="${img("inkbeat-mark-purple.png")}" alt=""><p class="ticker"><span>$</span>${TICKER}</p><p class="name" id="name1">${NAME}</p></div>
<div class="scene" id="s2">
  <div class="coin" id="coin"><img src="${img("inkbeat-mark-purple.png")}" alt=""></div>
  <div class="say">
    <h2>A coin that <span>trades itself</span>.</h2>
    <p class="line l1" id="l1"><i>•</i><span><b>75% of its trade fees</b> fill its own reserve</span></p>
    <p class="line l2" id="l2"><i>▲</i><span>The reserve <b>catches sell-offs</b></span></p>
    <p class="line l3" id="l3"><i>◆</i><span>and <b>burns supply</b>, for good</span></p>
    <p class="line l4" id="l4"><i>▼</i><span>No owner. No mint. <b>No one can withdraw it.</b></span></p>
  </div>
  <svg id="pulse" viewBox="0 0 1280 90" preserveAspectRatio="none"></svg>
</div>
<div class="scene center" id="s3">
  <p class="ticker"><span>$</span>${TICKER}</p>
  <p class="name">${NAME}</p>
  <h3>The first coin on Inkbeat.</h3>
  <p class="soon">${CA ? "LIVE ON INK" : "COMING SOON ON INK"}</p>
  <p class="ca">${CA ? `<b style="font-family:'Geist Mono',monospace;font-size:20px;font-weight:500">${CA}</b><br>Trade it on <b>${SITE}</b>` : "<b>There is no contract address yet.</b><br>The only real one will be posted from this account."}</p>
</div>
<script>
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (a, b, t) => { const x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x); };
// A heartbeat: two quick swells a second apart, then rest.
const beat = (t) => { const p = (t % 1.1) / 1.1; const k = (c, w) => Math.exp(-((p - c) * (p - c)) / (2 * w * w)); return k(0.08, 0.035) + 0.6 * k(0.26, 0.04); };
// The line an ECG draws for one beat, across x from 0 to 1.
const ecg = (x) => { const p = x % 1; const k = (c, w, h) => h * Math.exp(-((p - c) * (p - c)) / (2 * w * w)); return k(0.18, 0.03, 0.18) - k(0.30, 0.012, 0.28) + k(0.335, 0.014, 1) - k(0.37, 0.013, 0.4) + k(0.56, 0.05, 0.26); };
function pulse(t, o) {
  const head = 1280 * clamp((t - 3.6) / 5.2);
  let d = "";
  for (let x = 0; x <= head; x += 4) d += (x ? "L" : "M") + x + " " + (58 - 46 * ecg(x / 320)).toFixed(1);
  document.getElementById("pulse").innerHTML = '<path d="' + d + '" fill="none" stroke="#A78BFF" stroke-width="2.6" stroke-linejoin="round" opacity="' + (0.75 * o) + '"/>' + (head > 0 ? '<circle cx="' + head + '" cy="' + (58 - 46 * ecg(head / 320)).toFixed(1) + '" r="5" fill="#F4F3F8" opacity="' + o + '"/>' : "");
}
window.at = (t) => {
  const show = (id, a, b, c, d) => { const o = ease(a, b, t) * (1 - ease(c, d, t)); document.getElementById(id).style.opacity = o; return o; };
  const b = beat(t);
  document.getElementById("glow").style.opacity = 0.7 + 0.3 * b;
  show("s1", 0.1, 0.8, 3.0, 3.5);
  document.getElementById("mark1").style.transform = "scale(" + (0.92 + 0.08 * ease(0.1, 1.2, t) + 0.035 * b) + ")";
  document.querySelector("#s1 .ticker").style.opacity = ease(0.9, 1.6, t);
  document.querySelector("#s1 .ticker").style.transform = "translateY(" + (18 * (1 - ease(0.9, 1.6, t))) + "px)";
  document.getElementById("name1").style.opacity = ease(1.5, 2.2, t);
  const o2 = show("s2", 3.5, 4.1, 10.2, 10.7);
  document.getElementById("coin").style.transform = "scale(" + (1 + 0.03 * b) + ")";
  for (const [id, a] of [["l1", 4.4], ["l2", 5.6], ["l3", 6.8], ["l4", 8.0]]) { const el = document.getElementById(id), k = ease(a, a + 0.6, t); el.style.opacity = k; el.style.transform = "translateX(" + (26 * (1 - k)) + "px)"; }
  pulse(t, o2);
  show("s3", 10.7, 11.3, 99, 100);
  document.querySelector("#s3 .ticker").style.transform = "scale(" + (1 + 0.012 * b) + ")";
  document.querySelector("#s3 .ca").style.opacity = ease(12.2, 12.9, t);
};
window.at(0);
</script></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  if (process.env.STILLS) {
    for (const t of process.env.STILLS.split(",").map(Number)) { await page.evaluate((x) => window.at(x), t); await page.screenshot({ path: path.join(out, `token-${t}.png`) }); }
    await browser.close();
    return console.log("stills written to", out);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inkbeat-token-film-"));
  const frames = LENGTH * FPS;
  for (let f = 0; f < frames; f++) {
    await page.evaluate((x) => window.at(x), f / FPS);
    await page.screenshot({ path: path.join(dir, `f${String(f).padStart(5, "0")}.png`) });
  }
  await browser.close();
  const file = path.join(out, `inkbeat-token-${TICKER.toLowerCase()}${CA ? "-live" : ""}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "f%05d.png"), "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]);
  for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  fs.rmdirSync(dir);
  console.log("wrote", file, Math.round(fs.statSync(file).size / 1024) + " KB,", frames, "frames at", FPS, "fps");
})();
