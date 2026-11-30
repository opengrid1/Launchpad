// Launchport final: the twin-arch mark (one arch cut by a straight slit into two halves), as
//  - mark.svg: the bare mark (site logo, favicon),
//  - pfp.png: the mark over the site's sky glow and peaks, 1000x1000,
//  - banner.png: the site's hero as an X header, 3000x1000.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const D = __dirname;
const MARK_DEFS = `<linearGradient id="lpL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2fdff"/><stop offset=".55" stop-color="#9eeaff"/><stop offset="1" stop-color="#5ad7ff"/></linearGradient>
  <linearGradient id="lpR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fe3ff"/><stop offset=".55" stop-color="#2fb4e6"/><stop offset="1" stop-color="#0f6f9e"/></linearGradient>
  <clipPath id="lpCL"><rect x="0" y="0" width="489" height="1000"/></clipPath><clipPath id="lpCR"><rect x="511" y="0" width="489" height="1000"/></clipPath>`;
const ARCH = 'M330 772 V512 A170 170 0 0 1 670 512 V772';
const MARK = `<path d="${ARCH}" fill="none" stroke="url(#lpL)" stroke-width="128" clip-path="url(#lpCL)"/>
  <path d="${ARCH}" fill="none" stroke="url(#lpR)" stroke-width="128" clip-path="url(#lpCR)"/>
  <path d="M282 700 V512 A218 218 0 0 1 430 306" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="12" stroke-linecap="round"/>`;
const bare = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="236 236 528 528"><defs>${MARK_DEFS}</defs>${MARK}</svg>`;
fs.writeFileSync(path.join(D, 'final-mark.svg'), bare);
const markUrl = 'data:image/svg+xml;base64,' + Buffer.from(bare).toString('base64');

const pfpHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;padding:0}html,body{width:1000px;height:1000px;overflow:hidden;background:#050809}
  .p{position:relative;width:1000px;height:1000px;overflow:hidden}
  .sky{position:absolute;inset:0;background:radial-gradient(52% 44% at 50% 40%,rgba(90,215,255,.24),rgba(90,215,255,0) 72%)}
  .art{position:absolute;left:-12%;right:-12%;top:38%;bottom:0;-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 30%);mask-image:linear-gradient(180deg,transparent 0%,#000 30%);opacity:.9}
  .art canvas{display:block;width:100%;height:100%}
  .fade{position:absolute;inset:0;background:linear-gradient(0deg,rgba(5,8,9,.75) 0%,rgba(5,8,9,0) 24%)}
  .mark{position:absolute;left:50%;top:44%;width:470px;height:470px;transform:translate(-50%,-50%);filter:drop-shadow(0 24px 40px rgba(0,0,0,.6))}
</style></head><body><div class="p"><div class="sky"></div><div class="art"><canvas class="peaks" data-seed="7"></canvas></div><div class="fade"></div><img class="mark" src="${markUrl}"></div><script src="peaks.js"></script></body></html>`;
const bannerHtml = fs.readFileSync(path.join(D, 'hero-banner.html'), 'utf8').replace('MARK', markUrl);
const pages = { '/pfp.html': pfpHtml, '/banner.html': bannerHtml };
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname; if (pages[u]) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(pages[u]); } const f = path.join(D, u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
srv.listen(4193, async () => {
  const b = await chromium.launch();
  let p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
  await p.goto('http://localhost:4193/pfp.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(D, 'final-pfp.png') }); await p.close();
  p = await b.newPage({ viewport: { width: 1500, height: 500 }, deviceScaleFactor: 2 });
  await p.goto('http://localhost:4193/banner.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500); await p.screenshot({ path: path.join(D, 'final-banner.png') });
  const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(D, f)).toString('base64');
  await p.setViewportSize({ width: 1560, height: 860 });
  await p.setContent(`<body style="margin:0;background:#000;padding:30px;font:700 24px system-ui;color:#e7e9ea">
    <div style="position:relative;width:1500px"><img src="${img('final-banner.png')}" style="width:1500px;height:500px;display:block"><img src="${img('final-pfp.png')}" style="position:absolute;left:40px;bottom:-90px;width:190px;height:190px;border-radius:50%;border:6px solid #000"></div>
    <div style="margin:110px 0 0 250px;display:flex;align-items:center;gap:24px">Launchport <span style="font-weight:400;color:#71767b">@launchport</span>
      <img src="${img('final-pfp.png')}" style="margin-left:60px;width:56px;height:56px;border-radius:50%"><img src="${img('final-pfp.png')}" style="width:36px;height:36px;border-radius:50%"></div></body>`);
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(D, 'final-x-preview.png') });
  await b.close(); srv.close();
});
