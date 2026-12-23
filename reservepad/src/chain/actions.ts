import { parseEventLogs, toHex, type Address, type Hex } from "viem";
import { getAccount, getBalance, readContract, simulateContract, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "../wallet";
import { ABI, ADDR, routeFor, ZERO } from "./coin";

const INK = 57073;
/** A trade is refused if it would give this much less than the same trade gives when it is sent. */
const SLIPPAGE_BPS = 300n;

/** The connected wallet, on Ink (the wallet is asked to change network when it is on another). */
async function onInk(): Promise<Address> {
  const a = getAccount(wagmiConfig);
  if (!a.address) throw new Error("Connect a wallet first.");
  if (a.chainId !== INK) await switchChain(wagmiConfig, { chainId: INK });
  return a.address;
}

/** What a wallet's own words for a failure are worth showing: one line. */
export function reason(e: unknown): string {
  const x = e as { shortMessage?: string; message?: string };
  const s = x?.shortMessage ?? x?.message ?? "It did not go through.";
  if (/User rejected|denied/i.test(s)) return "You declined it in your wallet.";
  if (/Slippage/.test(s)) return "The price moved while you were signing. Try again.";
  if (/NotAdmin/.test(s)) return "Only the admin wallet can do that.";
  if (/TooSoon/.test(s)) return "Too soon after the last buyback, or after the coin's launch. Try again in a minute.";
  if (/NothingToDo/.test(s)) return "There is nothing waiting.";
  if (/NotFeeOwner/.test(s)) return "Only the owner of this coin's fee can do that.";
  if (/insufficient funds/i.test(s)) return "Not enough ETH for this and its gas.";
  if (/reverted with the following (signature|reason)/i.test(s) && !/reason:\s*\S/.test(s)) return "The contract refused it. Nothing was spent but gas. Try again in a moment.";
  return s.split("\n")[0].slice(0, 160);
}

/** A wallet's ETH and its holding of one coin. */
export async function balances(owner: Address, coin: Address): Promise<{ eth: bigint; coins: bigint }> {
  const [eth, coins] = await Promise.all([
    getBalance(wagmiConfig, { address: owner, chainId: INK }),
    readContract(wagmiConfig, { address: coin, abi: ABI.token, functionName: "balanceOf", args: [owner], chainId: INK }) as Promise<bigint>,
  ]);
  return { eth: eth.value, coins };
}

/** Buy `coin` with `eth`. The trade is tried first without sending it, and sent with that result less the allowed slippage as its floor. */
export async function buy(router: Address, coin: Address, pair: Address, eth: bigint): Promise<Hex> {
  const account = await onInk(), route = routeFor(pair);
  if (route === null) throw new Error("ETH cannot be swapped into this coin's pair on Ink yet.");
  const call = { address: router, abi: ABI.router, functionName: "buy", value: eth, chainId: INK } as const;
  const trial = await simulateContract(wagmiConfig, { ...call, args: [coin, route, 0n], account } as any);
  const floor = ((trial.result as bigint) * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  const hash = await writeContract(wagmiConfig, { ...call, args: [coin, route, floor] } as any);
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  return hash;
}

/** Sell `amount` of `coin` for ETH. The router is first allowed to take exactly that much, if it is not already. */
export async function sell(router: Address, coin: Address, pair: Address, amount: bigint, onStep: (s: string) => void): Promise<Hex> {
  const account = await onInk(), route = routeFor(pair);
  if (route === null) throw new Error("This coin's pair cannot be swapped back into ETH on Ink yet.");
  const allowance = () => readContract(wagmiConfig, { address: coin, abi: ABI.token, functionName: "allowance", args: [account, router], chainId: INK }) as Promise<bigint>;
  if ((await allowance()) < amount) {
    onStep("Allow the router to take the coins: confirm in your wallet");
    const ok = await writeContract(wagmiConfig, { address: coin, abi: ABI.token, functionName: "approve", args: [router, amount], chainId: INK } as any);
    await waitForTransactionReceipt(wagmiConfig, { hash: ok, chainId: INK });
    // A node can answer from a block behind the one the approval is in. Wait until the approval shows.
    onStep("Allowed. Preparing the sale");
    for (let i = 0; i < 20 && (await allowance()) < amount; i++) await new Promise((r) => setTimeout(r, 700));
  }
  onStep("Confirm the sale in your wallet");
  const call = { address: router, abi: ABI.router, functionName: "sell", chainId: INK } as const;
  const tryIt = () => simulateContract(wagmiConfig, { ...call, args: [coin, amount, route, 0n], account } as any);
  // The same lag can still refuse the first try; a second, a moment later, settles it.
  const trial = await tryIt().catch(async () => { await new Promise((r) => setTimeout(r, 1500)); return tryIt(); });
  const floor = ((trial.result as bigint) * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  const hash = await writeContract(wagmiConfig, { ...call, args: [coin, amount, route, floor] } as any);
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  return hash;
}

/** Launch a coin, with a first buy of `firstBuy` wei in the same transaction. Returns the new coin's address. */
export async function launch(p: { name: string; symbol: string; metadataURI: string; pair: Address; taxBps: number }, firstBuy: bigint): Promise<Address> {
  await onInk();
  const route = firstBuy > 0n ? routeFor(p.pair) : "0x";
  if (route === null) throw new Error("A first buy is paid in ETH, and ETH cannot be swapped into this pair on Ink yet.");
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await writeContract(wagmiConfig, { address: ADDR.factory, abi: ABI.factory, functionName: "launch", args: [p, salt, route], value: firstBuy, chainId: INK } as any);
  const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  const made = parseEventLogs({ abi: ABI.factory, logs: receipt.logs, eventName: "Launched" }) as any[];
  if (!made.length) throw new Error("The launch was mined but no coin was found in it.");
  return made[0].args.token as Address;
}

/** Launch a coin through the fees contract: the same launch, with the creator fee divided as `shares` say and
 *  `partner` named as the site or bot that brought it. Returns the new coin's address. ETH pairs only. */
export async function launchWithFees(
  p: { name: string; symbol: string; metadataURI: string; pair: Address; taxBps: number }, firstBuy: bigint,
  shares: { to: Address; bps: number; kind: number }[], partner: Address,
): Promise<Address> {
  await onInk();
  if (!ADDR.fees) throw new Error("Programmable fees are not available yet.");
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await writeContract(wagmiConfig, { address: ADDR.fees, abi: ABI.fees, functionName: "launch", args: [p, salt, shares, partner], value: firstBuy, chainId: INK } as any);
  const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  const made = parseEventLogs({ abi: ABI.factory, logs: receipt.logs, eventName: "Launched" }) as any[];
  if (!made.length) throw new Error("The launch was mined but no coin was found in it.");
  return made[0].args.token as Address;
}

/** One of the fees contract's functions, from the connected wallet. */
export async function feesCall(functionName: string, args: unknown[]): Promise<Hex> {
  await onInk();
  if (!ADDR.fees) throw new Error("Programmable fees are not available yet.");
  const hash = await writeContract(wagmiConfig, { address: ADDR.fees, abi: ABI.fees, functionName, args, chainId: INK } as any);
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  return hash;
}

/** One of the factory's admin functions, from the connected wallet. The contract refuses a wallet that may not call it. */
export async function adminCall(to: Address, functionName: string, args: unknown[]): Promise<Hex> {
  await onInk();
  const hash = await writeContract(wagmiConfig, { address: to, abi: ABI.admin, functionName, args, chainId: INK } as any);
  await waitForTransactionReceipt(wagmiConfig, { hash, chainId: INK });
  return hash;
}

export { ZERO };
