// Kinex images for DEX Screener's token info: the icon (1:1, 1000x1000, the K mark full-bleed so the circle crop keeps
// it whole) and the header (3:1, 1500x500: the wordmark on the ribbon artwork). Rendered with the site's fonts.
//   node brands/tidepool/social/dexscreener/make.js
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const OUT = __dirname, IMG = path.join(__dirname, '..', '..', 'img');
const hero = 'data:image/webp;base64,' + fs.readFileSync(path.join(IMG, 'hero-arch.webp')).toString('base64');
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,650&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@500&display=swap">';
// the K: a bar and two arms, with the lime spark where the arms meet (the site's mark, without its rounded square)
const K = (s) => `<svg viewBox="0 0 512 512" width="${s}" height="${s}"><g fill="#fff"><rect x="132" y="112" width="70" height="288" rx="14"/><path d="M228 256 L334 112 H418 L300 256 Z"/><path d="M228 256 H300 L418 400 H334 Z"/></g><g fill="#fff" opacity=".42"><rect x="66" y="200" width="44" height="14" rx="7"/><rect x="82" y="236" width="28" height="14" rx="7"/></g><rect x="244" y="241" width="30" height="30" rx="6" fill="#d7ff4f"/></svg>`;
const icon = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}body{width:1000px;height:1000px;display:grid;place-items:center;background:radial-gradient(120% 120% at 20% 10%,#4f6dff 0%,#3355ff 45%,#2236d8 100%)}</style></head><body>${K(640)}</body></html>`;
const header = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>
html,body{margin:0}body{width:1500px;height:500px;position:relative;overflow:hidden;background:#f7f8fa;font-family:Inter,sans-serif;color:#0b0d12}
.art{position:absolute;right:-60px;top:-40px;width:1000px;height:600px;background:url(${hero}) 70% 45%/cover no-repeat}
.art::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#f7f8fa 0%,rgba(247,248,250,.85) 22%,rgba(247,248,250,0) 55%)}
.in{position:absolute;left:96px;top:50%;transform:translateY(-50%)}
.mk{display:flex;align-items:center;gap:26px}.mk .sq{width:120px;height:120px;border-radius:30px;display:grid;place-items:center;background:linear-gradient(135deg,#4466ff,#2a3fe0);box-shadow:0 24px 50px -22px rgba(51,85,255,.8)}
.name{font:650 150px/0.9 "Bricolage Grotesque",sans-serif;letter-spacing:-.05em}
.tag{margin-top:26px;font:500 34px/1.2 Inter,sans-serif;color:#353c4a}.tag em{font-style:normal;color:#3355ff;background:linear-gradient(transparent 60%,#d7ff4f 60%,#d7ff4f 94%,transparent 94%)}
.meta{margin-top:22px;display:flex;gap:12px}.meta span{font:500 20px "JetBrains Mono",monospace;padding:8px 16px;border-radius:999px;background:#0b0d12;color:#fff}.meta span.l{background:#d7ff4f;color:#0b0d12}
</style></head><body><div class="art"></div><div class="in"><div class="mk"><div class="sq">${K(96)}</div><div class="name">Kinex</div></div>
<div class="tag">The launchpad on <em>Elysium</em>.</div><div class="meta"><span class="l">$KINEX</span><span>kinex.fun</span></div></div></body></html>`;
(async () => {
  const b = await chromium.launch();
  for (const [name, html, w, h] of [['kinex-dexscreener-icon.png', icon, 1000, 1000], ['kinex-dexscreener-header.png', header, 1500, 500]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, name) }); await p.close();
  }
  await b.close(); console.log('made', OUT);
})();
