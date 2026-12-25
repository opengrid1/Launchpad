import { ethers, network } from "hardhat";
async function main() { const [s] = await ethers.getSigners(); console.log(network.name, "deployer", s.address, "balance", ethers.formatEther(await ethers.provider.getBalance(s.address)), "ETH, nonce", await ethers.provider.getTransactionCount(s.address)); }
main();
