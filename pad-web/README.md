# pad-web

The launchpad website for the contracts in `contracts/contracts/pad`. A standalone Vite + React + viem app: it reads straight from the chain (through the `PadLens` contract and chain events) and has no backend.

## Pages

| Route | What it does |
| --- | --- |
| `/` | Explore: every coin with price, market cap, 24 h volume, modules; search and filters |
| `/coin/:address` | Chart (market cap), trades, buy and sell with a live quote, fees, a card per module, creator claims |
| `/launch` | The launch wizard: coin, pairs, protection, fees, where the pot goes, review |
| `/portfolio` | What the wallet holds, what it can claim, the coins it launched |
| `/how` | How it works, and who controls what |
| `/admin` | The platform admin console (any wallet can read it; only the admin's actions go through) |

## Run it locally

From `contracts/`, start a local chain with everything deployed and a set of coins seeded:

```bash
bash scripts/pad-dev.sh
```

That writes `pad-web/src/deployments/local.json`. Then, from `pad-web/`:

```bash
npm install
```

```bash
npm run dev
```

The dev server uses `local.json` when it exists. Point a browser wallet at `http://127.0.0.1:8545` (chain id 31337) and import one of the node's test accounts.

## Deploy

1. Deploy the contracts to Ink: `contracts/scripts/deploy-pad.ts` writes the addresses to `src/deployments/ink.json`.
2. After launching the platform coin, set `officialCoin` in that file.
3. Deploy this folder as its own Vercel project (root directory `pad-web`, framework Vite). `vercel.json` already sends every route to `index.html`.

Until `ink.json` holds real addresses the site shows "launching soon".

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_BRAND_NAME` | `Origink` | The name shown in the header and the tab |
| `VITE_BRAND_X` | empty | Link to the X account, shown in the footer |
| `VITE_DEPLOYMENT` | `local` in dev when present, else `ink` | Which file in `src/deployments` to use |
| `VITE_RPC_URL` | the deployment's `rpcUrl` | RPC endpoint for reads |
| `VITE_TV_ADVANCED` | empty | `1` shows TradingView Advanced Charts on the coin page. Needs the licensed library, see below |

## Notes

- Wallets connect through the browser's injected provider (EIP-6963, with `window.ethereum` as the fallback). WalletConnect is not included.
- A coin's logo is a URL (https or ipfs) stored in its metadata; there is no upload service.
- After changing a contract, run `node scripts/export-pad-abi.js` in `contracts/` to refresh `src/abi/index.ts`.

## TradingView Advanced Charts

The coin page draws its chart with TradingView's free Lightweight Charts. It can use the full Advanced Charts instead, with drawing tools and indicators, but that library needs a licence from TradingView and is not in this repository.

1. Apply at https://www.tradingview.com/advanced-charts/ with the site's details.
2. When TradingView approves, put the files it sends in `public/charting_library/` (the folder is ignored by git: the licence does not allow publishing them in a repository).
3. Build with `VITE_TV_ADVANCED=1`.

`src/components/AdvancedChart.tsx` holds the datafeed that hands the library a coin's candles. It follows TradingView's published Datafeed API and has not been run against the library yet. If the library is missing or fails to load, the page shows its own chart.
