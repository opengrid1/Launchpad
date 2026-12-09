/* Cloverpad: the site's settings. `live` turns on once the contracts below are deployed on Ethereum mainnet; until then
   the pages show sample data under a preview bar. The X account and contract addresses are filled in at deployment. */
window.CFG = {
  brand: 'Cloverpad', token: 'CLOVER', live: false,
  // test launches kept off the site, and the coins marked official (the $CLOVER launch goes here)
  hidden: [], official: [],
  x: '', // the project's X profile, once it has one
  chain: { id: 1, hex: '0x1', name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', explorerName: 'Etherscan' },
  // Uniswap v4 on Ethereum mainnet
  uniswap: { poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90', positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e', universalRouter: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af' },
  // filled in at deployment (deployments/cloverpad-ethereum.json)
  contracts: { factory: '', launchHook: '', feeVault: '', locker: '', nativeRouter: '', pairLauncher: '', priceFeed: '', backstop: '', treasury: '' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
