import { ethers } from "ethers";

/** One-time (Lamport) keys for QuantumVault, all derived from one 32-byte secret.
 *  Key number n has, for each of the 256 digest bits, a secret value for 0 and for 1;
 *  its public key is the keccak256 of each. */
export const secretValue = (seed: string, n: number, i: number, bit: number) =>
  ethers.keccak256(ethers.solidityPacked(["string", "bytes32", "uint256", "uint16", "uint8"], ["QuantumVault key", seed, n, i, bit]));
export const publicKey = (seed: string, n: number) => {
  const pub: string[] = [];
  for (let i = 0; i < 256; i++) for (let b = 0; b < 2; b++) pub.push(ethers.keccak256(secretValue(seed, n, i, b)));
  return pub;
};
export const keyHash = (seed: string, n: number) => ethers.keccak256(ethers.concat(publicKey(seed, n)));
/** Sign a digest with key n: the secret value for each bit, and the public hash of the other one. */
export function sign(seed: string, n: number, digest: string) {
  const d = BigInt(digest), pub = publicKey(seed, n);
  const sig: string[] = [], rest: string[] = [];
  for (let i = 0; i < 256; i++) {
    const bit = Number((d >> BigInt(255 - i)) & 1n);
    sig.push(secretValue(seed, n, i, bit));
    rest.push(pub[2 * i + 1 - bit]);
  }
  return { sig, rest };
}
