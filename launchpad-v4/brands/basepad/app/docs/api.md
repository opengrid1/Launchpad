# Launchport API

The public endpoints the Launchport site will read from. None of them is live yet.

> The API is planned, not live. The endpoints below describe what it is meant to serve; paths and fields can change before launch, and this page will show real requests and responses once it is up.

The site will read everything from its own API, under the relative path /api. The read endpoints are meant to be public, need no key, and return JSON. Every value they serve is also on chain; the API saves you the reads and the log scans.

| Planned endpoint | Returns |
|---|---|
| `GET /api/config` | Chain and contract addresses, and whether launching is open |
| `GET /api/pairs` | Base tokens and Pair tokens a coin can pair with |
| `GET /api/launches` | The newest Launchport coins with price and market cap |
| `GET /api/coin?address=<token>` | One coin with price, market cap, graduation progress and its pair |
| `GET /api/pair?id=<symbol or address>` | One Pair token: the coin it follows, its home chain address, its move against ETH and every coin launched against it |
| `GET /api/pair-history?id=<symbol or address>&span=24h` | The Pair token's price in ETH and USD over 24h or 7d |
| `GET /api/candles?pool=<poolId>&interval=<seconds>` | Price candles of a coin pool from its Uniswap Swap events |
| `GET /api/health` | Whether the API is up |

The launch page will also use two write endpoints: `POST /api/upload` stores a coin's image and metadata on the Launchport site, which hosts them, and `POST /api/economics` returns the signed launch rate for a pair other than ETH.

## Pairs

The pairs list will hold two groups: the Base tokens a coin can pair with directly (ETH first, as the zero address), and the Pair tokens. For each Pair token it is meant to give its pool contract, the token, the pool id, the coin it follows and its home chain, the oracle prices the pool reads, the ETH the pool holds, the tokens in circulation and the coverage (reserve over the value of the tokens in circulation, in basis points).

## Launches and coins

A launch entry is meant to hold the token, the factory that created it, the creator, the pool id, the pair token (zero for ETH), the metadata link, name, symbol, image, description, the launch block, time and transaction, and the price and market cap. A coin adds its price in the pair token, its graduation threshold and how far it has come, and whether it has graduated.

## Candles

Candles are meant to come in intervals from one minute to one day. Each bar has its start time, open, high, low and close (price in the pair token) and volume (in the pair token).
