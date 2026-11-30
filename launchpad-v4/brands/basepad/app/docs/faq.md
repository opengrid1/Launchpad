# FAQ

Short answers to the questions people ask most about Launchport.

## Which wallet do I need?

Any browser wallet for EVM chains, such as MetaMask, Rabby or Coinbase Wallet, with some ETH on Base for gas and buys. The site adds Base to the wallet if needed.

## Do I own SOL when I buy cSOL?

You own cSOL, an ERC-20 on Base whose pool buys it back for ETH at SOL's oracle price. Nothing is bridged or wrapped, and no SOL is held for you.

## Why is the fee higher on Pair token pairs?

The trade passes through two pools: 1% in your coin's pool and 1.5% in the Pair token pool, which goes into that pool's reserve. See [Fees](#/docs/fees).

## Can I pair with any token?

ETH, any Base token trading in a DEX pool with at least $1,000 of liquidity (memecoins included), or any Pair token on the list. See [Pairable tokens](#/docs/coins).

## Can a coin fall below its starting price?

Not in its pair token while its launch position stays whole: if every holder sells, the pool returns to its starting price, before and after graduation. The locker's owner can withdraw launch liquidity, and after graduation anyone can add liquidity below the starting price; either changes this. See [The curve and graduation](#/docs/curve).

## Is the liquidity burned?

No. A coin's whole launch position is a Uniswap v4 position NFT minted to Launchport's position locker in the launch transaction. The locker's owner can withdraw any share of it, up to all of it, with collect, and every withdrawal emits a Collected event on Base. See [Risks](#/docs/risks) and [Contracts](#/docs/contracts).

## Can a coin be paused, minted or blocked from selling?

A coin cannot be paused or minted. Every coin is a plain ERC-20 with a fixed supply of 1 billion and no owner, mint, blacklist or transfer tax; holders can burn their own tokens. The pool fee is fixed at launch (1%, plus the creator's own fee of up to 9% if they set one), and no Launchport role can pause a pool or change its fee. The factory's administrator can pause new launches only. Selling needs liquidity in the pool, though, and the locker's owner can withdraw a coin's launch liquidity, which can leave nothing to sell into. See [Risks](#/docs/risks).

## What happens if an oracle stops?

Swaps in that Pair token pool fail until a fresh price arrives. Nothing trades at an old price. Coins paired with ETH or a Base token use no oracle.

## Can a coin's pair change after launch?

No. The pair is part of the coin's pool and is set at launch.

## How do I claim creator fees?

Open your coin's page with the creator wallet connected and press Claim. See [Fees](#/docs/fees).

## When can I launch?

Once Launchport's contracts are deployed on Base, from any wallet with ETH on Base. Until then the site shows sample coins. See [Launch a coin](#/docs/launch) and [What's live](#/docs/status).
