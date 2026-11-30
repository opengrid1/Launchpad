/* Launchport's data, in the shape the pages read. Until the contracts are live on Base (CFG.live false) it is a preview:
   sample coins, trades and rounds made here from a fixed seed, shown under a "Preview · sample data" bar. The real
   source (the factory's events, the pools and the price feed, read through the site's API) replaces DATA.load later
   and fills the same fields. Nothing here is a real transaction: preview rows carry no hashes or links. */
(function () {
  const CFG = window.CFG;
  const seeded = (seed) => { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  const rnd = seeded(20261130);
  const now = Date.now(), H = 3600e3, D = 24 * H;
  const hex = (n) => [...Array(n)].map(() => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('');
  const addr = () => '0x' + hex(40);

  // the chains a pair can come from: Base pairs trade directly; the others through Pair tokens
  const CHAINS = [
    { key: 'base', name: 'Base', logo: '/img/tok/BASE.svg', home: true },
    { key: 'solana', name: 'Solana', logo: '/img/tok/SOL.png' },
    { key: 'eth', name: 'Ethereum', logo: '/img/tok/ETH.png' },
    { key: 'elysium', name: 'Elysium', logo: '/img/tok/CHAIN-elysium.png' },
    { key: 'bsc', name: 'BNB', logo: '/img/tok/BNB.png' },
    { key: 'robinhood', name: 'Robinhood', logo: '/img/tok/CHAIN-robinhood.png' },
    { key: 'arbitrum', name: 'Arbitrum', logo: '/img/tok/ARB.png' },
    { key: 'avalanche', name: 'Avalanche', logo: '/img/tok/AVAX.png' },
    { key: 'polygon', name: 'Polygon', logo: '/img/tok/CHAIN-polygon.png' },
    { key: 'sui', name: 'Sui', logo: '/img/tok/CHAIN-sui.png' },
    { key: 'tron', name: 'Tron', logo: '/img/tok/CHAIN-tron.png' },
    { key: 'ton', name: 'TON', logo: '/img/tok/CHAIN-ton.png' },
    { key: 'aptos', name: 'Aptos', logo: '/img/tok/CHAIN-aptos.png' },
  ];
  const tok = (s) => `/img/tok/${s}.png`;
  // Base tokens: ETH first, then tokens with a real pool, deepest first (sample prices and liquidity)
  const BASE = [
    ['ETH', 'Ether', null, null, 9.1e6, true],
    ['USDC', 'USD Coin', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 1, 6.4e6],
    ['cbBTC', 'Coinbase Wrapped BTC', '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 60057, 5.2e6],
    ['AERO', 'Aerodrome', '0x940181a94A35A4569E4529A3CDfB74e38FD98631', 0.3835, 3.1e6],
    ['VIRTUAL', 'Virtual Protocol', '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', 0.3498, 2.2e6],
    ['DEGEN', 'Degen', '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', 0.00066, 1.1e6],
    ['BRETT', 'Brett', '0x532f27101965dd16442E59d40670FaF5eBB142E4', 0.00302, 9.4e5],
    ['TOSHI', 'Toshi', '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', 0.0000777, 6.1e5],
  ].map(([sym, name, contract, priceUsd, liqUsd, native]) => ({ sym, name, contract, priceUsd, liqUsd, native: !!native, decimals: { USDC: 6, cbBTC: 8 }[sym] || 18, chain: 'base', kind: native ? 'native' : 'base', logo: native ? tok('ETH') : tok(sym) }));
  // Pair tokens: one per coin on another chain, priced by the feed (sample prices)
  const CT = {
    solana: [['SOL', 'Solana', 71.76], ['JUP', 'Jupiter', 0.2468], ['BONK', 'Bonk', 0.00000208], ['WIF', 'dogwifhat', 0.1369], ['JTO', 'Jito', 0.2243], ['PYTH', 'Pyth Network', 0.0449], ['RAY', 'Raydium', 1.3], ['PENGU', 'Pudgy Penguins', 0.004336]],
    eth: [['ETH', 'Ether', 0], ['BTC', 'Bitcoin', 60068], ['LINK', 'Chainlink', 9.13], ['UNI', 'Uniswap', 4.67], ['AAVE', 'Aave', 92.68], ['PEPE', 'Pepe', 0.00000352], ['ENA', 'Ethena', 0.09999], ['SHIB', 'Shiba Inu', 0.00000361], ['LDO', 'Lido DAO', 0.2334]],
    elysium: [['HYPE', 'Hyperliquid', 66.61], ['KNTQ', 'Kinetiq', 0.2446]],
    bsc: [['BNB', 'BNB', 555.41], ['CAKE', 'PancakeSwap', 1.55], ['TWT', 'Trust Wallet', 0.2921], ['XVS', 'Venus', 2.25], ['FLOKI', 'Floki', 0.00001619], ['SFP', 'SafePal', 0.1667], ['ID', 'SPACE ID', 0.01953], ['BAKE', 'BakeryToken', 0.0002417]],
    robinhood: [['NVDA', 'NVIDIA', 151.08], ['TSLA', 'Tesla', 408.51], ['AAPL', 'Apple', 359.14], ['SPCX', 'SpaceX', 133.67], ['GOOGL', 'Alphabet', 279.66], ['META', 'Meta Platforms', 638.64], ['COIN', 'Coinbase', 107.55], ['CRCL', 'Circle', 50.06], ['SPY', 'S&P 500 ETF', 734.48], ['QQQ', 'Nasdaq-100 ETF', 658.33]],
    arbitrum: [['ARB', 'Arbitrum', 0.1097], ['GMX', 'GMX', 8.35], ['RDNT', 'Radiant', 0.000389], ['MAGIC', 'Magic', 0.06482], ['PENDLE', 'Pendle', 1.18], ['GRAIL', 'Camelot', 17.88], ['GAINS', 'Gains Network', 0.3233], ['STG', 'Stargate', 0.09824]],
    avalanche: [['AVAX', 'Avalanche', 6.42], ['JOE', 'LFJ', 0.01962], ['QI', 'Benqi', 0.001498], ['BTC.b', 'Bitcoin (bridged)', 60068], ['COQ', 'Coq Inu', 0.0000000749], ['GMX', 'GMX', 8.35], ['PNG', 'Pangolin', 0.0193], ['STG', 'Stargate', 0.09824]],
    polygon: [['POL', 'Polygon', 0.07553], ['QUICK', 'QuickSwap', 0.002791], ['GHST', 'Aavegotchi', 0.04637], ['AAVE', 'Aave', 92.68], ['LINK', 'Chainlink', 9.13]],
    sui: [['SUI', 'Sui', 0.6555], ['CETUS', 'Cetus', 0.01483], ['DEEP', 'DeepBook', 0.01151], ['WAL', 'Walrus', 0.02162], ['NAVX', 'NAVI', 0.007465], ['SEND', 'Suilend', 0.05173]],
    tron: [['TRX', 'TRON', 0.298], ['JST', 'JUST', 0.1545], ['SUN', 'Sun', 0.0143], ['BTT', 'BitTorrent', 0.000000305], ['WIN', 'WINkLink', 0.00005265]],
    ton: [['TON', 'Toncoin', 0.9733], ['NOT', 'Notcoin', 0.0002807], ['DOGS', 'Dogs', 0.00002465], ['HMSTR', 'Hamster Kombat', 0.0001139], ['CATI', 'Catizen', 0.03629], ['MAJOR', 'Major', 0.01941]],
    aptos: [['APT', 'Aptos', 0.3755], ['THL', 'Thala', 0.005205]],
  };
  const CTOK = [];
  for (const [chain, list] of Object.entries(CT)) for (const [s, name, p] of list) CTOK.push({ sym: 'c' + s, follows: s, name, chain, kind: 'ctoken', priceUsd: p, logo: tok(s), contract: null, chg: { '1h': (rnd() - 0.5) * 3, '6h': (rnd() - 0.5) * 8, '24h': (rnd() - 0.45) * 16 } });

  const state = { ethUsd: 1673, coins: [], rounds: [], claims: [], loaded: false };
  const pairOf = (sym) => BASE.find((p) => p.sym === sym) || CTOK.find((p) => p.sym === sym);
  const priceUsd = (p) => p.native ? state.ethUsd : p.sym === 'cETH' ? state.ethUsd : p.priceUsd;

  // the sample coins: a name, a ticker, the pair its creator picked, and how the market went since
  const SAMPLES = [
    ['Launchport', 'PORT', 'ETH', '/img/token.png?v=1', 'The Launchport platform token. Half of the protocol fee buys it back and burns it.', 3.2, 0, 41, 2.9],
    ['Kelp', 'KELP', 'ETH', '/img/demo/kelp.svg', 'Grows in cold water, fast.', 2.6, 100, 9, 1.7],
    ['Coral', 'CORAL', 'USDC', '/img/demo/coral.svg', 'Reef coin, paired with USDC.', 2.1, 200, 5, 1.2],
    ['Jensen', 'JNSN', 'cSOL', '/img/demo/jensen.svg', 'Priced in SOL through its Pair token.', 1.9, 100, 4, 1.4],
    ['Nimbus', 'NIMB', 'cbBTC', '/img/demo/nimbus.svg', 'A cloud that only rains sats.', 1.4, 300, 2, 0.9],
    ['Gull', 'GULL', 'ETH', '/img/demo/gull.svg', 'Takes your fries. Gives back a chart.', 0.5, 0, 1, 1.05],
  ];
  function makeCoin([name, symbol, pairSym, logo, desc, ageDays, creatorBps, heat, growth], i) {
    const pair = pairOf(pairSym), createdAt = now - ageDays * D - rnd() * 5 * H, creator = addr();
    const startUsd = 2.5 * state.ethUsd * (0.95 + rnd() * 0.1); // the opening market cap (START_QUOTE, about 2.5 ETH)
    // a market cap path at 5 minute steps from launch to now
    // one point a minute: [time, market cap, volume in USD]. Most minutes nobody trades and the price holds; now and
    // then a burst of trading moves it, pulled toward the coin's overall trend
    const steps = Math.max(60, Math.floor((now - createdAt) / 60e3)), path = []; let m = startUsd, burst = 0;
    const total = Math.log(growth * (0.9 + rnd() * 0.2));
    for (let k = 0; k <= steps; k++) {
      if (burst > 0) burst--; else if (rnd() < 0.003 * (1 + heat / 8)) burst = 15 + Math.floor(rnd() * 80);
      const active = k === 0 || (burst > 0 ? rnd() < 0.65 : rnd() < 0.05);
      let vol = 0;
      if (active) {
        const trend = startUsd * Math.exp(total * k / steps);
        m *= Math.exp((rnd() - 0.48) * (burst > 0 ? 0.07 : 0.025));
        m += (trend - m) * (burst > 0 ? 0.08 : 0.2);
        m = Math.max(startUsd * 0.35, m);
        vol = Math.exp(rnd() * 4.2) * (burst > 0 ? 2.5 : 0.6) * (1 + heat / 10);
      }
      path.push([createdAt + k * 60e3, m, vol]);
    }
    const mcapUsd = path[path.length - 1][1], at = (t) => { let v = path[0][1]; for (const [ts, x] of path) { if (ts > t) break; v = x; } return v; };
    const c24 = (mcapUsd / at(now - D) - 1) * 100, c1 = (mcapUsd / at(now - H) - 1) * 100;
    const trades = []; let t = now - rnd() * 6e5;
    const nTr = 18 + Math.floor(heat * 6 + rnd() * 10);
    for (let k = 0; k < nTr; k++) {
      const buy = rnd() < 0.62, usd = Math.exp(rnd() * 5.4 - 0.4) * (1 + heat / 10);
      trades.push({ buy, usd, coin: usd / (mcapUsd / 1e9), pair: usd / priceUsd(pair), at: t, wallet: addr() });
      t -= (5 + rnd() * 60) * 60e3 / (1 + heat / 6);
    }
    const trades1h = trades.filter((x) => x.at > now - H).length, trades24 = Math.round(trades.filter((x) => x.at > now - D).length * (1 + heat / 2));
    const vol24 = trades.filter((x) => x.at > now - D).reduce((a, x) => a + x.usd, 0) * (1 + heat / 2);
    const holders = 20 + Math.floor(heat * 9 + rnd() * 40);
    const top = [['pool', 'Uniswap v4 pool', 18 + rnd() * 10]]; let left = 100 - top[0][2];
    for (let k = 1; k < 15; k++) { const s = left * (0.06 + rnd() * 0.06); left -= s; top.push([addr(), '', s]); }
    top.sort((a, b) => (a[0] === 'pool' ? -1 : b[0] === 'pool' ? 1 : b[2] - a[2]));
    const buys = trades.filter((x) => x.buy), sells = trades.filter((x) => !x.buy);
    const inUsd = buys.reduce((a, x) => a + x.usd, 0) * 3, outUsd = sells.reduce((a, x) => a + x.usd, 0) * 3;
    const graduation = Math.min(1, mcapUsd / (4.3 * state.ethUsd));
    return {
      addr: addr(), name, symbol, logo, desc, pair, creator, createdAt, creatorFeeBps: creatorBps, path, mcapUsd, c24, c1, trades, trades1h, trades24, vol24, holders, top,
      liqUsd: mcapUsd * (0.16 + rnd() * 0.08), pairFlow: { inUsd, outUsd, buys: Math.round(buys.length * 3), heldUsd: Math.max(0, inUsd - outUsd) },
      graduation, graduated: graduation >= 1, creatorFeesUsd: vol24 * (0.005 + creatorBps / 1e4) * 0.4, poolId: '0x' + hex(64), official: symbol === 'PORT',
      x: '', telegram: '', website: '',
    };
  }

  function makeTreasury() {
    let t = now - 3 * H; const claims = [], rounds = [];
    for (let k = 0; k < 18; k++) { const c = state.coins[Math.floor(rnd() * state.coins.length)]; const inPair = c.pair.kind !== 'native' && rnd() < 0.35; claims.push({ amount: inPair ? Math.exp(rnd() * 8) : Math.exp(rnd() * 4 - 6), sym: inPair ? c.pair.sym : 'ETH', at: t }); t -= (0.5 + rnd() * 9) * H; }
    t = now - 2 * H;
    for (let k = 0; k < 6; k++) { const eth = +(0.02 + rnd() * 0.1).toFixed(3); rounds.push({ eth, sky: eth * state.ethUsd / (state.coins[0].mcapUsd / 1e9) * (0.95 + rnd() * 0.1), at: t, legs: rnd() < 0.25 ? 2 : 1 }); t -= (4 + rnd() * 20) * H; }
    state.claims = claims; state.rounds = rounds;
    const spent = rounds.reduce((a, r) => a + r.eth, 0), burnt = rounds.reduce((a, r) => a + r.sky, 0);
    state.treasury = { balanceEth: 0.84 + rnd(), claimedEth: claims.filter((c) => c.sym === 'ETH').reduce((a, c) => a + c.amount, 0) + 1.6, otherTokens: new Set(claims.filter((c) => c.sym !== 'ETH').map((c) => c.sym)).size, spentEth: spent, burnt, held: [...new Set(claims.filter((c) => c.sym !== 'ETH').map((c) => c.sym))].map((s) => ({ sym: s, amount: claims.filter((c) => c.sym === s).reduce((a, c) => a + c.amount, 0) })) };
  }

  // ---- live: a coin from the index (a launch with its trades and holders), in the sample coins' shape
  const SUPPLY = 1e9, POOL_MANAGER = '0x498581ff718922c3f8e6a244956af099b2652b2b';
  function liveCoin(L, J) {
    const pair = L.quoteAsset === '0x0000000000000000000000000000000000000000' ? BASE[0] : (BASE.find((p) => p.contract && p.contract.toLowerCase() === L.quoteAsset.toLowerCase()) || { sym: '?', name: 'Unknown', logo: '/img/tok/ETH.png', kind: 'base', contract: L.quoteAsset, decimals: L.quoteDecimals, chain: 'base' });
    const pUsd = priceUsd(pair), qd = 10 ** L.quoteDecimals, m = L.meta || {};
    const sw = J.swaps.filter((x) => x.pool.toLowerCase() === L.poolId.toLowerCase()).sort((a, b) => a.block - b.block);
    const startPx = Number(L.phantomQuote) / qd / SUPPLY; // price per coin in the pair, at the opening market cap
    let px = startPx, inQ = 0, outQ = 0, buys = 0;
    const path = [[L.ts * 1000, startPx * SUPPLY * pUsd, 0]], trades = [];
    for (const x of sw) {
      const tok = Number(x.token) / 1e18, q = Number(x.quote) / qd; if (tok > 0) px = q / tok;
      if (x.buy) { inQ += q; buys++; } else outQ += q;
      path.push([Math.max(x.ts * 1000, path[path.length - 1][0]), px * SUPPLY * pUsd, q * pUsd]); // times never go back, or the chart stops
      trades.unshift({ buy: x.buy, usd: q * pUsd, coin: tok, pair: q, at: x.ts * 1000, wallet: x.trader, tx: x.tx });
    }
    const now = Date.now(), H = 3600e3, D = 24 * H, mcapUsd = px * SUPPLY * pUsd;
    const pxAt = (t) => { let v = startPx; for (const x of sw) { if (x.ts * 1000 > t) break; const tok = Number(x.token) / 1e18; if (tok > 0) v = (Number(x.quote) / qd) / tok; } return v; };
    const since = (t) => trades.filter((x) => x.at > t);
    const h = (J.holders[L.token.toLowerCase()] || { count: 0, top: [] });
    const top = h.top.map(([a, bal]) => [a.toLowerCase() === POOL_MANAGER ? 'pool' : a, a.toLowerCase() === POOL_MANAGER ? 'Uniswap v4 pool' : '', Number(BigInt(bal) / 10n ** 12n) / 1e6 / SUPPLY * 100]);
    const held = Math.max(0, inQ - outQ), grad = Number(L.graduationThreshold) / qd;
    return {
      addr: L.token, name: m.name || 'Coin', symbol: m.symbol || '?', logo: m.image || '/img/token.png', desc: m.description || '', pair, creator: L.creator, createdAt: L.ts * 1000,
      creatorFeeBps: L.creatorTaxBps, path, mcapUsd, c24: (px / pxAt(now - D) - 1) * 100, c1: (px / pxAt(now - H) - 1) * 100, trades, trades1h: since(now - H).length, trades24: since(now - D).length,
      vol24: since(now - D).reduce((a, x) => a + x.usd, 0), holders: h.count, top, liqUsd: held * pUsd, pairFlow: { inUsd: inQ * pUsd, outUsd: outQ * pUsd, buys, heldUsd: held * pUsd },
      graduation: grad > 0 ? Math.min(1, held / grad) : 0, graduated: !!J.graduated[L.poolId], creatorFeesUsd: 0, poolId: L.poolId, official: (CFG.official || []).map((x) => x.toLowerCase()).includes(L.token.toLowerCase()),
      x: m.x || '', telegram: m.telegram || '', website: m.website || '', live: true,
    };
  }
  async function loadLive() {
    const r = await fetch('/api/state', { cache: 'no-store' }); if (!r.ok) throw new Error('index unavailable');
    const J = await r.json();
    state.coins = J.launches.map((L) => liveCoin(L, J)).filter((c) => !(CFG.hidden || []).map((x) => x.toLowerCase()).includes(c.addr.toLowerCase()));
    state.indexBlock = J.block; state.rounds = []; state.claims = [];
    state.treasury = { balanceEth: 0, claimedEth: 0, otherTokens: 0, spentEth: 0, burnt: 0, held: [] };
    for (const c of CTOK) c.chg = { '1h': NaN, '6h': NaN, '24h': NaN }; // the price feed is not live yet
  }

  async function load(force) {
    try { const r = await fetch('https://api.coinbase.com/v2/prices/ETH-USD/spot'); const j = await r.json(); const p = Number(j && j.data && j.data.amount); if (p > 100) state.ethUsd = p; } catch (e) { /* keep the fallback */ }
    if (CFG.live) { try { await loadLive(); } catch (e) { state.coins = state.coins || []; state.error = String(e.message || e); } }
    else if (!state.coins.length) { state.coins = SAMPLES.map(makeCoin); makeTreasury(); }
    state.loaded = true;
    return state;
  }

  window.DATA = {
    CHAINS, BASE, CTOK, state, load, pairOf, priceUsd, reload: () => load(true),
    preview: () => !CFG.live,
    coin: (a) => state.coins.find((c) => c.addr.toLowerCase() === String(a).toLowerCase()),
    pairsOf: (chain) => chain === 'base' ? BASE : CTOK.filter((c) => c.chain === chain),
    pairsInUse: () => { const m = new Map(); for (const c of state.coins) { const e = m.get(c.pair.sym) || { pair: c.pair, coins: 0, vol: 0 }; e.coins++; e.vol += c.vol24; m.set(c.pair.sym, e); } return [...m.values()].sort((a, b) => b.vol - a.vol); },
  };
})();
