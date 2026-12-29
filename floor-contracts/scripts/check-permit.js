// Read-only: checks that a real CAS20 token accepts the kind of permit signature the site makes.
// A throwaway key signs a permit; the call is simulated with eth_call and nothing is sent.
//
//   NET=mainnet npx hardhat run scripts/check-permit.js
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

const RPCS = { mainnet: "https://bsc-rpc.publicnode.com", testnet: "https://bsc-testnet-rpc.publicnode.com" };
const ABI = ["function name() view returns (string)", "function nonces(address) view returns (uint256)", "function DOMAIN_SEPARATOR() view returns (bytes32)", "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)"];

async function main() {
  const name = process.env.NET || "testnet";
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `bnb-${name}.json`), "utf8"));
  const provider = new ethers.JsonRpcProvider(RPCS[name]);
  const tokenAddress = process.env.TOKEN || dep.launched[dep.launched.length - 1].token;
  const token = new ethers.Contract(tokenAddress, ABI, provider);
  const owner = ethers.Wallet.createRandom();
  const domain = { name: await token.name(), version: "1", chainId: dep.chainId, verifyingContract: tokenAddress };
  const types = { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const value = 12345n * 10n ** 18n;
  const message = { owner: owner.address, spender: dep.floorlab, value, nonce: await token.nonces(owner.address), deadline };
  const sig = ethers.Signature.from(await owner.signTypedData(domain, types, message));
  console.log(`domain separator matches what the site would sign: ${ethers.TypedDataEncoder.hashDomain(domain) === (await token.DOMAIN_SEPARATOR())}`);
  try { await token.permit.staticCall(owner.address, dep.floorlab, value, deadline, sig.v, sig.r, sig.s); console.log("a correct signature: accepted"); } catch (e) { console.log("a correct signature: REJECTED", e.shortMessage || e.message); process.exitCode = 1; }
  try { await token.permit.staticCall(owner.address, dep.floorlab, value + 1n, deadline, sig.v, sig.r, sig.s); console.log("a signature for a different amount: ACCEPTED (unexpected)"); process.exitCode = 1; } catch { console.log("a signature for a different amount: refused"); }
}
main().catch((e) => { console.error(e.shortMessage || e.message || e); process.exitCode = 1; });
