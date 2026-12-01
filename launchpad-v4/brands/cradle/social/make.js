// Cradle's X profile picture (1000x1000) and header (1500x500), set like print: cream paper with a fine grain, ink
// brown type in Fraunces, one burnt-orange coin, thin rules. No glow, no gradient sky.
//   node brands/cradle/social/make.js
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const OUT = __dirname, mark = fs.readFileSync(path.join(__dirname, '..', 'img', 'logo.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;1,9..144,500&family=IBM+Plex+Mono:wght@500&display=swap">';
// paper: a faint fractal grain over cream
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .24  0 0 0 0 .15  0 0 0 0 .05  0 0 0 .09 0"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>')}")`;
const base = `html,body{margin:0}body{position:relative;overflow:hidden;background:#f6eedf ${GRAIN};color:#24170b;font-family:Fraunces,Georgia,serif}`;
const pfp = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${base}
body{width:1000px;height:1000px;display:grid;place-items:center}
.m{width:640px;height:640px;margin-top:40px}</style></head><body><div class="m">${mark.replace('<svg ', '<svg width="640" height="640" ')}</div></body></html>`;
const header = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${base}
body{width:1500px;height:500px}
.rule{position:absolute;left:0;right:0;height:1px;background:rgba(36,23,11,.22)}
.t{position:absolute;left:300px;top:96px}
.w{font-weight:600;font-size:176px;line-height:.9;letter-spacing:-.045em}
.s{margin-top:18px;font-style:italic;font-weight:500;font-size:44px;letter-spacing:-.01em}.s em{color:#e8731a}
.mono{position:absolute;font:500 17px "IBM Plex Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:#6b5540}
.mk{position:absolute;right:120px;top:50%;transform:translateY(-50%);width:330px;height:330px}
.dot{position:absolute;left:300px;top:70px;width:10px;height:10px;border-radius:50%;background:#e8731a}
</style></head><body>
<div class="rule" style="top:64px"></div><div class="rule" style="top:436px"></div>
<div class="mono" style="left:300px;top:30px">Ethereum mainnet · Uniswap v4</div>
<div class="mono" style="right:120px;top:30px">Est. 2026</div>
<div class="t"><div class="w">Cradle</div><div class="s">Every coin starts <em>in a cradle.</em></div></div>
<div class="mk">${mark.replace('<svg ', '<svg width="330" height="330" ')}</div>
<div class="mono" style="right:120px;top:452px">cradlepad.fun</div>
<div class="mono" style="left:300px;top:452px">Launch a coin in one transaction</div>
</body></html>`;
(async () => {
  const b = await chromium.launch();
  for (const [name, html, w, h] of [['cradle-x-pfp.png', pfp, 1000, 1000], ['cradle-x-banner.png', header, 1500, 500]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, name) }); await p.close();
  }
  await b.close(); console.log('made', OUT);
})();
