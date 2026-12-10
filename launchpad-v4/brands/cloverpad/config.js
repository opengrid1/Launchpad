/* Cloverpad: the site's settings. the contracts below are live on Ethereum mainnet. The X account is filled in once the project has one. */
window.CFG = {
  brand: 'Cloverpad', token: 'CLOVER', live: true,
  // test launches kept off the site, and the coins marked official (the $CLOVER launch goes here)
  hidden: ['0x8596e9cEe13c736D0595e6aBb2eA389CCEad7957' /* $CCAT, Clover Cat: the mainnet test coin */], official: ['0x2538b3B2F4b31B399146E7134A629226d2EcAF31'], // $CLOVER (cloverpad.fun), launched with no first buy
  x: 'https://x.com/cloverpad_fun', // the project's X profile
  // burns of $CLOVER to 0x…dEaD, shown in the bar on every page
  burns: [{ token: '0x2538b3B2F4b31B399146E7134A629226d2EcAF31', amount: 50000000, tx: '0xd51b2be19dedc8bab80dd7f5b81f31e706f9c7ff0f07f949be4daa235443f5fd', at: '2026-12-10T16:12:35Z' },
    { token: '0x2538b3B2F4b31B399146E7134A629226d2EcAF31', amount: 199044639.48741996, tx: '0x3fa2a167e2daee5fdc746c983f7d18648a321b07b97598acdefba09952914c86', at: '2026-12-10T16:13:59Z' }],
  chain: { id: 1, hex: '0x1', name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', explorerName: 'Etherscan' },
  // Uniswap v4 on Ethereum mainnet
  uniswap: { poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90', positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e', universalRouter: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af' },
  // Ethereum mainnet, deployed at block 26598916 (deployments/cloverpad-ethereum.json). Every coin pays its own holders: factory.rewardsOf(coin) is the coin itself.
  contracts: { factory: '0xDC941793af8556d96Cf023dAaBE7DcdE245E8789', launchHook: '0xdF9F3110694c28F559b4E58E921d3895Ab4fa8Cc', feeVault: '0xF0317Fc854a58452C3D79d5B5eb37E4C23a3887a', locker: '0x9f6cCd52aEa144ef85371D6fb4d77ad7BD6566C5', nativeRouter: '0x37218E37A164AF50Cb8d31d54F4Eb83f50F332F5', pairLauncher: '', priceFeed: '', backstop: '', treasury: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
