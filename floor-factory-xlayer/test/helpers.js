const { ethers, network } = require("hardhat");

const FLAGS = 0x2800n; // beforeInitialize | beforeAddLiquidity
const START_TICK = 192900; // about 4.2 native per 1,000,000,000 tokens at launch
const RUNG = 2220;
const SPACING = 60;
const SUPPLY = 10n ** 27n;
const SEED = 10n ** 12n;

async function deployAll() {
  const [deployer, admin, treasury, creator, alice, bob, carol, stranger] = await ethers.getSigners();
  const manager = await (await ethers.getContractFactory("PoolManager")).deploy(deployer.address);
  const c2 = await (await ethers.getContractFactory("Create2Deployer")).deploy();
  const lens = await (await ethers.getContractFactory("TickLens")).deploy();
  const F = await ethers.getContractFactory("FloorFactory");
  const args = ethers.AbiCoder.defaultAbiCoder().encode(["address", "int24", "address", "address"], [await manager.getAddress(), START_TICK, treasury.address, admin.address]);
  const initcode = ethers.concat([F.bytecode, args]);
  const hash = ethers.keccak256(initcode);
  const from = await c2.getAddress();
  let salt, addr;
  for (let i = 0; ; i++) {
    salt = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    addr = ethers.getCreate2Address(from, salt, hash);
    if ((BigInt(addr) & 0x3fffn) === FLAGS) break;
  }
  await (await c2.deploy(salt, initcode)).wait();
  const pad = F.attach(addr);
  return { manager, pad, lens, deployer, admin, treasury, creator, alice, bob, carol, stranger };
}

async function launch(pad, creator, firstBuy = 0n, name = "Test Token", symbol = "TEST") {
  const tx = await pad.connect(creator).create(name, symbol, "ipfs://x", 0, { value: SEED + firstBuy });
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => { try { return pad.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Created");
  const token = await ethers.getContractAt("FloorToken", ev.args.token);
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

module.exports = { deployAll, launch, later, wait, floorTick, permitSig, START_TICK, RUNG, SPACING, SUPPLY, SEED, FLAGS };
