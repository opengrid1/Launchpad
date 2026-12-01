/* Launchport: the site's settings. `live` turns on once the contracts below are deployed on Base; until then the pages
   show sample data under a preview bar. The name, X account and contract addresses are filled in at deployment. */
window.CFG = {
  brand: 'Launchport', token: 'PORT', live: true,
  // test launches kept off the site, and the coins marked official (the $PORT launch goes here)
  hidden: ['0xA3Cc0369905c48d6D7Ab60C1227D06A43E5882CA', '0x3d4D11E036f6BEB2E187a39c866F45BC875Cf632', '0x885E656867CD31E8fAA2E192a2b42847D6673A77' /* the first $PORT, hidden 2026-12-01 */, '0x67a5b7bc0448743eB3ED4d57f478F478240b13cF', '0xA34f86dd47B95aed34EC64bCaEe026FCa6f2f72a' /* $PTEST test launches, 2026-12-01 */], official: ['0xc94011340cAA97eC6A9De6aFE8b3cB6F00e515e2'], // $PORT (launchport.fun), relaunched 2026-12-01 from 0xd9bd…8501, 2% creator fee to the treasury
  x: 'https://x.com/launchport_fun', // the project's X profile
  chain: { id: 8453, hex: '0x2105', name: 'Base', rpc: 'https://base-rpc.publicnode.com', explorer: 'https://basescan.org', explorerName: 'Basescan' },
  uniswap: { poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b', positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc', universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43' },
  // Base mainnet, deployed at block 64297964 (deployments/launchport-base.json). The Pair token side comes with its price service.
  contracts: { factory: '0x565Df44f2Db093d8F6B0f39502DEAA4C1EFB1188', launchHook: '0x3B2037d25A6Fb565670806b06706DFE4fE03E8CC', feeVault: '0x1E3fe2FD14B112A11E23E00a3C16D711C3738E26', locker: '0x89f45201706d3D751491687CBEef4f58e703d6Ed', nativeRouter: '0x616De5ed24C3e1562c53c9a507b4D1B0391EF702', pairLauncher: '', priceFeed: '', backstop: '', treasury: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
