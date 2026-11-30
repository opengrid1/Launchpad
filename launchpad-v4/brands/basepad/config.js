/* SkyPump site configuration: the Base launchpad. The Kinex contracts (the Pad stack, with the hook whose 3% fee is fixed
   at deployment) on Uniswap's own v4 deployment on Base, every coin paired with native ETH, and the Tidepool
   front-end in this brand's own look (theme.css, ridges.js). The contracts are not deployed yet: until their addresses
   are filled in below, `demo` shows sample coins under a preview bar. Built by build/tide-site.cjs <outDir> basepad. */
window.CFG = {
  demo: true, // a design preview with the sample coins in /demo-state.json until the contracts are live on Base
  brand: 'SkyPump', tagline: 'Launch on Base. ETH pair on Uniswap v4, a fixed 3% fee, 1.2% of every trade to the creator, and the protocol share buys $SKY back.',
  x: '', site: 'https://skypump.fun',
  walletConnect: { projectId: 'e1bda672d5deb56579fe084dddfb9174' }, // Reown (WalletConnect) project; public by design, it ships to every browser
  mode: 'live',
  chains: [
    // Base: Uniswap's own v4 deployment (pool manager, position manager, Universal Router and quoter, checked on Base)
    { key: 'base', evm: true, id: 8453, hex: '0x2105', name: 'Base', short: 'Base', quote: 'ETH', quoteName: 'ETH', native: 'ETH', usd: 1650, rpc: 'https://mainnet.base.org', rpcs: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'], explorer: 'https://basescan.org', logo: '/img/eth.svg', color: '#5ad7ff', blockSec: 2, main: true,
      pairs: [{"key":"eth","sym":"ETH","name":"ETH","addr":"0x0000000000000000000000000000000000000000","cfg":0,"decimals":18,"logo":"/img/eth.svg","kind":"crypto"}],
      contracts: { factory: '', hook: '', locker: '', escrow: '', vault: '', poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b', positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc', multicall: '0xcA11bde05977b3631167028862bE2a173976CA11', router: '0x6fF5693b99212Da76ad316178A184AB56D299b43', quoter: '0x0d5e0F971ED27FBfF6c2837bf31316121532048D' } },
  ],
  admin: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b',
  official: [], // $SKY once it has launched: shown with an Official tag
  hidden: [], // coins left off the board, the ticker, the tape and search; their pages still open by link
  /* the fee flywheel: protocol fees -> splitter -> buyback and burn of $SKY. No airdrop and no bridge on Base. */
  stake: { splitter: '', staking: '', token: '', symbol: 'SKY', stakingBps: 0, burnBps: 10000, farmBps: 0, durationDays: 7 },
  /* the AMM: our own pools for any two tokens (LP shares, 0.25% to LPs + 0.05% to the splitter per swap), and the farm
     that pays LP stakers the splitter's farm share in HYPE. Native HYPE is wrapped by the router. */
  amm: { factory: '', router: '', farm: '', wnative: '0x4200000000000000000000000000000000000006', lpFeeBps: 25, protocolFeeBps: 5 },
  /* the launch economics, in ETH (the *Hype names are the quote coin's amounts) */
  econ: {
    supply: 1e9, launchFeeHype: 0.0002, maxDevBuyBps: 500,
    feeBps: 300, creatorShareBps: 4000, protocolShareBps: 6000, creatorTaxMaxBps: 0,
    buybackShareBps: 5000, buybackVestYears: 5,
    snipeSeconds: 10, snipeStartBps: 9900, snipeHalvings: 14,
    volThresholdBps: 0, volPeakBps: 250, volWindowSec: 60, volDecaySec: 120, // the fee never moves on a pump or a dump
    openMcapHype: 1.75, bands: [[1.75, Infinity, 100]], // one single-sided range: the whole supply from the opening market cap to the top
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
