# Contracts

Every Launchport contract on Base, what it does, and the Uniswap contracts it builds on.

Launchport runs on Base (chain id 8453), where gas is paid in ETH. None of its contracts can be upgraded. Nothing is deployed yet: each address will be listed here, with a link to its verified source on basescan.org, once it is. The whole contracts repository is browsable on [Code](#/code).

## Launchpad

| Contract | Address | What it does |
|---|---|---|
| Factory | Not deployed yet | Creates every coin and its Uniswap v4 pool, checks the signed launch rate, records graduation. Its administrator opens launching once, can pause and reopen new launches (coins already launched keep trading), and hands the role over in two steps (transferAdministration, then acceptAdministration) |
| Launch hook | Not deployed yet | The hook of every coin pool: charges the 1% fee plus the creator's own fee, counts progress to graduation |
| Fee vault | Not deployed yet | Holds fees until the creator and Launchport claim them |
| Position locker | Not deployed yet | Holds every coin's launch position as a Uniswap v4 position NFT minted to the locker itself. Its owner can withdraw any share of a launch's liquidity with collect(id, bps, recipient), and every call emits Collected. Ownership moves in two steps (transferOwnership, then acceptOwnership) |
| Router | Not deployed yet | Makes the creator's first buy inside the launch transaction, and can route direct buys and sells of coin pools |
| Release deployer | Not deployed yet | Deploys the launchpad contracts at predictable addresses, then is sealed so it can deploy nothing more; it holds no assets and controls nothing it deployed |

Every Launchport coin is created by the factory, so the factory address identifies Launchport coins, and every coin pool uses the same launch hook.

> The launch liquidity is not burnt. The position locker's owner can withdraw it, in part or in full, at any time. See [Risks](#/docs/risks).

## Pair tokens

| Contract | Address | What it does |
|---|---|---|
| Pair token launcher | Not deployed yet | Deploys each Pair token pool (hook, token and pool in one transaction); only its owner can launch one, and it has no say over a pool once launched |
| Price feed | Not deployed yet | The Launchport price feed: every coin's USD price from the median of public exchange prices, plus ETH's own price, served only while the price service is alive. Its owner adds coins and names the key that writes prices |
| Backstop | Not deployed yet | The treasury reserve that tops up an approved Pair token pool whose ETH falls below what its tokens are worth. Its owner approves pools and can withdraw ETH it still holds |

Each Pair token pool is its own hook contract and its own token. [Pairs](#/pairs) will list every one with its address.

## Uniswap on Base

Launchport uses Uniswap's own deployment on Base.

| Contract | Address |
|---|---|
| Pool manager (v4) | 0x498581fF718922c3f8e6A244956aF099B2652b2b |
| Position manager (v4) | 0x7C5f5A4bBd8fD63184577525326123B519429bDc |
| Universal Router | 0x6fF5693b99212Da76ad316178A184AB56D299b43 |
| Permit2 | 0x000000000022D473030F116dDEE9F6B43aC78BA3 |
| WETH | 0x4200000000000000000000000000000000000006 |
