/* Cloverpad: the site's settings. The contracts below are live on Base mainnet. The first deployment, on Ethereum
   mainnet, is recorded in deployments/cloverpad-ethereum.json and is no longer shown. */
window.CFG = {
  brand: 'Cloverpad', token: 'CLOVER', live: true,
  // test launches kept off the site, and the coins marked official (the $CLOVER launch goes here)
  hidden: ['0x469D48934A6D0893F258225845298ff30e76DF78' /* $CCAT, Clover Cat: the Base test coin */], official: ['0x5089c8dF0fdf8AEF6eB6a7d2dCFA8450A1536793'], // $CLOVER (cloverpad.fun) on Base, launched with no first buy
  x: 'https://x.com/cloverpad_fun', // the project's X profile
  // burns of $CLOVER (Base) to 0x…dEaD, shown in the bar on every page
  burns: [{ token: '0x5089c8dF0fdf8AEF6eB6a7d2dCFA8450A1536793', amount: 50000000, tx: '0x0f0cc5605907c76a5efcb1c106ec69d10df227f394c6e5b8a0f7bf65474a035d', at: '2026-12-11T06:24:25Z' },
    { token: '0x5089c8dF0fdf8AEF6eB6a7d2dCFA8450A1536793', amount: 208059655.35649326, tx: '0xd83bc95c242d2ea7b1eabb704145f5e6b124366f61fd1fd35902cab3d44391c3', at: '2026-12-11T06:25:34Z' }],
  chain: { id: 8453, hex: '0x2105', name: 'Base', rpc: 'https://base-rpc.publicnode.com', explorer: 'https://basescan.org', explorerName: 'Basescan' },
  // Uniswap v4 on Base
  uniswap: { poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b', positionManager: '0x7C5f5A4bBd8fD63184577525326123B519429bDc', universalRouter: '0x6fF5693b99212Da76ad316178A184AB56D299b43' },
  // Base mainnet, deployed at block 68893922 (deployments/cloverpad-base.json). Every coin pays its own holders: factory.rewardsOf(coin) is the coin itself.
  contracts: { factory: '0xA79aFfA5C5b76035e9fe8401e111a42ce2E98859', launchHook: '0x3A28Df88cd7B0000EBC579fE0cff88048D5c68cc', feeVault: '0x043fE2824bcC4ac082d55CAd171Dc0c1c1E88494', locker: '0x51805B62C77373bdAC9947d3CD8C7dF9177c3e1E', nativeRouter: '0xe2bF6F2aa0797ead3A5417e7CBaF35bE40B6A9b8', pairLauncher: '', priceFeed: '', backstop: '', treasury: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
