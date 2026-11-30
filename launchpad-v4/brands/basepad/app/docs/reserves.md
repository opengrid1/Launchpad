# Reserves and the backstop

Each Pair token pool holds its own ETH reserve, how the asset's price moves what it owes, and how the shared backstop tops it up.

Every Pair token pool holds an ETH reserve: the ETH buyers paid in, plus the 1.5% fee on every trade. Sellers are paid from it in the same swap.

## What goes in and out

| In | Out |
|---|---|
| ETH from every buy of the Pair token | ETH to every seller, at the sell price |
| The 1.5% fee on every buy and sell | Treasury sweeps, above the pool's coverage level |
| Top-ups from the backstop and deposits | |

## How the asset's price moves it

The reserve holds ETH, while the tokens in circulation are worth their asset's price. When SOL falls against ETH, the cSOL in circulation is worth less than the reserve and the difference stays in the pool until it is swept. When SOL rises, it is worth more, and the reserve pays it from fees and earlier falls.

An example with 10 ETH of cSOL bought:

| SOL against ETH | cSOL in circulation is worth | The reserve holds | Coverage |
|---|---|---|---|
| Flat | 10 ETH | 10 ETH plus fees | Over 100% |
| Down 20% | 8 ETH | 10 ETH plus fees | Over 125% |
| Up 20% | 12 ETH | 10 ETH plus fees | About 85%, until the backstop tops it up |

Every pool shows its reserve and coverage on [Pairs](#/pairs). Coverage is the reserve divided by the value of every token in circulation at the oracle price.

## The circulation limits

A Pair token pool owes its holders the asset's price in ETH. If the asset rises against ETH, it owes more than buyers paid in, and what the reserve cannot cover, the last sellers cannot get. The limits keep what a pool owes within what stands behind it:

| Limit | cSOL |
|---|---|
| In circulation | A base amount of ETH worth, set at deployment, plus 2 ETH for every 1 ETH the reserve holds above what it owes |
| New tokens per window | A set ETH value per window, set at deployment |

The circulation limit grows on its own. Fees and deposits through deposit() go into the reserve. Every ETH of that surplus lets 2 ETH more circulate, and that extra part stays fully covered through a 50% rise of the asset against ETH. A pool with a base limit of 10 ETH and 1 ETH of surplus allows 12 ETH worth in circulation.

When a limit is reached, buys of the Pair token pause until sells, time or a larger reserve make room; the next swap checks again. Sells have no limit of their own.

## The treasury sweep

Launchport's treasury can take ETH from a pool's reserve with sweep, down to the pool's coverage level: a share of what the pool's holders are owed, set when the pool is deployed and never below 100%. That ETH comes from fees, deposits and falls of the asset against ETH. Launchport can use it for buybacks, to support other pools, or for anything else the treasury decides.

The contract sets the limits:

- The treasury address is the one address that can call sweep, and the ETH can only go to it. The address is fixed when a pool is deployed.
- What holders are owed is every token in circulation, valued at the higher of the live price with its confidence band and the 30 minute average. A fall counts only as the average follows it, in full after about two hours.
- At least the coverage level of that amount stays in the reserve. A pool with no holders can be swept to zero, and it keeps working for new buyers.
- A sweep needs a live price: when the price stops, sells and sweeps both stop.

An example with 2 ETH of cSOL bought, in a pool whose coverage level is 150%:

| Situation | The treasury can take |
|---|---|
| SOL flat, the buyer still holds | Nothing: the reserve is under 150% of what is owed |
| SOL down 50% for two hours, the buyer still holds | About 0.5 ETH |
| The buyer has sold | The whole reserve, which is the fees |

A sweep leaves less behind a pool if its asset rises later. In the second case, SOL returning to its old price leaves coverage near 75%, and the last sellers cannot be paid in full until the treasury or the backstop adds ETH. Every sweep emits a Swept event on chain.

## The backstop

The backstop is one contract funded by Launchport's treasury. When an approved pool's coverage is below the backstop's target, anyone can call topUp(pool) and the backstop sends that pool the ETH it is short, within a limit per window. The ETH goes into the pool's reserve through deposit(), and one pool's reserve is never moved to another. The backstop's owner can approve pools and withdraw ETH the backstop still holds. The target, the window and its limit are fixed when the backstop is deployed.

> The backstop is not deployed yet. Its address, target and limit will be on [Contracts](#/docs/contracts) once it is, and its balance will show on basescan.org.
