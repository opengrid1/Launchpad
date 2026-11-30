# Launchport

Launchport is the launchpad on Base where your coin can pair with ETH, any Base token, or a coin from 12 other chains through its Pair token (cSOL, cPEPE, cNVDA...).

This repository holds the contracts that run Launchport:

- `contracts/` is the Solidity source of every contract Launchport deploys on Base (chain 8453). Each one will be verified on Basescan against its on-chain bytecode once deployed, so you can check that the code here is the code running there.
- The off-chain services (the price feed, the launch-rate signer and the on-demand opening of Pair token pools) are written separately and are not in this browser yet.

The contracts are a fork of the Duos contracts (MIT licence); see `NOTICE.md`.

## How this fork differs

- **Base and ETH.** Every coin trades in its own Uniswap v4 pool on Base, and buyers pay with ETH.
- **The liquidity is not burnt.** Each launch position is held by `PairPositionLocker`, and the locker's owner can withdraw any share of a launch's liquidity with `collect`. Ownership of the locker moves in two steps.
- **Launches can be paused.** The factory's administrator can pause new launches (coins already launched keep trading) and hands the role over in two steps.
- **Settings at deployment.** The opening and graduation market caps (`START_QUOTE`, `GRADUATION_QUOTE`) and the Universal Router the hook trusts are constructor settings.

## Contracts

| Contract | Address | What it does |
|---|---|---|
| PairV4Factory | not deployed yet | Launches every coin: creates the token, its Uniswap v4 pool and its liquidity position, records graduation |
| PairLaunchHook | not deployed yet | The Uniswap v4 hook on every coin's pool: takes the 1% fee (plus the creator's own fee) and credits it to the fee vault |
| PairFeeVault | not deployed yet | Holds every coin's fees until the creator and the treasury claim them |
| PairPositionLocker | not deployed yet | Holds each coin's liquidity position; its owner can withdraw a launch's liquidity with `collect` |
| PairNativeRouter | not deployed yet | Router for buys and sells of launch pools |
| PairPairLauncher | not deployed yet | Opens Pair token pools |
| PairPairHookV2 | one per Pair token | A Pair token pool: sells and buys the Pair token at its coin's price and holds the ETH reserve |
| PairToken | one per Pair token | A Pair token: a plain ERC-20 created by its pool |
| PairPriceFeed | not deployed yet | Prices written on chain by the price feed service |
| PairBackstop | not deployed yet | Treasury ETH that tops up a Pair token pool whose reserve runs low |

## Build and test

```
cd contracts
forge build
forge test
```

Solidity 0.8.26, via-IR. The fork tests run against Uniswap's own pool manager and position manager on Base:

```
BASE_RPC=https://mainnet.base.org forge test --match-contract BaseForkTest
```
