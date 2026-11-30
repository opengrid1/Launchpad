# Pairable tokens

Which tokens a coin can be paired with on Base, how the list is built, and which Pair tokens exist.

## Base tokens

A coin can pair directly with ETH or with any Base token that trades in a DEX pool, memecoins included. The Launchport server builds the list:

- It reads the busiest pools on Base, network-wide and on each DEX: Uniswap, Aerodrome and the rest.
- Pools on launchpad bonding curves are skipped: a coin that has not migrated to a DEX pool yet is not listed.
- For each token it counts a pool for at most twice its smaller side. A fresh launch whose pool holds its own supply and almost no ETH counts for the ETH it holds, and a token whose pools have never traded counts for nothing.
- It keeps the tokens with at least $1,000 of that two-sided liquidity, deepest first. ETH comes first; native ETH and WETH count as one entry, since Launchport pools use native ETH.

The list includes tokens such as USDC, cbBTC, AERO, VIRTUAL, DEGEN, BRETT and TOSHI. When you launch, the server prices your pair token again at that moment, so the launch rate follows the token's current price.

## Pair tokens

A Pair token exists for a coin from another chain once Launchport deploys its pool through the Pair token launcher. Only the launcher's owner can launch a pool, and the launcher records every pool it launched, so its list is the source of truth: [Pairs](#/pairs) shows every pool it has launched, by chain.

Every coin is priced by the Launchport price feed (see [How a Pair token works](#/docs/pair-tokens)). The coins it will track come from the 12 home chains:

| Home chain | Examples |
|---|---|
| Solana | SOL, JUP, BONK, WIF, JTO, PYTH, RAY, PENGU |
| Ethereum | BTC, PEPE, SHIB, UNI, AAVE, LINK, ENA, LDO |
| Elysium | HYPE, KNTQ |
| BNB | BNB, CAKE, TWT, XVS, FLOKI, SFP, ID |
| Robinhood | NVDA, TSLA, AAPL, SPCX, GOOGL, META, COIN, CRCL, SPY, QQQ (tokenized stocks and funds) |
| Arbitrum | ARB, GMX, RDNT, MAGIC, PENDLE, GRAIL, GAINS |
| Avalanche | AVAX, JOE, QI, BTC.b, COQ, PNG |
| Polygon | POL, QUICK, GHST |
| Sui | SUI, CETUS, DEEP, WAL, NAVX, SEND |
| Tron | TRX, JST, SUN, BTT, WIN |
| TON | TON, NOT, DOGS, HMSTR, CATI, MAJOR |
| Aptos | APT, THL |

How a coin gets on the feed:

- A coin needs prices from at least 3 major exchanges that agree; the feed's price is their median, with outliers dropped.
- Each coin is listed once, on its home chain, and only coins from the 12 home chains are listed.

Every coin on the feed can have its own Pair token pool. The pool limits are on [How a Pair token works](#/docs/pair-tokens) and [Reserves](#/docs/reserves).

## Checking a token

Every Base token on [Pairs](#/pairs) links to its contract on basescan.org. Pair token contracts are listed on [Contracts](#/docs/contracts) once they are deployed.
