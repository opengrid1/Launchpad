# floor-factory-xlayer

A token launchpad for X Layer where every token trades in its own Uniswap v4 pool above a floor price that only moves up. One contract, `contracts/FloorFactory.sol`, is the factory: it makes the token, makes and holds its pool, keeps the fee book and carries the platform admin's functions. The floor design is Floory's (MIT).

The BNB Chain version, on PancakeSwap Infinity with CAS20 tokens, is in `floor-factory/`.

## How a token works

| | |
| --- | --- |
| Supply | 1,000,000,000, fixed. All of it starts in the pool |
| Pool | Uniswap v4, the token against OKB |
| Price curve | 30% of the supply on the curve, 70% held back and sold as the price climbs |
| Floor | A wall of OKB at the floor price buys whatever is sold there. It rises 25% a step, and never moves down |
| Trade fee | 3% on every buy and sell: 1% to the floor, 1% to the platform, 1% to the creator |
| Creator's first buy | In the launch transaction, capped at 3% of the supply |

The floor rises one step when the OKB in the pool can buy back every token in circulation at the next level, and the price has stayed far enough above that level at two checks five minutes apart or more. Trades run the check; anyone can run it with `sync`.

## The platform admin

One wallet, fixed when the contract is deployed and never replaceable. These are all of its functions, the ones of the Dokex factory that apply to a launchpad with one pair:

| Function | What it does |
| --- | --- |
| `pause()` / `resume()` | Stop and reopen new launches. Tokens already launched keep trading |
| `setFeeRecipient(address)` | Where the platform's 1% is paid |
| `setLpLock(seconds)` | How long the liquidity of tokens launched from then on is out of reach of `collect`. Up to 365 days; 0 at deployment |
| `collect(token, bps, recipient)` | Withdraw a share of a token's liquidity: the price curve, the tokens held back, and the OKB behind the floor |

`collect` can take the OKB behind a floor. A token's floor holds only for as long as the admin leaves its liquidity in the pool, and a site built on this contract has to say so.

The admin cannot change the fee, mint or move anyone's tokens, or touch a creator's fees.

## Tests

On a local chain, with a Uniswap v4 PoolManager of the tests' own:

```bash
npm ci
```

```bash
npx hardhat test
```

On a copy of X Layer mainnet, with its real PoolManager and its limit on contract size:

```bash
FORK=1 npx hardhat test test/xlayer.fork.test.js
```

## Deploy

See what a deployment would be, without a key:

```bash
ADMIN=0x... PLAN_ONLY=1 npx hardhat run scripts/deploy-xlayer.js
```

Deploy, with the deployer's key in `.deployer.key` (not committed) and OKB for gas in that wallet:

```bash
ADMIN=0x... FEE_RECIPIENT=0x... OPENING_CAP_USD=5000 npx hardhat run scripts/deploy-xlayer.js
```

The script finds the salt that gives the contract an address carrying its two hook permissions, deploys through the deterministic deployment proxy, reads the settings back from the chain and writes `deployments/xlayer.json`.
