const { chromium } = require('playwright'); const fs = require('fs');
const octo = 'data:image/png;base64,' + fs.readFileSync('octo-2048.png').toString('base64');
const font = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Instrument+Sans:wght@500;600&display=swap">';
const purple = `background:radial-gradient(circle at 30% 22%, rgba(255,255,255,.28), rgba(255,255,255,0) 55%), linear-gradient(145deg,#A97EFF 0%,#6C2DEB 55%,#4A17B5 100%);`;
const dark = `background:radial-gradient(ellipse at 76% 52%, rgba(124,58,237,.6), rgba(11,6,24,0) 52%), radial-gradient(circle at 1px 1px, rgba(190,160,255,.14) 1.2px, transparent 1.6px) 0 0/26px 26px, #0B0618;`;
const wm = (px) => `<div style="font:800 ${px}px 'Bricolage Grotesque';letter-spacing:-.045em;line-height:1;color:#fff">oct<span style="color:#A57BFF">ink</span></div>`;
const tag = (px) => `<div style="font:500 ${px}px 'Instrument Sans';color:#CFC3EE;margin-top:${px * 0.9}px">Launch a coin on <b style="color:#fff">Ink</b>. Keep <b style="color:#fff">80%</b> of every fee.</div>`;
const img = (h) => `<img src="${octo}" style="height:${h}px;filter:drop-shadow(0 0 ${h / 9}px rgba(157,107,255,.5))">`;
const jobs = [
  ['pfp.png', 1024, 1024, 2, `<div style="${purple}width:1024px;height:1024px;display:grid;place-items:center"><img src="${octo}" style="width:1000px"></div>`],
  ['icon-512.png', 512, 512, 1, `<div style="${purple}width:512px;height:512px;border-radius:114px;display:grid;place-items:center"><img src="${octo}" style="width:500px"></div>`],
  ['og.png', 1200, 630, 1, `<div style="${dark}width:1200px;height:630px;display:flex;align-items:center;justify-content:space-between;padding:0 70px 0 90px;box-sizing:border-box"><div>${wm(150)}${tag(30)}</div>${img(560)}</div>`],
  ['banner-x.png', 1500, 500, 2, `<div style="${dark}width:1500px;height:500px;display:flex;align-items:center;justify-content:center;gap:60px;padding-left:240px;box-sizing:border-box"><div>${wm(150)}${tag(30)}</div>${img(470)}</div>`],
];
(async () => {
  const b = await chromium.launch();
  for (const [name, w, h, dsf, html] of jobs) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dsf });
    await p.setContent(`<html><head>${font}</head><body style="margin:0;background:transparent">${html}</body></html>`, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: name, omitBackground: true }); await p.close();
  }
  await b.close();
})();
