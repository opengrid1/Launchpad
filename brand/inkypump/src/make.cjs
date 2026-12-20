const { chromium } = require('playwright'); const fs = require('fs');
const d = (f, t) => `data:${t};base64,` + fs.readFileSync(f).toString('base64');
const WM = d('hero-wordmark.png', 'image/png'), LOGO = d('logo.svg', 'image/svg+xml'), ANIM = d('inky-anim.svg', 'image/svg+xml');
const bg = `background:radial-gradient(ellipse 55% 70% at 72% 50%, rgba(255,79,163,.30), rgba(255,79,163,0) 70%), radial-gradient(ellipse 45% 60% at 18% 100%, rgba(124,58,237,.22), rgba(124,58,237,0) 70%), radial-gradient(circle at 1px 1px, rgba(255,255,255,.06) 1.2px, transparent 1.6px) 0 0/28px 28px, #0B0D14;`;
const jobs = [
  ['inkypump-pfp-2048.png', 1024, 1024, `<div style="background:radial-gradient(circle at 50% 45%, rgba(255,79,163,.42), rgba(255,79,163,0) 62%), radial-gradient(circle at 1px 1px, rgba(255,255,255,.06) 1.2px, transparent 1.6px) 0 0/28px 28px, #0B0D14;width:1024px;height:1024px;display:grid;place-items:center"><img src="${LOGO}" style="width:700px;filter:drop-shadow(0 30px 60px rgba(255,79,163,.45))"></div>`],
  ['inkypump-banner-3000x1000.png', 1500, 500, `<div style="${bg}width:1500px;height:500px;display:flex;align-items:center;justify-content:center;gap:40px;padding-left:120px;box-sizing:border-box"><img src="${WM}" style="width:760px;filter:drop-shadow(0 20px 40px rgba(255,79,163,.35))"><img src="${ANIM}" style="width:250px;filter:drop-shadow(0 24px 50px rgba(255,79,163,.5))"></div>`],
];
(async () => { const b = await chromium.launch();
  for (const [n, w, h, html] of jobs) { const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); await p.setContent(`<body style="margin:0">${html}</body>`); await p.waitForTimeout(400); await p.screenshot({ path: n }); await p.close(); }
  await b.close(); })();
