# floor-factory

A token launchpad for BNB Chain where every token trades in its own PancakeSwap Infinity pool above a floor price that only moves up. One contract, `contracts/FloorFactory.sol`, is the factory: it makes the token, makes and holds its pool, keeps the fee book and carries the platform admin's functions.

The floor design is Floory's (MIT, on Uniswap v4), here on PancakeSwap Infinity. Nothing in this folder is deployed yet.

## How a token works

| | |
| --- | --- |
| Token | A CAS20 token (BEP-702) with no admin: nobody can mint, pause, block or seize it |
| Supply | 1,000,000,000, fixed. All of it starts in the pool |
| Pool | PancakeSwap Infinity, the token against BNB |
| Price curve | 30% of the supply on the curve, 70% held back and sold as the price climbs |
| Floor | A wall of BNB at the floor price buys whatever is sold there. It rises 25% a step, and never moves down |
| Trade fee | 3% on every buy and sell |
| Creator's first buy | In the launch transaction, capped at 3% of the supply |

The floor rises one step when the BNB in the pool can buy back every token in circulation at the next level, and the price has stayed far enough above that level at two checks five minutes apart or more. Trades run the check; anyone can run it with `sync`.

## The 3% fee

A trade pays 3.00% in total. PancakeSwap takes its protocol fee first, 0.4% at the time of writing, and the pool's own fee of 2.6104% applies to the rest. What the pool collects is split in thirds:

| Share | Of a trade | Where it goes |
| --- | --- | --- |
| Floor | about 0.87% | Stays in the pool, behind the floor |
| Platform | about 0.87% | The fee recipient |
| Creator | about 0.87% | The creator's treasury in the contract: withdraw it, or spend it buying the token back |
| PancakeSwap | 0.4% | PancakeSwap's protocol fee, outside this contract's control |

The pool fee is a constant. Nobody can change it, for one token or for all.

## The platform admin

One wallet, fixed when the contract is deployed and never replaceable. These are all of its functions, the ones of the Dokex factory that apply to a launchpad with one pair:

| Function | What it does |
| --- | --- |
| `pause()` / `resume()` | Stop and reopen new launches. Tokens already launched keep trading |
| `setFeeRecipient(address)` | Where the platform's share is paid |
| `setLpLock(seconds)` | How long the liquidity of tokens launched from then on is out of reach of `collect`. Up to 365 days; 0 at deployment |
| `collect(token, bps, recipient)` | Withdraw a share of a token's liquidity: the price curve, the tokens held back, and the BNB behind the floor |

`collect` can take the BNB behind a floor. A token's floor holds only for as long as the admin leaves its liquidity in the pool, and a site built on this contract has to say so.

The admin cannot change the fee, mint or move anyone's tokens, or touch a creator's fees.

## Tests

```bash
npm ci
```

```bash
npx hardhat test
```

The tests run against PancakeSwap Infinity's own Vault and CLPoolManager, built from source, and a stand-in for BNB Chain's CAS20 factory.

## Deploy

See the opening price and start tick a deployment would use, without a key:

```bash
NET=mainnet PLAN_ONLY=1 OPENING_CAP_USD=5000 npx hardhat run scripts/deploy.js
```

Make the deployer wallet, or show its address and balance and what the deployment costs. The key is kept in `.deployer.key`, which is not committed. The deployer only pays gas and gets no role in the contract:

```bash
NET=mainnet ADMIN=0x... OPENING_CAP_USD=5000 START_TICK=183360 npx hardhat run scripts/deployer.js
```

Deploy:

```bash
NET=mainnet ADMIN=0x... FEE_RECIPIENT=0x... OPENING_CAP_USD=5000 npx hardhat run scripts/deploy.js
```

The script reads the settings back from the chain and writes `deployments/bnb-mainnet.json`. `NET=testnet` deploys to BNB testnet instead.
