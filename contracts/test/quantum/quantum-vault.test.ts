import { expect } from "chai";
import { ethers, network } from "hardhat";
import { keyHash, sign } from "./lamport";

//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/quantum/quantum-vault.test.ts
const SEED = ethers.keccak256(ethers.toUtf8Bytes("test secret, never used for real"));
const ETH = ethers.ZeroAddress;
const OP_SEND = 1, OP_CANCEL = 2;

async function setup(withGuardian = true) {
  const [deployer, guardian, alice, bob, relayer] = await ethers.getSigners();
  const vault = await (await ethers.getContractFactory("QuantumVault")).deploy(keyHash(SEED, 0), withGuardian ? guardian.address : ethers.ZeroAddress);
  await vault.waitForDeployment();
  const token = await (await ethers.getContractFactory("WETH9")).deploy();
  await token.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  await (await deployer.sendTransaction({ to: vaultAddr, value: ethers.parseEther("5") })).wait();
  await (await (token as any).connect(deployer).deposit({ value: ethers.parseEther("3") })).wait();
  await (await (token as any).connect(deployer).transfer(vaultAddr, ethers.parseEther("3"))).wait();
  /** Sign and submit a send with the vault's current key; anyone can be the sender. */
  const send = async (tokenAddr: string, to: string, amount: bigint, from: any = relayer, seed = SEED) => {
    const n = Number(await vault.nonce());
    const next = keyHash(seed, n + 1);
    const { sig, rest } = sign(seed, n, await vault.digest(OP_SEND, tokenAddr, to, amount, next));
    return { n, next, sig, rest, tx: () => vault.connect(from).send(tokenAddr, to, amount, next, sig, rest) };
  };
  return { vault, vaultAddr, token, tokenAddr: await token.getAddress(), deployer, guardian, alice, bob, relayer, send };
}

describe("QuantumVault", function () {
  this.timeout(300_000);

  it("sends ETH and tokens with a one-time signature, whoever submits it, and moves to the next key each time", async () => {
    const { vault, tokenAddr, token, alice, bob, send } = await setup();
    const a0 = await ethers.provider.getBalance(alice.address);
    const s1 = await send(ETH, alice.address, ethers.parseEther("1"));
    const rc = await (await s1.tx()).wait();
    console.log("      gas for one send:", rc!.gasUsed.toString());
    expect((await ethers.provider.getBalance(alice.address)) - a0).to.equal(ethers.parseEther("1"));
    expect(await vault.nonce()).to.equal(1n);
    expect(await vault.keyHash()).to.equal(keyHash(SEED, 1));

    const s2 = await send(tokenAddr, bob.address, ethers.parseEther("2"));
    await (await s2.tx()).wait();
    expect(await (token as any).balanceOf(bob.address)).to.equal(ethers.parseEther("2"));
    const s3 = await send(ETH, bob.address, ethers.parseEther("0.5"));
    await expect(s3.tx()).to.emit(vault, "Sent").withArgs(ETH, bob.address, ethers.parseEther("0.5"), true);
    expect(await vault.nonce()).to.equal(3n);
  });

  it("refuses a used signature, a changed action, a wrong secret and a signature for another vault", async () => {
    const { vault, alice, bob, relayer, send } = await setup();
    const s = await send(ETH, alice.address, ethers.parseEther("1"));
    // The same signature cannot authorise a different destination, amount, token or next key.
    await expect(vault.connect(relayer).send(ETH, bob.address, ethers.parseEther("1"), s.next, s.sig, s.rest)).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(vault.connect(relayer).send(ETH, alice.address, ethers.parseEther("2"), s.next, s.sig, s.rest)).to.be.revertedWithCustomError(vault, "BadSignature");
    await expect(vault.connect(relayer).send(ETH, alice.address, ethers.parseEther("1"), keyHash(SEED, 7), s.sig, s.rest)).to.be.revertedWithCustomError(vault, "BadSignature");
    // One wrong secret value is enough to fail.
    const bad = [...s.sig]; bad[100] = ethers.keccak256("0x01");
    await expect(vault.connect(relayer).send(ETH, alice.address, ethers.parseEther("1"), s.next, bad, s.rest)).to.be.revertedWithCustomError(vault, "BadSignature");
    // Someone else's secret does not work.
    const other = await send(ETH, bob.address, ethers.parseEther("1"), relayer, ethers.keccak256("0x02"));
    await expect(other.tx()).to.be.revertedWithCustomError(vault, "BadSignature");
    // It works once, then never again.
    await (await s.tx()).wait();
    await expect(s.tx()).to.be.revertedWithCustomError(vault, "BadSignature");
    // A second vault with the same key does not accept a signature made for the first.
    const twin = await (await ethers.getContractFactory("QuantumVault")).deploy(keyHash(SEED, 0), ethers.ZeroAddress);
    await (await relayer.sendTransaction({ to: await twin.getAddress(), value: ethers.parseEther("1") })).wait();
    await expect(twin.connect(relayer).send(ETH, alice.address, ethers.parseEther("1"), s.next, s.sig, s.rest)).to.be.revertedWithCustomError(twin, "BadSignature");
    await expect(vault.connect(relayer).send(ETH, ethers.ZeroAddress, 1n, s.next, s.sig, s.rest)).to.be.revertedWithCustomError(vault, "ZeroAddress");
  });

  it("a transfer that cannot be made still spends the key, so a signed action is never left half used", async () => {
    const { vault, alice, send } = await setup();
    const s = await send(ETH, alice.address, ethers.parseEther("50")); // more than the vault holds
    await expect(s.tx()).to.emit(vault, "Sent").withArgs(ETH, alice.address, ethers.parseEther("50"), false);
    expect(await vault.nonce()).to.equal(1n);
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(ethers.parseEther("5"));
    const s2 = await send(ETH, alice.address, ethers.parseEther("1"));
    await expect(s2.tx()).to.emit(vault, "Sent").withArgs(ETH, alice.address, ethers.parseEther("1"), true);
  });

  it("guardian recovery: only after 30 days, only by the guardian, and any signed action cancels it", async () => {
    const { vault, vaultAddr, tokenAddr, token, guardian, alice, bob, relayer, send } = await setup();
    await expect(vault.connect(alice).startRecovery(alice.address)).to.be.revertedWithCustomError(vault, "NotGuardian");
    await expect(vault.connect(guardian).finishRecovery([tokenAddr])).to.be.revertedWithCustomError(vault, "NoRecovery");
    await (await vault.connect(guardian).startRecovery(bob.address)).wait();
    await expect(vault.connect(guardian).finishRecovery([tokenAddr])).to.be.revertedWithCustomError(vault, "TooEarly");

    // The key holder cancels it (the guardian key may have been stolen or broken).
    const n = Number(await vault.nonce()), next = keyHash(SEED, n + 1);
    const { sig, rest } = sign(SEED, n, await vault.digest(OP_CANCEL, ETH, ETH, 0, next));
    await expect(vault.connect(relayer).cancelRecovery(next, sig, rest)).to.emit(vault, "RecoveryCancelled");
    await network.provider.send("evm_increaseTime", [31 * 24 * 3600]); await network.provider.send("evm_mine", []);
    await expect(vault.connect(guardian).finishRecovery([tokenAddr])).to.be.revertedWithCustomError(vault, "NoRecovery");

    // A send cancels a pending recovery too.
    await (await vault.connect(guardian).startRecovery(bob.address)).wait();
    await (await (await send(ETH, alice.address, ethers.parseEther("1"))).tx()).wait();
    expect(await vault.recoveryTo()).to.equal(ethers.ZeroAddress);

    // Nobody cancels (the secret is lost): after the delay the guardian gets everything out.
    await (await vault.connect(guardian).startRecovery(bob.address)).wait();
    await network.provider.send("evm_increaseTime", [29 * 24 * 3600]); await network.provider.send("evm_mine", []);
    await expect(vault.connect(guardian).finishRecovery([tokenAddr])).to.be.revertedWithCustomError(vault, "TooEarly");
    await network.provider.send("evm_increaseTime", [2 * 24 * 3600]); await network.provider.send("evm_mine", []);
    await expect(vault.connect(alice).finishRecovery([tokenAddr])).to.be.revertedWithCustomError(vault, "NotGuardian");
    const b0 = await ethers.provider.getBalance(bob.address);
    await (await vault.connect(guardian).finishRecovery([tokenAddr])).wait();
    expect((await ethers.provider.getBalance(bob.address)) - b0).to.equal(ethers.parseEther("4"));
    expect(await (token as any).balanceOf(bob.address)).to.equal(ethers.parseEther("3"));
    expect(await ethers.provider.getBalance(vaultAddr)).to.equal(0n);
  });

  it("without a guardian there is no recovery at all", async () => {
    const { vault, deployer, guardian } = await setup(false);
    expect(await vault.guardian()).to.equal(ethers.ZeroAddress);
    for (const w of [deployer, guardian]) await expect(vault.connect(w).startRecovery(w.address)).to.be.revertedWithCustomError(vault, "NotGuardian");
    await expect((await ethers.getContractFactory("QuantumVault")).deploy(ethers.ZeroHash, guardian.address)).to.be.reverted;
  });
});
