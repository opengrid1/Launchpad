# Prices and safety

Which prices Launchport uses, how old each may be, and how the moving average makes oracle manipulation unprofitable.

Launchport uses two kinds of price, for two different jobs.

| Price | Used for | Source | Age |
|---|---|---|---|
| Display prices | Launchport lists, market caps, the launch page | Market data for Base pools, and the Pair token pools themselves, cached on the Launchport server | Can be a few minutes old |
| Trade prices | Every swap in a Pair token pool | The Launchport price feed, read on Base inside the swap | Checked against the block time |

Display prices never settle a trade. Coin pools have no oracle at all: a coin's price is set by its own Uniswap pool.

## The oracle check

Every swap in a Pair token pool reads two prices: the asset in USD and ETH in USD. The hook stops the swap when either one is older than its limit: the feed's maximum price age, and its heartbeat window for the price service, see [How a Pair token works](#/docs/pair-tokens).

## The moving average

The hook keeps a moving average of the oracle price with a 30 minute time constant. It is read on every swap and recorded every time the bands move and on every poke(). A new price gains weight only as real time passes, at most 60 seconds' worth per update, so a price that appears for one block barely moves the average. Each trade uses the worse of the two for the trader:

- a buyer of cSOL pays the higher of the live price and the average
- a seller of cSOL gets the lower of the two

When a price moves and stays, the average catches up within about an hour while trades and poke() calls keep recording it, and both sides trade at the new price. When a price spikes and falls back, the average barely moves, so the spike cannot be bought before and sold after.

## The attack this stops

Someone deposits a large amount into a Pair token pool, pushes the real asset up 5% on its main markets, and sells into the pool at the new price. Here is what the pricing rule gives in each case:

| Case | Result |
|---|---|
| Buy cSOL, SOL jumps 5%, sell at once | About the same back as a calm round trip: the sell is priced at the pre-jump average |
| SOL drops 5%, buy at once | Fewer tokens than the dropped price would give: the buy is priced at the pre-drop average |
| Buy, SOL rises 5% and holds for 2 hours, sell | Paid the new price minus the two 1.5% fees |
| A calm buy and sell | The two fees and a tick, nothing more |

A pump that holds for an hour on the asset's main markets costs far more than the 5% it would pay out, and the circulation and per-window limits cap what any one pool can pay.

## Display prices

The lists on [Pairs](#/pairs) and the launch page come from the Launchport server and are shared by every visitor. They are refreshed by the server, so they can be a few minutes old; Pair token prices and reserves come from the pools themselves.

## The same model in production elsewhere

Settling trades at an oracle price while a funded pool takes the other side is how several established protocols work:

| Protocol | What settles at the oracle price | Who takes the other side |
|---|---|---|
| GMX v2 | Swaps and perpetuals, priced by Chainlink Data Streams | The liquidity providers of each market's pool |
| Jupiter Perps | Leveraged positions, priced by Edge and checked against Chainlink and Pyth | JLP pool holders |
| Synthetix | Synths, priced by oracle feeds | SNX stakers, as one shared pool |

On Launchport the funded side is each Pair token pool's ETH reserve, filled by buyers and the 1.5% fee, and topped up by the backstop within set limits. See [Reserves and the backstop](#/docs/reserves).
