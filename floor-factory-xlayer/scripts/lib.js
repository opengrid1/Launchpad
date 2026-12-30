// What the X Layer deploy script and the fork test share.
const { ethers } = require("ethers");

const XLAYER = {
  chainId: 196n,
  rpc: process.env.XLAYER_RPC_URL || "https://rpc.xlayer.tech",
  // Uniswap v4 PoolManager on X Layer, the one Dokex's pools already live in
  manager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  // the deterministic deployment proxy: calldata is a 32-byte salt followed by the init code
  create2: "0x4e59b44847b379578588920cA78FbF26c0B4956C",
  // OKB / USD, the feed Dokex's factory prices OKB with
  okbUsdFeed: "0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE",
  explorer: "https://www.oklink.com/x-layer",
};
const SUPPLY = 1_000_000_000;
const SPACING = 60;
/** A v4 hook's address carries its permissions: beforeInitialize and beforeAddLiquidity, and no other. */
const FLAGS = 0x2800n;

/** The tick at which the whole supply is worth `capNative`, rounded to the pool's spacing. */
function startTickFor(capNative) {
  return Math.round(Math.log(SUPPLY / capNative) / Math.log(1.0001) / SPACING) * SPACING;
}
/** What the whole supply is worth, in the native coin, at `tick`. */
const capAt = (tick) => SUPPLY / Math.pow(1.0001, tick);

async function okbUsd(provider) {
  const feed = new ethers.Contract(XLAYER.okbUsdFeed, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function decimals() view returns (uint8)"], provider);
  const [, answer, , updatedAt] = await feed.latestRoundData();
  return { price: Number(answer) / 10 ** Number(await feed.decimals()), updatedAt: Number(updatedAt) };
}

/** The init code for these constructor arguments, and a salt that puts it at an address carrying FLAGS. */
function mine(bytecode, manager, startTick, feeRecipient, admin, from = XLAYER.create2) {
  const args = ethers.AbiCoder.defaultAbiCoder().encode(["address", "int24", "address", "address"], [manager, startTick, feeRecipient, admin]);
  const initcode = ethers.concat([bytecode, args]);
  const hash = ethers.keccak256(initcode);
  for (let i = 0; ; i++) {
    const salt = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const address = ethers.getCreate2Address(from, salt, hash);
    if ((BigInt(address) & 0x3fffn) === FLAGS) return { salt, address, initcode };
  }
}

module.exports = { XLAYER, SUPPLY, SPACING, FLAGS, startTickFor, capAt, okbUsd, mine };
