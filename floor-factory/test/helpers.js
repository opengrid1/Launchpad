const { ethers, network } = require("hardhat");

const HOOK_BITMAP = 5n; // beforeInitialize | beforeAddLiquidity
const LP_FEE = 26104n; // hundredths of a basis point
const PROTOCOL_FEE = 4000n; // PancakeSwap's cut, same unit
const START_TICK = 192900; // about 4.2 native per 1,000,000,000 tokens at launch
const RUNG = 2220;
const SPACING = 60;
const SUPPLY = 10n ** 27n;
const SEED = 10n ** 12n;

async function deployAll() {
  const [deployer, admin, treasury, creator, alice, bob, carol, stranger] = await ethers.getSigners();
  // PancakeSwap Infinity as it is set up on BNB Chain: a Vault, the CL pool manager registered in
  // it, and the protocol fee controller with its default 33% split (0.4% a trade on these pools).
  const vault = await (await ethers.getContractFactory("Vault")).deploy();
  const manager = await (await ethers.getContractFactory("CLPoolManager")).deploy(await vault.getAddress());
  await vault.registerApp(await manager.getAddress());
  const controller = await (await ethers.getContractFactory("ProtocolFeeController")).deploy(await manager.getAddress());
  await manager.setProtocolFeeController(await controller.getAddress());
  const lens = await (await ethers.getContractFactory("TickLens")).deploy();
  // A stand-in for BNB Chain's CAS20Factory, which a local network cannot run.
  const cas20 = await (await ethers.getContractFactory("MockCAS20Factory")).deploy();
  const pad = await (await ethers.getContractFactory("FloorFactory")).deploy(await vault.getAddress(), await manager.getAddress(), await cas20.getAddress(), START_TICK, treasury.address, admin.address);
  return { vault, manager, controller, cas20, pad, lens, deployer, admin, treasury, creator, alice, bob, carol, stranger };
}

async function launch(pad, creator, firstBuy = 0n, name = "Test Token", symbol = "TEST") {
  const tx = await pad.connect(creator).create(name, symbol, "ipfs://x", 0, { value: SEED + firstBuy });
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return pad.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Created");
  const token = await ethers.getContractAt("MockCAS20", ev.args.token);
  return { token, address: ev.args.token };
}

const later = () => BigInt(Math.floor(Date.now() / 1000)) + 10n ** 9n;
async function wait(seconds) { await network.provider.send("evm_increaseTime", [seconds]); await network.provider.send("evm_mine"); }
const floorTick = (rung) => START_TICK - Number(rung) * RUNG;

async function permitSig(token, owner, spender, value, deadline) {
  const domain = { name: await token.name(), version: "1", chainId: (await ethers.provider.getNetwork()).chainId, verifyingContract: await token.getAddress() };
  const types = { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
  const nonce = await token.nonces(owner.address);
  return ethers.Signature.from(await owner.signTypedData(domain, types, { owner: owner.address, spender, value, nonce, deadline }));
}

module.exports = { deployAll, launch, later, wait, floorTick, permitSig, START_TICK, RUNG, SPACING, SUPPLY, SEED, HOOK_BITMAP, LP_FEE, PROTOCOL_FEE };
