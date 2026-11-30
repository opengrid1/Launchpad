# How a Pair token works

A Pair token's own Uniswap v4 pool sells and buys it for ETH at the oracle price. One buy and one sell, followed through the pool.

> **One Universal Router transaction**
>
> 1. **Buyer's wallet** pays ETH on Base.
> 2. **cSOL / ETH pool**: the ETH joins the reserve, and cSOL comes out at the oracle price. The Launchport price feed is checked on every trade.
> 3. **COIN / cSOL pool**: your coin's Uniswap v4 launch pool takes the cSOL.
> 4. **Wallet** gets COIN.

A Pair token, such as cSOL, is an ERC-20 on Base. It has exactly one pool: a Uniswap v4 pool against ETH whose hook contract owns all of its liquidity. The hook creates the token when it is deployed, with a fixed supply minted once, set for each pool at deployment. The token has no owner and no mint or burn function. The unsold supply stays inside the pool, and the hook moves tokens between that stock and the buyers and sellers.

## The two bands

The hook keeps two positions in its pool, each a set number of ticks wide (the width is fixed when the pool is deployed):

- **Buy band**, just below the oracle price: cSOL from the unsold supply, up to a set amount of ETH worth at a time. A buyer's ETH goes in here. Buyers pay the higher price: cSOL costs more ETH.
- **Sell band**, just above the oracle price: every wei of ETH the pool holds. A seller's cSOL goes in here. Sellers get the lower price: cSOL costs less ETH.

Between the two bands is the spread. It covers the live oracle price with its confidence band (the spread between the exchanges behind it) on both sides, and it stretches further to the 30 minute moving average whenever the average lags the live price (see [Prices and safety](#/docs/prices)). In calm markets the spread is a few ticks.

## A buy

1. A buyer swaps ETH for cSOL through the Universal Router, usually as the first hop of a coin buy.
2. Before the swap runs, the hook reads the oracle. If the price has moved, it lifts both bands, moves the pool to the new buy price, and puts them back around the new price. If the price is too old, the swap reverts and nothing moves.
3. The swap runs through the buy band like any Uniswap swap. The buyer pays the 1.5% pool fee and receives cSOL at the buy price.
4. The buyer's ETH now sits in the pool and joins the reserve on the next move.

## A sell

1. A seller swaps cSOL for ETH, usually as the last hop of a coin sale.
2. The hook checks the oracle and moves the bands the same way.
3. The swap runs through the sell band. The seller pays the 1.5% fee and receives ETH at the sell price. The cSOL that came back returns to the unsold supply on the next move.

A swap bigger than the bands can fill reverts whole, and nothing is spent besides gas, unless the swap's own price limit stops it inside the bands. Before a swap that does not fit, the hook moves the bands once more, since a new window, a sale or a larger reserve may have made room. The pool's maxSwap() shows the largest swap it fills right now.

## Who can change the pool

Nobody. The hook has no owner, and it rejects liquidity from any other address. Its ETH leaves through sells and through treasury sweeps, which stop at the coverage level set in the pool, never below 100% of what holders are owed (see [Reserves](#/docs/reserves)). Anyone can call poke() to record a fresh oracle price and move the bands; it takes no input and moves no funds.

The limits are fixed when each pool is deployed:

| Limit | cSOL |
|---|---|
| Band width | Set at deployment |
| New cSOL offered per move | Up to a set ETH value, set at deployment |
| cSOL in circulation | A base amount of ETH worth, plus 2 ETH for every 1 ETH the reserve holds above what it owes (see [Reserves](#/docs/reserves)) |
| New cSOL per window | Up to a set ETH value per window, both set at deployment |
| Total supply | Fixed at deployment, the hard ceiling |
| Moving average | 30 minutes |
| Pool fee | 1.5%, the same in every Pair token pool |

## Why terminals see it

The bands are ordinary Uniswap v4 liquidity, so every swap emits Uniswap's standard Swap event with real amounts and price. Indexers price the pool the same way they price any Uniswap v4 pool.

## Where the price comes from

Every Pair token reads the Launchport price feed, one contract on Base that holds every coin's USD price and ETH's own:

- Launchport's price service reads the public spot prices of major exchanges.
- A coin's price is the median of the exchanges that quote it. Quotes far from the others are dropped as outliers, and at least 3 exchanges must agree before the service writes a price on Base. The spread between them becomes the price's confidence band, which widens the pool's spread when exchanges disagree.
- The service writes prices in batches, one transaction for many coins.
- Every write stamps a heartbeat, and a write with no prices in it still stamps one. The feed serves a price only while that heartbeat is recent and the price itself is not too old; both limits are fixed when the feed is deployed. If the service stops, every pool that reads it stops trading once the heartbeat runs out. A round trip through a Pair token pool pays 3% in fees and a sale gets the lower of the live price and its 30 minute average, so a small lag cannot be traded against.

The feed's owner adds coins and names the key that writes prices; that key can only write prices and cannot touch a pool or its reserve.
