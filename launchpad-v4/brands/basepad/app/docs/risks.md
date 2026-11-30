# Risks

What can go wrong when trading coins on Launchport, and what limits each risk.

Trading new coins carries real risk. Read this before you buy.

> **The liquidity is not burnt.** Every coin's launch position is held by Launchport's position locker, and the locker's owner can withdraw any share of any coin's launch liquidity, up to all of it, at any time, and send the coin and the pair it holds to any address. If that happens, the pool is thinner or empty, and holders may not be able to sell back at the curve price, or at all.

| Risk | What it means | What limits it |
|---|---|---|
| Liquidity withdrawal | The position locker's owner can call collect to take out any share of a coin's launch liquidity, up to 100%, whenever it chooses | Only the locker's owner can call collect, and every call emits a Collected event on Base; ownership moves only in two steps, an offer and an acceptance. Nothing in the contract limits how much is taken or when |
| Price | New coins can lose most of their value quickly | The launch position has no liquidity below the launch price, so while it stays whole the launch price is a floor in the pair token; size your trades for the rest |
| Launch pause | The factory's administrator can pause new launches | Coins already launched keep trading; the pause does not touch pools, fees or claims |
| The pair | A coin's ETH price moves with its pair token, and a Pair token moves with the coin it follows | Pick a pair you understand |
| Oracle | A Pair token pool depends on the Launchport price feed, which Launchport runs | Age checks on every swap, and pricing at the worse of the live price and its 30 minute average, see [Prices and safety](#/docs/prices) |
| The asset rises | When the coin a Pair token follows rises against ETH, its pool owes sellers more ETH than buyers paid in | The 1.5% fee goes into the reserve, circulation is capped per pool, and the backstop tops up approved pools, see [Reserves and the backstop](#/docs/reserves) |
| Treasury sweeps | Launchport's treasury can take reserve ETH above a pool's coverage level, so a swept pool has less behind it if its asset rises later | The coverage level is in the contract and never below 100% of what holders are owed, the ETH can only go to one fixed address, and every sweep shows on chain, see [The treasury sweep](#/docs/reserves) |
| Smart contracts | Launchport's contracts can contain bugs, and none can be upgraded | Tests locally and on a fork of Base against Uniswap's own pool manager and position manager, source on [Code](#/code), and every coin and Pair token in its own pool |
| Base | Launchport runs on one chain and its sequencer | Every trade either completes in full or does not happen |
| Display data | Lists and prices on the site can be a few minutes old | Trades settle on chain at pool and oracle prices, never the display price |

## Before you pair

- Check a Base token's contract on basescan.org, linked from every entry on [Pairs](#/pairs).
- Check a Pair token's reserve and coverage on [Pairs](#/pairs) before pairing with it.
