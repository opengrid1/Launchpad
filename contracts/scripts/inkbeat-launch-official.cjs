/* eslint-disable no-console */
// Launches Inkbeat's own coin on the Inkbeat factory, with a first buy in the same transaction, and records it in
// deployments/ink-inkbeat.json as `officialCoin`. The coin's name, ticker, fee, picture and text cannot be
// changed afterwards, so they are printed and checked before anything is sent.
//   RPC_URL=... PRIVATE_KEY=... NAME="Inkbeat.fun" SYMBOL=INKBEAT TAX_BPS=300 FIRST_ETH=0.01 META=/path/to/metadata.json [DRY=1] node scripts/inkbeat-launch-official.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const art = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "inkbeat", `${name}.sol`, `${name}.json`), "utf8"));

(async () => {
  const { RPC_URL, PRIVATE_KEY, NAME, SYMBOL, META } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !NAME || !SYMBOL || !META) throw new Error("RPC_URL, PRIVATE_KEY, NAME, SYMBOL and META are required");
  const taxBps = Number(process.env.TAX_BPS ?? 300), first = ethers.parseEther(process.env.FIRST_ETH ?? "0");
  const depFile = (process.env.DEPLOY_FILE ?? path.join(__dirname, "..", "deployments", "ink-inkbeat.json"));
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  if (dep.officialCoin) throw new Error(`an official coin is already recorded: ${dep.officialCoin.address}`);
  const meta = JSON.parse(fs.readFileSync(META, "utf8"));
  if (meta.image && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(meta.image)) throw new Error("the picture is not a base64 image");
  const metadataURI = JSON.stringify({ description: meta.description ?? "", image: meta.image ?? "", x: meta.x ?? "", website: meta.website ?? "", telegram: meta.telegram ?? "" });
  if (![100, 200, 300].includes(taxBps)) throw new Error("TAX_BPS must be 100, 200 or 300");

  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const factory = new ethers.Contract(dep.contracts.factory, art("InkbeatFactory").abi, wallet);
  const hook = new ethers.Contract(dep.contracts.hook, art("InkbeatHook").abi, wallet);
  const balance = await provider.getBalance(wallet.address);
  const p = { name: NAME, symbol: SYMBOL, metadataURI, pair: ethers.ZeroAddress, taxBps };
  const args = [p, ethers.hexlify(ethers.randomBytes(32)), "0x"];
  console.log(`name "${p.name}" | ticker ${p.symbol} | fee ${taxBps / 100}% | pair ETH | first buy ${ethers.formatEther(first)} ETH`);
  console.log(`creator ${wallet.address} (balance ${ethers.formatEther(balance)} ETH) | factory ${dep.contracts.factory} | launches paused: ${await factory.launchesPaused()}`);
  console.log(`description: ${meta.description} | website: ${meta.website || "-"} | x: ${meta.x || "-"} | picture: ${(meta.image ?? "").length} characters | metadata ${metadataURI.length} characters`);
  const gas = await factory.launch.estimateGas(...args, { value: first });
  console.log("gas needed:", gas.toString());
  if (process.env.DRY) return console.log("dry run: nothing sent");

  const rc = await (await factory.launch(...args, { value: first, gasLimit: (gas * 12n) / 10n })).wait(1, 180_000);
  if (!rc || rc.status !== 1) throw new Error("the launch failed");
  const made = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).filter(Boolean);
  const token = made.find((e) => e.name === "Launched").args.token, dev = made.find((e) => e.name === "DevBought");
  dep.officialCoin = { name: p.name, symbol: p.symbol, address: token, taxBps, pair: "ETH", creator: wallet.address, tx: rc.hash, block: rc.blockNumber, firstBuyEth: ethers.formatEther(first), launchedAt: new Date().toISOString() };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2));
  const coin = new ethers.Contract(token, art("InkbeatToken").abi, provider);
  await new Promise((r) => setTimeout(r, 5000));
  const [r] = await hook.reserveOf(token);
  console.log("LAUNCHED", token, "| tx", rc.hash, "| gas", rc.gasUsed.toString());
  console.log(`on chain: name "${await coin.name()}", symbol ${await coin.symbol()}, supply ${ethers.formatEther(await coin.totalSupply())}, owner ${await coin.owner()}, creator ${await coin.creator()}`);
  console.log(`first buy: ${dev ? ethers.formatEther(dev.args[4] ?? dev.args[dev.args.length - 1]) : "0"} coins to the creator (holds ${ethers.formatEther(await coin.balanceOf(wallet.address))}) | reserve ${ethers.formatEther(r.cash)} ETH, burn budget ${ethers.formatEther(r.burnBudget)} | wallet now ${ethers.formatEther(await provider.getBalance(wallet.address))} ETH`);
})().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
