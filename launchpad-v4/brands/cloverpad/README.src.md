# Cloverpad

Cloverpad is a launchpad on Ethereum mainnet where holding pays: three quarters of every trading fee of a coin go to the people holding it, in ETH.

This browser holds the Solidity source of every contract Cloverpad runs on Ethereum (chain 1). Each contract is verified on Sourcify against its on-chain bytecode, so you can check that the code here is the code running there.

The contracts are a fork of the Duos contracts (MIT licence); see `NOTICE.md`.

## How a coin works

- **One transaction.** A launch creates the coin, its own Uniswap v4 pool paired with ETH and its liquidity position.
- **Fixed supply.** 1,000,000,000 coins, all placed in the pool. The coin has no mint function, no transfer tax, no wallet cap, no blacklist and no owner.
- **1% fee on every trade**, in ETH: 75% to the coin's holders and 25% to Cloverpad. There is no creator fee.
- **The first minute.** For sixty seconds after launch every buy and sell pays an extra fee that starts at 80% and falls in a straight line to the plain 1%. It is split the same way, 75% to holders. The launcher's own first buy, made inside the launch transaction, pays 1%.
- **Paid over 24 hours.** Fees reach holders as a stream over a day, pro rata to what each wallet holds, second by second. Nothing to stake and nothing to lock.
- **Claim any time.** A holder claims what the coin has earned them, in ETH, with `claim` (anyone can also send it to them with `claimFor`).
- **The coin pays its own holders.** The rewards are part of the coin's contract (`PairHolderRewards`). A transfer settles the two wallets' rewards in the coin's own storage and calls no other contract.
- **Who earns.** Wallets holding the coin. The coin's own pool, Cloverpad's contracts and burnt coins earn nothing, so their share goes to the holders.
- **Liquidity.** The launch position is held by `PairPositionLocker`. It is not burnt.

## Contracts

| Contract | Address | What it does |
|---|---|---|
| PairV4Factory | `0xDC941793af8556d96Cf023dAaBE7DcdE245E8789` | Launches every coin: creates the token, its Uniswap v4 pool and its liquidity position |
| PairTokenDeployer | `0x948c69438190c4383eEaa2A19A2B8D066D56509F` | Creates each coin's contract for the factory |
| PairLaunchToken | one per coin | The coin: a fixed-supply ERC-20 that pays its own holders (`PairHolderRewards`) |
| PairLaunchHook | `0xdF9F3110694c28F559b4E58E921d3895Ab4fa8Cc` | The Uniswap v4 hook on every coin's pool: takes the fee and credits it to the fee vault |
| PairFeeVault | `0xF0317Fc854a58452C3D79d5B5eb37E4C23a3887a` | Holds every coin's fees until the coin (for its holders) and Cloverpad collect them |
| PairPositionLocker | `0x9f6cCd52aEa144ef85371D6fb4d77ad7BD6566C5` | Holds each coin's liquidity position |
| PairNativeRouter | `0x37218E37A164AF50Cb8d31d54F4Eb83f50F332F5` | Router for buys and sells of launch pools |

Uniswap v4 on Ethereum: pool manager `0x000000000004444c5dc75cB358380D2e3dE08A90`, position manager `0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e`.

## Build and test

```
cd contracts
forge build
forge test
```

Solidity 0.8.26, via-IR. The tests run against Uniswap's own pool manager and cover the fee, the first-minute fee, the 75/25 split, the 24-hour stream, claims, and a fuzz test that the coin never owes its holders more than it holds.
