// Cloverpad's X/Telegram profile picture (1000x1000) and X header (1500x500): deep navy with a fine grain, the clover,
// the wordmark in Plus Jakarta Sans, thin rules and small mono lines. No glow beyond one soft green light.
//   node brands/cloverpad/social/make.js
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const OUT = __dirname, mark = fs.readFileSync(path.join(__dirname, '..', 'img', 'logo.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@800&family=IBM+Plex+Mono:wght@500&display=swap">';
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .05 0"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>')}")`;
const base = `html,body{margin:0}body{position:relative;overflow:hidden;background:${GRAIN},radial-gradient(60% 80% at 82% 45%,rgba(61,220,132,.16),rgba(61,220,132,0) 70%),#070a17;color:#eef1fb;font-family:"Plus Jakarta Sans",sans-serif}`;
const pfp = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${base}
body{width:1000px;height:1000px;display:grid;place-items:center;background:${GRAIN},radial-gradient(50% 50% at 50% 48%,rgba(61,220,132,.18),rgba(61,220,132,0) 70%),#070a17}
.m{width:700px;height:700px}</style></head><body><div class="m">${mark.replace('<svg ', '<svg width="700" height="700" ')}</div></body></html>`;
const header = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${base}
body{width:1500px;height:500px}
.rule{position:absolute;left:0;right:0;height:1px;background:rgba(255,255,255,.1)}
.t{position:absolute;left:300px;top:118px}
.w{font-weight:800;font-size:150px;line-height:.9;letter-spacing:-.05em}
.s{margin-top:22px;font-weight:800;font-size:40px;letter-spacing:-.02em;color:#c3c9de}.s em{font-style:normal;color:#3ddc84}
.mono{position:absolute;font:500 17px "IBM Plex Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:#8790ad}
.mk{position:absolute;right:110px;top:50%;transform:translateY(-50%);width:340px;height:340px}
</style></head><body>
<div class="rule" style="top:64px"></div><div class="rule" style="top:436px"></div>
<div class="mono" style="left:300px;top:30px">Ethereum mainnet · Uniswap v4</div>
<div class="t"><div class="w">Cloverpad</div><div class="s">Launch your coin. <em>Get lucky.</em></div></div>
<div class="mk">${mark.replace('<svg ', '<svg width="340" height="340" ')}</div>
<div class="mono" style="left:300px;top:452px">Launch a coin in one transaction</div>
<div class="mono" style="right:120px;top:452px">cloverpad.fun</div>
</body></html>`;
(async () => {
  const b = await chromium.launch();
  for (const [name, html, w, h] of [['cloverpad-pfp.png', pfp, 1000, 1000], ['cloverpad-x-banner.png', header, 1500, 500]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, name) }); await p.close();
  }
  await b.close(); console.log('made', OUT);
})();
