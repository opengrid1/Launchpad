/* Cloverpad's own pages over the shared app. Cloverpad pays three quarters of every trading fee to a coin's holders, so
   its pages are built around that: a front page with the coins, what they pay and how paying works; "How it works";
   "Earned", where a wallet sees and claims what its coins paid it; a holders' rewards card on every coin page; and a
   launch form for ETH pairs only. Loaded after the shared views, which it replaces or extends. */
(function () {
  const C = window.CFG, D = window.DATA, U = window.UI, V = window.VIEWS;
  const { $, $$, esc, usd, ago, chg, fmtNum, coinUrl, short, toast, W } = U;
  const S = D.state, B = C.brand, T = C.token;
  const HOLD = 0.75, FEE = C.fees.baseBps / 1e4; // the holders' share of each fee, and the fee
  const PV = () => D.preview();
  const FRONT = { tab: 'top', q: '', shown: 24 };
  const pic = (c, cls) => `<span class="${cls}">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy">` : `<i>${esc((c.symbol || '?').slice(0, 2))}</i>`}</span>`;
  const paid24 = (c) => (c.vol24 || 0) * FEE * HOLD; // what a coin's holders earned from the last day's trading
  const eth = (wei, d = 5) => { const n = Number(window.ethers.formatEther(wei)); return (n === 0 ? '0' : n < 1e-5 ? n.toExponential(2) : String(+n.toFixed(d))) + ' ETH'; };

  // every coin on Cloverpad pays the plain fee: sample coins lose the creator fee the shared samples carry
  const load = D.load;
  D.load = async (...a) => { const s = await load(...a); for (const c of s.coins) c.creatorFeeBps = 0; return s; };

  // ---- the chain: a coin's rewards distributor
  const RW_ABI = ['function earned(address) view returns (uint256)', 'function claim() returns (uint256)', 'function pull()', 'function pendingInVault() view returns (uint256)',
    'function totalReceived() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function totalClaimed() view returns (uint256)', 'function remainingStream() view returns (uint256)', 'function periodFinish() view returns (uint64)'];
  const provider = async () => { const E = await window.CHAIN.load(); return new E.JsonRpcProvider(C.chain.rpc, C.chain.id, { staticNetwork: true }); };
  const rwCache = {};
  async function rewards(token, runner) {
    const E = await window.CHAIN.load(), p = runner || await provider();
    if (!rwCache[token]) rwCache[token] = await new E.Contract(C.contracts.factory, ['function rewardsOf(address) view returns (address)'], await provider()).rewardsOf(token);
    return new E.Contract(rwCache[token], RW_ABI, p);
  }
  async function signer() {
    const E = await window.CHAIN.load();
    if (!window.ethereum) throw new Error('No wallet found. Open this page in a wallet app or install one.');
    if (!W.address) await W.connect();
    const net = await new E.BrowserProvider(window.ethereum).getNetwork();
    if (Number(net.chainId) !== C.chain.id) await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: C.chain.hex }] });
    return new E.BrowserProvider(window.ethereum).getSigner();
  }
  async function claim(token, btn) {
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Claiming…';
    try { const r = await rewards(token, await signer()); toast('Confirm the claim in your wallet'); await (await r.claim()).wait(); toast('Claimed', 'ok'); U.route(); }
    catch (e) { toast(window.CHAIN.errText(e), 'err'); btn.disabled = false; btn.textContent = label; }
  }

  // fees wait in the vault until someone brings them into the coin's stream; any wallet may do it
  async function startPayout(token, btn) {
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Starting…';
    try { const r = await rewards(token, await signer()); toast('Confirm in your wallet'); await (await r.pull()).wait(); toast('Payout started', 'ok'); U.route(); }
    catch (e) { toast(window.CHAIN.errText(e), 'err'); btn.disabled = false; btn.textContent = label; }
  }

  // ---- shared pieces
  const splitBar = () => `<div class="cl-bar"><i style="flex:${HOLD * 100}"></i><i style="flex:${100 - HOLD * 100}"></i></div><div class="cl-leg"><span><i class="a"></i>Holders ${HOLD * 100}%</span><span><i class="b"></i>${esc(B)} ${100 - HOLD * 100}%</span></div>`;
  // the anti-snipe fee of a coin's first minute: 80% falling in a straight line to 1%
  const decay = () => { const w = 520, h = 220, l = 44, r = 30, t = 34, b = 30, x = (s) => l + s / 60 * (w - l - r), y = (p) => t + (1 - p / 80) * (h - t - b);
    return `<svg class="cl-decay" viewBox="0 0 ${w} ${h}" role="img" aria-label="The fee falls from 80% at launch to 1% after sixty seconds">
      ${[0, 20, 40, 60, 80].map((p) => `<line x1="${l}" x2="${w - r}" y1="${y(p)}" y2="${y(p)}" class="g"/><text x="${l - 8}" y="${y(p) + 4}" text-anchor="end">${p}%</text>`).join('')}
      ${[0, 15, 30, 45, 60].map((s) => `<text x="${x(s)}" y="${h - 8}" text-anchor="middle">${s}s</text>`).join('')}
      <path d="M${x(0)} ${y(80)} L${x(60)} ${y(1)} L${w - r} ${y(1)} L${w - r} ${y(0)} L${x(0)} ${y(0)} Z" class="a"/><path d="M${x(0)} ${y(80)} L${x(60)} ${y(1)} L${w - r} ${y(1)}" class="l"/>
      ${[[0, 80], [30, 40.5], [60, 1]].map(([s, p]) => `<circle cx="${x(s)}" cy="${y(p)}" r="4.5" class="d"/><text x="${x(s) + (s === 60 ? -8 : 10)}" y="${y(p) - 10}" class="v" text-anchor="${s === 60 ? 'end' : 'start'}">${p}%</text>`).join('')}</svg>`; };
  const steps = () => `<div class="cl-steps">
      <div><span class="n">1</span><h3>Every trade pays 1%</h3><p>Buys and sells pay the same fee, in ETH, so volume in either direction pays.</p></div>
      <div><span class="n">2</span><h3>75% goes to holders</h3><p>Three quarters of each fee belong to the people holding the coin, in proportion to what they hold. ${esc(B)} keeps a quarter.</p></div>
      <div><span class="n">3</span><h3>Paid over 24 hours</h3><p>Fees reach holders as a stream over a day, second by second, so the share keeps arriving for as long as you hold.</p></div>
      <div><span class="n">4</span><h3>Claim any time</h3><p>Nothing to stake and nothing to lock. Claim from the coin's page or from Earned, in ETH, straight to your wallet.</p></div></div>`;

  // ---- the front page
  const card = (c) => `<a class="cg-card" href="${coinUrl(c)}">${pic(c, 'cg-pic')}<div class="cg-b"><b>${esc(c.name)}</b><small>$${esc(c.symbol)}${c.official ? ' <em>Official</em>' : ''}</small>
      <dl><div><dt>Market cap</dt><dd>${usd(c.mcapUsd)}</dd></div><div><dt>24h volume</dt><dd>${usd(c.vol24)}</dd></div><div><dt>24h</dt><dd>${chg(c.c24)}</dd></div></dl></div>
      <div class="cg-f"><span>Holders earned, 24h</span><b>${usd(paid24(c))}</b></div></a>`;
  function list() {
    const q = FRONT.q.toLowerCase(), all = S.coins.filter((c) => !q || (c.name + ' ' + c.symbol + ' ' + c.addr).toLowerCase().includes(q));
    const by = { top: (a, b) => b.official - a.official || b.mcapUsd - a.mcapUsd, trending: (a, b) => (b.trades1h || 0) - (a.trades1h || 0) || b.vol24 - a.vol24, new: (a, b) => b.createdAt - a.createdAt, paying: (a, b) => paid24(b) - paid24(a) }[FRONT.tab];
    return all.sort(by);
  }
  const grid = () => { const l = list(); return (l.slice(0, FRONT.shown).map(card).join('') || `<div class="cg-none">${FRONT.q ? 'Nothing matches.' : `No coins yet. Be the first to launch on ${esc(B)}.`}</div>`) + (l.length > FRONT.shown ? '<button class="cg-more" id="cg-more">Show more</button>' : ''); };
  function home() {
    const coins = S.coins, vol = coins.reduce((a, c) => a + c.vol24, 0), earned = coins.reduce((a, c) => a + paid24(c), 0);
    const fresh = [...coins].sort((a, b) => b.createdAt - a.createdAt).slice(0, 12), paying = [...coins].sort((a, b) => paid24(b) - paid24(a)).filter((c) => paid24(c) > 0).slice(0, 10);
    const html = `<div class="cg">
      <section class="cg-hero"><div class="cg-glow" aria-hidden="true"></div><img class="cg-leaf" src="/img/mark.svg?v=3" alt="" aria-hidden="true">
        <div class="cg-hcopy"><span class="cg-eye">Base · Uniswap v4</span>
          <h1>Hold the coin.<br><span>Earn the fees.</span></h1>
          <p>${esc(B)} is the launchpad where ${HOLD * 100}% of every trading fee is paid to the people holding the coin, in ETH. No staking, no lock.</p>
          <div class="cg-acts"><a class="btn pri lg" href="/launch">Launch a coin</a><a class="btn lg" href="/how">How it works</a></div>
          <div class="cg-kpis"><div><span>Coins</span><b>${fmtNum(coins.length)}</b></div><div><span>24h volume</span><b>${usd(vol)}</b></div><div><span>Holders earned, 24h</span><b class="g">${usd(earned)}</b></div></div></div>
        <div class="cg-panel"><div class="cg-big"><b>${HOLD * 100}%</b><span>of every 1% trading fee goes to the coin's holders</span></div>${splitBar()}
          <div class="cg-ex"><small>A 1 ETH buy</small><div><span>Fee</span><b>0.01 ETH</b></div><div><span>To holders</span><b class="g">0.0075 ETH</b></div><div><span>To ${esc(B)}</span><b>0.0025 ETH</b></div></div></div></section>
      ${paying.length ? `<div class="cg-strip"><span class="cg-dot">Paying now</span><div class="cg-rw"><div class="cg-run">${[...paying, ...paying].map((c) => `<a href="${coinUrl(c)}">${pic(c, 'cg-mini')}<b>$${esc(c.symbol)}</b><span>paid holders</span><em>${usd(paid24(c))}</em></a>`).join('')}</div></div></div>` : ''}
      <div class="cg-main"><div>
          <div class="cg-bar2"><div class="cg-tabs">${[['top', 'Top'], ['trending', 'Trending'], ['new', 'New'], ['paying', 'Top paying']].map(([k, l]) => `<button data-ft="${k}" class="${FRONT.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
            <label class="cg-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="cg-q" placeholder="Search by name, ticker or address" value="${esc(FRONT.q)}" autocomplete="off"></label></div>
          <div class="cg-grid" id="cg-grid">${grid()}</div></div>
        <aside class="cg-live"><div class="cg-lh"><b><i></i>Live</b><small>New coins as they launch</small></div>
          ${fresh.map((c) => `<a href="${coinUrl(c)}">${pic(c, 'cg-mini')}<span><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span><span class="r"><small>${ago(c.createdAt)}</small><b>${usd(c.mcapUsd)}</b></span></a>`).join('') || '<p class="cg-none">Nothing yet.</p>'}</aside></div>
      <section class="cl-sec"><div class="cl-sh"><h2>How holding pays</h2><a class="cl-more" href="/how">The whole picture →</a></div>${steps()}</section>
      <section class="cl-sec cl-snipe"><div><h2>Snipers pay the holders</h2>
          <p>A coin's first minute carries an extra fee, on buys and sells alike. It opens at 80% and falls in a straight line to the plain 1% at sixty seconds, and it is shared the same way: ${HOLD * 100}% to holders.</p>
          <p class="mute">The launcher's own first buy, made in the launch transaction, pays the plain 1%.</p></div>${decay()}</section>
      <section class="cl-cta"><img src="/img/mark.svg?v=3" alt=""><div><h2>Launch a coin that pays the people who hold it.</h2><p>One transaction. Its own Uniswap v4 pool, paired with ETH.</p></div><a class="btn pri lg" href="/launch">Launch a coin</a></section>
    </div>`;
    const after = () => {
      const g = () => $('#cg-grid'), more = () => { const m = $('#cg-more'); if (m) m.onclick = () => { FRONT.shown += 24; g().innerHTML = grid(); more(); }; };
      $$('[data-ft]').forEach((b) => b.onclick = () => { FRONT.tab = b.dataset.ft; FRONT.shown = 24; $$('[data-ft]').forEach((x) => x.classList.toggle('on', x === b)); g().innerHTML = grid(); more(); });
      const qi = $('#cg-q'); qi.oninput = () => { FRONT.q = qi.value.trim(); FRONT.shown = 24; g().innerHTML = grid(); more(); };
      more();
    };
    return { html, after, title: 'Hold the coin, earn the fees' };
  }

  // ---- how it works
  function how() {
    const html = `<div class="cl-page"><div class="phead"><h1>How ${esc(B)} works</h1><p>A launchpad on Base where a coin's trading fees are paid to the people holding it.</p></div>
      <section class="cl-sec"><div class="cl-two"><div><h2>Holding is what pays</h2><p>Every trade of a ${esc(B)} coin pays a 1% fee in ETH. ${HOLD * 100}% of it goes to the coin's holders and ${100 - HOLD * 100}% to ${esc(B)}. There is no creator fee: whoever launches a coin earns as a holder, like everyone else.</p></div>
          <div class="cg-panel"><div class="cg-big"><b>${HOLD * 100}%</b><span>of every 1% trading fee goes to the coin's holders</span></div>${splitBar()}
            <div class="cg-ex"><small>A 1 ETH buy</small><div><span>Fee</span><b>0.01 ETH</b></div><div><span>To holders</span><b class="g">0.0075 ETH</b></div><div><span>To ${esc(B)}</span><b>0.0025 ETH</b></div></div></div></div>${steps()}</section>
      <section class="cl-sec cl-snipe"><div><h2>Snipers pay the holders</h2>
          <p>For a coin's first sixty seconds every buy and every sell pays an extra fee. It opens at 80% in the launch second and falls in a straight line to the plain 1%, and it is split like any fee: ${HOLD * 100}% to holders, ${100 - HOLD * 100}% to ${esc(B)}.</p>
          <p class="mute">The only exception is the launcher's own first buy, made inside the launch transaction, which pays 1%.</p></div>${decay()}</section>
      <section class="cl-sec"><div class="cl-sh"><h2>What every launch is</h2></div><div class="cl-facts">
          <div><h3>One transaction</h3><p>It creates the coin, its Uniswap v4 pool and its rewards contract, and puts the whole supply in the pool.</p></div>
          <div><h3>1,000,000,000 coins</h3><p>A fixed supply with no mint function, no transfer tax and no blacklist. Nothing is kept back for the launcher or for ${esc(B)}.</p></div>
          <div><h3>Paired with ETH</h3><p>Every coin trades against ETH and pays its holders in ETH. It opens at a market cap of ${C.startEth} ETH.</p></div>
          <div><h3>Who earns</h3><p>Wallets holding the coin. The coin's own pool, ${esc(B)}'s contracts and burnt coins earn nothing, so their share goes to holders.</p></div>
          <div><h3>Liquidity</h3><p>The launch position is held by ${esc(B)}'s locker. It is not burnt: the locker's owner can withdraw it.</p></div>
          <div><h3>Fixed terms</h3><p>The fee, the split and the stream are written into the contracts. Nobody can change them for a coin, before or after launch.</p></div></div></section>
      <section class="cl-cta"><img src="/img/mark.svg?v=3" alt=""><div><h2>Ready to launch?</h2><p>It takes a name, a ticker and a picture.</p></div><a class="btn pri lg" href="/launch">Launch a coin</a></section></div>`;
    return { html, title: 'How it works' };
  }

  // ---- earned: what a wallet's coins have paid it
  function earnedPage() {
    const intro = `<div class="phead"><h1>Earned from holding</h1><p>Every ${esc(B)} coin shares ${HOLD * 100}% of its trading fees with the people holding it. Connect your wallet to see what your coins have paid you and claim what is waiting.</p></div>`;
    const body = !W.address ? `<div class="card pad cc"><p>Connect the wallet that holds your coins.</p><button class="btn pri lg full" data-connect>Connect wallet</button></div>`
      : PV() ? `<div class="card pad cc"><p>Rewards appear here once ${esc(B)}'s contracts are live on Base.</p><a class="btn lg" href="/how">How it works</a></div>`
      : `<div id="cl-earned"><div class="card pad cc"><p>Reading ${short(W.address)}…</p></div></div>`;
    const after = async () => {
      $$('[data-connect]').forEach((b) => b.onclick = () => W.connect());
      const box = $('#cl-earned'); if (!box) return;
      const all = await Promise.all(S.coins.map(async (c) => { try { const r = await rewards(c.addr), [owed, bal, wait] = await Promise.all([r.earned(W.address), r.balanceOf(W.address), r.pendingInVault()]); return { c, owed, wait: bal > 0n ? wait : 0n }; } catch (e) { return { c, owed: 0n, wait: 0n }; } }));
      const rows = all.filter((x) => x.owed > 0n), idle = all.filter((x) => x.owed === 0n && x.wait > 0n);
      if (!$('#cl-earned')) return;
      const total = rows.reduce((a, x) => a + x.owed, 0n);
      box.innerHTML = rows.length ? `<section class="kpis k4"><div class="kpi"><span>Waiting to be claimed</span><b>${eth(total)}</b><small>${usd(Number(window.ethers.formatEther(total)) * S.ethUsd)}</small></div><div class="kpi"><span>Coins paying you</span><b>${rows.length}</b></div></section>
          <div class="card pad">${rows.sort((a, b) => (b.owed > a.owed ? 1 : -1)).map(({ c, owed }) => `<div class="lrow"><a class="tcoin" href="${coinUrl(c)}">${pic(c, 'cg-mini lg')}<span><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span></a><div class="chips"><span class="chip num">${eth(owed)}</span><button class="btn sm pri" data-claim="${c.addr}">Claim</button></div></div>`).join('')}</div>`
        : idle.length ? '' : `<div class="card pad cc"><p>Nothing waiting for ${short(W.address)}. Rewards arrive over 24 hours after each trade of a coin you hold.</p><a class="btn pri lg" href="/explore">Explore coins</a></div>`;
      if (idle.length) box.insertAdjacentHTML('beforeend', `<div class="card pad" style="margin-top:14px"><h3 class="ch">Fees waiting to start</h3><p class="note" style="margin:0 0 6px">These coins you hold have fees in the vault. Any wallet can start their 24-hour payout to holders.</p>${idle.map(({ c, wait }) => `<div class="lrow"><a class="tcoin" href="${coinUrl(c)}">${pic(c, 'cg-mini lg')}<span><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span></a><div class="chips"><span class="chip num">${eth(wait)}</span><button class="btn sm pri" data-pull="${c.addr}">Start the payout</button></div></div>`).join('')}</div>`);
      $$('[data-claim]').forEach((b) => b.onclick = () => claim(b.dataset.claim, b));
      $$('[data-pull]').forEach((b) => b.onclick = () => startPayout(b.dataset.pull, b));
    };
    const top = [...S.coins].sort((a, b) => paid24(b) - paid24(a)).slice(0, 6);
    const paying = top.length ? `<section class="cl-sec"><div class="cl-sh"><h2>Paying the most today</h2><a class="cl-more" href="/explore">All coins →</a></div>
      <div class="cl-pay">${top.map((c, i) => `<a href="${coinUrl(c)}"><i>${i + 1}</i>${pic(c, 'cg-mini lg')}<span><b>${esc(c.name)}</b><small>$${esc(c.symbol)}</small></span><span class="r"><small>Holders earned, 24h</small><b class="g">${usd(paid24(c))}</b></span></a>`).join('')}</div></section>` : '';
    return { html: `<div class="cl-page">${intro}${body}${paying}<section class="cl-sec"><h2>How holding pays</h2>${steps()}</section></div>`, after, title: 'Earned' };
  }

  // ---- the coin page: holders' rewards in place of creator fees
  async function coinRewards(addr) {
    const h = $$('h3.ch').find((x) => x.textContent.trim() === 'Creator fees'); if (!h) return;
    const c = S.coins.find((x) => x.addr.toLowerCase() === String(addr).toLowerCase()), box = h.parentElement;
    box.classList.add('cl-rw'); const side = box.parentElement; if (side && side.children.length > 1 && side.children[0] !== box) side.insertBefore(box, side.children[1]);
    const foot = `<p class="note">${HOLD * 100}% of every trade's 1% fee, in ETH, paid to holders over 24 hours.</p>`;
    if (PV() || !c || !c.live) { box.innerHTML = `<h3 class="ch">Holder rewards</h3><div class="kv"><span>Holders earned, 24h</span><b class="g">${usd(c ? paid24(c) : 0)}</b></div>${foot}`; return; }
    box.innerHTML = `<h3 class="ch">Holder rewards</h3><div class="kv"><span>Paid to holders</span><b id="rw-total">…</b></div><div class="kv"><span>Arriving over the next day</span><b id="rw-stream">…</b></div><div id="rw-me"></div>${foot}`;
    try {
      const r = await rewards(c.addr), [got, left, wait] = await Promise.all([r.totalReceived(), r.remainingStream(), r.pendingInVault()]);
      if (!$('#rw-total')) return;
      $('#rw-total').textContent = eth(got + wait); $('#rw-stream').textContent = eth(left + wait);
      if (!W.address) { $('#rw-me').innerHTML = `<button class="btn full" data-connect>Connect to see what it paid you</button>`; $('#rw-me').querySelector('[data-connect]').onclick = () => W.connect(); return; }
      const owed = await r.earned(W.address);
      $('#rw-me').innerHTML = `<div class="kv"><span>You have earned</span><b class="g">${eth(owed)}</b></div>${wait > 0n ? `<div class="kv"><span>Waiting to start</span><b>${eth(wait)}</b></div>` : ''}
        ${owed > 0n || wait === 0n ? `<button class="btn pri full" id="rw-claim" ${owed > 0n ? '' : 'disabled'}>Claim</button>` : `<button class="btn pri full" id="rw-pull">Start the payout</button>`}${wait > 0n && owed === 0n ? '<p class="note">Fees wait in the vault until any wallet starts their 24-hour payout to holders.</p>' : ''}`;
      if ($('#rw-claim')) $('#rw-claim').onclick = (e) => claim(c.addr, e.currentTarget);
      if ($('#rw-pull')) $('#rw-pull').onclick = (e) => startPayout(c.addr, e.currentTarget);
    } catch (e) { const t = $('#rw-total'); if (t) t.textContent = '–'; }
  }
  // ---- the launch page: ETH pairs only, with what the launch sets in place of the pair picker
  function launchInfo() {
    const lp = $('.lpair'); if (!lp || lp.querySelector('.cl-info')) return;
    lp.insertAdjacentHTML('afterbegin', `<div class="cl-info"><h3 class="ch">What you are launching</h3>
      <div class="kv"><span>Pair</span><b>ETH</b></div><div class="kv"><span>Supply</span><b>${fmtNum(C.supply)}, all in the pool</b></div><div class="kv"><span>Opens at</span><b>${C.startEth} ETH market cap</b></div><div class="kv"><span>Trading fee</span><b>1%</b></div>
      <h3 class="ch sub">Where each fee goes</h3>${splitBar()}
      <p class="note">There is no creator fee: you earn as a holder, like everyone else. For the coin's first minute an extra fee, 80% falling to 1%, is paid on every buy and sell and shared the same way. Your own first buy, entered here, pays 1%.</p>
      <p class="note">The liquidity position goes to ${esc(B)}'s locker. It is not burnt: the locker's owner can withdraw it.</p></div>`);
  }
  const wrap = (name, fn) => { const orig = V[name]; if (!orig) return; V[name] = (...a) => { const out = orig(...a) || {}, after = out.after; out.after = () => { if (after) after(); fn(...a); }; return out; }; };
  wrap('coin', (parts) => coinRewards(parts[0]));
  wrap('launch', () => launchInfo());

  if (V) {
    Object.assign(V, { home, how, earned: earnedPage, docs: how, creator: earnedPage });
    for (const gone of ['pairs', 'rotations', 'find', 'burn', 'treasury']) V[gone] = V.notfound; // Launchport's pair pages: not part of Cloverpad
  }
  // the burn bar: every burn in CFG.burns, at the top of every page, with a link to each transaction
  const burns = (C.burns || []).filter((b) => b && b.amount > 0);
  if (burns.length) {
    const amt = burns.reduce((a, b) => a + b.amount, 0), pctOf = +(amt / C.supply * 100).toFixed(2);
    const bar = document.createElement('div'); bar.className = 'burnbar';
    bar.innerHTML = `<span class="f">🔥</span><b>${fmtNum(Math.round(amt))} $${esc(T)} burned</b><span>${pctOf}% of the supply, sent to the dead address</span>${burns.map((b, i) => `<a href="${esc(C.chain.explorer)}/tx/${esc(b.tx)}" target="_blank" rel="noopener">${burns.length > 1 ? 'Burn ' + (i + 1) : 'View burn'} ↗</a>`).join('')}`;
    document.getElementById('app').insertAdjacentElement('beforebegin', bar);
  }
})();
