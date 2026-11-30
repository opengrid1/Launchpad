/* Launchport: the site's settings. `live` turns on once the contracts below are deployed on Base; until then the pages
   show sample data under a preview bar. The name, X account and contract addresses are filled in at deployment. */
window.CFG = {
  brand: 'Launchport', token: 'PORT', live: false,
  x: '', // the project's X profile, e.g. https://x.com/<handle>
  chain: { id: 8453, hex: '0x2105', name: 'Base', rpc: 'https://mainnet.base.org', explorer: 'https://basescan.org', explorerName: 'Basescan' },
  uniswap: { poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b', positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc', universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43' },
  contracts: { factory: '', launchHook: '', feeVault: '', locker: '', nativeRouter: '', pairLauncher: '', priceFeed: '', backstop: '', treasury: '' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
