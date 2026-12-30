// Reservo's mark and pictures: a white pixel "R" on black, with the name set in the site's own type (Geist, heavy,
// capitals), so the pictures match the bar of the site. Writes, next to this folder:
//   reservo-mark.svg, reservo-mark-192.png          the mark alone, white on nothing
//   reservo-icon-256.png                            the site's icon: the mark on a rounded black tile
//   reservo-pfp-800.png, reservo-pfp-1024.png       profile pictures (the larger one is sized for X's round crop)
//   reservo-logo-white.png, reservo-logo-black.png  mark and name on nothing, for dark and for light grounds
//   reservo-x-banner-1500x500.png (at 2x)           the X header
//   reservo-og-1200x630.png                         the site's link-preview picture
//   node brand/reservo/src/make.cjs
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..');
const TAGLINE = 'Every buyer becomes a liquidity provider.';
const R = ['###.', '#..#', '###.', '#..#'];
const rects = (size, pad, fill) => { const c = (size - 2 * pad) / 4; return R.flatMap((row, y) => [...row].map((ch, x) => (ch === '#' ? `<rect x="${pad + x * c}" y="${pad + y * c}" width="${c + 0.5}" height="${c + 0.5}" fill="${fill}"/>` : ''))).join(''); };
const svg = (size, pad, fill, bg = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="display:block">${bg}${rects(size, pad, fill)}</svg>`;

// The site's own font file, from its packages; without it the name falls back to a heavy system face.
const fontFile = path.join(__dirname, '..', '..', '..', 'reservo-web', 'node_modules', '@fontsource-variable', 'geist', 'files', 'geist-latin-wght-normal.woff2');
const face = fs.existsSync(fontFile)
  ? `@font-face{font-family:"Geist";src:url(data:font/woff2;base64,${fs.readFileSync(fontFile).toString('base64')}) format("woff2");font-weight:100 900}`
  : '';
if (!face) console.log('note: the Geist font was not found (run npm install in reservo-web); a system face is used');
// single quotes: the family names go inside style="..." attributes
const FONT = `'Geist','Arial Black','Liberation Sans',Arial,sans-serif`;
/** Mark and name side by side, as in the site's bar: the mark is as tall as the capitals. */
const lockup = (px, color) => `<div style="display:flex;align-items:center;gap:${px * 0.32}px;font:900 ${px}px/1 ${FONT};letter-spacing:.02em;color:${color}">
  <div style="width:${px * 0.71}px;height:${px * 0.71}px">${svg(px * 0.71, 0, color)}</div><div>RESERVO</div></div>`;
const grid = (cell) => `<div style="position:absolute;inset:0;background:#0a0a0a radial-gradient(ellipse 70% 80% at 50% 45%, #1d1d1d 0%, #0a0a0a 72%)"></div>
  <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);background-size:${cell}px ${cell}px"></div>`;

(async () => {
  fs.writeFileSync(path.join(OUT, 'reservo-mark.svg'), svg(300, 0, '#ffffff').replace(' style="display:block"', ''));
  const b = await chromium.launch();
  const shot = async (file, w, h, html, { transparent = false, scale = 1 } = {}) => {
    const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await page.setContent(`<html><head><style>${face} html,body{margin:0}</style></head><body style="background:${transparent ? 'transparent' : '#000'}">${html}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(OUT, file), omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
    await page.close();
  };
  const center = (w, h, inner, extra = '') => `<div style="width:${w}px;height:${h}px;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;${extra}">${inner}</div>`;

  await shot('reservo-icon-256.png', 256, 256, svg(256, 56, '#ffffff', '<rect width="256" height="256" rx="52" fill="#070707"/>'), { transparent: true });
  await shot('reservo-mark-192.png', 192, 192, svg(192, 0, '#ffffff'), { transparent: true });
  await shot('reservo-pfp-800.png', 800, 800, svg(800, 210, '#ffffff', '<rect width="800" height="800" fill="#070707"/>'));
  // X shows a profile picture in a circle: the mark stays well inside it
  await shot('reservo-pfp-1024.png', 1024, 1024, center(1024, 1024, `${grid(64)}<div style="position:relative;width:440px;height:440px">${svg(440, 0, '#ffffff')}</div>`));
  await shot('reservo-logo-white.png', 1400, 360, center(1400, 360, lockup(220, '#ffffff')), { transparent: true });
  await shot('reservo-logo-black.png', 1400, 360, center(1400, 360, lockup(220, '#0a0a0a')), { transparent: true });
  // the X header: its lower left is covered by the profile picture, so everything sits in the middle
  await shot('reservo-x-banner-1500x500.png', 1500, 500, center(1500, 500,
    `${grid(50)}<div style="position:relative">${lockup(132, '#ffffff')}</div>
     <div style="position:relative;margin-top:30px;font:500 31px/1.2 ${FONT};letter-spacing:-.01em;color:#b9b9b6">${TAGLINE}</div>
     <div style="position:relative;margin-top:22px;font:600 19px/1 ${FONT};letter-spacing:.14em;text-transform:uppercase;color:#7c7c78">A launchpad on X Layer</div>`), { scale: 2 });
  await shot('reservo-og-1200x630.png', 1200, 630, center(1200, 630,
    `${grid(60)}<div style="position:relative">${lockup(150, '#ffffff')}</div>
     <div style="position:relative;margin-top:36px;font:500 38px/1.2 ${FONT};letter-spacing:-.015em;color:#c4c4c1">${TAGLINE}</div>
     <div style="position:relative;margin-top:30px;display:flex;gap:14px;font:600 21px/1 ${FONT};color:#e9e9e6">
       ${['Launch on X Layer', 'Buy = a pool position', 'Positions earn 1% of trades'].map((t) => `<span style="padding:13px 20px;border:1px solid rgba(255,255,255,.2);border-radius:999px;background:rgba(255,255,255,.05)">${t}</span>`).join('')}
     </div>`));
  await b.close();
  console.log(fs.readdirSync(OUT).filter((f) => f.startsWith('reservo-')).join(' '));
})();
