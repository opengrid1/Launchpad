# Base pairs and Pair tokens

What each pair type is made of, where its price comes from, and what it costs.

| | Base pair | Pair token pair |
|---|---|---|
| Paired with | ETH or a Base token | A Pair token, for example cSOL |
| Where the pair's price comes from | Its own markets on Base | An oracle price of the coin it follows, from the Launchport price feed (the median of public exchange prices) |
| What backs the pair | The token itself | The ETH reserve of the Pair token's pool |
| Trading fee | 1% | 2.5% (1% coin pool plus 1.5% Pair token pool) |
| Buyers pay with | ETH, or the Base token | ETH |

## Base pairs

Your coin's Uniswap v4 pool holds your coin and the pair token. ETH is the default. Pairing with a Base token, such as USDC, AERO or a community coin like BRETT, puts that token in your pool, so your coin is priced in it and buyers pay with it.

## Pair token pairs

A Pair token lets your coin trade against a coin that lives on another chain while every trade stays on Base. cSOL follows SOL and cPEPE follows PEPE. Each Pair token has one pool, against ETH, that sells new tokens and buys them back at the oracle price. Pair tokens are ordinary ERC-20s: they sit in wallets, show on explorers and can be held on their own.

[How a Pair token works](#/docs/pair-tokens) covers the pool, [Prices and safety](#/docs/prices) the oracle checks, and [Reserves and the backstop](#/docs/reserves) what pays sellers.

## Which one to pick

- Pick ETH for the lowest fee and the widest terminal coverage.
- Pick a Base token to tie your coin to a Base community, at the same 1%.
- Pick a Pair token to tie your coin to a coin from another chain, traded with ETH on Base.
