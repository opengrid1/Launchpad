const { chromium } = require('playwright'); const fs = require('fs');
const d = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const WM = d('wm-crop.png'), O = d('o-crop.png');
const font = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@500;700&display=swap">';
const white = 'background:radial-gradient(ellipse 60% 70% at 0% 100%, rgba(146,92,255,.55), rgba(146,92,255,0) 70%), radial-gradient(ellipse 55% 65% at 100% 0%, rgba(124,58,237,.45), rgba(124,58,237,0) 70%), radial-gradient(ellipse 70% 80% at 50% 48%, #FFFFFF 35%, #F3ECFF 65%, #DCCBFF 100%);';
const tag = (px) => `<div style="font:500 ${px}px 'Instrument Sans';color:#4A4458;margin-top:${px * 0.8}px;text-align:center">Launch a coin on <b style="color:#5A1FE0">Ink</b>. Keep <b style="color:#141018">80%</b> of every fee.</div>`;
const jobs = [
  ['pfp.png', 1024, 1024, 2, `<div style="${white}width:1024px;height:1024px;display:grid;place-items:center"><img src="${O}" style="height:700px;transform:translateY(20px)"></div>`],
  ['icon-512.png', 512, 512, 1, `<div style="${white}width:512px;height:512px;border-radius:114px;display:grid;place-items:center"><img src="${O}" style="height:380px;transform:translateY(10px)"></div>`],
  ['og.png', 1200, 630, 1, `<div style="${white}width:1200px;height:630px;display:flex;flex-direction:column;align-items:center;justify-content:center"><img src="${WM}" style="width:820px">${tag(34)}</div>`],
  ['banner-x.png', 1500, 500, 2, `<div style="${white}width:1500px;height:500px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-top:10px;box-sizing:border-box"><img src="${WM}" style="width:760px">${tag(28)}</div>`],
];
(async () => { const b = await chromium.launch();
  for (const [name, w, h, dsf, html] of jobs) { const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dsf });
    await p.setContent(`<html><head>${font}</head><body style="margin:0;background:transparent">${html}</body></html>`, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: 'fin-' + name, omitBackground: true }); await p.close(); }
  await b.close(); })();
