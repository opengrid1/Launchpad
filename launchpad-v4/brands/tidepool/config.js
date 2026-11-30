/* Kinex site configuration: the launchpad on Elysium (gas in HYPE), every coin paired with native HYPE on Uniswap v4
   under the Kinex hook. Contract addresses come from deployments/pad-elysium.json once deployed; until then the
   site shows its empty states. `stake` points at the fee flywheel: the splitter that turns protocol fees into rewards
   and the staking contract that pays them to $KINEX stakers. Built into a deployable copy by build/brand-site.cjs tidepool. */
window.CFG = {
  demo: false, // live on Elysium; true shows the sample coins from /demo-state.json instead
  brand: 'Kinex', tagline: 'Launch on Elysium. HYPE pair on Uniswap v4, a fixed 1% fee, 0.4% of every trade to the creator.',
  x: '', site: 'https://kinex.fun', // the X account (@kinex_fun) is suspended: no X links, and a notice on every page
  walletConnect: { projectId: 'e1bda672d5deb56579fe084dddfb9174' }, // Reown (WalletConnect) project; public by design, it ships to every browser
  mode: 'live',
  chains: [
    // Elysium (gas in HYPE, settles to HyperEVM): Uniswap's v4 PoolManager and UniversalRouter, our PositionManager build
    { key: 'elysium', evm: true, id: 99901, hex: '0x1863d', name: 'Elysium', short: 'Elysium', quote: 'HYPE', quoteName: 'HYPE', native: 'HYPE', usd: 40, rpc: 'https://rpc.elysium.kinetiq.xyz', rpcs: ['https://rpc.elysium.kinetiq.xyz', 'https://rpc-live.elysp.com', 'https://rpc.stockium.fun', 'https://rpc.volta.family'], explorer: 'https://scan.elysp.com/#', logo: '/img/hyper.png', color: '#2fd4c2', blockSec: 1, main: true, hopLayout: true,
      // what a coin can pair with: HYPE, or an EQX tokenized stock (launch config id per pair, Hyperliquid spot id for its price)
      pairs: [{"key":"hype","sym":"HYPE","name":"HYPE","addr":"0x0000000000000000000000000000000000000000","cfg":0,"decimals":18,"logo":"/img/hyper.png","kind":"crypto"},{"key":"eqnvda","sym":"EQNVDA","name":"NVIDIA","ticker":"NVDA","addr":"0x5ceff5c7316067b81b537a9ae011d6882f0a558a","cfg":1,"decimals":8,"spot":"@1155","logo":"/img/stocks/eqnvda.svg","kind":"stock"},{"key":"eqtsla","sym":"EQTSLA","name":"Tesla","ticker":"TSLA","addr":"0x7559191f12413d122493fe43de6d0b4544c6579f","cfg":2,"decimals":8,"spot":"@1156","logo":"/img/stocks/eqtsla.svg","kind":"stock"},{"key":"eqaapl","sym":"EQAAPL","name":"Apple","ticker":"AAPL","addr":"0x60f8bf68d4b85cb9079fe68742edad328d35f004","cfg":3,"decimals":8,"spot":"@1157","logo":"/img/stocks/eqaapl.svg","kind":"stock"},{"key":"eqmsft","sym":"EQMSFT","name":"Microsoft","ticker":"MSFT","addr":"0x05a297057bc92cea0259d87901a65284e2e32026","cfg":4,"decimals":8,"spot":"@1160","logo":"/img/stocks/eqmsft.svg","kind":"stock"},{"key":"eqgoog","sym":"EQGOOG","name":"Alphabet","ticker":"GOOGL","addr":"0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51","cfg":5,"decimals":8,"spot":"@1158","logo":"/img/stocks/eqgoog.svg","kind":"stock"},{"key":"eqmeta","sym":"EQMETA","name":"Meta","ticker":"META","addr":"0x6a62e27ea23a933990e3b444cc23809314e9991b","cfg":6,"decimals":8,"spot":"@1159","logo":"/img/stocks/eqmeta.svg","kind":"stock"},{"key":"eqamzn","sym":"EQAMZN","name":"Amazon","ticker":"AMZN","addr":"0xa98485140bc6d87c74b5fd59d11f086221cef0bc","cfg":7,"decimals":8,"spot":"@1161","logo":"/img/stocks/eqamzn.svg","kind":"stock"},{"key":"eqmu","sym":"EQMU","name":"Micron","ticker":"MU","addr":"0x85854e22a602fff395240d0739d42e51f542018a","cfg":8,"decimals":8,"spot":"@1162","logo":"/img/stocks/eqmu.svg","kind":"stock"},{"key":"eqspcx","sym":"EQSPCX","name":"SpaceX","ticker":"SPCX","addr":"0x8264c91cedfe6cc078116083d5a3e198c16b1898","cfg":9,"decimals":8,"spot":"@1163","logo":"/img/stocks/eqspcx.svg","kind":"stock"},{"key":"eqspy","sym":"EQSPY","name":"S&P 500 ETF","ticker":"SPY","addr":"0xacc8303c19a7d686339304405e0519fc14f90b87","cfg":10,"decimals":8,"spot":"@1120","logo":"/img/stocks/eqspy.svg","kind":"stock"},{"key":"eqqqq","sym":"EQQQQ","name":"Nasdaq 100 ETF","ticker":"QQQ","addr":"0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7","cfg":11,"decimals":8,"spot":"@1119","logo":"/img/stocks/eqqqq.svg","kind":"stock"},{"key":"kntq","sym":"KNTQ","name":"Kinetiq","addr":"0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0","cfg":12,"decimals":18,"spot":"@334","logo":"/img/kntq.png","kind":"crypto"}],
      contracts: { factory: '0x0B3a2fAB5DE60128EEBF8783fACB46aeb17a934F', hook: '0xFb9008313CCBe0EDf42E0eEbeCd2d8Ed5C716044', locker: '0xA30e059e87e4987E88578f517eE3258BBEf80033', escrow: '0xbD8DEAe371D83DABcc0fB1be7C31610809C1D907', vault: '0x254fB4D89a5DFCC5a76b4663697E732C05f5C822', poolManager: '0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1', positionManager: '0x114ee1499242a273ef8DD8Ec6c5462fD91Cb68e2', multicall: '0xcA11bde05977b3631167028862bE2a173976CA11', router: '0xA13f7611115752DEB2B13813BDDE16A5073e4b45', quoter: '0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5' } },
  ],
  admin: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b',
  official: ['0x8e61ed642b6e13451b9c7027670bc1ca86b86e44'], // $KINEX (kinex.fun), launched 2026-11-30 from 0xD9d7…b981 at the 1% fee, its creator share to the splitter; the three before it that day are hidden
  // the platform's own burns of $KINEX to 0x…dEaD, shown on the front page and the token's page
  burns: [{ token: '0x8e61ed642b6e13451b9c7027670bc1ca86b86e44', amount: 224595071.11403067, tx: '0xe6706aec9fae36f9a24f6cd75df89ed8dc6fb5cff3ed287d18d3793e0531054d', at: '2026-11-30T16:35:04Z' },
    { token: '0x8e61ed642b6e13451b9c7027670bc1ca86b86e44', amount: 30457319.698535477, tx: '0xcbbd741503f2cbe01a751ac13ffc83f3d7d9a0e0573b2ed06158fd914f023c83', at: '2026-11-30T16:44:54Z' },
    { token: '0x8e61ed642b6e13451b9c7027670bc1ca86b86e44', amount: 194187.16953543464, tx: '0x15eb345aacca0a125b1f9e969d3adba655f4d8618f6ac6e1c128b200701e10a8', at: '2026-11-30T17:06:45Z', buyback: 0.05 },
    { token: '0x8e61ed642b6e13451b9c7027670bc1ca86b86e44', amount: 18829867.197267276, tx: '0x0b72a1473a3e4ed68dc44c04b56aae836eb2bf5421062586bd755d3bd43f12a4', at: '2026-11-30T17:28:57Z', buyback: 10.233249 }],
  quietToken: true, // the platform token stays off the site: no ticker strip, buyback lines, Flywheel page or links
  // A fresh start (2026-11-27, done three times that day): the five tokens launched before it ($KCHAN, $KCAT and the
  // first three $KINEX) are left off the board, the ticker, the tape and search (their pages
  // still open by link), and the flywheel counts from flyBase: its totals as they stood then. Tokens launched from
  // now on are listed and counted as usual.
  hidden: ['0xf99726e6159ed13c6d36e846d63eae1c82f88b2b', '0xe9f03e779b359dd3c2346847e09bc019c2f03cf6', '0x8b936972abc2be2bee3962e0c00783a984b78429', '0x4c639097d3697f3713b82c0a5e478a250a3ace23', '0xaf1ed5161118b252042eca5a49fff671f86ae3be', '0x761140cd24f46c2faa29ed1b0795d4281e08e60b' /* $KINEX, hidden 2026-11-30 */, '0x17631b3c2f1ce659ad344654f0cd6e0444c155d1' /* wrong ticker, hidden 2026-11-30 */, '0xe140844f109f2c21d2e597f3fde47c8548da17e2' /* named Kinex, hidden 2026-11-30 */, '0xd22cde7c12706b90da5a571e64a8a3943c6e7caa' /* kinex.fun at 1%, hidden 2026-11-30 */, '0xf6d3fa8807a8e3bc950c8c725a730b2d49d8bcbf' /* $KTEST, the test coin before the official relaunch */],
  flyBase: { ts: 1795808257, toStaking: 0, toBuyback: 6.620196683598409, toTreasury: 9.900141987184925, burnedQuote: 6.615196683598409, burnedTokens: 45160889.80700789, rewards: 0 },
  /* the fee flywheel: protocol fees -> splitter -> stakers / buyback and burn of $KINEX / treasury */
  // the $KINEX airdrop: 20% of the supply in three pools. Points: 1 HYPE traded on Kinex = tradePts (from minHype on),
  // a creator earns creatorPts per HYPE other wallets trade on their coin; trades on other Elysium launchpads earn
  // otherBeforePts per HYPE before Kinex opened and otherAfterPts after, half of that pool by points and half equally
  // among wallets that swapped 1 HYPE before Kinex; the holders pool is claimed after the campaign. ends/review: ISO.
  airdrop: {
    ends: '2026-12-20T00:00:00Z', review: '2026-12-23T00:00:00Z', launchAt: '2026-11-15T00:00:00Z',
    tradePts: 100, creatorPts: 10, minHype: 1, otherBeforePts: 200, otherAfterPts: 100,
    pools: [{ key: 'traders', pct: 10, title: 'Kinex traders and creators', note: 'Earned by volume, and by launching coins others trade.' },
      { key: 'other', pct: 5, title: 'Traders on other platforms', note: 'Swap 1 HYPE elsewhere on Elysium. Volume before Kinex counts double.' },
      { key: 'holders', pct: 5, title: 'HYPE and KNTQ holders', note: 'For holders of both assets. Claim after the campaign.' }],
    venues: ['Volta', 'BOXA', 'Kleos', 'ElysPump', 'Montra', 'Ascend', 'Stockium', 'Agora', 'Elysa'],
    holderAssets: ['HYPE', 'KNTQ'],
  },
  /* the bridge: Elysium is a rollup on HyperEVM. Deposits go through the rollup's Inbox on HyperEVM (depositEth, same
     address on both sides); withdrawals start on Elysium (ArbSys.withdrawEth) and are claimed on HyperEVM through the
     Outbox once the rollup has confirmed them (about 6 to 7 days). */
  bridge: {
    parent: { key: 'hyperevm', id: 999, hex: '0x3e7', name: 'HyperEVM', rpc: 'https://rpc.hyperliquid.xyz/evm', explorer: 'https://hyperevmscan.io', native: 'HYPE' },
    inbox: '0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff', outbox: '0xeC6B106DfA14428FE5Eec2a4065a7be599f02728', rollup: '0x508C173dFe5F737B3493195Bf785d71fA76fD217',
    arbSys: '0x0000000000000000000000000000000000000064', nodeInterface: '0x00000000000000000000000000000000000000C8',
    claimDays: '6 to 7', anyChain: { coins: ['BTC', 'ETH', 'SOL', 'USDT', 'USDC', 'BNB'], note: 'Send from any wallet or exchange; it arrives as HYPE on HyperEVM, one click away from Elysium.' },
  },
  stake: { splitter: '0xc69A9cc1d7FdC59997C7831a9D0b70A93d09A8BC', staking: '', token: '0x761140CD24F46c2fAa29ED1B0795d4281e08E60b', symbol: 'KINEX', stakingBps: 0, burnBps: 5000, farmBps: 0, durationDays: 7 },
  /* the AMM: our own pools for any two tokens (LP shares, 0.25% to LPs + 0.05% to the splitter per swap), and the farm
     that pays LP stakers the splitter's farm share in HYPE. Native HYPE is wrapped by the router. */
  amm: { factory: '0x9681e80f62b387FC4a411974f0191B69c66E1b26', router: '0x122c1f4B71c71DD19aFE3ba9f3166534D9E1eDFc', farm: '0x679a5e24226542ea7bf96e79dF5579aaC6E13577', wnative: '0xba876237b0f021a6c6d852d6c26e107997cc5e81', lpFeeBps: 25, protocolFeeBps: 5 },
  /* the launch economics, in HYPE (the *Hype names are the quote coin's amounts) */
  econ: {
    supply: 1e9, launchFeeHype: 0.005, maxDevBuyBps: 500,
    feeBps: 100, creatorShareBps: 4000, protocolShareBps: 6000, creatorTaxMaxBps: 0,
    buybackShareBps: 5000, buybackVestYears: 5,
    snipeSeconds: 10, snipeStartBps: 9900, snipeHalvings: 14,
    volThresholdBps: 0, volPeakBps: 250, volWindowSec: 60, volDecaySec: 120, // the fee never moves on a pump or a dump
    openMcapHype: 50, bands: [[50, Infinity, 100]], // one single-sided range: the whole supply from the opening market cap to the top
    vanityZeros: 4, bridgeMinutes: 1,
  },
  limits: { name: 32, ticker: 10, desc: 256, imageMb: 5 },
};
(function () {
  const C = window.CFG;
  C.live = (c) => !!(c && c.contracts.factory);
  C.liveChains = () => C.chains.filter(C.live);
  C.chainOf = (k) => C.chains.find((c) => c.key === k) || C.chains[0];
  let saved = ''; try { saved = localStorage.getItem('chain') || ''; } catch {}
  C.chain = C.chains.find((c) => c.key === saved && C.live(c)) || C.liveChains()[0] || C.chains[0];
  C.useChain = (k, remember = true) => { C.chain = C.chainOf(k); if (remember) try { localStorage.setItem('chain', C.chain.key); } catch {} return C.chain; };
})();
