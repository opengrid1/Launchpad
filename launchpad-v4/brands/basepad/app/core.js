/* Launchport's shell: formatting, the router (plain paths, as /explore or /coin/0x…), the header with its menus, the
   footer, the search dialog and the wallet. The pages themselves are in views.js and docs.js. */
(function () {
  const C = window.CFG, D = window.DATA;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (a) => a ? a.slice(0, 4) + '...' + a.slice(-4) : '';
  const fmtNum = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const compact = (n) => { const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : a >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : a >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : a >= 1 ? n.toFixed(a >= 100 ? 0 : 1).replace(/\.0$/, '') : n.toPrecision(3); };
  const usd = (n) => n == null || !isFinite(n) ? '–' : '$' + compact(n);
  const usdFull = (n) => '$' + fmtNum(n);
  // prices: four significant digits, and a run of zeros written as 0.0₆177
  const SUB = '₀₁₂₃₄₅₆₇₈₉';
  const price = (n) => { if (!isFinite(n) || n <= 0) return '–'; if (n >= 1000) return fmtNum(n, 0); if (n >= 1) return n.toFixed(n >= 100 ? 2 : 4).replace(/0+$/, '').replace(/\.$/, ''); const z = Math.floor(-Math.log10(n)); if (z >= 5) { const sig = Math.round(n * 10 ** (z + 3)); return '0.0' + String(z).split('').map((d) => SUB[d]).join('') + sig; } return n.toPrecision(3); };
  const pct = (n, d = 1) => !isFinite(n) ? '–' : (n > 0 ? '+' : '') + n.toFixed(d) + '%';
  const chg = (n) => `<b class="chg ${n > 0 ? 'up' : n < 0 ? 'dn' : ''}">${pct(n)}</b>`;
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 48 * 3600 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' days ago'; };
  const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const coinImg = (c) => `<img src="${esc(c.logo)}" alt="" loading="lazy">`;
  const pairImg = (p) => `<img src="${esc(p.logo)}" alt="" loading="lazy">`;
  const duo = (c, cls = '') => `<span class="duo ${cls}"><span class="ico">${coinImg(c)}</span><span class="ico${c.pair.kind === 'ctoken' ? ' pt' : ''}">${pairImg(c.pair)}</span></span>`;
  const pairLabel = (c) => `${esc(c.symbol)} / ${esc(c.pair.sym)}`;
  const coinUrl = (c) => '/coin/' + c.addr;
  const explorer = (kind, a) => `${C.chain.explorer}/${kind}/${a}`;
  const I = {
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    code: '<svg viewBox="0 0 24 24"><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/></svg>',
    x: '<svg viewBox="0 0 24 24" class="fill"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L2 3h6.4l4.4 5.8L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
    ext: '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M9 7h8v8"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/></svg>',
  };

  // ---- the header: the same four menus as the Duos header, and the same buttons on the right
  const T = C.token, B = C.brand;
  const MENUS = [
    ['Trade', 'trade', [['/explore', 'Explore', `Every coin launched on ${B}`], ['/find', 'Find your coin', 'Search a coin from any of the 12 chains'], ['/pairs', 'Pairs', 'Every token your coin can pair with'], ['/rotations', 'Rotations', 'Pairs ranked by how they move against ETH']]],
    ['$' + T, 'token', [['/burn', 'Burns', `Every $${T} buyback and burn, with its transactions`], ['/treasury', 'Treasury', `Where the 0.5% ${B} fee goes`]]],
    ['Create', 'create', [['/launch', 'Launch a coin', 'Coin, pool and liquidity in one transaction'], ['/creator', 'Creator dashboard', 'Your coins and the fees waiting for you'], ['/portfolio', 'Portfolio', `Your ${B} coins and what they're worth`]]],
    ['Learn', 'learn', [['/docs', 'Docs', `How ${B} works, start to finish`], ['/docs/fees', 'Fees', 'Every fee and who receives it'], ['/docs/pair-tokens', 'Pair tokens', 'How coins from other chains are priced and backed'], ['/docs/api', 'API', `Read ${B} data from your own app`], ['/code', 'Source code', 'Every contract, in the browser']]],
  ];
  const GROUP = { explore: 'trade', find: 'trade', pairs: 'trade', rotations: 'trade', coin: 'trade', burn: 'token', treasury: 'token', launch: 'create', creator: 'create', portfolio: 'create' };
  const MOBILE = [['/explore', 'Explore'], ['/find', 'Find your coin'], ['/pairs', 'Pairs'], ['/rotations', 'Rotations'], ['/burn', 'Burns'], ['/treasury', 'Treasury'], ['/launch', 'Launch a coin'], ['/creator', 'Creator dashboard'], ['/portfolio', 'Portfolio'], ['/docs', 'Docs']];
  function header() {
    return `<header class="hd" id="hd"><div class="wrap hdin">
      <a class="brand" href="/" aria-label="${esc(B)} home"><img src="/img/logo.svg?v=3" alt=""><span>${esc(B)}</span></a>
      <nav class="dnav">${MENUS.map(([label, key, items]) => `<div class="dd" data-g="${key}"><button type="button">${esc(label)} ${I.chev}</button><div class="ddm">${items.map(([h, t, s]) => `<a href="${h}"><b>${esc(t)}</b><small>${esc(s)}</small></a>`).join('')}</div></div>`).join('')}</nav>
      <div class="hr">
        <button class="ib" id="h-search" aria-label="Search coins (press /)">${I.search}</button>
        <a class="ib" href="/code" aria-label="Source code">${I.code}</a>
        <a class="ib" href="${esc(C.x || '#')}" ${C.x ? 'target="_blank" rel="noopener"' : ''} aria-label="${esc(B)} on X">${I.x}</a>
        <a class="btn ghost hlaunch" href="/launch">Launch a coin</a>
        <button class="btn pri" id="h-wallet">Connect</button>
      </div></div>
      <nav class="mrow">${MOBILE.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join('')}</nav>
    </header>${D.preview() ? `<div class="pvbar">Preview · sample data<span class="pvx"> until the contracts are live on Base</span></div>` : ''}`;
  }
  function footer() {
    return `<footer class="ft"><div class="wrap ftin">
      <div class="fb"><a class="brand" href="/"><img src="/img/logo.svg?v=3" alt=""><span>${esc(B)}</span></a><p>The Base launchpad where your coin can pair with ETH, any Base token, or a coin from 12 other chains, including Solana, Ethereum, Elysium, BNB and Robinhood.</p></div>
      <div class="fc"><h4>Product</h4><a href="/explore">Explore</a><a href="/find">Find your coin</a><a href="/pairs">Pairs</a><a href="/burn">$${esc(T)} burns</a><a href="/rotations">Rotations</a><a href="/treasury">Treasury</a><a href="/creator">Creator dashboard</a><a href="/portfolio">Portfolio</a><a href="/launch">Launch</a></div>
      <div class="fc"><h4>Learn</h4><a href="/docs">Docs</a><a href="/docs/pair-tokens">Pair tokens</a><a href="/docs/fees">Fees</a><a href="/docs/api">API</a><a href="/code">Source code</a></div>
      <div class="fc"><h4>Follow</h4><a href="${esc(C.x || '#')}" ${C.x ? 'target="_blank" rel="noopener"' : ''}>${I.x} X</a></div>
    </div></footer>`;
  }

  // ---- the wallet: any injected wallet, switched to Base
  const W = { address: '', async connect() {
    if (!window.ethereum) { toast('No wallet found. Open this page in a wallet app or install one.', 'err'); return; }
    try {
      const [a] = await window.ethereum.request({ method: 'eth_requestAccounts' }); W.address = a || '';
      try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: C.chain.hex }] }); } catch (e) { /* the wallet may ask the user */ }
      paintWallet(); route();
    } catch (e) { toast(e && e.message ? e.message.slice(0, 120) : 'Not connected', 'err'); }
  } };
  function paintWallet() { const b = $('#h-wallet'); if (!b) return; b.textContent = W.address ? short(W.address) : 'Connect'; b.classList.toggle('on', !!W.address); }
  if (window.ethereum && window.ethereum.on) window.ethereum.on('accountsChanged', (a) => { W.address = a[0] || ''; paintWallet(); route(); });

  function toast(msg, kind = '') { let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); } const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; box.appendChild(t); setTimeout(() => t.remove(), 4200); }

  // ---- search (the header button, or /)
  function search() {
    const ov = document.createElement('div'); ov.className = 'ov';
    ov.innerHTML = `<div class="dlg"><div class="sbox">${I.search}<input id="sq" placeholder="Name, ticker or address" autocomplete="off"><kbd>esc</kbd></div><div class="slist" id="sl"></div></div>`;
    document.body.appendChild(ov);
    const draw = (q) => { const ls = D.state.coins.filter((c) => !q || (c.name + ' ' + c.symbol + ' ' + c.addr).toLowerCase().includes(q)).slice(0, 8); $('#sl', ov).innerHTML = ls.length ? ls.map((c) => `<a href="${coinUrl(c)}">${duo(c)}<span><b>${pairLabel(c)}</b><small>${esc(c.name)}</small></span><em>${usd(c.mcapUsd)}</em></a>`).join('') : '<p class="empty">Nothing matches.</p>'; };
    draw(''); const inp = $('#sq', ov); setTimeout(() => inp.focus(), 20); inp.oninput = () => draw(inp.value.trim().toLowerCase());
    ov.onclick = (e) => { if (e.target === ov || e.target.closest('a')) ov.remove(); };
    const esc_ = (e) => { if (e.key === 'Escape') { ov.remove(); document.removeEventListener('keydown', esc_); } }; document.addEventListener('keydown', esc_);
  }
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName) && !$('.ov')) { e.preventDefault(); search(); } });

  // ---- the router
  const app = () => $('#app');
  function go(path) { history.pushState(null, '', path); route(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]'); if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const h = a.getAttribute('href'); if (h === '#') { e.preventDefault(); return; }
    if (!h.startsWith('/') || /\.[a-z0-9]+$/i.test(h.split('?')[0])) return;
    e.preventDefault(); go(h);
  });
  window.addEventListener('popstate', () => route());
  let shell = '';
  async function route() {
    const url = new URL(location.href), parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    const name = parts[0] || 'home', V = window.VIEWS;
    if (!D.state.loaded) await D.load();
    if (name === 'docs') { shell = 'docs'; document.body.className = 'docs'; app().innerHTML = window.DOCS.page(parts[1] || 'index'); window.DOCS.after && window.DOCS.after(); window.scrollTo(0, 0); return; }
    if (name === 'code') { shell = 'code'; document.body.className = 'code'; app().innerHTML = window.CODE.page(parts.slice(1).join('/')); window.CODE.after(); return; }
    if (shell !== 'main') { app().innerHTML = header() + '<main id="view" class="wrap"></main>' + footer(); shell = 'main'; document.body.className = ''; bindHeader(); }
    const view = V[name] || V.notfound;
    const out = view(parts.slice(1), url.searchParams) || {};
    $('#view').innerHTML = out.html || '';
    document.title = (out.title ? out.title + ' · ' : '') + B;
    $$('.dd').forEach((d) => d.classList.toggle('on', d.dataset.g === GROUP[name]));
    $$('.mrow a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '/' + name || (name === 'coin' && a.getAttribute('href') === '/explore')));
    const on = $('.mrow a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (!out.keepScroll) window.scrollTo(0, 0);
    if (out.after) out.after();
  }
  function bindHeader() {
    $('#h-search').onclick = search; $('#h-wallet').onclick = () => W.address ? (navigator.clipboard && navigator.clipboard.writeText(W.address), toast('Address copied')) : W.connect(); paintWallet();
    $$('.dd>button').forEach((b) => b.onclick = () => { const d = b.parentElement, open = d.classList.contains('open'); $$('.dd').forEach((x) => x.classList.remove('open')); if (!open) d.classList.add('open'); });
    document.addEventListener('click', (e) => { if (!e.target.closest('.dd')) $$('.dd').forEach((x) => x.classList.remove('open')); });
    $$('.ddm a').forEach((a) => a.addEventListener('click', () => $$('.dd').forEach((x) => x.classList.remove('open'))));
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (!b) return; navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); });

  window.UI = { $, $$, esc, short, fmtNum, compact, usd, usdFull, price, pct, chg, ago, when, coinImg, pairImg, duo, pairLabel, coinUrl, explorer, I, W, toast, go, route, header, footer };
  document.addEventListener('DOMContentLoaded', route);
})();
