/* Lootbag deployment config, read by the site, the admin page and the wallet connection. Addresses are the Base mainnet deployment recorded in deployments/lootbag-base.json. */
window.LB_CFG = {
  chainId: 8453,
  chainName: 'Base',
  // Public RPCs, tried in this order. They rate-limit and drop out, so there is more than one.
  rpc: 'https://base-rpc.publicnode.com',
  rpcFallbacks: ['https://mainnet.base.org', 'https://base.drpc.org'],
  explorer: 'https://basescan.org',
  // the log cache (api/logs.js): closed windows of history, kept by the CDN. Empty reads everything from the RPC.
  logsApi: '/api/logs',
  // the wallet that owns the contracts and runs the rounds by hand
  owner: '0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b',
  // Reown (WalletConnect) project id: public, it only identifies the site to Reown. The site's domain must be on
  // the project's allowlist in the Reown dashboard, or mobile wallets will refuse the connection.
  walletConnect: { projectId: 'e1bda672d5deb56579fe084dddfb9174' },
  startBlock: 63678243,
  contracts: {
    factory: '0xa15eA83E21EF798BEf73C0F52e600222b703A7B8',
    hook: '0xaFB8D0d68bdb211773F29cE4A00046290F136acC',
    payout: '0x8e97066CA819174c39962fd805C789Ef1Af6B761',
    swapper: '0xeE9bbF6FBcA730deEf9f18963716A9671ABC8512',
    bags: '0x0e197dA68993753ac0A7A7149Db15c4063d29108',
    airdrop: '0xC240C29BfA1Cf2B79f95f27f3642f74d660052aD',
    router: '0x63DB76c5E45D82c28F504BEB1804d086Fc37C61f',
    poolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b',
  },
  multicall: '0xcA11bde05977b3631167028862bE2a173976CA11',
  // where the USD prices of ETH and VVV are read: their pools against USDC
  pools: { ethUsdc: '0xb2cc224c1c9feE385f8ad6a55b4d94E92359DC59', vvvUsdc: '0x67A11022B7B6ed66f81233F6C8Ed6e48F7826530' },
  // true only when the factory in use cannot withdraw a pool's liquidity. This one can (collect), so it is false.
  liquidityLocked: false,
  // pre-launch addresses where the draft wording (written for the next contracts) shows by default, under its strip
  draftHosts: [], // none: every address shows the wording that is true of the contracts in use
  // Lootbag's own coin, $LOOTBAG ("lootbag.fun", paired with ETH, pays ETH): the site shows this address as
  // official. The contracts were deployed again on 2026-11-29 for a fresh start (the same code; the earlier
  // deployment is in deployments/lootbag-base.second.json), and this $LOOTBAG is the one launched on them.
  loot: '0xFfcD583679aD418d4b66F063394DedAE34162F17',
  // The X account the site links to (header, footer, and the official coin's page).
  x: 'https://x.com/eldryn_111',
  // X links the site does not show: the official coin's launch named the earlier account on-chain (a coin's links
  // are set once), so a coin link to one of these accounts is left out.
  noX: ['lootbag_fun'],
  // coins left off the board, the coin lists and search; their own page still opens from a direct link.
  // hiddenBefore, a block number, would leave off every coin launched up to it.
  hidden: ['0x12211bc2674f1395ce682322f1d1719D036897d5'], // the test coin ($LTEST) launched to check the new contracts
  tokens: {
    VVV: ['0xacfE6019Ed1A7Dc6f7B508C02d1b04ec88cC21bf', 18],
    WETH: ['0x4200000000000000000000000000000000000006', 18],
    USDC: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6],
  },
};
// Testing against a local fork: on localhost only, localStorage 'lb-test' (JSON) overrides fields of this config.
try {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { const t = JSON.parse(localStorage.getItem('lb-test') || 'null'); if (t) Object.assign(window.LB_CFG, t); }
} catch (e) { /* no storage */ }
// The draft view shows the text written for the next contracts, under a strip that says so. It changes words only.
// It is on by default on LB_CFG.draftHosts (the pre-launch address) and off everywhere else; ?draft=1 or /draft turns
// it on in that browser, ?draft=0 turns it off, and the choice is remembered there.
try {
  if (typeof location !== 'undefined') {
    if (/[?&]draft=1\b/.test(location.search)) localStorage.setItem('lb-draft', '1');
    if (/[?&]draft=0\b/.test(location.search)) localStorage.setItem('lb-draft', '0');
    const choice = localStorage.getItem('lb-draft');
    if (choice === '1' || (choice !== '0' && window.LB_CFG.draftHosts.includes(location.hostname))) window.LB_CFG.draft = true;
  }
} catch (e) { /* not a browser, or no storage */ }
