/* eslint-disable no-console */
// Deploy Inkreum's flywheel (PadV2Furnace) on Ink, already pointed at a router
// and its ETH-paired platform coin, with the stock-to-ETH routes of every
// approved xStock. The admin (the platform's wallet) then only has to make it
// the factory's fee recipient.
//   RPC_URL=https://rpc-gel.inkonchain.com PRIVATE_KEY=... ADMIN=0x... KEEPER=0x... COIN=0x... \
//   [ROUTER=0x...] [MAX_PER_BURN=0.005] [MIN_INTERVAL=600] node scripts/deploy-furnace.cjs
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x2D270e6886d130D724215A266106e6832161EAEd";
const USDG = "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";
const WSPYX = "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540";
const XSTOCK_HOOK = "0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc";
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
const coder = ethers.AbiCoder.defaultAbiCoder();
const key = (a, b) => { const [c0, c1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a]; return { currency0: c0, currency1: c1, fee: 0x800000, tickSpacing: 1, hooks: XSTOCK_HOOK }; };
const v4route = (...t) => coder.encode(["bytes", "address[]", `${KEY_T}[]`], ["0x", [], t.slice(1).map((x, i) => key(t[i], x))]);

(async () => {
  const { RPC_URL, PRIVATE_KEY, ADMIN, KEEPER, COIN } = process.env;
  if (!RPC_URL || !PRIVATE_KEY || !ADMIN || !KEEPER || !COIN) throw new Error("RPC_URL, PRIVATE_KEY, ADMIN, KEEPER and COIN are required");
  const provider = new ethers.JsonRpcProvider(RPC_URL, undefined, { staticNetwork: true, batchMaxCount: 1 });
  if (Number((await provider.getNetwork()).chainId) !== 57073) throw new Error("expected Ink (57073)");
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const depFile = path.join(__dirname, "..", "deployments", "ink-pad2.json");
  const dep = JSON.parse(fs.readFileSync(depFile, "utf8"));
  const router = ethers.getAddress(process.env.ROUTER ?? dep.contracts.router);

  const pairs = [], routes = [];
  for (const q of dep.quotes) {
    const a = ethers.getAddress(q.address);
    pairs.push(a);
    routes.push(a === WSPYX || q.symbol === "WQQQX" ? v4route(WETH, USDC, USDG, a) : v4route(WETH, USDC, USDG, WSPYX, a));
  }
  const art = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "artifacts-size", "contracts", "v4", "pad2", "PadV2Furnace.sol", "PadV2Furnace.json"), "utf8"));
  const F = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
  const args = [WETH, ethers.getAddress(ADMIN), ethers.getAddress(KEEPER), ethers.parseEther(process.env.MAX_PER_BURN ?? "0.005"), BigInt(process.env.MIN_INTERVAL ?? "600"), router, ethers.getAddress(COIN), pairs, routes];
  console.log("deployer", wallet.address, "balance", ethers.formatEther(await provider.getBalance(wallet.address)));
  const tx = await F.getDeployTransaction(...args);
  const gasLimit = ((await provider.estimateGas({ ...tx, from: wallet.address })) * 12n) / 10n;
  const res = await wallet.sendTransaction({ ...tx, gasLimit });
  console.log("tx", res.hash);
  const rc = await res.wait();
  const furnace = rc.contractAddress;
  console.log("furnace", furnace, "gas", ethers.formatEther(rc.gasUsed * rc.gasPrice), "ETH");
  dep.contracts.furnace = furnace;
  dep.creationTxs = { ...(dep.creationTxs ?? {}), furnace: res.hash };
  dep.furnace = { coin: ethers.getAddress(COIN), router, keeper: ethers.getAddress(KEEPER), maxPerBurn: process.env.MAX_PER_BURN ?? "0.005", minInterval: Number(process.env.MIN_INTERVAL ?? "600"), floorBps: 9000, routes: pairs.length, args: { abiEncoded: F.interface.encodeDeploy(args) } };
  fs.writeFileSync(depFile, JSON.stringify(dep, null, 2) + "\n");
})().catch((e) => { console.error(e); process.exit(1); });
