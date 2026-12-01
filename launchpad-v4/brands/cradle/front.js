/* Cradle's front page, in place of Launchport's: an editorial layout on cream. A headline with a fan of live coin
   tickets beside it, a running band of coins, the newest launches as a list, the launch as a numbered timeline, the
   fee as one split bar, and every chain as a grid of tiles. Data and helpers come from DATA and UI, like every page. */
(function () {
  const C = window.CFG, D = window.DATA, U = window.UI, V = window.VIEWS;
  const { esc, usd, ago, duo, pairLabel, coinUrl, chg, fmtNum } = U;
  const S = D.state, B = C.brand, T = C.token;
  // a small line of a coin's market cap over its path, drawn as an inline SVG
  const spark = (c, w = 220, h = 54) => {
    const pts = (c.path || []).map((p) => p[1]).filter((v) => v > 0); if (pts.length < 2) return '';
    const step = Math.max(1, Math.floor(pts.length / 60)), v = pts.filter((_, i) => i % step === 0).concat(pts[pts.length - 1]);
    const lo = Math.min(...v), hi = Math.max(...v), y = (x) => h - 4 - ((x - lo) / ((hi - lo) || 1)) * (h - 8);
    const d = v.map((x, i) => `${i ? 'L' : 'M'}${(i / (v.length - 1) * w).toFixed(1)} ${y(x).toFixed(1)}`).join(' ');
    const up = v[v.length - 1] >= v[0];
    return `<svg class="cr-sp ${up ? 'u' : 'd'}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d} L${w} ${h} L0 ${h} Z" class="a"/><path d="${d}" class="l"/></svg>`;
  };
  const ticket = (c, i) => `<a class="cr-tk t${i}" href="${coinUrl(c)}"><div class="cr-tkh">${duo(c)}<div><b>${esc(c.name)}</b><small>${pairLabel(c)}</small></div></div>
    <div class="cr-tkm"><span>Market cap</span><b>${usd(c.mcapUsd)}</b>${chg(c.c24)}</div>${spark(c)}<div class="cr-tkf"><span>${ago(c.createdAt)}</span><span>${usd(c.vol24)} today</span></div></a>`;
  function home() {
    const byVol = [...S.coins].sort((a, b) => b.vol24 - a.vol24), fresh = [...S.coins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
    const vol = S.coins.reduce((a, c) => a + c.vol24, 0), pairs = D.BASE.length + D.CTOK.length;
    const fee = C.fees, creator = fee.creatorBaseBps / 100, platform = (fee.baseBps - fee.creatorBaseBps) / 100;
    const html = `<section class="cr-hero"><div class="wrap cr-hin">
        <div class="cr-copy"><span class="cr-eye">On Ethereum mainnet · Uniswap v4</span>
          <h1>Every coin starts <em>in a cradle.</em></h1>
          <p>Launch a coin on Ethereum in one transaction. It gets its own Uniswap v4 pool, paired with ETH, a mainnet token like USDC or WBTC, or a coin from ${D.CHAINS.length - 1} other chains.</p>
          <div class="cr-acts"><a class="btn pri lg" href="/launch">Launch a coin</a><a class="cr-link" href="/explore">Explore coins <span>→</span></a></div>
          <dl class="cr-stats"><div><dt>Coins</dt><dd>${fmtNum(S.coins.length)}</dd></div><div><dt>24h volume</dt><dd>${usd(vol)}</dd></div><div><dt>Pairs</dt><dd>${pairs}</dd></div>${(C.burns || []).length ? `<div><dt>Burned</dt><dd>${+((C.burns.reduce((x, b) => x + b.amount, 0)) / C.supply * 100).toFixed(2)}%</dd></div>` : `<div><dt>Chains</dt><dd>${D.CHAINS.length}</dd></div>`}</dl></div>
        <div class="cr-fan">${byVol.slice(0, 3).map(ticket).join('') || '<div class="cr-tk t1 cr-empty">The first coin lands here.</div>'}</div>
      </div></section>
      ${byVol.length ? `<div class="cr-band" aria-hidden="true"><div class="cr-run">${[...byVol, ...byVol].map((c) => `<a href="${coinUrl(c)}">${duo(c)}<b>$${esc(c.symbol)}</b><span>${usd(c.mcapUsd)}</span>${chg(c.c24)}</a>`).join('')}</div></div>` : ''}
      <section class="wrap cr-sec"><div class="cr-sh"><h2>Fresh out of the cradle</h2><a class="cr-link" href="/explore">Every coin <span>→</span></a></div>
        <div class="cr-list">${fresh.map((c) => `<a class="cr-row" href="${coinUrl(c)}"><span class="cr-c">${duo(c)}<span><b>${esc(c.name)}</b><small>${pairLabel(c)}</small></span></span><span class="cr-v"><small>Market cap</small><b>${usd(c.mcapUsd)}</b></span><span class="cr-v"><small>24h</small>${chg(c.c24)}</span><span class="cr-v hide-s"><small>Volume</small><b>${usd(c.vol24)}</b></span><span class="cr-v hide-s"><small>Launched</small><b>${ago(c.createdAt)}</b></span></a>`).join('') || `<div class="cr-row cr-none">No coins yet. Be the first to launch on ${esc(B)}.</div>`}</div></section>
      <section class="wrap cr-sec cr-two"><div><div class="cr-sh"><h2>From idea to pool in one transaction</h2></div>
          <ol class="cr-steps">
            <li><b>Name it</b><p>Name, ticker, image and a line about it. The details are stored with the coin.</p></li>
            <li><b>Pick its pair</b><p>ETH, a mainnet token with a real pool, or a Pair token that follows a coin on another chain.</p></li>
            <li><b>The pool opens</b><p>All ${fmtNum(C.supply)} tokens go into the coin's own Uniswap v4 pool. The liquidity position goes to ${esc(B)}'s locker.</p></li>
            <li><b>Anyone can buy</b><p>Every buy starts from ETH. The creator earns a share of every trade from the first one.</p></li>
          </ol></div>
        <div class="cr-fee"><h3>One fee, split two ways</h3><p>Every trade pays ${fee.baseBps / 100}% into the pool's fee vault, plus whatever the creator chose at launch (0 to ${Math.max(...fee.creatorOptions) / 100}%).</p>
          <div class="cr-bar"><i style="flex:${creator}"></i><i style="flex:${platform}"></i></div>
          <div class="cr-legend"><span><i class="a"></i>${creator}% + the creator fee, to the creator</span><span><i class="b"></i>${platform}% to ${esc(B)}</span></div>
          <a class="cr-link" href="/docs/fees">How fees work <span>→</span></a></div></section>
      <section class="wrap cr-sec"><div class="cr-sh"><h2>Pair with ${D.CHAINS.length} chains</h2><a class="cr-link" href="/pairs">All pairs <span>→</span></a></div>
        <div class="cr-chains">${D.CHAINS.map((ch) => `<a class="cr-ch${ch.home ? ' home' : ''}" href="/pairs?chain=${ch.key}"><img src="${esc(ch.logo)}" alt="" loading="lazy"><b>${esc(ch.name)}</b><small>${ch.home ? D.BASE.length + ' tokens, paired directly' : D.pairsOf(ch.key).length + ' Pair tokens'}</small></a>`).join('')}</div></section>
      <section class="cr-cta"><div class="wrap cr-ctain"><img src="/img/mark.svg?v=3" alt=""><h2>Your coin, rocked to life on Ethereum.</h2><a class="btn lg" href="/launch">Launch a coin</a></div></section>`;
    return { html, title: B + ' · launch a coin on Ethereum' };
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
