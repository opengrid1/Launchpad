/* SkyPump's data, in the shape the pages read. Until the contracts are live on Base (CFG.live false) it is a preview:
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
    { key: 'bsc', name: 'BNB', logo: '/img/tok/BNB.png' },
    { key: 'arbitrum', name: 'Arbitrum', logo: '/img/tok/ARB.png' },
    { key: 'avalanche', name: 'Avalanche', logo: '/img/tok/AVAX.png' },
  ];
  const tok = (s) => `/img/tok/${s}.png`;
  // Base tokens: ETH first, then tokens with a real pool, deepest first (sample prices and liquidity)
  const BASE = [
    ['ETH', 'Ether', null, null, 9.1e6, true],
    ['USDC', 'USD Coin', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 1, 6.4e6],
    ['cbBTC', 'Coinbase Wrapped BTC', '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 91000, 5.2e6],
    ['AERO', 'Aerodrome', '0x940181a94A35A4569E4529A3CDfB74e38FD98631', 0.62, 3.1e6],
    ['VIRTUAL', 'Virtual Protocol', '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', 0.84, 2.2e6],
    ['DEGEN', 'Degen', '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', 0.0021, 1.1e6],
    ['BRETT', 'Brett', '0x532f27101965dd16442E59d40670FaF5eBB142E4', 0.021, 9.4e5],
    ['TOSHI', 'Toshi', '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', 0.00042, 6.1e5],
  ].map(([sym, name, contract, priceUsd, liqUsd, native]) => ({ sym, name, contract, priceUsd, liqUsd, native: !!native, chain: 'base', kind: native ? 'native' : 'base', logo: native ? tok('ETH') : tok(sym) }));
  // Pair tokens: one per coin on another chain, priced by the feed (sample prices)
  const CT = {
    solana: [['SOL', 'Solana', 138], ['JUP', 'Jupiter', 0.41], ['BONK', 'Bonk', 0.000012], ['WIF', 'dogwifhat', 0.48], ['JTO', 'Jito', 1.1], ['PYTH', 'Pyth Network', 0.09], ['RAY', 'Raydium', 1.6], ['PENGU', 'Pudgy Penguins', 0.011]],
    eth: [['ETH', 'Ether', 0], ['BTC', 'Bitcoin', 91000], ['LINK', 'Chainlink', 12.4], ['UNI', 'Uniswap', 6.1], ['AAVE', 'Aave', 172], ['PEPE', 'Pepe', 0.0000061], ['ENA', 'Ethena', 0.27], ['SHIB', 'Shiba Inu', 0.0000085], ['LDO', 'Lido DAO', 0.66]],
    bsc: [['BNB', 'BNB', 860], ['CAKE', 'PancakeSwap', 2.2], ['TWT', 'Trust Wallet', 0.92], ['XVS', 'Venus', 4.9], ['FLOKI', 'Floki', 0.000052], ['SFP', 'SafePal', 0.38], ['ID', 'SPACE ID', 0.11], ['BAKE', 'BakeryToken', 0.09]],
    arbitrum: [['ARB', 'Arbitrum', 0.21], ['GMX', 'GMX', 9.8], ['RDNT', 'Radiant', 0.012], ['MAGIC', 'Magic', 0.11], ['PENDLE', 'Pendle', 2.4], ['GRAIL', 'Camelot', 210], ['GAINS', 'Gains Network', 1.4], ['STG', 'Stargate', 0.15]],
    avalanche: [['AVAX', 'Avalanche', 13.5], ['JOE', 'LFJ', 0.12], ['QI', 'Benqi', 0.006], ['BTC.b', 'Bitcoin (bridged)', 91000], ['COQ', 'Coq Inu', 0.00000031], ['GMX', 'GMX', 9.8], ['PNG', 'Pangolin', 0.018], ['STG', 'Stargate', 0.15]],
  };
  const CTOK = [];
  for (const [chain, list] of Object.entries(CT)) for (const [s, name, p] of list) CTOK.push({ sym: 'c' + s, follows: s, name, chain, kind: 'ctoken', priceUsd: p, logo: tok(s), contract: null, chg: { '1h': (rnd() - 0.5) * 3, '6h': (rnd() - 0.5) * 8, '24h': (rnd() - 0.45) * 16 } });

  const state = { ethUsd: 3050, coins: [], rounds: [], claims: [], loaded: false };
  const pairOf = (sym) => BASE.find((p) => p.sym === sym) || CTOK.find((p) => p.sym === sym);
  const priceUsd = (p) => p.native ? state.ethUsd : p.sym === 'cETH' ? state.ethUsd : p.priceUsd;

  // the sample coins: a name, a ticker, the pair its creator picked, and how the market went since
  const SAMPLES = [
    ['SkyPump', 'SKY', 'ETH', '/img/mark.svg?v=2', 'The SkyPump platform token. Half of the protocol fee buys it back and burns it.', 3.2, 0, 41, 2.9],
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
    const steps = Math.max(12, Math.floor((now - createdAt) / 300e3)), path = []; let m = startUsd;
    const drift = Math.log(growth * (0.9 + rnd() * 0.2)) / steps;
    for (let k = 0; k <= steps; k++) { m *= Math.exp(drift + (rnd() - 0.5) * 0.045 * (1 + heat / 20)); m = Math.max(startUsd * 0.35, m); path.push([createdAt + k * 300e3, m]); }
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
      graduation, graduated: graduation >= 1, creatorFeesUsd: vol24 * (0.005 + creatorBps / 1e4) * 0.4, poolId: '0x' + hex(64), official: symbol === 'SKY',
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

  async function load() {
    try { const r = await fetch('https://api.coinbase.com/v2/prices/ETH-USD/spot'); const j = await r.json(); const p = Number(j && j.data && j.data.amount); if (p > 100) state.ethUsd = p; } catch (e) { /* keep the fallback */ }
    if (!state.coins.length) { state.coins = SAMPLES.map(makeCoin); makeTreasury(); }
    state.loaded = true;
    return state;
  }

  window.DATA = {
    CHAINS, BASE, CTOK, state, load, pairOf, priceUsd,
    preview: () => !CFG.live,
    coin: (a) => state.coins.find((c) => c.addr.toLowerCase() === String(a).toLowerCase()),
    pairsOf: (chain) => chain === 'base' ? BASE : CTOK.filter((c) => c.chain === chain),
    pairsInUse: () => { const m = new Map(); for (const c of state.coins) { const e = m.get(c.pair.sym) || { pair: c.pair, coins: 0, vol: 0 }; e.coins++; e.vol += c.vol24; m.set(c.pair.sym, e); } return [...m.values()].sort((a, b) => b.vol - a.vol); },
  };
})();
