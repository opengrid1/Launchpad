import { parseSignature, type Address, type Hex } from "viem";
import { ADDR, CHAIN_ID, padAbi, SEED, tokenAbi } from "./config";
import { ensureBnbChain, publicClient, walletClient } from "./client";

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);
const withSlippage = (out: bigint, bps: number) => (out * BigInt(10_000 - bps)) / 10_000n;

type WriteRequest = Parameters<ReturnType<typeof walletClient>["writeContract"]>[0];

// `request` comes straight from a simulation of the same call, so its shape is already checked.
async function send(account: Address, request: unknown) {
  const hash = await walletClient(account).writeContract(request as WriteRequest);
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== "success") throw new Error("The transaction was mined but failed.");
  return { hash, receipt };
}

/** What a buy of `value` OKB would return right now, simulated on the live pool. */
export async function quoteBuy(token: Address, value: bigint, account?: Address) {
  const { result } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "buy", args: [token, 0n, deadline()], value, account: account ?? ADDR.vault });
  return result;
}

export async function buy(account: Address, token: Address, value: bigint, slippageBps: number) {
  await ensureBnbChain();
  const out = await quoteBuy(token, value, account);
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "buy", args: [token, withSlippage(out, slippageBps), deadline()], value, account });
  return { ...(await send(account, request)), out };
}

/** Sells with one signature and one transaction: the signature stands in for an approve. */
export async function sell(account: Address, token: Address, name: string, amount: bigint, slippageBps: number) {
  await ensureBnbChain();
  const until = deadline();
  const nonce = await publicClient.readContract({ address: token, abi: tokenAbi, functionName: "nonces", args: [account] });
  const signature = await walletClient(account).signTypedData({
    domain: { name, version: "1", chainId: CHAIN_ID, verifyingContract: token },
    types: { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Permit",
    message: { owner: account, spender: ADDR.pad, value: amount, nonce, deadline: until },
  });
  const { r, s, v, yParity } = parseSignature(signature);
  const vv = Number(v ?? (yParity === 0 ? 27n : 28n));
  const sim = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "sellWithPermit", args: [token, amount, 0n, until, vv, r, s], account });
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "sellWithPermit", args: [token, amount, withSlippage(sim.result, slippageBps), until, vv, r, s], account });
  return { ...(await send(account, request)), out: sim.result };
}

/** For wallets that cannot sign a permit: approve the exact amount, then sell. Two transactions. */
export async function sellWithApproval(account: Address, token: Address, amount: bigint, slippageBps: number) {
  await ensureBnbChain();
  const allowed = await publicClient.readContract({ address: token, abi: tokenAbi, functionName: "allowance", args: [account, ADDR.pad] });
  if (allowed < amount) {
    const { request } = await publicClient.simulateContract({ address: token, abi: tokenAbi, functionName: "approve", args: [ADDR.pad, amount], account });
    await send(account, request);
  }
  const sim = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "sell", args: [token, amount, 0n, deadline()], account });
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "sell", args: [token, amount, withSlippage(sim.result, slippageBps), deadline()], account });
  return { ...(await send(account, request)), out: sim.result };
}

/** The metadata link written into a new token: name, ticker, description and picture, kept on chain. */
export function metadataUri(m: { name: string; symbol: string; description: string; image: string }) {
  const json = JSON.stringify({ name: m.name, symbol: m.symbol, ...(m.description ? { description: m.description } : {}), ...(m.image ? { image: m.image } : {}) });
  const bytes = new TextEncoder().encode(json);
  let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
  return "data:application/json;base64," + btoa(bin);
}

export async function launch(account: Address, m: { name: string; symbol: string; description: string; image: string }, firstBuy: bigint) {
  await ensureBnbChain();
  const args = [m.name, m.symbol, metadataUri(m), 0n] as const;
  const { request, result } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "create", args, value: SEED + firstBuy, account });
  return { ...(await send(account, request)), token: result };
}

/** Collects the pool's fees and runs the floor check. Anyone can call it. */
export async function sync(account: Address, token: Address) {
  await ensureBnbChain();
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "sync", args: [token], account });
  return send(account, request);
}

export async function withdrawCreatorFees(account: Address, token: Address, amount: bigint) {
  await ensureBnbChain();
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "withdrawTreasury", args: [token, amount, account], account });
  return send(account, request);
}

// ---- Admin. The contract refuses these from any wallet but its admin.

type AdminCall =
  | { functionName: "pause" | "resume" | "claimFees"; args?: undefined }
  | { functionName: "setFeeRecipient"; args: readonly [Address] }
  | { functionName: "setLpLock"; args: readonly [number] }
  | { functionName: "collect"; args: readonly [Address, number, Address] };

export async function adminCall(account: Address, call: AdminCall) {
  await ensureBnbChain();
  const { request } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, account, ...call } as Parameters<typeof publicClient.simulateContract>[0]);
  return send(account, request);
}

/** What a collect would take out right now, in tokens and OKB, without sending anything. */
export async function previewCollect(admin: Address, token: Address, bps: number, recipient: Address) {
  const { result } = await publicClient.simulateContract({ address: ADDR.pad, abi: padAbi, functionName: "collect", args: [token, bps, recipient], account: admin });
  return { tokens: result[0], bnb: result[1] };
}

export type TxDone = { hash: Hex };
