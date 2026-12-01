/* Cradle: the site's settings. `live` turns on once the contracts below are deployed on Ethereum mainnet; until then
   the pages show sample data under a preview bar. The X account and contract addresses are filled in at deployment. */
window.CFG = {
  brand: 'Cradle', token: 'CRADLE', live: true,
  // test launches kept off the site, and the coins marked official (the $CRADLE launch goes here)
  hidden: ['0x761C522AF88013aB3a80ab2BACe7d647eDAD9F1C' /* $CTEST, the mainnet end-to-end test */], official: ['0x3209373Cd51c85230a4bD35735cB339825E3FA15'], // $CRADLE (cradlepad.fun), 2% creator fee to the treasury
  x: '', // the project's X profile, once it has one
  tg: 'https://t.me/+XZV-KD3Ud7kwODVl', // the Telegram group
  // the platform's own burns of $CRADLE to 0x…dEaD, shown in the bar on every page and on the front page
  burns: [{ token: '0x3209373Cd51c85230a4bD35735cB339825E3FA15', amount: 199783405.75312757, tx: '0xbfebae6e18010349e90ee620a68f5737b2dd2debeaa50da845fe70fc2a83f2cc', at: '2026-12-01T17:23:47Z' },
    { token: '0x3209373Cd51c85230a4bD35735cB339825E3FA15', amount: 60730465.25414655, tx: '0xf8e1aee9f5bd71b748118d59c25a01626abf3e3e78e45fa1cac37608d25d01d4', at: '2026-12-01T17:30:59Z' },
    { token: '0x3209373Cd51c85230a4bD35735cB339825E3FA15', amount: 64581105.80260519, tx: '0xa27424f3354cf592fd930089b2448f78214766fb66405c9f9aeadc413384b89f', at: '2026-12-01T18:01:23Z' }],
  chain: { id: 1, hex: '0x1', name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', explorer: 'https://etherscan.io', explorerName: 'Etherscan' },
  // Uniswap v4 on Ethereum mainnet
  uniswap: { poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90', positionManager: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e', universalRouter: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af' },
  // Ethereum mainnet, deployed at block 26536637 (deployments/cradle-ethereum.json). The Pair token side comes with its price service.
  contracts: { factory: '0xbD27D57e93eC940F52523075Ff22Cca39c896f66', launchHook: '0x47a98be4615fEA2e68D6183057984B44B04468cC', feeVault: '0x42656bAc062Cd8d676d5B94cE297aA0D21ac6007', locker: '0x134D2aDB019642588065Ce21C3D942b23c651905', nativeRouter: '0xD00714b57BcEEAf3E7A584fE3930fB8452925C71', pairLauncher: '', priceFeed: '', backstop: '', treasury: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b' },
  fees: { baseBps: 100, creatorBaseBps: 50, creatorOptions: [0, 100, 200, 300, 500, 900], pairTokenBps: 150 },
  supply: 1e9, startEth: 2.5, graduateEth: 4.3,
};
