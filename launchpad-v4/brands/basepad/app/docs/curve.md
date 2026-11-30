# The curve and graduation

How every Launchport coin's pool starts, the starting price, why selling back returns a coin to it, and what graduation means.

Every Launchport coin starts in its own Uniswap v4 pool holding the whole supply in one position, from the starting price upward. The position works like a constant-product curve: the price rises as tokens are bought and falls as they are sold back.

| Parameter | Value |
|---|---|
| Supply | 1,000,000,000 tokens, 18 decimals, fixed at launch |
| Starting market cap | Set at deployment (START_QUOTE); planned: 2.5 ETH |
| Graduation | Set at deployment (GRADUATION_QUOTE); planned: 4.3 ETH of the pair bought into the pool, at about 18.5 ETH of market cap |
| Tokens bought by graduation | about 632 million (63.2%) with the planned settings |
| Liquidity at the start | none from the creator: the pool holds only the new coin |
| Who owns the liquidity | the launchpad's position locker: the position is a Uniswap v4 position NFT minted to the locker in the launch transaction. It is not burnt, and the locker's owner can withdraw any share of it (see [Risks](#/docs/risks)) |

## Along the curve

Figures for a coin paired with ETH, with the planned settings, before fees:

| Bought | ETH in the pool | Market cap |
|---|---|---|
| 0 | 0 | 2.5 ETH |
| 158M | about 0.47 ETH | about 3.5 ETH |
| 316M | about 1.16 ETH | about 5.3 ETH |
| 473M | about 2.24 ETH | about 9.0 ETH |
| 632M | about 4.3 ETH | about 18.5 ETH |

A coin paired with another token starts at 2.5 ETH worth of that token, at the launch rate the Launchport server signs (see [Launch a coin](#/docs/launch)), and graduates at 4.3 ETH worth of it.

## The starting price is the floor

The position starts at the launch price and has no liquidity below it. Buyers can only sell back tokens they bought, so if every holder sells, the pool returns to its starting point and the price ends where the coin spawned. While the launch position stays whole, a Launchport coin's price in its pair token does not fall below its starting price, before or after graduation.

Two things can change that. The locker's owner can withdraw any share of the launch position with collect, which leaves the pool thinner or empty, so holders can no longer all sell back at the curve price. And from graduation on, anyone can add their own liquidity to the pool, as in any Uniswap v4 pool; liquidity added below the starting price lets the price trade below it.

## Graduation

A coin graduates in the swap that brings its pool to 4.3 ETH worth of the pair (with the planned settings). The factory records it and emits PoolGraduated. The pool stays exactly as it is: the same Uniswap v4 pool and the same position. Nothing migrates and trading never stops. Before graduation only the locker can add liquidity to a coin's pool; after it, anyone can.

The launch position stays with the launchpad's position locker from the launch transaction on, before and after graduation, and the locker's owner can withdraw it at any time.

The coin page shows how close a coin is to graduating.
