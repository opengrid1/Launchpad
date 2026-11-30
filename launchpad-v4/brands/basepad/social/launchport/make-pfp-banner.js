// Launchport, round 2: a quieter banner (mark and name, one short line or none) and a plain PFP ground.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const D = __dirname;
const mark = fs.readFileSync(path.join(D, 'final-mark.svg'), 'utf8');
const markUrl = 'data:image/svg+xml;base64,' + Buffer.from(mark).toString('base64');

const pfp = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;padding:0}html,body{width:1000px;height:1000px;overflow:hidden}
  .p{position:relative;width:1000px;height:1000px;background:radial-gradient(48% 48% at 50% 50%,#0f3644 0%,#08171c 55%,#050809 100%)}
  .mark{position:absolute;left:50%;top:50%;width:560px;height:560px;transform:translate(-50%,-47%);filter:drop-shadow(0 26px 44px rgba(0,0,0,.6))}
</style></head><body><div class="p"><img class="mark" src="${markUrl}"></div></body></html>`;

const banner = (line) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@500;700&display=swap"><style>
  *{margin:0;padding:0;box-sizing:border-box}html,body{width:1500px;height:500px;overflow:hidden;background:#050809}
  .b{position:relative;width:1500px;height:500px;overflow:hidden;font-family:Geist,system-ui,sans-serif;color:#eef6f8}
  .art{position:absolute;inset:0}.art canvas{display:block;width:100%;height:100%}
  .art::before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(90deg,#050809 0%,rgba(5,8,9,.85) 28%,rgba(5,8,9,0) 58%),linear-gradient(0deg,#050809 0%,rgba(5,8,9,0) 28%)}
  .copy{position:absolute;left:110px;top:50%;transform:translateY(-62%);z-index:2}
  .brand{display:flex;align-items:center;gap:26px}
  .brand img{width:118px;height:118px;filter:drop-shadow(0 12px 30px rgba(0,0,0,.6))}
  .brand b{font-size:104px;font-weight:700;letter-spacing:-.05em;line-height:1}
  p{margin:22px 0 0 4px;font-size:30px;font-weight:500;color:#9fb3b9;letter-spacing:-.01em}
  p em{font-style:normal;background:linear-gradient(90deg,#c9f3ff,#5ad7ff);-webkit-background-clip:text;background-clip:text;color:transparent}
</style></head><body><div class="b"><div class="art"><canvas class="peaks" data-seed="7"></canvas></div>
  <div class="copy"><div class="brand"><img src="${markUrl}"><b>Launchport</b></div>${line ? `<p>${line}</p>` : ''}</div></div><script src="peaks.js"></script></body></html>`;

const pages = { '/pfp.html': pfp, '/banner-a.html': banner('Pair your coin with <em>any coin, from any chain.</em>'), '/banner-b.html': banner('') };
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname; if (pages[u]) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(pages[u]); } const f = path.join(D, u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
srv.listen(4194, async () => {
  const b = await chromium.launch();
  let p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
  await p.goto('http://localhost:4194/pfp.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(500); await p.screenshot({ path: path.join(D, 'final2-pfp.png') }); await p.close();
  p = await b.newPage({ viewport: { width: 1500, height: 500 }, deviceScaleFactor: 2 });
  for (const k of ['a', 'b']) { await p.goto(`http://localhost:4194/banner-${k}.html`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500); await p.screenshot({ path: path.join(D, `final2-banner-${k}.png`) }); }
  const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(D, f)).toString('base64');
  await p.setViewportSize({ width: 1560, height: 1440 });
  await p.setContent(`<body style="margin:0;background:#000;padding:30px;font:700 22px system-ui;color:#e7e9ea">${['a', 'b'].map((k) => `
    <div style="margin-bottom:${k === 'a' ? 130 : 20}px"><div style="position:relative;width:1500px"><img src="${img(`final2-banner-${k}.png`)}" style="width:1500px;height:500px;display:block"><img src="${img('final2-pfp.png')}" style="position:absolute;left:40px;bottom:-90px;width:190px;height:190px;border-radius:50%;border:6px solid #000"></div>
    <div style="margin:22px 0 0 250px">${k === 'a' ? 'A · with one short line' : 'B · name only'}</div></div>`).join('')}</body>`);
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(D, 'final2-preview.png') });
  await b.close(); srv.close();
});
