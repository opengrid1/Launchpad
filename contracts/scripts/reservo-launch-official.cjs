/* eslint-disable no-console */
// Launches Reservo's own coin on the Reservo hook (X Layer, paid in OKB) and records it in
// deployments/xlayer-reservo.json as `officialCoin`. Its name, ticker and text cannot be changed afterwards, so they
// are printed and the launch is simulated before anything is sent.
//   RPC_URL=https://rpc.xlayer.tech PRIVATE_KEY=... NAME="Reservo Liquidity" SYMBOL=RLIQ [FIRST_OKB=0] [DESCRIPTION=..] [IMAGE_FILE=/path/to/a/data-url.txt] [DRY=1]
//   node scripts/reservo-launch-official.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "reservo", `${n}.sol`, `${n}.json`), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const { RPC_URL, PRIVATE_KEY, NAME, SYMBOL } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !NAME || !SYMBOL) throw new Error("RPC_URL, PRIVATE_KEY, NAME and SYMBOL are required");
  const depFile = path.join(__dirname, "..", "deployments", "xlayer-reservo.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  if (dep.officialCoin) throw new Error(`an official coin is already recorded: ${dep.officialCoin.address}`);
  const provider = new ethers.JsonRpcProvider(RPC_URL, 196, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const hook = new ethers.Contract(dep.contracts.hook, art("ReservoHook").abi, wallet);
  const image = process.env.IMAGE_FILE ? fs.readFileSync(process.env.IMAGE_FILE, "utf8").trim() : "";
  if (image && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) throw new Error("the picture is not a base64 image");
  const uri = JSON.stringify({ description: process.env.DESCRIPTION ?? "", image });
  const first = ethers.parseEther(process.env.FIRST_OKB ?? "0");
  console.log(`name "${NAME}" | ticker ${SYMBOL} | first buy ${ethers.formatEther(first)} OKB | picture ${image.length} characters | text ${uri.length} characters`);
  console.log(`description: ${JSON.parse(uri).description || "-"}`);
  console.log(`creator ${wallet.address} (balance ${ethers.formatEther(await provider.getBalance(wallet.address))} OKB) | hook ${dep.contracts.hook} | paused ${await hook.launchesPaused()} | OKB $${Number(await hook.ethUsdPrice()) / 1e8}`);
  const n = await hook.coinCount();
  const gas = await hook.launch.estimateGas(NAME, SYMBOL, uri, 0, { value: first });
  console.log("gas needed:", gas.toString());
  if (process.env.DRY) return console.log("dry run: nothing sent");
  const rc = await (await hook.launch(NAME, SYMBOL, uri, 0, { value: first, gasLimit: (gas * 13n) / 10n })).wait(1, 180_000);
  if (!rc || rc.status !== 1) throw new Error("the launch failed");
  await sleep(4000);
  const coinAddr = await hook.allCoins(n);
  dep.officialCoin = { name: NAME, symbol: SYMBOL, address: coinAddr, creator: wallet.address, tx: rc.hash, block: rc.blockNumber, firstBuyOkb: ethers.formatEther(first), launchedAt: new Date().toISOString() };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
  const coin = new ethers.Contract(coinAddr, art("ReservoCoin").abi, provider);
  console.log("LAUNCHED", coinAddr, "| tx", rc.hash, "| gas", rc.gasUsed.toString());
  console.log(`on chain: name "${await coin.name()}", symbol ${await coin.symbol()}, supply ${ethers.formatEther(await coin.totalSupply())} | coins on the hook: ${await hook.coinCount()} | wallet ${ethers.formatEther(await provider.getBalance(wallet.address))} OKB`);
})().catch((e) => { console.error(e.shortMessage ?? e.message ?? e); process.exit(1); });
