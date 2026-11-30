# Buy and sell

Every trade is one Base transaction through the Uniswap Universal Router, paid in ETH or in the coin's Base pair token.

Each coin page on Launchport has a buy and sell panel. A trade is one transaction through Uniswap's Universal Router on Base, so it either completes in full or does not happen.

## What you pay with

| Coin paired with | Buy with | Route |
|---|---|---|
| ETH | ETH | ETH to the coin, one pool |
| A Pair token, for example cSOL | ETH | ETH to cSOL in the cSOL pool, then cSOL to the coin, in one transaction |
| A Base token, for example AERO | That token | AERO to the coin, one pool |

Selling runs the same route backwards and pays out ETH (or the Base token).

## Approvals

Buying with ETH needs no approval. Selling a coin, or buying with a Base token, needs two one-time approvals the first time: the token to Permit2, and Permit2 to the Universal Router. These are Uniswap's standard contracts; the panel asks for them before the trade when they are missing.

## Price protection

The panel quotes the trade before you sign and sets the least you accept in return. If the price moves further than that before the trade lands, the transaction fails and nothing is spent besides gas.

## What moves your coin's price

| Coin paired with | Its ETH price moves when |
|---|---|
| ETH | People buy or sell the coin |
| A Base token | People buy or sell the coin, or the token moves against ETH |
| A Pair token | People buy or sell the coin, or the coin the Pair token follows moves against ETH |

A worked example: your coin is paired with cSOL. Buyers push your coin up 100% in cSOL while SOL falls 50% against ETH. In ETH, your coin is back where it started.

## Other places to trade

Every pool is a Uniswap v4 pool. Terminals and aggregators that route through Uniswap v4 on Base can trade Launchport coins as well.

## Wallets

Any browser wallet that supports EVM chains works: MetaMask, Rabby, Coinbase Wallet, Phantom and others announce themselves to the site through EIP-6963 and appear under Connect. Gas is paid in ETH on Base.
