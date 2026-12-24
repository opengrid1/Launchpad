# origink-sdk

Read coins, quote and send trades, and launch coins on the Origink launchpad (Ink), from TypeScript or JavaScript. Built on [viem](https://viem.sh).

The launch rules, the hook list and the ABIs are the website's own files, bundled in at build time, so the SDK accepts exactly what the site accepts.

> Not on npm yet. Build it from this folder: `npm run build` writes `dist/`.

## Use

```ts
import { createOrigink } from "origink-sdk";

// read only
const ori = createOrigink();
const { coins } = await ori.coins({ limit: 20 });
const coin = await ori.coin(coins[0].address);

// what a trade would return, without sending it
const quote = await ori.quote("buy", { coin: coin.address, amount: "0.01" });

// with a wallet
const me = createOrigink({ account: "0x…private key" });
await me.buy({ coin: coin.address, amount: "0.01", slippageBps: 100 });
await me.sell({ coin: coin.address, amount: "1000000" });

const made = await me.launch({
  name: "My Coin", symbol: "MINE", description: "One or two sentences.",
  antiSnipe: true, snipePct: "20", snipeSeconds: "120",
  feeMode: "fixed", fixedPct: "3", burnPct: "60", deepenPct: "40",
  devBuy: "0.05",
});
console.log(made.coin);
```

Amounts are decimal strings in whole units (`"0.01"`) or wei as a `bigint`.

## What is in it

| Call | What it does |
|---|---|
| `hooks()` | The hooks a coin can be launched with |
| `terms()` | Pair assets, the launch fee, the opening market cap, whether launches are open |
| `coins({ offset, limit })` | A page of coins, newest first |
| `coin(address)` | One coin with its pairs, tax, trade cap and pot |
| `holdings(wallet?)` | Every coin a wallet holds |
| `quote(side, trade)` | What a buy or sell returns now, after fees |
| `buy(trade)`, `sell(trade)` | Send the trade. A sell approves the router first when needed |
| `checkLaunch(settings)` | The reasons a launch would fail, and the hooks it would switch on |
| `launch(settings)` | Launch, and return the new coin's address |
| `prepare.buy / sell / launch` | The same as unsigned transactions, for a wallet that signs elsewhere |

A trade takes `coin`, `amount`, and optionally `pair` (symbol or address), `settle` (`"eth"` or `"pair"`), `slippageBps` (default 100) and `to`.

Launch settings are the fields of the site's launch form (`LaunchForm`, exported). Only `name` and `symbol` are required; everything else starts switched off. `pair` assets can be given by symbol in `quote`.

Errors the caller can fix are thrown as `OriginkError` with one readable line, for example "That is over this coin's maximum size for one trade. Split it."

## Before it is deployed

`createOrigink()` uses the launchpad on Ink. Until the contracts are deployed its addresses are zero: `ori.live` is `false` and every call that touches the chain throws. Pass your own `deployment` to point at another chain, such as a local test chain.

## Test

The tests run against a local chain.

```bash
# in contracts/
npx hardhat --config hardhat.config.pad.ts node
npx hardhat --config hardhat.config.pad.ts run scripts/pad-dev.ts --network localhost
# in pad-sdk/
npm run build && npm test
```

## Know this

Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.
