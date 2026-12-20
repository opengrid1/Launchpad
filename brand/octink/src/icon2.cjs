const { chromium } = require('playwright'); const fs = require('fs');
const d = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const bg = 'background:radial-gradient(ellipse 60% 70% at 0% 100%, rgba(146,92,255,.55), rgba(146,92,255,0) 70%), radial-gradient(ellipse 55% 65% at 100% 0%, rgba(124,58,237,.45), rgba(124,58,237,0) 70%), radial-gradient(ellipse 70% 80% at 50% 48%, #FFFFFF 35%, #F3ECFF 65%, #DCCBFF 100%);';
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 512, height: 512 } });
  await p.setContent(`<body style="margin:0;background:transparent"><div style="${bg}width:512px;height:512px;border-radius:114px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px"><img src="${d('c-oct.png')}" style="width:360px"><img src="${d('c-ink.png')}" style="width:${360 * 870 / 1026}px"></div></body>`);
  await p.screenshot({ path: 'fin2-icon-512.png', omitBackground: true }); await b.close(); })();
