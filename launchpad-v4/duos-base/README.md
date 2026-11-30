# Duos

Duos is the launchpad on Elysium where your coin can pair with HYPE, any Elysium token, or a coin from 12 other chains through its c token (cSOL, cPEPE, cNVDA...).

This repository holds everything that runs Duos:

- `contracts/` is the Solidity source of every contract deployed on Elysium (chain 99901). Every one is verified on Sourcify against its on-chain bytecode, so you can check that the code here is the code running there.
- `scripts/` is the off-chain code: the treasury split that buys $DUOS, the on-demand opening of c-token pools, and the price feed service.

## Deployed contracts

| Contract | Address | What it does |
|---|---|---|
| PairV4Factory | [0xc7ad9350c9cC36b4CB0A8a22e37A5Ad7ac3df1a1](https://repo.sourcify.dev/99901/0xc7ad9350c9cC36b4CB0A8a22e37A5Ad7ac3df1a1) | Launches every coin: creates the token, its Uniswap v4 pool and its burnt liquidity position, records graduation |
| PairLaunchHook | [0x8Ca3b3d774b244fa475c6D9B785feF66889e68Cc](https://repo.sourcify.dev/99901/0x8Ca3b3d774b244fa475c6D9B785feF66889e68Cc) | The Uniswap v4 hook on every coin's pool: takes the 1% fee (plus the creator's own fee) and credits it to the fee vault |
| PairFeeVault | [0x34C77d0Fb0c98Aa3c3f124Af8b904C6942F2Fd69](https://repo.sourcify.dev/99901/0x34C77d0Fb0c98Aa3c3f124Af8b904C6942F2Fd69) | Holds every coin's fees until the creator and Duos claim them |
| PairPositionLocker | [0x154179864976055fBa6834c366D755000050be06](https://repo.sourcify.dev/99901/0x154179864976055fBa6834c366D755000050be06) | Mints each coin's liquidity position to 0x…dEaD in the launch transaction |
| PairNativeRouter | [0xD53917c46DBD5fE382e65702B0B6e98f121bcbb0](https://repo.sourcify.dev/99901/0xD53917c46DBD5fE382e65702B0B6e98f121bcbb0) | Router for buys and sells of launch pools |
| PairReleaseDeployer | [0xb27c06b0f96173cc2544ba851d30161cc9189c3f](https://repo.sourcify.dev/99901/0xb27c06b0f96173cc2544ba851d30161cc9189c3f) | Deployed the suite above at predictable addresses, then sealed itself |
| PairLaunchToken (example: a coin) | [0xaF1f791DEd884E183Bea01A3160d50394D96809b](https://repo.sourcify.dev/99901/0xaF1f791DEd884E183Bea01A3160d50394D96809b) | Every coin: a plain ERC-20, 1 billion supply, no owner, no mint, no transfer tax |
| PairPairLauncher | [0xbc100eff6b767929ea0610f29e0fe55c0f954365](https://repo.sourcify.dev/99901/0xbc100eff6b767929ea0610f29e0fe55c0f954365) | Opens c-token pools |
| PairPairHookV2 (example: cMARSCOIN) | [0xA3FE11d4ABFa21a5b6C2eb090690Db0ec5ed2a80](https://repo.sourcify.dev/99901/0xA3FE11d4ABFa21a5b6C2eb090690Db0ec5ed2a80) | A c-token pool: sells and buys the c token at its asset's price, holds the HYPE reserve, treasury sweep above 150% of what holders are owed |
| PairToken (example: cMARSCOIN) | [0xBeD4D1a8B71a81429b66EaF0Da68F1601bB0CFEe](https://repo.sourcify.dev/99901/0xBeD4D1a8B71a81429b66EaF0Da68F1601bB0CFEe) | A c token: plain ERC-20 created by its pool |
| PairPriceFeed | [0xb6e8fdaeed1ab226f86f3fdc5e3d456a299664e0](https://repo.sourcify.dev/99901/0xb6e8fdaeed1ab226f86f3fdc5e3d456a299664e0) | Prices written on chain by the price feed service |
| PairFeedSource (HYPE) | [0x8247793b93C08fcB29B684d82A3D7320Fb63cE66](https://repo.sourcify.dev/99901/0x8247793b93C08fcB29B684d82A3D7320Fb63cE66) | One asset's price as read by its pool |
| PairBackstop | [0x2946c12d9a79882f285c0960fab18d35bb3132a8](https://repo.sourcify.dev/99901/0x2946c12d9a79882f285c0960fab18d35bb3132a8) | Treasury HYPE that tops up a c-token pool whose reserve runs low |

The treasury and Duos's fee recipient is `0xf4c4d11B99C921c0Bf676a3e89ee1324ABC9ad1c`. Its split runs and buybacks are published at [duos.finance/api/rh/treasury](https://duos.finance/api/rh/treasury).

## Build and test

```
cd contracts
forge build
forge test
```

Solidity 0.8.26, via-IR, 200 optimizer runs, Cancun. Uniswap v4 core and periphery are vendored in `contracts/lib`.

## Links

[duos.finance](https://duos.finance) · [docs.duos.finance](https://docs.duos.finance) · [x.com/DuosCC](https://x.com/DuosCC)
