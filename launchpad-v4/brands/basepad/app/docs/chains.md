# Chains

Base, where every SkyPump coin lives, and the home chains its Pair tokens follow.

| Chain | Pair type | What trades |
|---|---|---|
| Base | Base pair | ETH and Base tokens, traded directly |
| Solana | Pair tokens | SOL and top Solana coins, priced by the feed |
| Ethereum | Pair tokens | PEPE, UNI and top Ethereum coins, priced by the feed |
| BNB | Pair tokens | Top BNB coins, priced by the feed |
| Arbitrum | Pair tokens | Top Arbitrum coins, priced by the feed |
| Avalanche | Pair tokens | Top Avalanche coins, priced by the feed |

Every SkyPump coin launches and trades on Base. The other chains are where the coins that Pair tokens follow have their main markets; nothing moves between chains, and the only link to them is the oracle price.

## Base

| | |
|---|---|
| Chain id | 8453 |
| Gas | ETH |
| RPC | https://mainnet.base.org |
| Explorer | basescan.org |
| DEX | Uniswap v4 (PoolManager 0x498581fF718922c3f8e6A244956aF099B2652b2b) |
| Oracle | The SkyPump price feed |

Base is an Ethereum layer 2 built on the OP Stack and incubated by Coinbase. Wallets that do not know it yet add it when the site asks them to switch.

## Home chains of Pair tokens

| Chain | Pair tokens, for example | Oracle |
|---|---|---|
| Solana | SOL, JUP, BONK, WIF, JTO, PYTH, RAY, PENGU | SkyPump price feed |
| Ethereum | PEPE, SHIB, UNI, AAVE, LINK, ENA | SkyPump price feed |
| BNB | BNB, CAKE, TWT, XVS, FLOKI | SkyPump price feed |
| Arbitrum | ARB, GMX, RDNT, MAGIC, PENDLE | SkyPump price feed |
| Avalanche | AVAX, JOE, QI, COQ | SkyPump price feed |

The live list for every chain will be on [Pairs](#/pairs) once the Pair token pools are deployed.
