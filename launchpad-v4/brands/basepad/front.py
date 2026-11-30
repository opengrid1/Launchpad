"""Builds the Base launchpad's own front-end from the Tidepool one: brands/basepad/front/tide.js and index.html.

The views keep every piece of Tidepool's logic (data, chart, trading, launching, the wallet) and the element ids and
data attributes that logic binds to; what changes is the markup of the shell (header, footer), the front page, the coin
page and the launch page, which follow this brand's own layout: a full-width hero, cards of top and new coins, a coin
page with its figures in a row above the chart and the trade box beside it, and a two-column launch form. Styles for
that markup are in front.css. Run after any change to tide/tide.js or tide/index.html:
  python3 brands/basepad/front.py
"""
import os, re
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
src = open(os.path.join(ROOT, 'tide', 'tide.js')).read()


def cut(s, start, end):
    """the slice of s from the line that starts with `start` to just before the line that starts with `end`"""
    a = s.index(start); b = s.index(end, a)
    return a, b


# ---------------------------------------------------------------- the front page
a, b = cut(src, '  function home(live) {', '  // ---- token')
HOME = r'''  function PREVIEW() { return !!(C.demo && !C.liveChains().length); }
  function home(live) {
    const ts = LISTED(), sort = state.sort || 'trending', q = state.q || '';
    const vol = ts.reduce((a, t) => a + t.vol24, 0), volAll = ts.reduce((a, t) => a + t.volAll, 0), traders = new Set(allTrades().map((x) => low(x.wallet))).size, trades24 = ts.reduce((a, t) => a + t.buys24 + t.sells24, 0);
    const list = ts.filter((t) => !q || (t.name + t.symbol + t.addr).toLowerCase().includes(q)).sort((a, b) => sort === 'new' ? b.createdAt - a.createdAt : sort === 'top' ? b.mcapUsd - a.mcapUsd : b.vol24 - a.vol24);
    const ranked = [...ts].sort((a, b) => b.vol24 - a.vol24 || b.mcapUsd - a.mcapUsd), top = ranked.slice(0, 6), fresh = [...ts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4), fly = FLY();
    const card = (t) => `<a class="ccard" href="${link(t)}"><div class="ct"><span class="av">${APP.img(t)}</span><div class="cn"><b>${esc(t.name)} ${APP.ofc(t)}</b><small>$${esc(t.symbol)} · ${esc(t.age)}</small></div>${chip(t.c24)}</div><canvas class="sp" data-spark="${t.addr}"></canvas><div class="cf"><div><span>Market cap</span><b>${fmtUsd(t.mcapUsd)}</b></div><div><span>24h volume</span><b>${fmtUsd(t.vol24 * APP.hypeUsd)}</b></div><div><span>Holders</span><b>${t.holders}</b></div></div></a>`;
    const TOK = new Set('AAVE AERO ARB AVAX BAKE BNB BONK BRETT BTC.b BTC CAKE COQ DEGEN ENA ETH FLOKI GAINS GMX GRAIL ID JOE JTO JUP LDO LINK MAGIC PENDLE PENGU PEPE PNG PYTH QI RAY RDNT SFP SHIB SOL STG TOSHI TWT UNI USDC VIRTUAL WIF XVS cbBTC'.split(' '));
    const hue = (x) => [...x].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);
    const under = (x) => x.replace(/^c(?=[A-Z])/, '');
    const tlogo = (x) => x === 'BASE' ? '<img src="/img/tok/BASE.svg" alt="">' : TOK.has(under(x)) ? `<img src="/img/tok/${under(x)}.png" alt="" loading="lazy">` : `<i style="--h:${hue(x)}">${esc(under(x)[0])}</i>`;
    const pc = (x) => `<span class="pc${under(x) !== x ? ' pt' : ''}">${tlogo(x)}${esc(x)}</span>`;
    const ico = (x, cls = '') => `<span class="ico2 ${cls}${under(x) !== x ? ' pt' : ''}">${x === 'YOU' ? `<img src="/img/mark.svg?v=2" alt="">` : tlogo(x)}</span>`;
    const pairSym = (t) => t.pairSym || Q;
    const tcard = (t) => `<a class="tc2" href="${link(t)}"><div class="tch"><span class="duo"><span class="av">${APP.img(t)}</span>${ico(pairSym(t))}</span><div><b>${esc(t.symbol)} / ${esc(pairSym(t))}</b><small>${esc(t.name)}</small></div></div><div class="tcf2"><div><span>Market cap</span><b>${fmtUsd(t.mcapUsd)}</b></div><div><span>24h volume</span><b>${fmtUsd(t.vol24 * APP.hypeUsd)}</b></div><div><span>Launched</span><b>${esc(t.age)} ago</b></div></div></a>`;
    const CHAINS = [
      ['Base', 'BASE', 'Every token with a real pool', ['ETH', 'USDC', 'cbBTC', 'AERO', 'VIRTUAL', 'DEGEN', 'BRETT', 'TOSHI'], 'See Base pairs'],
      ['Solana', 'SOL', '', ['cSOL', 'cJUP', 'cBONK', 'cWIF', 'cJTO', 'cPYTH', 'cRAY', 'cPENGU'], 'See Solana Pair tokens'],
      ['Ethereum', 'ETH', '', ['cETH', 'cBTC', 'cLINK', 'cUNI', 'cAAVE', 'cPEPE', 'cENA', 'cSHIB'], 'See Ethereum Pair tokens'],
      ['BNB', 'BNB', '', ['cBNB', 'cCAKE', 'cTWT', 'cXVS', 'cFLOKI', 'cSFP', 'cID', 'cBAKE'], 'See BNB Pair tokens'],
      ['Arbitrum', 'ARB', '', ['cARB', 'cGMX', 'cRDNT', 'cMAGIC', 'cPENDLE', 'cGRAIL', 'cGAINS', 'cLDO'], 'See Arbitrum Pair tokens'],
      ['Avalanche', 'AVAX', '', ['cAVAX', 'cJOE', 'cQI', 'cBTC.b', 'cCOQ', 'cGMX', 'cPNG', 'cSTG'], 'See Avalanche Pair tokens'],
    ];
    const OTHER = CHAINS.slice(1).map((c) => c[0]);
    const html = `<div class="page dh">
      <section class="hero2"><div class="h2art"><canvas class="peaks" data-seed="7" aria-hidden="true"></canvas></div>
        <div class="h2copy">${PREVIEW() ? '<span class="pvnote">Preview · sample coins</span>' : ''}
          <h1 class="disp">The Base launchpad where your coin can <em>pair with a coin from any chain.</em></h1>
          <p>Pair with ETH, any Base token, or BTC, SOL, BNB and other coins from ${OTHER.length} chains, including ${OTHER.slice(0, -1).join(', ')} and ${OTHER[OTHER.length - 1]}. Every coin trades in its own Uniswap v4 pool and buyers pay with ETH.</p>
          <div class="acts"><a class="btn pri lg" href="#/launch">Launch a coin</a><a class="btn lg" href="#/explore">Browse pairs</a></div></div></section>
      <section class="kpis" hidden><div class="kpi"><span>Volume</span><b>${fmtUsd(volAll * APP.hypeUsd)}</b><small>${fmtUsd(vol * APP.hypeUsd)} in 24h</small></div><div class="kpi"><span>Coins</span><b>${ts.length}</b><small>${trades24} trades in 24h</small></div><div class="kpi"><span>Traders</span><b>${traders}</b><small>all time</small></div><div class="kpi"><span>Bought back</span><b>${fly ? fmtUsd(fly.burnedQuote * APP.hypeUsd) : '$0'}</b><small>${fly ? fmtNum(fly.burnedTokens) : 0} $${esc(sym())} burned</small></div></section>
      ${top.length ? `<section class="lsec"><div class="lsh"><h2>Top coins on ${esc(C.brand)}</h2><p>The most traded coins launched on ${esc(C.brand)} in the last 24 hours, each with the pair its creator picked.</p></div>
        <div class="tgrid2 topgrid">${top.map(tcard).join('')}</div>
        <a class="btn more" href="#/explore">See every coin <span class="arw">→</span></a></section>` : ''}
      <section class="lsec"><div class="lsh lshr"><div><h2>Pick a pair from any of ${CHAINS.length} chains</h2><p>ETH and every Base token with a real pool pair directly. Coins from every other chain pair through a Pair token that follows their price.</p></div><div class="carr"><button type="button" class="cbtn" data-car="-1" aria-label="Previous">←</button><button type="button" class="cbtn" data-car="1" aria-label="Next">→</button></div></div>
        <div class="car" id="chains">${CHAINS.map(([name, logo, sub, syms, more], i) => `<div class="chc${i === 0 ? ' hi' : ''}"><div class="chh2">${ico(logo, 'lg')}<div><b>${name}</b><small>${sub || syms.length + ' coins to pair with'}</small></div></div><div class="chips2">${syms.map(pc).join('')}</div><a class="seel" href="#/explore">${more} <span class="arw">→</span></a></div>`).join('')}</div></section>
      <section class="lsec"><div class="lsh"><h2>How a launch works</h2><p>One transaction creates your coin, its pool and its liquidity, and the liquidity position goes to the launchpad's locker in that same transaction.</p></div>
        <div class="steps4">
          <div class="st4"><div class="stv"><div class="vstack">${pc('ETH')}${pc('cSOL').replace('class="pc', 'class="pc on')}${pc('cbBTC')}</div></div><h3>Pick a pair</h3><p>ETH, any Base token, or a Pair token that follows a coin from another chain.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><div class="supply">${ico('YOU', 'lg')}<div><b data-n="${C.econ.supply}">${Number(C.econ.supply).toLocaleString('en-US')}</b><small>tokens, all in the pool</small></div></div></div><h3>Your coin is created</h3><p>Name, ticker and image. The whole supply goes into the pool, with nothing held back.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><span class="duo">${ico('YOU')}${ico('cSOL')}</span><small class="cap">Uniswap v4 pool</small><span class="lp">LP position <span class="arw">→</span> <b>Locker</b></span></div><h3>Its own pool</h3><p>The coin trades in its own Uniswap v4 pool. The liquidity position goes to the launchpad's locker, and only the protocol owner can withdraw it.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><div class="chain3">${ico('ETH')}<i></i>${ico('cSOL')}<i></i>${ico('YOU')}</div></div><h3>Buyers pay ETH</h3><p>Every buy starts from ETH and goes through the pair to your coin in one transaction.</p></div>
        </div></section>
      <section class="lsec"><div class="lsh"><h2>Two routes into your coin</h2></div>
        <div class="routes">
          <div class="route"><div class="rt"><h3>Base pair</h3><p>Paired with ETH or a Base token, traded directly.</p></div><div class="rflow"><div class="node">${ico('ETH', 'lg')}<small>ETH</small></div><div class="rl"><em>1% pool fee</em></div><div class="node">${ico('YOU', 'lg')}<small>Your coin</small></div></div></div>
          <div class="route"><div class="rt"><h3>Pair token pair</h3><p>Paired with a coin from another chain through its Pair token.</p></div><div class="rflow"><div class="node">${ico('ETH', 'lg')}<small>ETH</small></div><div class="rl"><em>1.5% at SOL's price</em></div><div class="node">${ico('cSOL', 'lg')}<small>cSOL</small></div><div class="rl"><em>1% pool fee</em></div><div class="node">${ico('YOU', 'lg')}<small>Your coin</small></div></div></div>
        </div></section>
      <section class="lsec"><div class="lsh"><h2>How a Pair token follows its coin</h2><p>Each Pair token pool is an ownerless contract. The ETH its holders are owed leaves only when someone sells Pair tokens back to it.</p></div>
        <div class="feed">
          <div class="fd"><small class="fl">Exchanges</small><div class="exs">${['Binance', 'Bybit', 'OKX', 'Coinbase', 'Kraken', 'Gate', 'MEXC', 'Bitget', 'KuCoin'].map((x) => `<span>${x}</span>`).join('')}</div></div>
          <i class="sarr">→</i>
          <div class="fd hi"><small class="fl">${esc(C.brand)} price feed</small><h3>Median price</h3><p>Quotes that stray from the rest are dropped, and at least three exchanges must agree before a price is written on Base.</p></div>
          <i class="sarr">→</i>
          <div class="fd ctr"><small class="fl">Pair token pool</small><span class="duo">${ico('cSOL', 'xl')}${ico('ETH', 'xl')}</span><b class="pp">cSOL / ETH</b></div>
        </div>
        <div class="rules4">
          <div><h3>Average price</h3><p>Buys and sells use the worse of the live price and its 30 minute average, so a pump can't be sold into at once.</p></div>
          <div><h3>Capped supply</h3><p>Each pool caps how many tokens can circulate and how many it sells per hour.</p></div>
          <div><h3>Shared backstop</h3><p>A treasury reserve tops up any pool whose ETH falls below what its tokens are worth.</p></div>
          <div><h3>Fresh or stopped</h3><p>A pool stops trading whenever its price is older than its limit, so it never trades on a stale price.</p></div>
        </div></section>
      <section class="cta2"><img class="ctalogo" src="/img/mark.svg?v=2" alt=""><h2>Launch on Base with a pair from any chain.</h2><a class="btn pri lg" href="#/launch">Launch a coin</a></section>
    </div>`;
    if (live && $('.page > .hero2')) { // live update: swap the figures and lists in place; the search box, filters and scroll stay
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      for (const sel of ['.kpis', '.topgrid', '.newgrid']) { const x = $(sel), y = tmp.querySelector(sel); if (x && y && x.innerHTML !== y.innerHTML) x.innerHTML = y.innerHTML; }
      drawSparks(ts); bindGo(); return;
    }
    view.innerHTML = html;
    drawSparks(ts); bindGo();
    const car = $('#chains'); if (car) $$('[data-car]').forEach((b) => b.onclick = () => { const c = car.firstElementChild; car.scrollBy({ left: Number(b.dataset.car) * (c ? c.offsetWidth + 14 : 300), behavior: 'smooth' }); });
  }

  // ---- explore: every coin, its figures, what is trending, and the table with sorting and search
  function explore(live) {
    const ts = LISTED(), sort = state.sort || 'trending', q = state.q || '';
    const vol = ts.reduce((a, t) => a + t.vol24, 0), trades24 = ts.reduce((a, t) => a + t.buys24 + t.sells24, 0), liq = ts.reduce((a, t) => a + (t.liqHype || 0), 0);
    const list = ts.filter((t) => !q || (t.name + t.symbol + t.addr).toLowerCase().includes(q)).sort((a, b) => sort === 'new' ? b.createdAt - a.createdAt : sort === 'top' ? b.mcapUsd - a.mcapUsd : sort === 'vol' ? b.vol24 - a.vol24 : (b.buys24 + b.sells24) - (a.buys24 + a.sells24) || b.vol24 - a.vol24);
    const hot = [...ts].sort((a, b) => (b.buys24 + b.sells24) - (a.buys24 + a.sells24) || b.mcapUsd - a.mcapUsd).slice(0, 2);
    const html = `<div class="page ex">
      <div class="lhead">${PREVIEW() ? '<span class="pvnote">Preview · sample coins</span>' : ''}<h1 class="disp">Explore</h1><p>Every coin launched on ${esc(C.brand)}. Sort by market cap or volume, or search for one.</p></div>
      <section class="kpis k4"><div class="kpi"><span>24h volume</span><b>${fmtUsd(vol * APP.hypeUsd)}</b></div><div class="kpi"><span>24h trades</span><b>${fmtNum(trades24)}</b></div><div class="kpi"><span>Liquidity</span><b>${fmtUsd(liq * APP.hypeUsd)}</b></div><div class="kpi"><span>Coins</span><b>${ts.length}</b></div></section>
      ${hot.length ? `<div class="shead"><div><h2>Trending now <small>most trades in the last 24 hours</small></h2></div></div><div class="hot">${hot.map((t, i) => `<a class="hcard" href="${link(t)}"><i>${i + 1}</i><span class="av">${APP.img(t)}</span><b>${esc(t.name)} ${APP.ofc(t)}</b><small>${esc(t.symbol)} / ${esc(t.pairSym || Q)}</small><div class="hf"><div><span>24h trades</span><b>${t.buys24 + t.sells24}</b></div><div><span>24h</span>${chip(t.c24)}</div><div><span>Cap</span><b>${fmtUsd(t.mcapUsd)}</b></div></div></a>`).join('')}</div>` : ''}
      <div class="mtools exbar"><div class="segp">${[['trending', 'Trending'], ['vol', '24h volume'], ['top', 'Market cap'], ['new', 'New']].map(([k, l]) => `<button data-sort="${k}" class="${sort === k ? 'on' : ''}">${l}</button>`).join('')}</div><input class="inp" id="h-q" placeholder="Name, ticker or address" value="${esc(q)}"></div>
      <div class="board"><div class="tw"><table class="tb mkt"><thead><tr><th>#</th><th>Coin</th><th>Last 24h</th><th class="r">24h</th><th class="r">Market cap</th><th class="r">Volume</th><th class="r">Holders</th><th class="r">Fee</th></tr></thead><tbody>${list.length ? list.slice(0, 100).map(coinRow).join('') : `<tr><td colspan="8"><div class="empty">${ts.length ? 'Nothing matches.' : 'No coins yet. Be the first to launch one.'}</div></td></tr>`}</tbody></table></div></div>
    </div>`;
    if (live && $('.page.ex')) { const tmp = document.createElement('div'); tmp.innerHTML = html; for (const sel of ['.kpis', '.hot', '.board']) { const x = $(sel), y = tmp.querySelector(sel); if (x && y && x.innerHTML !== y.innerHTML) x.innerHTML = y.innerHTML; } drawSparks(ts); bindGo(); return; }
    view.innerHTML = html; drawSparks(ts); bindGo();
    $$('[data-sort]').forEach((b) => b.onclick = () => { state.sort = b.dataset.sort; explore(); });
    const qi = $('#h-q'); qi.oninput = () => { state.q = qi.value.trim().toLowerCase(); explore(true); };
  }

'''
src = src[:a] + HOME + src[b:]

# ---------------------------------------------------------------- the coin page: header, figures, chart and trade box
a = src.index("    const html = `<div class=\"page\"><div class=\"tk\">")
b = src.index("    if (live && state.tokOn === t.addr && $('.tk')) return patchToken(html, t);")
TOKEN = r'''    const chips = `${t.links.x ? `<a class="chip" href="${esc(t.links.x)}" target="_blank" rel="noopener">${ICON.x} X</a>` : ''}${t.links.tg ? `<a class="chip" href="${esc(t.links.tg)}" target="_blank" rel="noopener">Telegram ↗</a>` : ''}${t.links.web ? `<a class="chip" href="${esc(t.links.web)}" target="_blank" rel="noopener">Website ↗</a>` : ''}`;
    const html = `<div class="page tk tk2">
      <div class="th"><span class="av thav">${APP.img(t)}</span><div class="thw"><h1>${esc(t.name)} ${APP.ofc(t)}</h1>
        <div class="thchips"><b class="pairname">${esc(t.symbol)} / ${esc(PQ)}</b><button class="chip num" data-copy="${t.addr}">${esc(shortAddr(t.addr))} ${ICON.copy}</button><a class="chip" href="${APP.explorer('address', t.addr)}" target="_blank" rel="noopener">Explorer ↗</a><span class="chip plain">Launched ${esc(t.age)} ago</span>${chips}</div>
        ${t.desc ? `<p class="thdesc">${esc(t.desc)}</p>` : ''}</div></div>
      <div class="tstats2"><div><span>Price</span><b>$${fmtPrice(t.pxUsd)}</b></div><div><span>Market cap</span><b>${fmtUsd(t.mcapUsd)}</b></div><div><span>24h volume</span><b>${fmtUsd(t.vol24 * APP.hypeUsd)}</b></div><div><span>24h trades</span><b>${buys + sells}</b></div><div><span>Holders</span><b>${t.holders}</b></div><div><span>Liquidity</span><b>${fmtUsd(t.liqHype * APP.hypeUsd)}</b></div><div><span>24h</span><b class="${t.c24 > 0 ? 'up' : t.c24 < 0 ? 'dn' : ''}">${Number.isFinite(t.c24) ? (t.c24 > 0 ? '+' : '') + t.c24.toFixed(1) + '%' : '—'}</b></div></div>
      <div class="tgrid"><div class="tmain">
        <div class="chartcard">
          <div class="cbar"><div class="seg sm"><button data-cm="mcap" class="${state.cmode === 'mcap' ? 'on' : ''}">Market cap</button><button data-cm="price" class="${state.cmode === 'price' ? 'on' : ''}">Price</button></div><div class="cright"><div class="seg sm"><button data-ck="line" class="${state.ckind === 'line' ? 'on' : ''}">Line</button><button data-ck="candles" class="${state.ckind === 'candles' ? 'on' : ''}">Candles</button></div><div class="seg sm">${[[60, '1m'], [300, '5m'], [900, '15m'], [3600, '1h'], [14400, '4h'], [86400, '1d']].map(([s_, l]) => `<button data-tf="${s_}" class="${state.tf === s_ ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
          <div class="ohlc" id="ohlc"></div>
          <div class="chart" id="chart"></div>
        </div>
        <div class="card tabcard"><div class="ttabs">${[['trades', 'Trades'], ['holders', `Top holders · ${t.holders}`], ['pool', 'Pool']].map(([k, l]) => `<button data-tt="${k}" class="${state.ttab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <div id="tbody">${tokenTab(t, trades, holders, pos)}</div></div>
      </div>
      <aside class="tside">
        <div class="trade card pad">
          <div class="seg side"><button data-side="b" class="${state.side === 'b' ? 'on buy' : ''}">Buy</button><button data-side="s" class="${state.side === 's' ? 'on sell' : ''}">Sell</button></div>
          <div class="in"><label><span>You pay</span><span id="t-bal"></span></label><div class="row"><input id="t-amt" inputmode="decimal" placeholder="0.0" autocomplete="off"><span class="tok"><span class="av">${state.side === 'b' ? `<img src="${esc(PLOGO)}" alt="">` : APP.img(t)}</span>${state.side === 'b' ? esc(PQ) : esc(t.symbol)}</span></div></div>
          <div class="chips">${state.side === 'b' ? ['0.005', '0.01', '0.05', '0.1'].map((v) => `<button data-v="${v}">${v}</button>`).join('') : ['25', '50', '75', '100'].map((v) => `<button data-p="${v}">${v}%</button>`).join('')}</div>
          <div class="trows">
            <div class="trow"><span>You receive about</span><b><span id="t-recv">—</span> <small id="t-recv2">${state.side === 'b' ? esc(t.symbol) : esc(PQ)}</small></b></div>
            <div class="trow"><span>Minimum</span><b id="t-min">—</b></div>
            ${snipeRow}
            <div class="trow"><span>Slippage</span><b class="slipchips">${[100, 300, 500].map((v) => `<button data-s="${v}" class="${state.slip === v ? 'on' : ''}">${v / 100}%</button>`).join('')}<button id="t-slip" class="${[100, 300, 500].includes(state.slip) ? '' : 'on'}">${[100, 300, 500].includes(state.slip) ? 'Custom' : slipPct + '%'}</button></b></div>
          </div>
          <button class="btn lg full ${state.side === 'b' ? 'pri' : 'sell'}" id="t-go">${!APP.W.connected ? 'Connect a wallet to trade' : state.side === 'b' ? 'Buy $' + esc(t.symbol) : 'Sell $' + esc(t.symbol)}</button>
          <p class="tnote">${(fs.total / 100).toFixed(1).replace(/\.0$/, '')}% pool fee, ${pct(t.creatorShareBps)}% of every trade to the creator. Up to ${slipPct}% price movement allowed.</p>
          ${isCreator ? `<div class="mine"><h3>Your creator fees</h3><div class="kv"><span>Waiting to be claimed</span><b id="t-claimable">…</b></div><button class="btn sm full" id="t-claim" style="margin-top:8px">Claim</button></div>` : ''}
        </div>
        <div class="card pad rules"><h3>Fees</h3>
          <div class="kv"><span>Pool fee, every buy and sell</span><b>${feeOf(t)}</b></div>
          <div class="kv"><span>To the creator</span><b>${pct(t.creatorShareBps)}% · ${fmtUsd(t.feesAll * (t.creatorShareBps / 10000) * APP.hypeUsd)} so far</b></div>
          <div class="kv"><span>Buys back $${esc(sym())}</span><b>${+((100 - t.creatorShareBps / 100) * BURN_OF_PROTO * (C.econ.feeBps / 10000)).toFixed(2)}%</b></div>
          ${BURN_OF_PROTO < 1 ? `<div class="kv"><span>Platform</span><b>${+((100 - t.creatorShareBps / 100) * (1 - BURN_OF_PROTO) * (C.econ.feeBps / 10000)).toFixed(2)}%</b></div>` : ''}
          <div class="kv"><span>All-time high</span><b>${fmtUsd(ath)}</b></div></div>
        <div class="card pad checks"><h3>Checks</h3>
          <div class="ck ok"><i>✓</i><div><b>Fixed supply</b><small>${fmtNum(C.econ.supply)} coins, minted once at launch and all put in the pool.</small></div></div>
          <div class="ck ok"><i>✓</i><div><b>Fee fixed at ${feeOf(t)}</b><small>Set in the hook when it was deployed. Nobody can raise it.</small></div></div>
          <div class="ck warn"><i>!</i><div><b>Liquidity is not locked</b><small>The pool's position is held by the launchpad's locker, and the protocol owner can withdraw a launch's liquidity from it.</small></div></div>
          <div class="ck"><i>·</i><div><b>Creator</b><small><a class="num" href="#/profile/${t.creator}">${esc(shortAddr(t.creator))}</a>${isCreator ? ' (you)' : ''}</small></div></div></div>
      </aside></div></div>`;
'''
src = src[:a] + TOKEN + src[b:]
src = src.replace("if (live && state.tokOn === t.addr && $('.tk')) return patchToken(html, t);", "if (live && state.tokOn === t.addr && $('.tk2')) return patchToken(html, t);")
old = "for (const sel of ['.tband .hd', '.tstats', '.rules', '.ttabs', '#tbody'])"
assert src.count(old) == 1
src = src.replace(old, "for (const sel of ['.th', '.tstats2', '.rules', '.ttabs', '#tbody'])")

# ---------------------------------------------------------------- the launch page: the form, and the review beside it
old = '''<button class="btn lg full pri" id="c-go" ${live ? '' : 'disabled'}>${!live ? 'Opens with the Elysium launch' : !APP.W.connected ? 'Connect' : 'Launch'}</button>`; };'''
assert src.count(old) == 1
src = src.replace(old, '''<button class="btn lg full pri" id="c-go" ${live ? '' : 'disabled'}>${!live ? 'Opens when the contracts are live' : !APP.W.connected ? 'Connect a wallet' : 'Launch'}</button>`; };''')
a = src.index('''    view.innerHTML = `<div class="page"><section class="phero lhero">''')
b = src.index('''        <div class="row2"><div class="fld"><label>Your fee</label>''')
head = src[a:b]
head = re.sub(r'<section class="phero lhero">.*?</section>\n      <div class="lform" style="margin-top:8px"><div class="card pad form">',
              '<div class="lhead"><h1 class="disp">Launch a coin</h1><p>Your coin, its Uniswap v4 pool and its fee routing, in one transaction on Base. Everything is fixed once it is live.</p></div>\n      <div class="lgrid"><div class="card pad form"><h3>Your coin</h3>', head, count=1, flags=re.S)
assert 'lgrid' in head
src = src[:a] + head + src[b:]
old = '''        <div id="c-pv">${pv()}</div>
      </div></div></div>`;'''
assert src.count(old) == 1
src = src.replace(old, '''      </div>
      <aside class="card pad lside"><h3>Review</h3>
        <div class="kv"><span>Pair</span><b>${esc(curPair().sym)}</b></div>
        <div class="kv"><span>Supply</span><b>${fmtNum(E.supply)}, all in the pool</b></div>
        <div class="kv"><span>Opens at</span><b>${fmtUsd(E.openMcapHype * APP.hypeUsd)} market cap</b></div>
        <div class="kv"><span>Pool fee</span><b>${(E.feeBps / 100).toFixed(0)}%, fixed for life</b></div>
        <div class="kv"><span>Yours of every trade</span><b>${pct(E.creatorShareBps)}%</b></div>
        <div class="kv"><span>Launch fee</span><b>${E.launchFeeHype} ${esc(Q)}</b></div>
        <div id="c-pv">${pv()}</div>
        <p class="tnote">The pool's liquidity is held by the launchpad's locker. It is not locked: the protocol owner can withdraw it.</p>
      </aside></div></div>`;''')

# ---------------------------------------------------------------- the router: Explore
old = "if (r === 'home') home(); else if (r === 'token')"
assert src.count(old) == 1
src = src.replace(old, "if (r === 'home') home(); else if (r === 'explore') explore(); else if (r === 'token')")
old = "$$('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.r === (r === 'token' ? 'home' : r === 'create' ? 'launch' : r)));"
assert src.count(old) == 1
src = src.replace(old, "$$('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.r === (r === 'token' ? 'explore' : r === 'create' ? 'launch' : r))); $$('.dnav [data-r]').forEach((a) => a.classList.toggle('on', a.dataset.r === (r === 'token' ? 'explore' : r === 'create' || r === 'fees' ? 'launch' : r)));")
old = "if (state.route === 'home' && !state.busy) home(true); void last;"
assert src.count(old) == 1
src = src.replace(old, "if (state.route === 'home' && !state.busy) home(true); if (state.route === 'explore' && !state.busy) explore(true); void last;")

# ---------------------------------------------------------------- the footer art
old = "f.innerHTML = `<img class=\"pano\" src=\"/img/etch-forum.webp\" srcset=\"/img/etch-forum-sm.webp 900w, /img/etch-forum.webp 1800w\" sizes=\"100vw\" alt=\"\" decoding=\"async\">`;"
assert src.count(old) == 1
src = src.replace(old, "f.innerHTML = '';")
src = src.replace("/* Kinex views.", "/* The Base launchpad's views, made from Tidepool's by brands/basepad/front.py (do not edit by hand).")

os.makedirs(os.path.join(HERE, 'front'), exist_ok=True)
open(os.path.join(HERE, 'front', 'tide.js'), 'w').write(src)

# ---------------------------------------------------------------- the shell
idx = open(os.path.join(ROOT, 'tide', 'index.html')).read()
a = idx.index('<footer class="foot">'); b = idx.index('</footer>', a) + len('</footer>')
idx = idx[:a] + '''<footer class="foot foot2"><div class="fin">
  <div class="fbrand"><a class="brand" href="#/"><img src="/img/logo.svg?v=1" alt=""><span>Kinex</span></a><p>The Base launchpad where your coin can pair with ETH, any Base token, or a coin from 5 other chains, including Solana, Ethereum, BNB, Arbitrum and Avalanche.</p></div>
  <div class="col"><h4>Product</h4><a href="#/">Explore</a><a href="#/launch">Launch a coin</a><a href="#/flywheel">Buybacks</a><a href="#/fees">Creator fees</a></div>
  <div class="col"><h4>Learn</h4><a href="#/docs">Docs</a><a href="#/docs#fees">Fees</a><a href="#/docs#contracts">Contracts</a></div>
  <div class="col"><h4>Follow</h4><a id="f-x" href="#" target="_blank" rel="noopener">X ↗</a></div>
</div><div class="legal"><span>Coins on Kinex are launched by their creators, not by Kinex. Trading them carries risk.</span><span>© <span id="f-year"></span> Kinex</span></div><div class="fart" id="foot-art"></div></footer>''' + idx[b:]
DNAV = '''<nav class="dnav">
    <div class="dd" data-r="explore"><button type="button">Trade <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="ddm">
      <a href="#/explore"><b>Explore</b><small>Every coin, by volume or market cap</small></a>
      <a href="#/"><b>Top coins</b><small>The most traded in the last 24 hours</small></a></div></div>
    <div class="dd" data-r="flywheel"><button type="button">$KINEX <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="ddm">
      <a href="#/flywheel"><b>Buybacks</b><small>Fees that buy $KINEX back and burn it</small></a>
      <a href="#/docs#fees"><b>Where fees go</b><small>The split of every trade</small></a></div></div>
    <div class="dd" data-r="launch"><button type="button">Create <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="ddm">
      <a href="#/launch"><b>Launch a coin</b><small>One transaction, its own Uniswap v4 pool</small></a>
      <a href="#/fees"><b>Creator fees</b><small>What your coins have earned</small></a></div></div>
    <div class="dd" data-r="docs"><button type="button">Learn <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><div class="ddm">
      <a href="#/docs"><b>Docs</b><small>How a launch works</small></a>
      <a href="#/docs#fees"><b>Fees</b><small>One fee, fixed for life</small></a>
      <a href="#/docs#contracts"><b>Contracts</b><small>Every address</small></a></div></div>
  </nav>'''
a = idx.index('<nav class="tabs" id="tabs">'); b = idx.index('</nav>', a) + len('</nav>')
idx = idx[:a] + DNAV + '\n  ' + '<nav class="tabs" id="tabs"><a href="#/explore" data-r="explore">Explore</a><a href="#/launch" data-r="launch">Launch a coin</a><a href="#/fees" data-r="fees">Creator fees</a><a href="#/flywheel" data-r="flywheel">Buybacks</a><a href="#/docs" data-r="docs">Docs</a></nav>' + idx[b:]
old = '<button class="wallet" id="n-wallet">Connect</button>'
assert idx.count(old) == 1
idx = idx.replace(old, '<a class="btn nlaunch" href="#/launch">Launch a coin</a>\n    ' + old)
idx = idx.replace('<span>Flywheel</span>', '<span>Buybacks</span>')
idx = idx.replace('<link rel="stylesheet" href="/tide.css?v=37">', '<link rel="stylesheet" href="/tide.css?v=37">\n<link rel="stylesheet" href="/front.css?v=7">')
idx = re.sub(r'<script src="/tide\.js\?v=\d+"></script>', '<script src="/peaks.js?v=1"></script>\n<script src="/motion.js?v=2"></script>\n<script src="/tide.js?v=7"></script>', idx)
open(os.path.join(HERE, 'front', 'index.html'), 'w').write(idx)
print('front/tide.js', len(src), 'front/index.html', len(idx))
