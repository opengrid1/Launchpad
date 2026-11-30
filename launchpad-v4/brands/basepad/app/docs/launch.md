# Launch a coin

The launch page in order: your coin's details, the pair, the review, and what the launch transaction does on Base.

Open [Launch](#/launch). The page has two cards: your coin on the left and what it pairs with on the right.

## Your coin

| Field | Rule |
|---|---|
| Image | PNG, JPG, GIF or WebP. Square images show best, since coin icons are round everywhere. |
| Name | Up to 32 characters. |
| Ticker | 1 to 10 letters or numbers, uppercase. |
| Description | Optional, up to 256 characters. |
| X, Telegram, website | Optional, full https:// links (x.com or twitter.com for X, t.me for Telegram). |
| First buy | Optional: an amount of the pair, ETH for coins paired with ETH, that you buy in the launch transaction, at the opening price and before anyone else. |

## Pick the pair

The tabs above the search are Base and the 12 chains with Pair tokens: Solana, Ethereum, Elysium, BNB, Robinhood, Arbitrum, Avalanche, Polygon, Sui, Tron, TON and Aptos.

- Base lists ETH first, then the Base tokens that trade in a DEX pool with at least $1k of liquidity, deepest first, such as USDC, cbBTC, AERO, VIRTUAL, DEGEN, BRETT and TOSHI. Search by name, symbol or address.
- The other 12 tabs list the Pair tokens that follow a coin from that chain, with the oracle that prices each one and the ETH its pool holds.

The summary under the list shows the pair name, for example OWL / cSOL, the pair type, the pair's price now, the trading fee and what traders pay with.

## Review and launch

Review launch checks every field and opens a summary. Connect a wallet from the top right; the site asks the wallet to switch to Base (chain id 8453) and adds the chain if the wallet does not know it yet.

Launch then runs these steps:

1. The image and the details are stored by the Launchport site, which hosts them. The metadata holds the name, ticker, description, image and the links you entered. The launch transaction records the metadata link and its hash on chain.
2. For any pair other than ETH, the site picks a salt so your coin's address sorts below its pair's address. Uniswap orders the two tokens of a pool by address, and terminals read the first one as the coin, so the pool shows as COIN / PAIR. Native ETH always sorts first, so an ETH pool lists ETH first.
3. For any pair other than ETH, the Launchport server signs the launch rate: how many units of the pair one ETH is worth right now. The factory checks that signature, and each signature can be used once, so every coin starts at the same value in ETH whatever it is paired with.
4. Your wallet signs one transaction to the Launchport factory. It creates the token, opens its Uniswap v4 pool with the whole supply in one position held by the launchpad's position locker, and makes the first buy if you entered one.

The page moves to your coin as soon as the transaction confirms.

> The factory only takes launches while launching is open: its administrator can pause new launches. A pause never touches coins already launched; they keep trading.

## What you get as the creator

- 0.5% of every trade on your coin, plus the creator fee you pick at launch (0%, 1%, 2%, 3%, 5% or 9%), collected in the pair token and claimable from your coin's page. See [Fees](#/docs/fees).
- A pool that starts with no liquidity below the launch price, so selling every token back returns the price to where it started. The launch liquidity is held by the launchpad's locker, whose owner can withdraw it; see [The curve and graduation](#/docs/curve) and [Risks](#/docs/risks).
