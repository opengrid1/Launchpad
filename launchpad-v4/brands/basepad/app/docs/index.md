# Introduction

Launchport is a launchpad on Base where every coin is paired against what you choose: ETH, a Base token, or a Pair token that follows a coin from 12 other chains, including Solana, Ethereum, Elysium, BNB and Robinhood.

When you launch a coin on Launchport, you pick what it trades against. That can be ETH, a Base token such as USDC or AERO, or a Pair token that follows a coin on another chain, such as cSOL for SOL. Your coin launches on Base in its own Uniswap v4 pool, and buyers pay with ETH.

There are two kinds of pairs:

| Pair | Paired with | Trading fee |
|---|---|---|
| Base pair | ETH or a Base token | 1% |
| Pair token pair | A Pair token that follows a coin from one of 12 other chains | 2.5% (1% coin pool plus 1.5% Pair token pool) |

A Pair token is an ERC-20 on Base. Its own Uniswap v4 pool sells and buys it for ETH at the oracle price of the coin it follows, from the Launchport price feed (the median of public exchange prices). When SOL rises 20% against ETH, cSOL rises 20% with it, and so does every coin priced in cSOL.

Every pool is a Uniswap v4 pool, so the swaps are standard Uniswap events that indexers read.

Launchport's contracts are built and tested, including on a copy of Base, and they go on Base mainnet next. See [What's live](#/docs/status).

## Where to go next

- [Launch a coin](#/docs/launch) walks through the launch page and what the launch transaction does.
- [Buy and sell](#/docs/trade) covers routing, approvals and what moves a coin's price.
- [Base pairs and Pair tokens](#/docs/pairs) compares the two pair types.
- [How a Pair token works](#/docs/pair-tokens) follows a buy and a sell through a Pair token pool.
- [Prices and safety](#/docs/prices) explains the oracle checks and the moving average.
- [Contracts](#/docs/contracts) lists every contract.
