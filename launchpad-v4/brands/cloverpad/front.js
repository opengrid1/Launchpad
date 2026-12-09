/* Cloverpad's front page, in place of Launchport's: a coin board on navy. A rounded hero panel with the headline, the
   platform's figures and where each fee goes; a strip of the coins moving now; tabs (Top, Trending, New) and a search
   over a grid of coin cards with their pictures; and a live column of the newest launches beside it. Data and helpers
   come from DATA and UI, like every page. Also the burn bar under the notice on every page. */
(function () {
  const C = window.CFG, D = window.DATA, U = window.UI, V = window.VIEWS;
  const { esc, usd, ago, chg, fmtNum, coinUrl, pairLabel } = U;
  const S = D.state, B = C.brand, T = C.token;
  const FRONT = { tab: 'top', q: '', shown: 24 };
  const pic = (c, cls) => `<span class="${cls}">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy">` : `<i>${esc((c.symbol || '?').slice(0, 2))}</i>`}</span>`;
  const feeOf = (c) => (C.fees.baseBps + (c.creatorFeeBps || 0)) / 100;
  const card = (c) => `<a class="cg-card" href="${coinUrl(c)}">${pic(c, 'cg-pic')}<div class="cg-b"><b>${esc(c.name)}</b><small>$${esc(c.symbol)}${c.official ? ' <em>Official</em>' : ''}</small>
      <dl><div><dt>Market cap</dt><dd>${usd(c.mcapUsd)}</dd></div><div><dt>24h volume</dt><dd>${usd(c.vol24)}</dd></div><div><dt>24h</dt><dd>${chg(c.c24)}</dd></div></dl></div>
      <div class="cg-f"><span>${esc(c.pair.sym)} pair · ${feeOf(c)}% fee</span><span>${ago(c.createdAt)}</span></div></a>`;
  function list() {
    const q = FRONT.q.toLowerCase(), all = S.coins.filter((c) => !q || (c.name + ' ' + c.symbol + ' ' + c.addr).toLowerCase().includes(q));
    const by = { top: (a, b) => b.official - a.official || b.mcapUsd - a.mcapUsd, trending: (a, b) => (b.trades1h || 0) - (a.trades1h || 0) || b.vol24 - a.vol24, new: (a, b) => b.createdAt - a.createdAt }[FRONT.tab];
    return all.sort(by);
  }
  const grid = () => { const l = list(); return (l.slice(0, FRONT.shown).map(card).join('') || `<div class="cg-none">${FRONT.q ? 'Nothing matches.' : `No coins yet. Be the first to launch on ${esc(B)}.`}</div>`) + (l.length > FRONT.shown ? '<button class="cg-more" id="cg-more">Show more</button>' : ''); };
  function home() {
    const coins = S.coins, vol = coins.reduce((a, c) => a + c.vol24, 0), mc = coins.reduce((a, c) => a + c.mcapUsd, 0);
    const fresh = [...coins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 14), moving = [...coins].sort((a, b) => Math.abs(b.c24 || 0) - Math.abs(a.c24 || 0)).slice(0, 10);
    const f = C.fees, base = f.baseBps / 100, toCreator = f.creatorBaseBps / f.baseBps * 100, toPlat = 100 - toCreator;
    const burned = (C.burns || []).reduce((a, b) => a + b.amount, 0);
    const html = `<div class="wrap cg">
      <section class="cg-hero"><div class="cg-hcopy"><h1>Launch your coin. <span>Get lucky.</span></h1>
          <p>The launchpad on Ethereum mainnet. One transaction gives your coin its own Uniswap v4 pool, and its creator earns from the first trade.</p>
          <div class="cg-acts"><a class="btn pri lg" href="/launch">Launch a coin</a><a class="btn lg" href="/docs">How it works</a></div></div>
        <div class="cg-panel"><div class="cg-big"><b>${toCreator}%</b><span>of the ${base}% pool fee goes to the coin's creator, plus the fee they pick at launch</span></div>
          <div class="cg-split"><div class="cg-bar"><i style="flex:${toCreator}"></i><i style="flex:${toPlat}"></i></div><div class="cg-leg"><span><i class="a"></i>Creator ${toCreator}%</span><span><i class="b"></i>${esc(B)} ${toPlat}%</span></div></div>
          <div class="cg-kpis"><div><span>Coins</span><b>${fmtNum(coins.length)}</b></div><div><span>24h volume</span><b>${usd(vol)}</b></div><div><span>Market cap</span><b>${usd(mc)}</b></div>${burned ? `<div><span>$${esc(T)} burned</span><b>${+(burned / C.supply * 100).toFixed(2)}%</b></div>` : ''}</div></div>
        <div class="cg-on"><span>Built on</span><b>Ethereum</b><b>Uniswap v4</b></div></section>
      ${moving.length ? `<div class="cg-strip"><span class="cg-dot">Moving now</span><div class="cg-rw"><div class="cg-run">${[...moving, ...moving].map((c) => `<a href="${coinUrl(c)}">${pic(c, 'cg-mini')}<b>$${esc(c.symbol)}</b><span>${usd(c.mcapUsd)}</span>${chg(c.c24)}</a>`).join('')}</div></div></div>` : ''}
      <div class="cg-main"><div>
          <div class="cg-bar2"><div class="cg-tabs">${[['top', 'Top'], ['trending', 'Trending'], ['new', 'New']].map(([k, l]) => `<button data-ft="${k}" class="${FRONT.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
            <label class="cg-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="cg-q" placeholder="Search by name, ticker or address" value="${esc(FRONT.q)}" autocomplete="off"></label></div>
          <div class="cg-grid" id="cg-grid">${grid()}</div></div>
        <aside class="cg-live"><div class="cg-lh"><b><i></i>Live</b><small>New coins as they launch</small></div>
          ${fresh.map((c) => `<a href="${coinUrl(c)}">${pic(c, 'cg-mini')}<span><b>${esc(c.name)}</b><small>$${esc(c.symbol)} · ${esc(pairLabel(c).split(' / ')[1] || c.pair.sym)}</small></span><span class="r"><small>${ago(c.createdAt)}</small><b>${usd(c.mcapUsd)}</b></span></a>`).join('') || '<p class="cg-none">Nothing yet.</p>'}</aside></div>
    </div>`;
    const after = () => {
      const g = () => document.getElementById('cg-grid'), more = () => { const m = document.getElementById('cg-more'); if (m) m.onclick = () => { FRONT.shown += 24; g().innerHTML = grid(); more(); }; };
      document.querySelectorAll('[data-ft]').forEach((b) => b.onclick = () => { FRONT.tab = b.dataset.ft; FRONT.shown = 24; document.querySelectorAll('[data-ft]').forEach((x) => x.classList.toggle('on', x === b)); g().innerHTML = grid(); more(); });
      const qi = document.getElementById('cg-q'); qi.oninput = () => { FRONT.q = qi.value.trim(); FRONT.shown = 24; g().innerHTML = grid(); more(); };
      more();
    };
    return { html, after, title: B + ' · launch a coin on Ethereum' };
  }
  if (V) V.home = home;
  // the burn bar: every burn in CFG.burns, under the notice at the top of every page, with a link to each transaction
  const burns = (C.burns || []).filter((b) => b && b.amount > 0);
  if (burns.length) {
    const amt = burns.reduce((a, b) => a + b.amount, 0), pctOf = +(amt / C.supply * 100).toFixed(2);
    const bar = document.createElement('div'); bar.className = 'burnbar';
    bar.innerHTML = `<span class="f">🔥</span><b>${fmtNum(Math.round(amt))} $${esc(T)} burned</b><span>${pctOf}% of the supply, sent to the dead address</span>${burns.map((b, i) => `<a href="${esc(C.chain.explorer)}/tx/${esc(b.tx)}" target="_blank" rel="noopener">${burns.length > 1 ? 'Burn ' + (i + 1) : 'View burn'} ↗</a>`).join('')}`;
    const at = document.querySelector('.xnote') || document.getElementById('app'); at.insertAdjacentElement(at.id === 'app' ? 'beforebegin' : 'afterend', bar);
  }
})();
