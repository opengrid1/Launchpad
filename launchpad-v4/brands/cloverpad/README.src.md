# Cloverpad

Cloverpad is a launchpad on Base where holding pays: three quarters of every trading fee of a coin go to the people holding it, in ETH.

This browser holds the Solidity source of every contract Cloverpad runs on Base (chain 8453). Each contract is verified on Sourcify against its on-chain bytecode, so you can check that the code here is the code running there.

The contracts are a fork of the Duos contracts (MIT licence); see `NOTICE.md`.

## How a coin works

- **One transaction.** A launch creates the coin, its own Uniswap v4 pool paired with ETH and its liquidity position.
- **Fixed supply.** 1,000,000,000 coins, all placed in the pool. The coin has no mint function, no transfer tax, no wallet cap, no blacklist and no owner.
- **1% fee on every trade**, in ETH: 75% to the coin's holders and 25% to Cloverpad. There is no creator fee.
- **The first minute.** For sixty seconds after launch every buy and sell pays an extra fee that starts at 80% and falls in a straight line to the plain 1%. It is split the same way, 75% to holders. The launcher's own first buy, made inside the launch transaction, pays 1%.
- **Paid over 24 hours.** Fees reach holders as a stream over a day, pro rata to what each wallet holds, second by second. Nothing to stake and nothing to lock.
- **Claim any time.** A holder claims what the coin has earned them, in ETH, with `claim`. Only the holder can trigger their own payment.
- **The coin pays its own holders.** The rewards are part of the coin's contract (`PairHolderRewards`). A transfer settles the two wallets' rewards in the coin's own storage and calls no other contract.
- **Who earns.** Wallets holding the coin. The coin's own pool, Cloverpad's contracts and burnt coins earn nothing, so their share goes to the holders.
- **Liquidity.** The launch position is held by `PairPositionLocker`. It is not burnt: the locker's owner can withdraw it.

## Contracts

| Contract | Address | What it does |
|---|---|---|
| PairV4Factory | `0xA79aFfA5C5b76035e9fe8401e111a42ce2E98859` | Launches every coin: creates the token, its Uniswap v4 pool and its liquidity position |
| PairTokenDeployer | `0x0B17051078505A4EADcEc289c6cC551F04757129` | Creates each coin's contract for the factory |
| PairLaunchToken | one per coin | The coin: a fixed-supply ERC-20 that pays its own holders (`PairHolderRewards`) |
| PairLaunchHook | `0x3A28Df88cd7B0000EBC579fE0cff88048D5c68cc` | The Uniswap v4 hook on every coin's pool: takes the fee and credits it to the fee vault |
| PairFeeVault | `0x043fE2824bcC4ac082d55CAd171Dc0c1c1E88494` | Holds every coin's fees until the coin (for its holders) and Cloverpad collect them |
| PairPositionLocker | `0x51805B62C77373bdAC9947d3CD8C7dF9177c3e1E` | Holds each coin's liquidity position |
| PairNativeRouter | `0xe2bF6F2aa0797ead3A5417e7CBaF35bE40B6A9b8` | Router for buys and sells of launch pools |

Uniswap v4 on Base: pool manager `0x498581fF718922c3f8e6A244956aF099B2652b2b`, position manager `0x7C5f5A4bBd8fD63184577525326123B519429bDc`.

## Build and test

```
cd contracts
forge build
forge test
```

Solidity 0.8.26, via-IR. The tests run against Uniswap's own pool manager and cover the fee, the first-minute fee, the 75/25 split, the 24-hour stream, claims, and a fuzz test that the coin never owes its holders more than it holds.
