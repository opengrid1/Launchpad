# Fees

The fee on each pool, where each part goes, how creators claim, and a worked example.

> **Base pair**: 1% coin pool.
>
> **Pair token pair**: 1% coin pool, plus 1.5% Pair token pool.

| Pool | Fee | Goes to |
|---|---|---|
| Your coin's launch pool | 1% of every buy and sell, plus the creator's own fee if they set one (up to 9%) | 0.5% plus the creator's own fee to the creator, 0.5% to Launchport |
| A Pair token pool (only on Pair token pairs) | 1.5% of the hop through it | That pool's ETH reserve |

A coin paired with ETH or a Base token pays 1% per trade. A coin paired with a Pair token pays 2.5%: 1% in its own pool and 1.5% on the hop through the Pair token pool.

## A worked example

A trader buys 1 ETH of a coin paired with cSOL.

| Step | ETH |
|---|---|
| 1.5% fee in the cSOL pool, added to its reserve | 0.015 |
| ETH value of the cSOL that reaches the coin pool | 0.985 |
| 1% fee in the coin pool, in cSOL | about 0.00985 |
| Value that buys the coin | about 0.975 |

The same 1 ETH buy of a coin paired with ETH pays 0.01 ETH and buys with 0.99 ETH.

## Creator fees

Every trade pays the same fee from the launch block on, with no higher fee for early buyers. A creator can add their own fee of 1%, 2%, 3%, 5% or 9% on top of the 1% when launching (0% by default). It goes entirely to the creator, is fixed at launch and can never change: a coin launched with 2% extra charges 3% per trade, 2.5% to the creator and 0.5% to Launchport. The address that receives the creator's share is also fixed at launch.

The creator's share is collected in the coin's pair token (ETH, cSOL, AERO...) in Launchport's fee vault, credited on every trade. The coin page shows what is waiting, and the creator claims it to their wallet with one transaction. Fees from a coin paired with cSOL arrive as cSOL, which sells for ETH in the cSOL pool.

## Launchport's share

Launchport's 0.5% goes to the treasury address fixed in the fee vault when it is deployed. The treasury funds the backstop that tops up Pair token reserves, and it can sweep reserve ETH above each pool's coverage level (see [Reserves and the backstop](#/docs/reserves)). See [Treasury](#/treasury).

## Gas

Every transaction pays Base gas in ETH. A buy or a sell usually costs a few cents or less, and a launch a few times that. On very small trades the gas is a large share of the trade.
