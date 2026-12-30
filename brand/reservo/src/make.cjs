// Reservo's mark and pictures, in the style of the site it is a copy of (Dokex): a white pixel letter on black.
// The mark is an "R" on a 4 x 4 grid. Writes the files the site's "okpad" skin reads, under their own names here:
//   reservo-icon-256.png (rounded black tile), reservo-mark-192.png and reservo-mark.svg (white on nothing),
//   reservo-pfp-800.png, reservo-og-1200x630.png (the link-preview picture).
//   node brand/reservo/src/make.cjs
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..');
const R = ['###.', '#..#', '###.', '#..#'];
const rects = (size, pad, fill) => { const c = (size - 2 * pad) / 4; return R.flatMap((row, y) => [...row].map((ch, x) => (ch === '#' ? `<rect x="${pad + x * c}" y="${pad + y * c}" width="${c + 0.5}" height="${c + 0.5}" fill="${fill}"/>` : ''))).join(''); };
const svg = (size, pad, fill, bg = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${bg}${rects(size, pad, fill)}</svg>`;
(async () => {
  fs.writeFileSync(path.join(OUT, 'reservo-mark.svg'), svg(300, 0, '#ffffff'));
  const b = await chromium.launch();
  const shot = async (file, w, h, html, transparent = false) => {
    const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:${transparent ? 'transparent' : '#000'}">${html}</body></html>`);
    await page.screenshot({ path: path.join(OUT, file), omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
    await page.close();
  };
  await shot('reservo-icon-256.png', 256, 256, svg(256, 56, '#ffffff', '<rect width="256" height="256" rx="52" fill="#070707"/>'), true);
  await shot('reservo-mark-192.png', 192, 192, svg(192, 0, '#ffffff'), true);
  await shot('reservo-pfp-800.png', 800, 800, svg(800, 210, '#ffffff', '<rect width="800" height="800" fill="#070707"/>'));
  const grid = 'background:#0b0b0b radial-gradient(ellipse at center, #1c1c1c 0%, #0a0a0a 70%);';
  await shot('reservo-og-1200x630.png', 1200, 630, `<div style="width:1200px;height:630px;${grid}position:relative;display:flex;align-items:center;justify-content:center;gap:44px">
    <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:60px 60px"></div>
    <div style="position:relative;width:112px;height:112px">${svg(112, 0, '#ffffff')}</div>
    <div style="position:relative;font:900 132px/1 'Arial Black','Liberation Sans',Arial,sans-serif;font-weight:900;letter-spacing:-2px;color:#fff;-webkit-text-stroke:5px #fff">RESERVO</div></div>`);
  await b.close();
  console.log(fs.readdirSync(OUT).filter((f) => f.startsWith('reservo-')).join(' '));
})();
