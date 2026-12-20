const { chromium } = require('playwright'); const fs = require('fs');
const d = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const bg = 'background:radial-gradient(ellipse 60% 70% at 0% 100%, rgba(146,92,255,.55), rgba(146,92,255,0) 70%), radial-gradient(ellipse 55% 65% at 100% 0%, rgba(124,58,237,.45), rgba(124,58,237,0) 70%), radial-gradient(ellipse 70% 80% at 50% 48%, #FFFFFF 35%, #F3ECFF 65%, #DCCBFF 100%);';
const jobs = [
  ['pfp-a.png', `<div style="${bg}width:1024px;height:1024px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px"><img src="${d('c-oct.png')}" style="width:640px"><img src="${d('c-ink.png')}" style="width:${640 * 870 / 1026}px"></div>`],
  ['pfp-b.png', `<div style="${bg}width:1024px;height:1024px;display:grid;place-items:center"><img src="${d('c-pfp-heavy.png')}" style="height:800px;transform:translateY(30px)"></div>`],
];
(async () => { const b = await chromium.launch();
  for (const [n, html] of jobs) { const p = await b.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 2 }); await p.setContent(`<body style="margin:0">${html}</body>`); await p.screenshot({ path: n }); await p.close(); }
  await b.close(); })();
