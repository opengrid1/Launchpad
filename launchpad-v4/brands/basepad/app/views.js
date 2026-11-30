/* Launchport's pages, one function per path: each returns its markup and, in `after`, binds what it needs. They follow the
   Duos pages section by section, for Base and ETH. */
(function () {
  const C = window.CFG, D = window.DATA, U = window.UI;
  const { $, $$, esc, short, fmtNum, usd, usdFull, price, pct, chg, ago, when, coinImg, pairImg, duo, pairLabel, coinUrl, explorer, I, W, toast } = U;
  const B = C.brand, T = C.token, S = D.state;
  const head = (title, text, extra = '') => `<div class="phead">${extra}<h1>${title}</h1><p>${text}</p></div>`;
  const kpi = (label, value, sub = '') => `<div class="kpi"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const chainOf = (k) => D.CHAINS.find((c) => c.key === k);
  const totalFee = (c) => (C.fees.baseBps + c.creatorFeeBps) / 100;
  const creatorCut = (c) => (C.fees.creatorBaseBps + c.creatorFeeBps) / 100;
  const PV = () => D.preview();
  const ico = (src, cls = '') => `<span class="ico ${cls}"><img src="${esc(src)}" alt="" loading="lazy"></span>`;
  const pairIco = (p, cls = '') => `<span class="ico ${cls}${p.kind === 'ctoken' ? ' pt' : ''}"><img src="${esc(p.logo)}" alt="" loading="lazy"></span>`;
  const MARK = '/img/mark.svg?v=3';
  const chainTabs = (cur, all, attr = 'data-chain') => `<div class="tabs">${all ? `<button ${attr}="all" class="${cur === 'all' ? 'on' : ''}">${all}</button>` : ''}${D.CHAINS.filter((c) => all !== 'All chains' || !c.home).map((c) => `<button ${attr}="${c.key}" class="${cur === c.key ? 'on' : ''}">${esc(c.name)}</button>`).join('')}</div>`;
  const connectCard = (text) => `<div class="card pad cc"><p>${text}</p><button class="btn pri lg full" data-connect>Connect wallet</button></div>`;
  const bindConnect = () => $$('[data-connect]').forEach((b) => b.onclick = () => W.connect());
  const sampleNote = (what) => PV() ? `<span class="tag">sample</span>` : what;

  // ================================================================ home
  function home() {
    const top = [...S.coins].sort((a, b) => b.vol24 - a.vol24).slice(0, 6);
    const card = (c) => `<a class="tc2" href="${coinUrl(c)}"><div class="tch">${duo(c)}<div><b>${pairLabel(c)}</b><small>${esc(c.name)}</small></div></div><div class="tcf2"><div><span>Market cap</span><b>${usd(c.mcapUsd)}</b></div><div><span>24h volume</span><b>${usd(c.vol24)}</b></div><div><span>Launched</span><b>${ago(c.createdAt)}</b></div></div></a>`;
    const chainCard = (ch, i) => { const ps = D.pairsOf(ch.key).slice(0, 8); return `<div class="chc${i === 0 ? ' hi' : ''}"><div class="chh2">${ico(ch.logo, 'lg')}<div><b>${esc(ch.name)}</b><small>${ch.home ? 'Every token with a real pool' : D.pairsOf(ch.key).length + ' coins to pair with'}</small></div></div><div class="chips2">${ps.map((p) => `<span class="pc">${pairIco(p, 'sm')}${esc(p.sym)}</span>`).join('')}</div><a class="seel" href="/pairs?chain=${ch.key}">${ch.home ? 'See Base pairs' : `See ${esc(ch.name)} Pair tokens`} <span class="arw">→</span></a></div>`; };
    const sol = D.CTOK.find((p) => p.sym === 'cSOL'), eth = D.BASE[0];
    const html = `<section class="hero2"><div class="h2art"><canvas class="peaks" data-seed="7" aria-hidden="true"></canvas></div>
        <div class="h2copy"><h1>The Base launchpad where your coin can <em>pair with a coin from any chain.</em></h1>
          <p>Pair with ETH, any Base token, or BTC, SOL, BNB and ${D.CTOK.length - 3} other coins from 12 chains, including Solana, Ethereum, Elysium, BNB and Robinhood. Every coin trades in its own Uniswap v4 pool and buyers pay with ETH.</p>
          <div class="acts"><a class="btn pri lg" href="/launch">Launch a coin</a><a class="btn lg" href="/pairs">Browse pairs</a></div></div></section>
      <section class="lsec"><div class="lsh"><h2>Top coins on ${esc(B)}</h2><p>The most traded coins launched on ${esc(B)} in the last 24 hours, each with the pair its creator picked.</p></div>
        <div class="tgrid2">${top.map(card).join('')}</div>${top.length ? '' : `<div class="card pad cc"><p>No coins yet. Be the first to launch on ${esc(B)}.</p><a class="btn pri lg" href="/launch">Launch a coin</a></div>`}<a class="btn more" href="/explore">See every coin <span class="arw">→</span></a></section>
      <section class="lsec"><div class="lsh lshr"><div><h2>Pick a pair from any of ${D.CHAINS.length} chains</h2><p>ETH and every Base token with a real pool pair directly. Coins from every other chain pair through a Pair token that follows their price.</p></div><div class="carr"><button type="button" class="cbtn" data-car="-1" aria-label="Previous">←</button><button type="button" class="cbtn" data-car="1" aria-label="Next">→</button></div></div>
        <div class="car" id="chains">${D.CHAINS.map(chainCard).join('')}</div></section>
      <section class="lsec"><div class="lsh"><h2>How a launch works</h2><p>One transaction creates your coin, its pool and its liquidity, and the liquidity position goes to the launchpad's locker in that same transaction.</p></div>
        <div class="steps4">
          <div class="st4"><div class="stv"><div class="vstack"><span class="pc">${pairIco(eth, 'sm')}ETH</span><span class="pc on">${pairIco(sol, 'sm')}cSOL</span><span class="pc">${pairIco(D.BASE[2], 'sm')}cbBTC</span></div></div><h3>Pick a pair</h3><p>ETH, any Base token, or a Pair token that follows a coin from another chain.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><div class="supply">${ico(MARK, 'lg')}<div><b data-n="${C.supply}">${fmtNum(C.supply)}</b><small>tokens, all in the pool</small></div></div></div><h3>Your coin is created</h3><p>Name, ticker and image. The whole supply goes into the pool, with nothing held back.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><span class="duo">${ico(MARK)}${pairIco(sol)}</span><small class="cap">Uniswap v4 pool</small><span class="lp">LP position <span class="arw">→</span> <b>Locker</b></span></div><h3>Its own pool</h3><p>The coin trades in its own Uniswap v4 pool. The liquidity position goes to the launchpad's locker, and only the protocol owner can withdraw it.</p></div>
          <i class="sarr">→</i>
          <div class="st4"><div class="stv"><div class="chain3">${pairIco(eth)}<i></i>${pairIco(sol)}<i></i>${ico(MARK)}</div></div><h3>Buyers pay ETH</h3><p>Every buy starts from ETH and goes through the pair to your coin in one transaction.</p></div>
        </div></section>
      <section class="lsec"><div class="lsh"><h2>Two routes into your coin</h2></div>
        <div class="routes">
          <div class="route"><div class="rt"><h3>Base pair</h3><p>Paired with ETH or a Base token, traded directly.</p></div><div class="rflow"><div class="node">${pairIco(eth, 'lg')}<small>ETH</small></div><div class="rl"><em>1% pool fee</em></div><div class="node">${ico(MARK, 'lg')}<small>Your coin</small></div></div></div>
          <div class="route"><div class="rt"><h3>Pair token pair</h3><p>Paired with a coin from another chain through its Pair token.</p></div><div class="rflow"><div class="node">${pairIco(eth, 'lg')}<small>ETH</small></div><div class="rl"><em>1.5% at SOL's price</em></div><div class="node">${pairIco(sol, 'lg')}<small>cSOL</small></div><div class="rl"><em>1% pool fee</em></div><div class="node">${ico(MARK, 'lg')}<small>Your coin</small></div></div></div>
        </div></section>
      <section class="lsec"><div class="lsh"><h2>How a Pair token follows its coin</h2><p>Each Pair token pool is an ownerless contract. The ETH its holders are owed leaves only when someone sells Pair tokens back to it.</p></div>
        <div class="feed">
          <div class="fd"><small class="fl">Exchanges</small><div class="exs">${['Binance', 'Bybit', 'OKX', 'Coinbase', 'Kraken', 'Gate', 'MEXC', 'Bitget', 'KuCoin'].map((x) => `<span>${x}</span>`).join('')}</div></div>
          <i class="sarr">→</i>
          <div class="fd hi"><small class="fl">${esc(B)} price feed</small><h3>Median price</h3><p>Quotes that stray from the rest are dropped, and at least three exchanges must agree before a price is written on Base.</p></div>
          <i class="sarr">→</i>
          <div class="fd ctr"><small class="fl">Pair token pool</small><span class="duo">${pairIco(sol, 'xl')}${pairIco(eth, 'xl')}</span><b class="pp">cSOL / ETH</b></div>
        </div>
        <div class="rules4">
          <div><h3>Average price</h3><p>Buys and sells use the worse of the live price and its 30 minute average, so a pump can't be sold into at once.</p></div>
          <div><h3>Capped supply</h3><p>Each pool caps how many tokens can circulate and how many it sells per hour.</p></div>
          <div><h3>Shared backstop</h3><p>A treasury reserve tops up any pool whose ETH falls below what its tokens are worth.</p></div>
          <div><h3>Fresh or stopped</h3><p>A pool stops trading whenever its price is older than its limit, so it never trades on a stale price.</p></div>
        </div></section>
      <section class="cta2"><img class="ctalogo" src="${MARK}" alt=""><h2>Launch on Base with a pair from any chain.</h2><a class="btn pri lg" href="/launch">Launch a coin</a></section>`;
    return { html, after() { const car = $('#chains'); $$('[data-car]').forEach((b) => b.onclick = () => { const c = car.firstElementChild; car.scrollBy({ left: Number(b.dataset.car) * (c ? c.offsetWidth + 14 : 300), behavior: 'smooth' }); }); } };
  }

  // ================================================================ explore
  const EX = { chain: 'all', pair: null, q: '', mc: 'any', vol: 'any', sort: 'vol' };
  const coinRow = (c) => `<a class="trow" href="${coinUrl(c)}"><span class="tcoin">${duo(c)}<span><b>${pairLabel(c)}</b><small>${esc(c.name)}${c.official ? ' · Pinned' : ''}</small></span></span><span class="num r">${usd(c.mcapUsd)}</span><span class="num r">${c.vol24 ? usd(c.vol24) : '–'}</span><span class="num r mute">${ago(c.createdAt)}</span></a>`;
  function explore() {
    const all = S.coins, vol = all.reduce((a, c) => a + c.vol24, 0), trades = all.reduce((a, c) => a + c.trades24, 0), liq = all.reduce((a, c) => a + c.liqUsd, 0), inUse = D.pairsInUse();
    const hot = [...all].sort((a, b) => b.trades1h - a.trades1h || b.vol24 - a.vol24).slice(0, 2);
    const html = `${head('Explore', `Every coin launched on ${esc(B)}. Sort by market cap or volume, or pick a pair to see what trades against it.`)}
      <section class="kpis k5">${kpi('24h volume', usdFull(vol))}${kpi('24h trades', fmtNum(trades))}${kpi('Liquidity', usdFull(liq))}${kpi('Coins', all.length)}${kpi('Pairs in use', inUse.length)}</section>
      <div class="shead"><h2>Trending now</h2><small>most trades in the last hour</small></div>
      <div class="hot">${hot.map((c, i) => `<a class="hcard" href="${coinUrl(c)}"><i>${i + 1}</i>${ico(c.logo, 'lg')}<b>${esc(c.name)}</b><small>${pairLabel(c)}</small><div class="hf"><div><span>1h trades</span><b>${c.trades1h}</b></div><div><span>1h</span>${chg(c.c1)}</div><div><span>Cap</span><b>${usd(c.mcapUsd)}</b></div></div></a>`).join('')}</div>
      <div id="ex-tabs">${chainTabs(EX.chain, 'All pairs')}</div>
      <div class="exgrid"><aside class="card exside" id="ex-side"></aside>
        <div><div class="exbar"><label class="sinp">${I.search}<input id="ex-q" placeholder="Name, ticker or address" value="${esc(EX.q)}"></label>
          <label class="sel"><span>Market cap</span><select id="ex-mc">${[['any', 'Any'], ['lt10', 'Under $10K'], ['10to100', '$10K to $100K'], ['gt100', 'Over $100K']].map(([v, l]) => `<option value="${v}" ${EX.mc === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="sel"><span>24h volume</span><select id="ex-vol">${[['any', 'Any'], ['gt1', 'Over $1K'], ['gt10', 'Over $10K']].map(([v, l]) => `<option value="${v}" ${EX.vol === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <div class="card table" id="ex-table"></div></div></div>`;
    function paint() {
      const pairs = inUse.filter((e) => EX.chain === 'all' || e.pair.chain === EX.chain);
      $('#ex-side').innerHTML = `<button class="sp ${!EX.pair ? 'on' : ''}" data-pair=""><span><b>All coins</b><small>${all.length} coins</small></span></button>${pairs.map((e) => `<button class="sp ${EX.pair === e.pair.sym ? 'on' : ''}" data-pair="${esc(e.pair.sym)}">${pairIco(e.pair, 'sm')}<span><b>${esc(e.pair.sym)}</b><small>${e.coins} coin${e.coins > 1 ? 's' : ''} · ${usd(e.vol)}</small></span>${e.pair.chg ? chg(e.pair.chg['24h']) : ''}</button>`).join('')}`;
      const q = EX.q.toLowerCase();
      const list = all.filter((c) => (EX.chain === 'all' || c.pair.chain === EX.chain) && (!EX.pair || c.pair.sym === EX.pair) && (!q || (c.name + c.symbol + c.addr).toLowerCase().includes(q))
        && (EX.mc === 'any' || (EX.mc === 'lt10' ? c.mcapUsd < 1e4 : EX.mc === '10to100' ? c.mcapUsd >= 1e4 && c.mcapUsd <= 1e5 : c.mcapUsd > 1e5)) && (EX.vol === 'any' || c.vol24 > (EX.vol === 'gt1' ? 1e3 : 1e4)))
        .sort((a, b) => b.official - a.official || (EX.sort === 'mc' ? b.mcapUsd - a.mcapUsd : EX.sort === 'new' ? b.createdAt - a.createdAt : b.vol24 - a.vol24));
      const th = (k, l) => `<button class="th r ${EX.sort === k ? 'on' : ''}" data-sort="${k}">${l}${EX.sort === k ? ' ↓' : ''}</button>`;
      $('#ex-table').innerHTML = `<div class="thead"><span>Coin</span>${th('mc', 'Market cap')}${th('vol', '24h volume')}${th('new', 'Launched')}</div>${list.length ? list.map(coinRow).join('') : '<p class="empty">No coins match.</p>'}`;
      $$('#ex-side [data-pair]').forEach((b) => b.onclick = () => { EX.pair = b.dataset.pair || null; paint(); });
      $$('#ex-table [data-sort]').forEach((b) => b.onclick = () => { EX.sort = b.dataset.sort; paint(); });
    }
    return { html, title: 'Explore', after() {
      paint();
      $$('#ex-tabs [data-chain]').forEach((b) => b.onclick = () => { EX.chain = b.dataset.chain; EX.pair = null; $$('#ex-tabs [data-chain]').forEach((x) => x.classList.toggle('on', x === b)); paint(); });
      $('#ex-q').oninput = (e) => { EX.q = e.target.value.trim(); paint(); };
      $('#ex-mc').onchange = (e) => { EX.mc = e.target.value; paint(); };
      $('#ex-vol').onchange = (e) => { EX.vol = e.target.value; paint(); };
    } };
  }

  // ================================================================ find your coin
  function find() {
    const coinsOn = (p) => S.coins.filter((c) => c.pair.sym === p.sym).length;
    const row = (p) => { const ch = chainOf(p.chain); return `<a class="frow card" href="/pairs?chain=${p.chain}">${pairIco(p, 'lg')}<span><b>${esc(p.follows)}</b><small>${esc(p.name)} on ${esc(ch.name)}</small></span><em>${coinsOn(p)} coin${coinsOn(p) === 1 ? '' : 's'}</em>${chg(p.chg['24h'])}</a>`; };
    const moving = [...D.CTOK].sort((a, b) => Math.abs(b.chg['24h']) - Math.abs(a.chg['24h'])).slice(0, 5);
    const html = `${head('Find your coin', 'Search a coin you follow on any of the 12 chains by its name, ticker or address on its home chain.')}
      <label class="bigsearch">${I.search}<input id="f-q" placeholder="Name, ticker or contract address" autocomplete="off"></label>
      <div class="chips3">${D.CHAINS.filter((c) => !c.home).map((c) => `<button data-fc="${c.key}">${ico(c.logo, 'xs')}${esc(c.name)}</button>`).join('')}</div>
      <div id="f-out"><h3 class="sub">Moving most in 24h</h3><div class="flist">${moving.map(row).join('')}</div></div>`;
    return { html, title: 'Find your coin', after() {
      let chain = '';
      const paint = () => { const q = $('#f-q').value.trim().toLowerCase(); if (!q && !chain) { $('#f-out').innerHTML = `<h3 class="sub">Moving most in 24h</h3><div class="flist">${moving.map(row).join('')}</div>`; return; }
        const ls = D.CTOK.filter((p) => (!chain || p.chain === chain) && (!q || (p.follows + ' ' + p.name + ' ' + p.sym).toLowerCase().includes(q)));
        $('#f-out').innerHTML = `<h3 class="sub">${ls.length} coin${ls.length === 1 ? '' : 's'}${chain ? ' on ' + esc(chainOf(chain).name) : ''}</h3><div class="flist">${ls.length ? ls.map(row).join('') : `<p class="empty card pad">No Pair token follows that coin yet.</p>`}</div>`; };
      $('#f-q').oninput = paint;
      $$('[data-fc]').forEach((b) => b.onclick = () => { chain = chain === b.dataset.fc ? '' : b.dataset.fc; $$('[data-fc]').forEach((x) => x.classList.toggle('on', x.dataset.fc === chain)); paint(); });
    } };
  }

  // ================================================================ pairs
  function pairs(_, qs) {
    let chain = qs.get('chain') || 'base'; if (!chainOf(chain)) chain = 'base';
    const html = `<div id="p-head"></div><div class="tabsbar"><div id="p-tabs">${chainTabs(chain, '')}</div><label class="sinp sm">${I.search}<input id="p-q" placeholder="Filter: ${esc(chainOf(chain).name)} pairs"></label></div><div class="card table" id="p-table"></div><p class="foot" id="p-foot"></p>`;
    function paint() {
      const ch = chainOf(chain), q = ($('#p-q').value || '').trim().toLowerCase(), base = ch.home;
      $('#p-head').innerHTML = head('Pairs', base ? 'Base tokens your coin can trade against directly in its Uniswap v4 pool.' : `Pair tokens that follow ${esc(ch.name)} coins on Base. Each one is priced by an oracle and trades against ETH in its own Uniswap v4 pool.`);
      $('#p-q').placeholder = `Filter: ${ch.name} pairs`;
      const ls = D.pairsOf(chain).filter((p) => !q || (p.sym + ' ' + p.name + ' ' + (p.contract || '')).toLowerCase().includes(q));
      $('#p-table').innerHTML = base
        ? `<div class="thead pg"><span>Token</span><span class="r">Price</span><span class="r">Liquidity</span><span>Contract</span><span></span></div>${ls.map((p) => `<div class="trow pg"><span class="tcoin">${pairIco(p)}<span><b>${esc(p.sym)}${p.native ? ' <em class="badge">Native</em>' : ''}</b><small>${esc(p.name)}</small></span></span><span class="num r">$${price(D.priceUsd(p))}</span><span class="num r">${usd(p.liqUsd)}</span><span>${p.contract ? `<button class="chip num" data-copy="${p.contract}">${short(p.contract)} ${I.copy}</button>` : '<span class="mute">–</span>'}</span><span class="r"><a class="btn sm" href="/launch?pair=${encodeURIComponent(p.sym)}">Pair</a></span></div>`).join('')}`
        : `<div class="thead pg ct"><span>Pair token</span><span class="r">Price</span><span>Contract</span><span></span></div>${ls.map((p) => `<div class="trow pg ct"><span class="tcoin">${pairIco(p)}<span><b>${esc(p.sym)}</b><small>Follows ${esc(p.follows)}</small></span></span><span class="num r">$${price(D.priceUsd(p))}</span><span class="mute small">Pool opens with the first launch</span><span class="r"><a class="btn sm" href="/launch?pair=${encodeURIComponent(p.sym)}">Pair</a></span></div>`).join('')}`;
      $('#p-foot').textContent = base ? 'ETH first, then every Base token trading in a DEX pool with at least $1k of liquidity, deepest first. Coins paired here pay the 1% launch pool fee and nothing else.' : `Each Pair token pool opens on demand, with the first coin launched against it. Coins paired here pay the 1% launch pool fee, and buyers also pay the Pair token pool's 1.5% on the way in.`;
    }
    return { html, title: 'Pairs', after() {
      paint(); $('#p-q').oninput = paint;
      $$('#p-tabs [data-chain]').forEach((b) => b.onclick = () => { chain = b.dataset.chain; history.replaceState(null, '', '/pairs?chain=' + chain); $$('#p-tabs [data-chain]').forEach((x) => x.classList.toggle('on', x === b)); $('#p-q').value = ''; paint(); });
    } };
  }

  // ================================================================ rotations
  const RO = { chain: 'all', tf: '24h' };
  function rotations() {
    const html = `${head('Rotations', `Every cross-chain pair ranked by how its coin is moving against ETH, with the coins launched against it on ${esc(B)}.`)}
      <div class="tabsbar"><div id="r-tabs">${chainTabs(RO.chain, 'All chains')}</div><div class="seg" id="r-tf">${['1h', '6h', '24h'].map((t) => `<button data-tf="${t}" class="${RO.tf === t ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <div class="rgrid" id="r-chains"></div><div class="card table" id="r-table"></div>`;
    function paint() {
      const med = (xs) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
      $('#r-chains').innerHTML = D.CHAINS.filter((c) => !c.home).map((c) => { const m = med(D.CTOK.filter((p) => p.chain === c.key).map((p) => p.chg[RO.tf])); return `<div class="card rc ${RO.chain === c.key ? 'on' : ''}">${ico(c.logo, 'xs')}<span>${esc(c.name)}</span><b class="${m > 0 ? 'up' : m < 0 ? 'dn' : ''}">${pct(m)}</b><small>Median against ETH</small></div>`; }).join('');
      const ls = D.CTOK.filter((p) => (RO.chain === 'all' || p.chain === RO.chain) && S.coins.some((c) => c.pair.sym === p.sym)).sort((a, b) => b.chg[RO.tf] - a.chg[RO.tf]);
      $('#r-table').innerHTML = `<div class="thead ro"><span>Pair</span><span class="r">Against ETH</span><span>Coins on ${esc(B)}</span></div>${ls.length ? '' : `<p class="empty">No coin is paired with a ${RO.chain === 'all' ? 'Pair token' : esc(chainOf(RO.chain).name) + ' Pair token'} yet.</p>`}${ls.map((p) => { const cs = S.coins.filter((c) => c.pair.sym === p.sym); return `<a class="trow ro" href="/pairs?chain=${p.chain}"><span class="tcoin">${pairIco(p)}<span><b>${esc(p.sym)} ${ico(chainOf(p.chain).logo, 'xxs')}</b></span></span>${chg(p.chg[RO.tf])}<span class="stack">${cs.length ? cs.map((c) => ico(c.logo, 'sm')).join('') : '<span class="mute">–</span>'}</span></a>`; }).join('')}`;
    }
    return { html, title: 'Rotations', after() {
      paint();
      $$('#r-tabs [data-chain]').forEach((b) => b.onclick = () => { RO.chain = b.dataset.chain; $$('#r-tabs [data-chain]').forEach((x) => x.classList.toggle('on', x === b)); paint(); });
      $$('#r-tf [data-tf]').forEach((b) => b.onclick = () => { RO.tf = b.dataset.tf; $$('#r-tf [data-tf]').forEach((x) => x.classList.toggle('on', x === b)); paint(); });
    } };
  }

  // ================================================================ the platform token burns
  function burn() {
    const tr = S.treasury, share = tr.burnt / C.supply * 100;
    const txChip = (label) => `<span class="chip num">${label}${PV() ? '' : ''}</span>`;
    const html = `${head(`$${esc(T)} burns`, `Half of the fees ${esc(B)} earns buys $${esc(T)} from its pool, and every token bought goes to the dead address. Each round is two transactions you can open on Base.`)}
      <section class="kpis k4 big">${kpi('Burnt', fmtNum(tr.burnt), '$' + esc(T))}${kpi('Share of supply', share.toFixed(1) + '%', 'of ' + fmtNum(C.supply))}${kpi('Spent on buybacks', +tr.spentEth.toFixed(2), 'ETH')}${kpi('Rounds', S.rounds.length, 'buyback and burn')}</section>
      <div class="bar"><i style="width:${Math.min(100, share * 4).toFixed(1)}%"></i></div>
      <div class="card pad"><h3 class="ch">Every round${PV() ? ' <span class="tag">sample</span>' : ''}</h3>${S.rounds.length ? '' : '<p class="note">No buyback rounds yet. They start once $' + esc(T) + ' is live and the treasury has fees to spend.</p>'}${S.rounds.map((r) => `<div class="lrow stk"><div><b>${fmtNum(r.sky)} $${esc(T)}</b><small>${when(r.at)} · bought with ${+r.eth.toFixed(2)} ETH</small></div><div class="chips">${Array(r.legs).fill(txChip('Buyback')).join('')}${txChip('Burn')}</div></div>`).join('')}</div>
      <p class="foot">Burnt tokens sit at 0x…dEaD, an address nobody holds a key for. <a href="${S.coins.find((c) => c.official) ? coinUrl(S.coins.find((c) => c.official)) : '/explore'}">Trade $${esc(T)}</a></p>`;
    return { html, title: `$${T} burns` };
  }

  // ================================================================ treasury
  function treasury() {
    const tr = S.treasury, share = tr.burnt / C.supply * 100;
    const amt = (n) => n >= 1000 ? fmtNum(n) : +n.toPrecision(4);
    const html = `${head('Treasury', `${esc(B)} takes 0.5% of every coin trade. It lands here, and half of it buys $${esc(T)} from its pool and burns it. Every claim, buyback and burn is a transaction on Base.`)}
      <section class="kpis k4">${kpi('Treasury balance', tr.balanceEth.toFixed(4) + ' ETH', usdFull(tr.balanceEth * S.ethUsd))}${kpi('Revenue claimed', tr.claimedEth.toFixed(4) + ' ETH', tr.otherTokens ? `plus ${tr.otherTokens} token${tr.otherTokens > 1 ? 's' : ''} from coins with other pairs` : '')}${kpi('Spent on buybacks', +tr.spentEth.toFixed(2) + ' ETH', S.rounds.length + ' rounds')}${kpi(`$${esc(T)} burnt`, share.toFixed(2) + '%', `${(tr.burnt / 1e6).toFixed(2)}M of 1B · <a href="/burn">details</a>`)}</section>
      <div class="tgrid">
        <div class="card pad"><h3 class="ch">Revenue in</h3>${S.claims.length ? '' : '<p class="note">No fees claimed yet.</p>'}${S.claims.map((c) => `<div class="lrow"><div><b>${amt(c.amount)} ${esc(c.sym)}</b><small>${ago(c.at)}</small></div><span class="chip num">Claim${PV() ? '' : ''}</span></div>`).join('')}</div>
        <div class="tcol"><div class="card pad"><h3 class="ch">Buybacks and burns</h3>${S.rounds.length ? '' : '<p class="note">No buybacks yet.</p>'}${S.rounds.map((r) => `<div class="lrow stk"><div><b>${(r.sky / 1e6).toFixed(2)}M $${esc(T)}</b><small>${ago(r.at)} · ${+r.eth.toFixed(2)} ETH</small></div><div class="chips"><span class="chip">Buy</span><span class="chip">Burn</span></div></div>`).join('')}</div>
          <div class="card pad"><h3 class="ch">Tokens held</h3>${tr.held.length ? tr.held.map((h) => `<div class="lrow"><div><b>${amt(h.amount)} ${esc(h.sym)}</b><small>fees from coins paired with ${esc(h.sym)}</small></div><span class="chip">Token</span></div>`).join('') : '<p class="mute small">Only ETH so far.</p>'}</div></div>
      </div>
      <p class="foot">${C.contracts.treasury ? `Treasury address <a href="${explorer('address', C.contracts.treasury)}" target="_blank" rel="noopener">${short(C.contracts.treasury)}</a>.` : 'The treasury address is set at deployment.'} Fees arrive from the Uniswap v4 pool manager when they are claimed from the fee vault.${PV() ? ' The figures above are sample data.' : ''}</p>`;
    return { html, title: 'Treasury' };
  }

  // ================================================================ launch
  const LF = { name: '', symbol: '', desc: '', x: '', tg: '', web: '', first: '', fee: 0, image: '', chain: 'base', pair: 'ETH', q: '' };
  function launch(_, qs) {
    const want = qs.get('pair'); if (want && D.pairOf(want)) { LF.pair = want; LF.chain = D.pairOf(want).chain; }
    const moving = [...D.CTOK].sort((a, b) => b.chg['24h'] - a.chg['24h'])[0];
    const html = `${head('Launch a coin', 'Your coin launches on Base in a Uniswap v4 pool. Pair it with ETH, a Base token, or a coin from another chain.')}
      <div class="lgrid">
        <div class="card pad lform"><h3 class="ch">Your coin</h3>
          <div class="lrow1"><label class="img" id="l-imgbox"><input type="file" accept="image/*" id="l-img" hidden><span id="l-imgin">${I.up}<b>Image</b><small>Square works best</small></span></label>
            <div class="col"><label class="fl">Name</label><input class="inp" id="l-name" maxlength="32" placeholder="Night Owl" value="${esc(LF.name)}"><label class="fl">Ticker</label><input class="inp" id="l-sym" maxlength="10" placeholder="OWL" value="${esc(LF.symbol)}"></div></div>
          <label class="fl">Description</label><textarea class="inp" id="l-desc" rows="3" maxlength="256" placeholder="What your coin is about">${esc(LF.desc)}</textarea>
          <div class="two"><div><label class="fl">X <span>optional</span></label><input class="inp" id="l-x" placeholder="https://x.com/" value="${esc(LF.x)}"></div><div><label class="fl">Telegram <span>optional</span></label><input class="inp" id="l-tg" placeholder="https://t.me/" value="${esc(LF.tg)}"></div></div>
          <label class="fl">Website <span>optional</span></label><input class="inp" id="l-web" placeholder="https://" value="${esc(LF.web)}">
          <label class="fl">First buy <span>optional, in ETH</span></label><input class="inp" id="l-first" inputmode="decimal" placeholder="0.0" value="${esc(LF.first)}">
          <label class="fl">Creator fee <span>on top of the 1% trading fee, paid to you</span></label>
          <div class="seg full" id="l-fee">${C.fees.creatorOptions.map((b) => `<button data-fee="${b}" class="${LF.fee === b ? 'on' : ''}">${b / 100}%</button>`).join('')}</div>
          <button class="btn pri lg full" id="l-go">Review launch</button>
        </div>
        <div class="card pad lpair"><h3 class="ch">Pair with</h3>
          <div class="mv"><div class="mvh"><span>Moving now</span><span>24h against ETH</span></div><button class="mvc" data-pick="${esc(moving.sym)}">${pairIco(moving)}<span><b>${esc(moving.follows)}</b><small>${esc(chainOf(moving.chain).name)}</small></span>${chg(moving.chg['24h'])}</button></div>
          <div class="cgrid" id="l-chains">${D.CHAINS.map((c) => `<button data-lc="${c.key}" class="${LF.chain === c.key ? 'on' : ''}">${ico(c.logo, 'xs')}<span>${esc(c.name)}</span></button>`).join('')}</div>
          <label class="sinp">${I.search}<input id="l-q" placeholder="" autocomplete="off"></label>
          <div id="l-list"></div><div id="l-sum"></div>
        </div>
      </div>`;
    function paintList() {
      const ch = chainOf(LF.chain), q = LF.q.toLowerCase();
      $('#l-q').placeholder = ch.home ? 'Search Base tokens or paste an address' : `Search ${ch.name} coins`;
      const ls = D.pairsOf(LF.chain).filter((p) => !q || (p.sym + ' ' + p.name + ' ' + (p.contract || '') + ' ' + (p.follows || '')).toLowerCase().includes(q));
      $('#l-list').innerHTML = `<div class="lh"><span>${ch.home ? 'ETH and the deepest Base tokens' : `Pair tokens that follow ${esc(ch.name)} coins`}</span><span>${ch.home ? 'Liquidity' : '24h'}</span></div><div class="plist">${ls.map((p) => `<button class="prow ${LF.pair === p.sym ? 'on' : ''}" data-pick="${esc(p.sym)}">${pairIco(p)}<span class="pn"><b>${esc(p.sym)}${p.native ? ' <em class="badge">Native</em>' : ''}</b><small>${esc(p.kind === 'ctoken' ? 'Follows ' + p.follows : p.name)}${p.contract ? ' · ' + short(p.contract) : ''}</small></span><span class="num">$${price(D.priceUsd(p))}</span>${ch.home ? `<span class="num mute">${usd(p.liqUsd)}</span>` : chg(p.chg['24h'])}${LF.pair === p.sym ? `<i class="ok">${I.check}</i>` : '<i class="ok"></i>'}</button>`).join('')}</div>`;
      $$('#l-list [data-pick]').forEach((b) => b.onclick = () => pick(b.dataset.pick));
      paintSum();
    }
    function paintSum() {
      const p = D.pairOf(LF.pair), ct = p.kind === 'ctoken', sym = (LF.symbol || 'COIN').toUpperCase();
      $('#l-sum').innerHTML = `<div class="sum"><div class="sumh"><span class="duo">${LF.image ? `<span class="ico"><img src="${esc(LF.image)}" alt=""></span>` : '<span class="ico q">?</span>'}${pairIco(p)}</span><b>${esc(sym)} / ${esc(p.sym)}</b></div>
        <div class="kv"><span>Pair type</span><b>${p.native ? 'ETH, traded directly' : ct ? `Pair token following ${esc(p.follows)} on ${esc(chainOf(p.chain).name)}` : 'Base token, traded directly'}</b></div>
        <div class="kv"><span>${esc(p.sym)} price now</span><b>$${price(D.priceUsd(p))}</b></div>
        <div class="kv"><span>Trading fee</span><b>${(C.fees.baseBps + LF.fee) / 100}%${ct ? ` + ${C.fees.pairTokenBps / 100}% Pair token pool` : ''}</b></div>
        ${LF.fee ? `<div class="kv"><span>To you</span><b>${(C.fees.creatorBaseBps + LF.fee) / 100}% of every trade</b></div>` : ''}
        <div class="kv"><span>Traders pay with</span><b>ETH</b></div></div>`;
    }
    function pick(sym) { const p = D.pairOf(sym); if (!p) return; LF.pair = sym; LF.chain = p.chain; $$('#l-chains [data-lc]').forEach((x) => x.classList.toggle('on', x.dataset.lc === LF.chain)); paintList(); }
    return { html, title: 'Launch a coin', after() {
      paintList();
      const bind = (id, k) => { const el = $(id); el.oninput = () => { LF[k] = el.value; if (k === 'symbol') paintSum(); }; };
      bind('#l-name', 'name'); bind('#l-sym', 'symbol'); bind('#l-desc', 'desc'); bind('#l-x', 'x'); bind('#l-tg', 'tg'); bind('#l-web', 'web'); bind('#l-first', 'first');
      $('#l-q').oninput = (e) => { LF.q = e.target.value.trim(); paintList(); };
      $$('#l-chains [data-lc]').forEach((b) => b.onclick = () => { LF.chain = b.dataset.lc; LF.q = ''; $('#l-q').value = ''; $$('#l-chains [data-lc]').forEach((x) => x.classList.toggle('on', x === b)); const first = D.pairsOf(LF.chain)[0]; if (D.pairOf(LF.pair).chain !== LF.chain && first) LF.pair = first.sym; paintList(); });
      $$('.mv [data-pick]').forEach((b) => b.onclick = () => pick(b.dataset.pick));
      $$('#l-fee [data-fee]').forEach((b) => b.onclick = () => { LF.fee = Number(b.dataset.fee); $$('#l-fee [data-fee]').forEach((x) => x.classList.toggle('on', x === b)); paintSum(); });
      if (LF.image) $('#l-imgin').innerHTML = `<img src="${esc(LF.image)}" alt="">`;
      $('#l-img').onchange = (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 5e6) return toast('Images up to 5 MB', 'err'); const r = new FileReader(); r.onload = () => { LF.image = r.result; $('#l-imgin').innerHTML = `<img src="${LF.image}" alt="">`; paintSum(); }; r.readAsDataURL(f); };
      $('#l-go').onclick = () => {
        if (!LF.name.trim() || !LF.symbol.trim()) return toast('Name and ticker first', 'err');
        if (!LF.image) return toast('Add an image', 'err');
        if (PV()) return toast('Launching opens when the contracts are live on Base.', 'err');
        const pr = D.pairOf(LF.pair);
        if (!pr || !pr.native) return toast(pr && pr.kind === 'ctoken' ? 'Pair tokens open with the price service. Launch with ETH for now.' : 'Base token pairs open next. Launch with ETH for now.', 'err');
        if (LF.first && !(parseFloat(LF.first) >= 0)) return toast('First buy must be a number of ETH', 'err');
        const go = $('#l-go'); go.disabled = true; go.textContent = 'Launching…';
        window.CHAIN.launch(LF).then(async (token) => {
          toast('Launched', 'ok'); Object.assign(LF, { name: '', symbol: '', desc: '', x: '', tg: '', web: '', first: '', image: '' });
          await D.reload(); U.go(token ? '/coin/' + token : '/explore');
        }).catch((e) => { toast(window.CHAIN.errText(e), 'err'); go.disabled = false; go.textContent = 'Review launch'; });
      };
    } };
  }

  // ================================================================ creator dashboard and portfolio
  function creator() {
    const mine = W.address ? S.coins.filter((c) => c.creator.toLowerCase() === W.address.toLowerCase()) : [];
    const body = !W.address ? connectCard('Connect the wallet you launched with.')
      : mine.length ? `<div class="card pad"><h3 class="ch">Your coins</h3>${mine.map((c) => `<div class="lrow"><a class="tcoin" href="${coinUrl(c)}">${duo(c)}<span><b>${pairLabel(c)}</b><small>${usd(c.mcapUsd)} market cap · ${usd(c.vol24)} 24h volume</small></span></a><div class="chips"><span class="chip num" data-cf="${c.poolId}">…</span><button class="btn sm pri" data-claim="${c.poolId}" disabled>Claim</button></div></div>`).join('')}</div>`
      : `<div class="card pad cc"><p>No coins launched from ${short(W.address)} yet.</p><a class="btn pri lg full" href="/launch">Launch a coin</a></div>`;
    const after = () => {
      bindConnect(); if (PV() || !W.address) return;
      for (const c of mine) window.CHAIN.claimable(c.poolId, W.address).then((v) => { const n = +window.ethers.formatUnits(v, c.pair.decimals || 18); $(`[data-cf="${c.poolId}"]`).textContent = `${n > 0 ? n.toPrecision(4) : '0'} ${c.pair.sym}`; const b = $(`[data-claim="${c.poolId}"]`); b.disabled = !(v > 0n); }).catch(() => {});
      $$('[data-claim]').forEach((b) => b.onclick = async () => { b.disabled = true; try { await window.CHAIN.claim(b.dataset.claim); toast('Claimed', 'ok'); U.route(); } catch (e) { toast(window.CHAIN.errText(e), 'err'); b.disabled = false; } });
    };
    return { html: head('Creator dashboard', `Every coin you launched on ${esc(B)}, what it is doing and the fees waiting for you, claimable in one go.`) + body, title: 'Creator dashboard', after };
  }
  function portfolio() {
    const body = !W.address ? connectCard(`Connect a wallet to see its ${esc(B)} coins.`) : `<div id="pf"><div class="card pad cc"><p>Reading ${short(W.address)}…</p></div></div>`;
    const after = async () => {
      bindConnect(); if (!W.address) return;
      if (PV()) { $('#pf').innerHTML = `<div class="card pad cc"><p>No ${esc(B)} coins in ${short(W.address)} yet.</p><a class="btn pri lg full" href="/explore">Explore coins</a></div>`; return; }
      const held = (await Promise.all(S.coins.map(async (c) => { try { return { c, n: +window.ethers.formatUnits(await window.CHAIN.balance(c.addr, W.address), 18) }; } catch (e) { return { c, n: 0 }; } }))).filter((x) => x.n > 0);
      const total = held.reduce((a, x) => a + x.n * x.c.mcapUsd / C.supply, 0);
      $('#pf').innerHTML = held.length ? `<section class="kpis k4">${kpi('Worth now', usd(total))}${kpi('Coins', held.length)}</section><div class="card pad">${held.map(({ c, n }) => `<div class="lrow"><a class="tcoin" href="${coinUrl(c)}">${duo(c)}<span><b>${pairLabel(c)}</b><small>${fmtNum(n)} ${esc(c.symbol)}</small></span></a><div style="text-align:right"><b>${usd(n * c.mcapUsd / C.supply)}</b><small>${chg(c.c24)}</small></div></div>`).join('')}</div>`
        : `<div class="card pad cc"><p>No ${esc(B)} coins in ${short(W.address)} yet.</p><a class="btn pri lg full" href="/explore">Explore coins</a></div>`;
    };
    return { html: head('Portfolio', `Every ${esc(B)} coin in your wallet, what it's worth right now and how it moved today.`) + body, title: 'Portfolio', after };
  }

  // ================================================================ the coin page
  const CP = { unit: 'USD', tf: 300, side: 'b' };
  function coin([a]) {
    const c = D.coin(a); if (!c) return notfound();
    const p = c.pair, pUsd = D.priceUsd(p), px = c.mcapUsd / C.supply, vsPair = c.c24 - (p.chg ? p.chg['24h'] : 0);
    const watched = (() => { try { return JSON.parse(localStorage.getItem('watch') || '[]').includes(c.addr); } catch (e) { return false; } })();
    const holdersRows = c.top.map(([who, label, share], i) => `<div class="hrow"><span class="mute">${i + 1}</span><span class="hw"><span class="chip num">${who === 'pool' ? short(c.poolId) : short(who)}</span>${label ? `<em class="badge">${esc(label)}</em>` : ''}</span><span class="hbar"><i style="width:${(share / c.top[0][2] * 100).toFixed(1)}%"></i></span><b class="num">${share.toFixed(2)}%</b></div>`).join('');
    const tradesRows = c.trades.slice(0, 25).map((t) => `<div class="xrow"><b class="${t.buy ? 'up' : 'dn'}">${t.buy ? 'Buy' : 'Sell'}</b><span class="num">${U.compact(t.coin)}</span><span class="num">${+t.pair.toPrecision(4)}</span><span class="num">$${t.usd >= 100 ? fmtNum(t.usd) : t.usd.toFixed(2)}</span><span class="r mute">${ago(t.at)}</span></div>`).join('');
    const html = `<div class="cp">
      <div class="cph">${ico(c.logo, 'xxl')}<div><h1>${esc(c.name)}</h1><div class="cpchips"><b>${pairLabel(c)}</b><button class="chip num" data-copy="${c.addr}">${short(c.addr)}</button><a class="chip" href="${explorer('token', c.addr)}" target="_blank" rel="noopener">${esc(C.chain.explorerName)} ↗</a><span class="mute">Launched ${ago(c.createdAt)}</span><button class="chip" id="c-watch">${watched ? '★ Watching' : '☆ Watch'}</button></div></div></div>
      <div class="cpst"><div><span>Price</span><b>$${px >= 1 ? price(px) : px.toFixed(Math.min(14, Math.ceil(-Math.log10(px)) + 2))}</b></div><div><span>Market cap</span><b>${usd(c.mcapUsd)}</b></div><div><span>24h trades</span><b>${c.trades24}</b></div><div><span>Holders</span><b>${c.holders}</b></div><div><span>24h volume</span><b>${usd(c.vol24)}</b></div><div><span>24h</span>${chg(c.c24)}</div></div>
      ${p.native ? '' : `<div class="card pad vs"><span>24h, against ${esc(p.sym)}</span>${chg(vsPair)}</div>`}
      <div class="cpg"><div class="cpm">
        <div class="card chartc"><div class="cbar"><div class="seg sm" id="c-unit">${['USD', p.sym].map((u) => `<button data-u="${esc(u)}" class="${CP.unit === u ? 'on' : ''}">${esc(u)}</button>`).join('')}</div><div class="seg sm" id="c-tf">${[[60, '1m'], [300, '5m'], [900, '15m'], [3600, '1h'], [14400, '4h'], [86400, '1D']].map(([s, l]) => `<button data-tf="${s}" class="${CP.tf === s ? 'on' : ''}">${l}</button>`).join('')}</div></div><div class="ohlc" id="c-ohlc"></div><div class="chart" id="c-chart"></div></div>
        <div class="card pad"><h3 class="ch">Trades</h3><div class="xrow xh"><span>Side</span><span>${esc(c.symbol)}</span><span>${esc(p.sym)}</span><span>USD</span><span class="r">When</span></div>${tradesRows}</div>
        <div class="card pad"><h3 class="ch">Top holders</h3>${holdersRows}</div>
      </div>
      <aside class="cps">
        <div class="card pad trade"><div class="seg full side" id="c-side"><button data-side="b" class="${CP.side === 'b' ? 'on' : ''}">Buy</button><button data-side="s" class="${CP.side === 's' ? 'on' : ''}">Sell</button></div>
          <label class="fl">You pay</label><div class="tin"><input id="c-amt" inputmode="decimal" placeholder="0.0"><span id="c-paysym">${CP.side === 'b' ? 'ETH' : esc(c.symbol)}</span></div>
          <div class="qchips" id="c-q"></div>
          <div class="kv"><span>You receive about</span><b id="c-recv">–</b></div>
          <button class="btn pri lg full" id="c-go">${PV() ? 'Trading opens when the contracts are live' : W.address ? (CP.side === 'b' ? 'Buy $' : 'Sell $') + esc(c.symbol) : 'Connect a wallet to trade'}</button>
          <p class="note">${totalFee(c)}% pool fee, ${creatorCut(c)}% of it to the creator. Up to 5% price movement allowed.</p></div>
        <div class="card pad"><h3 class="ch">Pair flow</h3><b class="bignum">${fmtNum(c.pairFlow.inUsd / pUsd, pUsd > 100 ? 3 : 0)} ${esc(p.sym)}</b><small class="mute">$${fmtNum(c.pairFlow.inUsd)} brought in by ${c.pairFlow.buys} buys</small>
          <div class="kv"><span>Taken out by sells</span><b>${fmtNum(c.pairFlow.outUsd / pUsd, pUsd > 100 ? 3 : 0)} ${esc(p.sym)}</b></div><div class="kv"><span>Held in the pool</span><b>${fmtNum(c.pairFlow.heldUsd / pUsd, pUsd > 100 ? 4 : 0)} ${esc(p.sym)} (${usdFull(c.pairFlow.heldUsd)})</b></div>
          <p class="note">Every buy of ${esc(c.symbol)} pays ${esc(p.sym)} into its pool, counted here since launch.</p></div>
        <div class="card pad"><h3 class="ch">Your position</h3><div id="c-pos">${W.address ? `<p class="note">${short(W.address)} holds no ${esc(c.symbol)} yet.</p>` : `<p class="note">Connect a wallet to see how much of this coin you hold.</p><button class="btn pri full" data-connect>Connect wallet</button>`}</div></div>
        <div class="card pad checks"><h3 class="ch">Checks</h3>
          <div class="ck ok"><i>${I.check}</i><div><b>Source published</b><small>The coin's contract source is in the repository, and is verified on ${esc(C.chain.explorerName)} at deployment.</small></div><a class="chip sm" href="/code">Code ↗</a></div>
          <div class="ck warn"><i>!</i><div><b>Liquidity in the locker</b><small>The launch position is held by the launchpad's locker. It is not burnt: the protocol owner can withdraw it.</small></div><a class="chip sm" href="/docs/risks">Risks ↗</a></div>
          <div class="ck ok"><i>${I.check}</i><div><b>Fixed supply</b><small>${fmtNum(C.supply)} tokens minted once, with no mint function, tax or blacklist.</small></div></div>
          <div class="ck ok"><i>${I.check}</i><div><b>Fees fixed at ${totalFee(c)}%</b><small>1%${c.creatorFeeBps ? ` plus the creator's ${c.creatorFeeBps / 100}%` : ''}, set at launch and impossible to change.</small></div></div></div>
        <div class="card pad"><h3 class="ch">Creator</h3><div class="kv"><span>Wallet</span><b class="chip num">${short(c.creator)}</b></div><div class="kv"><span>Coins launched</span><b>${S.coins.filter((x) => x.creator === c.creator).length}</b></div><div class="kv"><span>First launch</span><b>${ago(c.createdAt)}</b></div></div>
        <div class="card pad"><h3 class="ch">Graduation</h3><div class="bar"><i style="width:${(c.graduation * 100).toFixed(1)}%"></i></div><p class="note">${c.graduated ? 'Graduated. The launch range stays in the pool for good, so the spawn price is a floor.' : `${(c.graduation * 100).toFixed(0)}% of the way. The coin graduates when its pool holds about ${C.graduateEth} ETH worth of ${esc(p.sym)}.`}</p></div>
        <div class="card pad"><h3 class="ch">Creator fees</h3><div class="kv"><span>Waiting to be claimed</span><b>${(c.creatorFeesUsd / pUsd).toPrecision(4)} ${esc(p.sym)}</b></div><div class="kv"><span>Paid to</span><b class="chip num">${short(c.creator)}</b></div><p class="note">${creatorCut(c)}% of every trade, in ${esc(p.sym)}, collected for the creator.</p></div>
        <div class="card pad"><h3 class="ch">Pool</h3><div class="kv"><span>Pair</span><b>${esc(p.sym)}</b></div><div class="kv"><span>Venue</span><b>Uniswap v4 on Base</b></div><div class="kv"><span>Pool id</span><b class="num">${short(c.poolId)}</b></div><div class="kv"><span>Creator</span><b class="chip num">${short(c.creator)}</b></div></div>
      </aside></div></div>`;
    function chart() {
      const plain = (v) => { if (!(v > 0)) return '0'; const d = Math.min(14, Math.max(2, Math.ceil(-Math.log10(v)) + 2)); return v.toFixed(d); };
      const el = $('#c-chart'); if (!el || !window.LightweightCharts) return;
      el.innerHTML = '';
      const L = LightweightCharts;
      const ch = L.createChart(el, { autoSize: true,
        layout: { background: { color: 'transparent' }, textColor: '#7f9298', fontFamily: 'Geist Mono, ui-monospace, monospace', fontSize: 11, attributionLogo: true },
        grid: { vertLines: { color: 'rgba(255,255,255,.035)' }, horzLines: { color: 'rgba(255,255,255,.035)' } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 2 },
        crosshair: { mode: L.CrosshairMode ? L.CrosshairMode.Normal : 0, vertLine: { color: 'rgba(255,255,255,.2)', labelBackgroundColor: '#16252a' }, horzLine: { color: 'rgba(255,255,255,.2)', labelBackgroundColor: '#16252a' } } });
      const s = ch.addCandlestickSeries({ upColor: '#3fdc8c', downColor: '#ff5c6c', borderVisible: false, wickUpColor: '#3fdc8c', wickDownColor: '#ff5c6c', priceLineColor: 'rgba(63,220,140,.8)', priceLineStyle: 2, priceFormat: { type: 'custom', formatter: plain, minMove: 1e-12 } });
      const vs = ch.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });
      // candles: each one opens where the one before closed, so quiet stretches are flat lines
      const div = CP.unit === 'USD' ? 1 : pUsd, step = CP.tf * 1000, bars = []; let cur = null, prevClose = null;
      for (const [t, m, vol] of c.path) {
        const k = Math.floor(t / step) * step, v = m / C.supply / div;
        if (!cur || cur.k !== k) { if (cur) { bars.push(cur); prevClose = cur.close; } const o = prevClose == null ? v : prevClose; cur = { k, time: k / 1000, open: o, high: Math.max(o, v), low: Math.min(o, v), close: v, vol: 0 }; }
        cur.high = Math.max(cur.high, v); cur.low = Math.min(cur.low, v); cur.close = v; cur.vol += vol || 0;
      }
      if (cur) bars.push(cur);
      s.setData(bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
      vs.setData(bars.map((b) => ({ time: b.time, value: b.vol, color: b.close >= b.open ? 'rgba(63,220,140,.32)' : 'rgba(255,92,108,.32)' })));
      ch.timeScale().fitContent();
      const last = bars[bars.length - 1];
      const o = (b) => b ? `<span>O <b>${plain(b.open)}</b></span><span>H <b>${plain(b.high)}</b></span><span>L <b>${plain(b.low)}</b></span><span>C <b class="${b.close >= b.open ? 'up' : 'dn'}">${plain(b.close)}</b></span><span class="pin">price in ${esc(CP.unit)}</span>` : '';
      $('#c-ohlc').innerHTML = o(last);
      ch.subscribeCrosshairMove((pp) => { const d = pp && pp.seriesData && pp.seriesData.get(s); $('#c-ohlc').innerHTML = o(d || last); });
    }
    function tradeBox() {
      const buy = CP.side === 'b';
      $('#c-paysym').textContent = buy ? 'ETH' : c.symbol;
      $('#c-q').innerHTML = (buy ? ['0.01', '0.05', '0.1', '0.5'].map((v) => `<button data-v="${v}">${v} ETH</button>`) : ['25', '50', '75', '100'].map((v) => `<button data-p="${v}">${v}%</button>`)).join('');
      $$('#c-q [data-v]').forEach((b) => b.onclick = () => { $('#c-amt').value = b.dataset.v; quote(); });
      let qn = 0;
      const quote = () => { const v = parseFloat($('#c-amt').value); if (!(v > 0)) { $('#c-recv').textContent = '–'; return; }
        if (!PV() && c.live) { const n = ++qn; $('#c-recv').textContent = '…'; window.CHAIN.quote(c, buy, $('#c-amt').value).then((q) => { if (n === qn && q) $('#c-recv').textContent = (buy ? fmtNum(+q.text) + ' ' + c.symbol : (+q.text).toPrecision(4) + ' ETH'); }).catch(() => { if (n === qn) $('#c-recv').textContent = '–'; }); return; }
        const fee = 1 - totalFee(c) / 100 - (p.kind === 'ctoken' ? C.fees.pairTokenBps / 1e4 : 0); $('#c-recv').textContent = buy ? fmtNum(v * S.ethUsd * fee / px) + ' ' + c.symbol : (v * px * fee / S.ethUsd).toPrecision(4) + ' ETH'; };
      $$('#c-q [data-p]').forEach((b) => b.onclick = async () => { if (!W.address) return W.connect(); const bal = await window.CHAIN.balance(c.addr, W.address); const E = window.ethers; $('#c-amt').value = E.formatUnits(bal * BigInt(b.dataset.p) / 100n, 18); quote(); });
      $('#c-amt').oninput = quote; quote();
    }
    return { html, title: c.name, after() {
      bindConnect(); chart(); tradeBox();
      $$('#c-unit [data-u]').forEach((b) => b.onclick = () => { CP.unit = b.dataset.u; $$('#c-unit [data-u]').forEach((x) => x.classList.toggle('on', x === b)); chart(); });
      $$('#c-tf [data-tf]').forEach((b) => b.onclick = () => { CP.tf = Number(b.dataset.tf); $$('#c-tf [data-tf]').forEach((x) => x.classList.toggle('on', x === b)); chart(); });
      $$('#c-side [data-side]').forEach((b) => b.onclick = () => { CP.side = b.dataset.side; $$('#c-side [data-side]').forEach((x) => x.classList.toggle('on', x === b)); tradeBox(); });
      $('#c-go').onclick = async () => {
        if (PV()) return toast('Trading opens when the contracts are live on Base.', 'err');
        if (!W.address) return W.connect();
        const v = $('#c-amt').value; if (!(parseFloat(v) > 0)) return toast('Enter an amount', 'err');
        const go = $('#c-go'), label = go.textContent; go.disabled = true;
        try { await window.CHAIN.swap(c, CP.side === 'b', v, 500); toast(CP.side === 'b' ? 'Bought' : 'Sold', 'ok'); await D.reload(); U.route(); }
        catch (e) { toast(window.CHAIN.errText(e), 'err'); go.disabled = false; go.textContent = label; }
      };
      if (!PV() && c.live && W.address) window.CHAIN.balance(c.addr, W.address).then((b) => { const n = +window.ethers.formatUnits(b, 18); const el = $('#c-pos'); if (el) el.innerHTML = n > 0 ? `<div class="kv"><span>You hold</span><b>${fmtNum(n)} ${esc(c.symbol)}</b></div><div class="kv"><span>Worth about</span><b>${usd(n * c.mcapUsd / C.supply)}</b></div><div class="kv"><span>Share of supply</span><b>${(n / C.supply * 100).toFixed(3)}%</b></div>` : `<p class="note">${short(W.address)} holds no ${esc(c.symbol)} yet.</p>`; }).catch(() => {});
      $('#c-watch').onclick = (e) => { try { const w = JSON.parse(localStorage.getItem('watch') || '[]'); const i = w.indexOf(c.addr); if (i >= 0) w.splice(i, 1); else w.push(c.addr); localStorage.setItem('watch', JSON.stringify(w)); e.target.textContent = i >= 0 ? '☆ Watch' : '★ Watching'; } catch (err) { /* storage off */ } };
    } };
  }

  function notfound() { return { html: head('Not found', 'Nothing lives at this address. <a href="/explore">Explore coins</a> or <a href="/">go home</a>.'), title: 'Not found' }; }

  window.VIEWS = { home, explore, find, pairs, rotations, burn, treasury, launch, creator, portfolio, coin, notfound };
})();
