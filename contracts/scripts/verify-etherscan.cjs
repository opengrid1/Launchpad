/* eslint-disable no-console */
// Publish a contract's source on Etherscan / BaseScan (Etherscan API v2), from the
// exact compiler input hardhat recorded for the size build. Constructor
// arguments are read from the creation transaction:
//   direct   the tx deployed the contract itself (input = creation code + args)
//   create2  the tx called HookDeployer.deploy(salt, initCode)
//   coin     the tx was factory.launch(...): the coin's arguments are rebuilt
//   lpcoin   the tx was the LP hook's launch(...): the LP coin's arguments are rebuilt
//   ETHERSCAN_KEY_FILE=... CHAIN_ID=8453 RPC_URL=... node scripts/verify-etherscan.cjs <ContractName> <address> <creationTx> <direct|create2|coin|lpcoin>
const fs = require("fs"), path = require("path");
const { ethers } = require("ethers");
const [name, address, txHash, mode] = process.argv.slice(2);
const chainId = process.env.CHAIN_ID ?? "8453";
const key = fs.readFileSync(process.env.ETHERSCAN_KEY_FILE, "utf8").trim();
const root = path.join(__dirname, "..", "artifacts-size", "contracts");
const find = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (e.name === `${name}.dbg.json`) return p; } };
const dbg = find(root); if (!dbg) throw new Error("no artifact for " + name);
const build = JSON.parse(fs.readFileSync(path.resolve(path.dirname(dbg), JSON.parse(fs.readFileSync(dbg, "utf8")).buildInfo), "utf8"));
const source = Object.keys(build.output.contracts).find((s) => build.output.contracts[s][name]);
const code = "0x" + build.output.contracts[source][name].evm.bytecode.object;
const abi = build.output.contracts[source][name].abi;
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL ?? "https://mainnet.base.org");
  const tx = await p.getTransaction(txHash);
  let args = "";
  if (mode === "direct") {
    if (!tx.data.startsWith(code)) throw new Error("creation code does not match the build");
    args = tx.data.slice(code.length);
  } else if (mode === "create2") {
    const [, init] = new ethers.Interface(["function deploy(bytes32,bytes)"]).decodeFunctionData("deploy", tx.data);
    if (!init.startsWith(code)) throw new Error("init code does not match the build");
    args = init.slice(code.length);
  } else if (mode === "coin") {
    const fAbi = JSON.parse(fs.readFileSync(path.join(root, "v4", "pad2", "PadV2Factory.sol", "PadV2Factory.json"))).abi;
    const f = new ethers.Contract(tx.to, fAbi, p);
    const [lp] = new ethers.Interface(fAbi).decodeFunctionData("launch", tx.data);
    const weth = await f.weth(), pm = await f.poolManager(), supply = await f.TOTAL_SUPPLY();
    const pair = lp.pair === ethers.ZeroAddress ? weth : lp.pair;
    const ctor = abi.find((x) => x.type === "constructor");
    args = ethers.AbiCoder.defaultAbiCoder().encode(ctor.inputs.map((i) => i.type),
      [lp.name, lp.symbol, lp.metadataURI, supply, tx.from, tx.to, pair, pm, lp.creatorBps, lp.holderBps, lp.burnBps, lp.lpBps]).slice(2);
  } else if (mode === "lpcoin") {
    const hAbi = JSON.parse(fs.readFileSync(path.join(root, "v4", "lp", "EqtyLpHook.sol", "EqtyLpHook.json"))).abi;
    const [n, sym, uri] = new ethers.Interface(hAbi).decodeFunctionData("launch", tx.data);
    const supply = await new ethers.Contract(tx.to, hAbi, p).SUPPLY();
    const ctor = abi.find((x) => x.type === "constructor");
    args = ethers.AbiCoder.defaultAbiCoder().encode(ctor.inputs.map((i) => i.type), [n, sym, uri, tx.from, supply, tx.to]).slice(2);
  } else throw new Error("mode must be direct, create2, coin or lpcoin");
  const form = new URLSearchParams({
    apikey: key, module: "contract", action: "verifysourcecode", contractaddress: address,
    sourceCode: JSON.stringify(build.input), codeformat: "solidity-standard-json-input",
    contractname: `${source}:${name}`, compilerversion: "v" + build.solcLongVersion, constructorArguements: args,
  });
  const r = await (await fetch(`https://api.etherscan.io/v2/api?chainid=${chainId}`, { method: "POST", body: form })).json();
  if (r.status !== "1") { console.log(name, address, "submit:", r.result); if (!/already verified/i.test(String(r.result))) process.exitCode = 1; return; }
  for (let i = 0; i < 20; i++) {
    await new Promise((s) => setTimeout(s, 5000));
    const s = await (await fetch(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=contract&action=checkverifystatus&guid=${r.result}&apikey=${key}`)).json();
    if (!/pending/i.test(String(s.result))) { console.log(name, address, "->", s.result); if (s.status !== "1" && !/already verified/i.test(String(s.result))) process.exitCode = 1; return; }
  }
  console.log(name, address, "still pending");
})().catch((e) => { console.error(name, String(e.shortMessage ?? e.message).slice(0, 300)); process.exit(1); });
