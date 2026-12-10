/* Launchport admin (/admin, not linked from the menus): every owner action of the Base contracts, each enabled only for
   the wallet that holds its role on-chain. Roles and figures are read from Base through the public RPC; actions are
   sent from the connected wallet. Until the contract addresses are filled in config.js the page shows its layout with
   the sample coins and every action switched off.
     factory   administrator: enable launches once, pause or resume them, hand administration over (two steps)
     locker    owner: collect any share of a launch's liquidity, hand ownership over (two steps)
     feeVault  platform recipient (the treasury): claim the platform's fees, pool by pool
     priceFeed owner: name the pusher, add coins          backstop owner: approve pools, withdraw ETH
     each Pair token pool's treasury: sweep what its reserve holds above what holders are owed */
(function () {
  const C = window.CFG, D = window.DATA, U = window.UI, A = C.contracts;
  const { $, $$, esc, short, fmtNum, usd, explorer, W, toast } = U;
  const ETHERS = 'https://cdnjs.cloudflare.com/ajax/libs/ethers/6.13.4/ethers.umd.min.js';
  const ABI = {
    factory: ['function administrator() view returns (address)', 'function pendingAdministrator() view returns (address)', 'function launchesEnabled() view returns (bool)', 'function launchesPaused() view returns (bool)', 'function tokenCount() view returns (uint256)', 'function START_QUOTE() view returns (uint256)', 'function GRADUATION_QUOTE() view returns (uint256)',
      'function tokens(uint256) view returns (address)', 'function launchInfo(address) view returns (tuple(address token, address curve, address creator, address quoteAsset, uint8 quoteDecimals, bytes32 poolId, uint16 creatorTaxBps, uint64 launchedAt, bool graduated, uint256 quotePerETH, string metadataURI, bytes32 metadataHash))',
      'function enableLaunches()', 'function setLaunchesPaused(bool)', 'function transferAdministration(address)', 'function acceptAdministration()'],
    locker: ['function owner() view returns (address)', 'function pendingOwner() view returns (address)', 'function lockedLiquidity(bytes32) view returns (uint128)', 'function collect(bytes32,uint16,address) returns (uint128)', 'function transferOwnership(address)', 'function acceptOwnership()'],
    vault: ['function platformRecipient() view returns (address)', 'function claimable(bytes32,address) view returns (uint256)', 'function claim(bytes32,address) returns (uint256)'],
    feed: ['function owner() view returns (address)', 'function pusher() view returns (address)', 'function setPusher(address)', 'function addAssets(string[]) returns (address[])'],
    launcher: ['function owner() view returns (address)', 'function poolCount() view returns (uint256)', 'function pools(uint256) view returns (address)'],
    backstop: ['function owner() view returns (address)', 'function approved(address) view returns (bool)', 'function approve(address,bool)', 'function withdraw(uint256,address)'],
    pairHook: ['function treasury() view returns (address)', 'function pairToken() view returns (address)', 'function sweep(uint256)'],
    erc20: ['function symbol() view returns (string)', 'function name() view returns (string)'],
  };
  const LIVE = () => !!A.factory;
  const me = () => (W.address || '').toLowerCase();
  const roles = {}; // role name -> address (lower case), read from Base
  const isMe = (role) => !!roles[role] && roles[role] === me();
  const loadEthers = () => window.ethers ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = ETHERS; s.onload = ok; s.onerror = no; document.head.appendChild(s); });

  const who = (role, label) => `<div class="kv"><span>${label}</span><b class="num" data-role="${role}">${LIVE() ? '…' : 'not deployed yet'}</b></div>`;
  const btn = (id, label, role, cls = '') => `<button class="btn sm ${cls}" data-act="${id}" data-need="${role}" disabled>${label}</button>`;
  const field = (id, ph) => `<input class="inp sm" id="${id}" placeholder="${esc(ph)}" autocomplete="off">`;

  const liqRow = (c) => `<div class="atrow" data-pool="${c.poolId}"><span class="tcoin">${c.logo ? U.duo(c) : ''}<span><b>${esc(c.symbol)} / ${esc(c.pair.sym)}</b><small>${esc(c.name)}${c.addr ? ' · ' + short(c.addr) : ''}</small></span></span><span class="num r">${c.mcapUsd ? usd(c.mcapUsd) : '–'}</span><span class="num r" data-liq="${c.poolId}">${LIVE() ? '…' : 'sample'}</span>
            <span class="seg sm">${[25, 50, 100].map((p) => `<button data-bps="${p * 100}" class="${p === 100 ? 'on' : ''}">${p}%</button>`).join('')}</span><span class="r">${btn('collect', 'Collect', 'lockerOwner')}</span></div>`;
  const feeRow = (c) => `<div class="atrow f" data-pool="${c.poolId}"><span class="tcoin">${c.logo ? U.duo(c) : ''}<span><b>${esc(c.symbol)} / ${esc(c.pair.sym)}</b><small>${esc(c.name)}</small></span></span><span class="num r" data-fee="${c.poolId}" data-dec="${c.pair.decimals || 18}" data-sym="${esc(c.pair.sym)}">${LIVE() ? '…' : 'sample'}</span><span class="r">${btn('claim', 'Claim', 'treasury')}</span></div>`;
  let chainCoins = []; // the launches read from the factory, once live
  function view() {
    const coins = LIVE() ? chainCoins : D.state.coins;
    const html = `<div class="phead"><h1>Admin</h1><p>The owner controls of the ${esc(C.brand)} contracts on Base. Each action works only from the wallet that holds its role.${LIVE() ? '' : ' The contracts are not deployed yet: this is the layout, with every action off.'}</p></div>
      <div class="adm">
        <section class="card pad"><h3 class="ch">Roles</h3>
          ${who('admin', 'Factory administrator')}${who('pendingAdmin', 'Pending administrator')}${who('lockerOwner', 'Locker owner')}${who('pendingLocker', 'Pending locker owner')}${who('treasury', 'Treasury (platform fees)')}${who('feedOwner', 'Price feed owner')}${who('pusher', 'Price feed pusher')}${who('launcherOwner', 'Pair token launcher owner')}${who('backstopOwner', 'Backstop owner')}
          <p class="note">${W.address ? `Connected: <b class="num">${short(W.address)}</b>. Buttons light up for the roles this wallet holds.` : '<button class="btn pri sm" data-connect>Connect wallet</button>'}</p></section>

        <section class="card pad"><h3 class="ch">Launches</h3>
          <div class="kv"><span>State</span><b id="a-state">${LIVE() ? '…' : 'not deployed'}</b></div>
          <div class="kv"><span>Coins launched</span><b id="a-count">${LIVE() ? '…' : D.state.coins.length + ' (sample)'}</b></div>
          <div class="kv"><span>Opens at / graduates at</span><b id="a-econ">${C.startEth} ETH / ${C.graduateEth} ETH</b></div>
          <div class="arow">${btn('enable', 'Enable launches', 'admin')}${btn('pause', 'Pause launches', 'admin')}${btn('resume', 'Resume launches', 'admin', 'pri')}</div>
          <p class="note">Pausing stops new launches only; coins already launched keep trading.</p>
          <h4 class="sh">Hand over administration</h4>
          <div class="arow">${field('a-newadmin', 'New administrator 0x…')}${btn('offerAdmin', 'Offer', 'admin')}${btn('acceptAdmin', 'Accept', 'pendingAdmin')}</div></section>

        <section class="card pad wide"><h3 class="ch">Liquidity in the locker</h3>
          <p class="note" style="margin:0 0 10px">The locker holds every launch's liquidity position. Its owner can withdraw any share of a launch's liquidity; the coin keeps trading on what stays.</p>
          <div class="arow">${field('a-collectTo', 'Send to 0x… (default: your wallet)')}</div>
          <div class="atable"><div class="athead"><span>Coin</span><span class="r">Market cap</span><span class="r">Liquidity left</span><span>Share</span><span></span></div>
          <div id="a-liqrows">${coins.length ? coins.map(liqRow).join('') : `<p class="note">${LIVE() ? 'Reading the launches…' : ''}</p>`}</div></div>
          <h4 class="sh">Hand over the locker</h4>
          <div class="arow">${field('a-newlocker', 'New locker owner 0x…')}${btn('offerLocker', 'Offer', 'lockerOwner')}${btn('acceptLocker', 'Accept', 'pendingLocker')}</div></section>

        <section class="card pad wide"><h3 class="ch">Platform fees</h3>
          <p class="note" style="margin:0 0 10px">0.5% of every trade is credited to the treasury in each coin's fee vault account, in that coin's pair. Only the treasury wallet can claim.</p>
          <div class="arow">${field('a-claimTo', 'Send to 0x… (default: your wallet)')}${btn('claimAll', 'Claim all', 'treasury', 'pri')}</div>
          <div class="atable" id="a-feerows">${coins.length ? coins.map(feeRow).join('') : `<p class="note">${LIVE() ? 'Reading the launches…' : ''}</p>`}</div></section>

        <section class="card pad"><h3 class="ch">Price feed</h3>
          <div class="arow">${field('a-pusher', 'New pusher 0x…')}${btn('setPusher', 'Set pusher', 'feedOwner')}</div>
          <div class="arow">${field('a-assets', 'Coins to add: SOL, PEPE, NVDA')}${btn('addAssets', 'Add coins', 'feedOwner')}</div>
          <p class="note">The pusher is the price service's wallet; it can only write prices.</p></section>

        <section class="card pad"><h3 class="ch">Backstop</h3>
          <div class="kv"><span>Balance</span><b id="a-bsbal">${LIVE() ? '…' : '–'}</b></div>
          <div class="arow">${field('a-bspool', 'Pair token pool 0x…')}${btn('bsApprove', 'Approve', 'backstopOwner')}${btn('bsRevoke', 'Revoke', 'backstopOwner')}</div>
          <div class="arow">${field('a-bsamt', 'ETH to withdraw')}${btn('bsWithdraw', 'Withdraw', 'backstopOwner')}</div></section>

        <section class="card pad wide"><h3 class="ch">Pair token pools</h3>
          <p class="note" style="margin:0 0 10px">Each pool's treasury can sweep what its ETH reserve holds above what its holders are owed (its coverage always stays).</p>
          <div class="atable" id="a-pairs">${LIVE() ? '<p class="note">Loading…</p>' : '<p class="note">No Pair token pools yet. They open with the first coin launched against each one.</p>'}</div></section>
      </div>`;
    return { html, title: 'Admin', after };
  }

  async function after() {
    $$('[data-connect]').forEach((b) => b.onclick = () => W.connect());
    $$('.atrow .seg').forEach((s) => $$('button', s).forEach((b) => b.onclick = () => { $$('button', s).forEach((x) => x.classList.toggle('on', x === b)); }));
    bindActions();
    if (!LIVE()) return;
    try { await loadEthers(); } catch (e) { toast('Could not load the wallet library', 'err'); return; }
    await refresh();
  }

  async function refresh() {
    const E = window.ethers, rpc = new E.JsonRpcProvider(C.chain.rpc);
    const k = (name, addr) => addr ? new E.Contract(addr, ABI[name], rpc) : null;
    const f = k('factory', A.factory), l = k('locker', A.locker), v = k('vault', A.feeVault), pf = k('feed', A.priceFeed), la = k('launcher', A.pairLauncher), bs = k('backstop', A.backstop);
    const safe = (p) => p ? p.catch(() => null) : Promise.resolve(null);
    const [admin, pendingAdmin, enabled, paused, count, lockerOwner, pendingLocker, treasury, feedOwner, pusher, launcherOwner, backstopOwner, bsBal] = await Promise.all([
      safe(f && f.administrator()), safe(f && f.pendingAdministrator()), safe(f && f.launchesEnabled()), safe(f && f.launchesPaused()), safe(f && f.tokenCount()),
      safe(l && l.owner()), safe(l && l.pendingOwner()), safe(v && v.platformRecipient()), safe(pf && pf.owner()), safe(pf && pf.pusher()), safe(la && la.owner()), safe(bs && bs.owner()), safe(A.backstop && rpc.getBalance(A.backstop))]);
    Object.assign(roles, { admin, pendingAdmin, lockerOwner, pendingLocker, treasury, feedOwner, pusher, launcherOwner, backstopOwner });
    for (const r in roles) roles[r] = roles[r] && roles[r] !== E.ZeroAddress ? roles[r].toLowerCase() : '';
    $$('[data-role]').forEach((el) => { const a = roles[el.dataset.role]; el.innerHTML = a ? `<a href="${explorer('address', a)}" target="_blank" rel="noopener">${short(a)}</a>${a === me() ? ' <em class="badge">you</em>' : ''}` : '<span class="mute">none</span>'; });
    $('#a-state').textContent = enabled == null ? '–' : !enabled ? 'Not enabled yet' : paused ? 'Paused' : 'Open';
    if (count != null) $('#a-count').textContent = fmtNum(Number(count));
    if (bsBal != null) $('#a-bsbal').textContent = (+E.formatEther(bsBal)).toFixed(4) + ' ETH';
    // the launches, from the factory: token, pair and pool of each
    const n = Math.min(Number(count || 0), 300), list = [];
    for (let i = n - 1; i >= 0; i--) {
      const token = await safe(f.tokens(i)); if (!token) continue;
      const info = await safe(f.launchInfo(token)); if (!info) continue;
      const t = new E.Contract(token, ABI.erc20, rpc), [sym, name] = await Promise.all([safe(t.symbol()), safe(t.name())]);
      const q = info.quoteAsset, known = q === E.ZeroAddress ? D.BASE[0] : D.BASE.find((p) => p.contract && p.contract.toLowerCase() === q.toLowerCase());
      const qsym = known ? known.sym : (await safe(new E.Contract(q, ABI.erc20, rpc).symbol())) || short(q);
      list.push({ addr: token, poolId: info.poolId, symbol: sym || '?', name: name || short(token), pair: { sym: qsym, decimals: Number(info.quoteDecimals), native: q === E.ZeroAddress }, logo: '' });
    }
    chainCoins = list;
    $('#a-liqrows').innerHTML = list.length ? list.map(liqRow).join('') : '<p class="note">No coins launched yet.</p>';
    $('#a-feerows').innerHTML = list.length ? list.map(feeRow).join('') : '<p class="note">No coins launched yet.</p>';
    $$('.atrow .seg').forEach((sg) => $$('button', sg).forEach((b) => b.onclick = () => { $$('button', sg).forEach((x) => x.classList.toggle('on', x === b)); }));
    bindActions();
    // per coin: the liquidity left in the locker, and the treasury's claimable fees
    await Promise.all(list.map(async (c) => {
      const [liq, fee] = await Promise.all([safe(l && l.lockedLiquidity(c.poolId)), safe(v && treasury && v.claimable(c.poolId, treasury))]);
      const el = $(`[data-liq="${c.poolId}"]`); if (el && liq != null) el.textContent = liq > 0n ? fmtNum(Number(liq) / 1e18, 1) : 'none'; // Uniswap liquidity units, scaled down to a readable figure
      const fe = $(`[data-fee="${c.poolId}"]`); if (fe && fee != null) fe.textContent = `${(+E.formatUnits(fee, c.pair.decimals || 18)).toPrecision(4)} ${c.pair.sym}`;
    }));
    // the Pair token pools the launcher opened, and what each one's treasury can sweep
    if (la) {
      const n = Number(await safe(la.poolCount()) || 0), rows = [];
      for (let i = 0; i < n; i++) { const pool = await safe(la.pools(i)); if (!pool) continue; const h = new E.Contract(pool, ABI.pairHook, rpc); const [t, tok] = await Promise.all([safe(h.treasury()), safe(h.pairToken())]); const sym = tok ? await safe(new E.Contract(tok, ABI.erc20, rpc).symbol()) : null; rows.push({ pool, treasury: (t || '').toLowerCase(), sym: sym || short(pool) }); }
      $('#a-pairs').innerHTML = rows.length ? rows.map((r) => `<div class="atrow p" data-pairpool="${r.pool}"><span><b>${esc(r.sym)}</b><small class="mute num"> ${short(r.pool)}</small></span><span class="num mute">treasury ${short(r.treasury)}</span><span class="r"><button class="btn sm" data-act="sweep" data-need="pair:${r.treasury}" ${r.treasury === me() ? '' : 'disabled'}>Sweep</button></span></div>`).join('') : '<p class="note">No Pair token pools yet.</p>';
      bindActions();
    }
    paintButtons();
  }

  function paintButtons() {
    $$('[data-act]').forEach((b) => { const need = b.dataset.need || ''; b.disabled = !LIVE() || !W.address || (need.startsWith('pair:') ? need.slice(5) !== me() : !isMe(need)); });
  }

  async function send(name, method, args, label) {
    const E = window.ethers;
    try {
      const prov = new E.BrowserProvider(window.ethereum);
      const net = await prov.getNetwork(); if (Number(net.chainId) !== C.chain.id) { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: C.chain.hex }] }); }
      const c = new E.Contract(name.startsWith('0x') ? name : A[name], name.startsWith('0x') ? ABI.pairHook : ABI[{ factory: 'factory', locker: 'locker', feeVault: 'vault', priceFeed: 'feed', backstop: 'backstop' }[name]], await prov.getSigner());
      const tx = await c[method](...args); toast(`${label}: sent`); await tx.wait(); toast(`${label}: done`); await refresh();
    } catch (e) { toast((e && (e.shortMessage || e.reason || e.message) || 'Failed').slice(0, 140), 'err'); }
  }
  const addr = (id, fallback) => { const v = ($('#' + id).value || '').trim() || fallback || ''; if (!/^0x[0-9a-fA-F]{40}$/.test(v)) { toast('Enter a valid 0x address', 'err'); return null; } return v; };

  function bindActions() {
    $$('[data-act]').forEach((b) => b.onclick = async () => {
      if (!LIVE()) return toast('The contracts are not deployed yet', 'err');
      if (!W.address) return W.connect();
      const act = b.dataset.act, row = b.closest('[data-pool]'), pool = row && row.dataset.pool;
      if (act === 'enable') return send('factory', 'enableLaunches', [], 'Enable launches');
      if (act === 'pause') return send('factory', 'setLaunchesPaused', [true], 'Pause launches');
      if (act === 'resume') return send('factory', 'setLaunchesPaused', [false], 'Resume launches');
      if (act === 'offerAdmin') { const a = addr('a-newadmin'); return a && send('factory', 'transferAdministration', [a], 'Offer administration'); }
      if (act === 'acceptAdmin') return send('factory', 'acceptAdministration', [], 'Accept administration');
      if (act === 'collect') { const bps = Number($('.seg button.on', row).dataset.bps), to = addr('a-collectTo', W.address); if (!to) return; if (!confirm(`Withdraw ${bps / 100}% of this launch's liquidity to ${short(to)}?`)) return; return send('locker', 'collect', [pool, bps, to], 'Collect'); }
      if (act === 'offerLocker') { const a = addr('a-newlocker'); return a && send('locker', 'transferOwnership', [a], 'Offer the locker'); }
      if (act === 'acceptLocker') return send('locker', 'acceptOwnership', [], 'Accept the locker');
      if (act === 'claim') { const to = addr('a-claimTo', W.address); return to && send('feeVault', 'claim', [pool, to], 'Claim'); }
      if (act === 'claimAll') { const to = addr('a-claimTo', W.address); if (!to) return; for (const r of $$('.atrow.f')) { const t = $(`[data-fee="${r.dataset.pool}"]`).textContent; if (/^0(\.0+)?\s|^0 |none|–/.test(t)) continue; await send('feeVault', 'claim', [r.dataset.pool, to], 'Claim'); } return; }
      if (act === 'setPusher') { const a = addr('a-pusher'); return a && send('priceFeed', 'setPusher', [a], 'Set pusher'); }
      if (act === 'addAssets') { const list = ($('#a-assets').value || '').split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean); if (!list.length) return toast('Enter at least one coin', 'err'); return send('priceFeed', 'addAssets', [list], 'Add coins'); }
      if (act === 'bsApprove' || act === 'bsRevoke') { const a = addr('a-bspool'); return a && send('backstop', 'approve', [a, act === 'bsApprove'], act === 'bsApprove' ? 'Approve pool' : 'Revoke pool'); }
      if (act === 'bsWithdraw') { const v = parseFloat($('#a-bsamt').value); if (!(v > 0)) return toast('Enter an amount', 'err'); return send('backstop', 'withdraw', [window.ethers.parseEther(String(v)), W.address], 'Withdraw'); }
      if (act === 'sweep') { const pool = b.closest('[data-pairpool]').dataset.pairpool; return send(pool, 'sweep', [window.ethers.MaxUint256], 'Sweep'); }
    });
    paintButtons();
  }

  window.VIEWS.admin = view;
})();
