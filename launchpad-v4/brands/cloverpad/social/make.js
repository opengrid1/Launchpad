// Cloverpad's profile pictures (1000x1000, two grounds) and X header (1500x500). The header carries the clover and the
// name and nothing else; the pictures are the clover alone, large enough to read in a small circle.
//   node brands/cloverpad/social/make.js
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const OUT = __dirname, mark = fs.readFileSync(path.join(__dirname, '..', 'img', 'logo.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@800&display=swap">';
const grain = (a) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 ${a} 0"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>`)}")`;
const sized = (svg, z) => svg.replace('<svg ', `<svg width="${z}" height="${z}" `);
// the clover in ink on a green ground: dark leaves and stem, the coin ringed in the ground's green
const inkMark = mark.replace(/fill="url\(#lf\)"/g, 'fill="#06180f"').replace('stroke="#169a52"', 'stroke="#06180f"').replace('stroke="#0b1022"', 'stroke="#2fc878"');
// the four leaves as a faint outline, for the header's ground
const LEAF = 'M0 -6 C -104 -66, -92 -196, 0 -140 C 92 -196, 104 -66, 0 -6 Z';
const outline = (z) => `<svg width="${z}" height="${z}" viewBox="0 0 512 512">${[45, 135, 225, 315].map((a) => `<path d="${LEAF}" transform="translate(256 256) rotate(${a})" fill="none" stroke="#3ddc84" stroke-opacity=".13" stroke-width="1.6"/>`).join('')}</svg>`;
// the mark's leaves are centred at (256,240) of 512; this offsets a mark of size z so that point sits on the page's centre
const centred = (svg, z, W, H) => `<div style="position:absolute;left:${W / 2 - 256 / 512 * z}px;top:${H / 2 - 240 / 512 * z}px">${sized(svg, z)}</div>`;
const pfpNavy = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}
body{position:relative;width:1000px;height:1000px;overflow:hidden;background:${grain('.05')},radial-gradient(46% 46% at 50% 50%,rgba(61,220,132,.2),rgba(61,220,132,0) 100%),radial-gradient(120% 120% at 30% 20%,#101a3a,#070a17 60%)}
</style></head><body>${centred(mark, 840, 1000, 1000)}</body></html>`;
const pfpGreen = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}
body{position:relative;width:1000px;height:1000px;overflow:hidden;background:${grain('.06')},radial-gradient(120% 120% at 25% 15%,#6aeaa4,#3ddc84 45%,#1fae5e 100%)}
</style></head><body>${centred(inkMark, 840, 1000, 1000)}</body></html>`;
const header = `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>html,body{margin:0}
body{position:relative;width:1500px;height:500px;overflow:hidden;color:#eef1fb;font-family:"Plus Jakarta Sans",sans-serif;
  background:${grain('.05')},radial-gradient(50% 90% at 50% 50%,rgba(61,220,132,.12),rgba(61,220,132,0) 100%),radial-gradient(120% 160% at 20% 0%,#0f1836,#070a17 60%)}
.o{position:absolute}.row{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:34px}
.w{font-weight:800;font-size:158px;line-height:1;letter-spacing:-.055em;padding-bottom:10px}
</style></head><body>
<div class="o" style="right:-190px;top:-250px">${outline(900)}</div><div class="o" style="left:-260px;bottom:-330px">${outline(720)}</div>
<div class="row">${sized(mark, 210)}<div class="w">Cloverpad</div></div>
</body></html>`;
(async () => {
  const b = await chromium.launch();
  for (const [name, html, w, h] of [['cloverpad-pfp.png', pfpNavy, 1000, 1000], ['cloverpad-pfp-green.png', pfpGreen, 1000, 1000], ['cloverpad-x-banner.png', header, 1500, 500]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, name) }); await p.close();
  }
  await b.close(); console.log('made', OUT);
})();
