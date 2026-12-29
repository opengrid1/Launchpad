import { useSyncExternalStore } from "react";
import { BaseError, ContractFunctionRevertedError, createWalletClient, custom, type Abi, type Address } from "viem";
import { CHAIN, DEP, floorlabAbi, pc } from "../chain";

/**
 * The browser wallet (window.ethereum), kept as small as the admin page needs: connect, follow
 * account changes, and send one contract call at a time.
 */

type Provider = { request: (a: { method: string; params?: unknown }) => Promise<unknown>; on?: (e: string, f: (v: unknown) => void) => void };
const provider = (): Provider | undefined => (window as unknown as { ethereum?: Provider }).ethereum;

export type Toast = { id: number; kind: "info" | "ok" | "err"; title: string; body?: string; tx?: string };

type State = { address?: Address; connecting: boolean; toasts: Toast[]; version: number };
let state: State = { connecting: false, toasts: [], version: 0 };
const subs = new Set<() => void>();
const set = (next: Partial<State>) => { state = { ...state, ...next }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** `version` goes up after every confirmed transaction: readers reload when it changes. */
export const useWallet = () => useSyncExternalStore(subscribe, () => state);

let nextId = 1;
export function toast(t: Omit<Toast, "id">) {
  const id = nextId++;
  set({ toasts: [...state.toasts, { ...t, id }] });
  setTimeout(() => dismiss(id), t.kind === "err" ? 9000 : 6000);
}
export const dismiss = (id: number) => set({ toasts: state.toasts.filter((t) => t.id !== id) });

const first = (v: unknown) => (Array.isArray(v) && typeof v[0] === "string" ? (v[0] as Address) : undefined);

let watching = false;
function watch(p: Provider) {
  if (watching) return;
  watching = true;
  p.on?.("accountsChanged", (v) => set({ address: first(v) }));
}

/** Picks up a wallet that is already connected to this site, without a prompt. */
export async function restore() {
  const p = provider();
  if (!p) return;
  watch(p);
  try { set({ address: first(await p.request({ method: "eth_accounts" })) }); } catch { /* a wallet that refuses is simply not connected */ }
}

export async function connect(): Promise<Address | undefined> {
  const p = provider();
  if (!p) { toast({ kind: "err", title: "No wallet found", body: "Open this page in a browser with a wallet, or in your wallet's own browser." }); return undefined; }
  watch(p);
  set({ connecting: true });
  try {
    const address = first(await p.request({ method: "eth_requestAccounts" }));
    set({ address });
    return address;
  } catch (e) {
    toast({ kind: "err", title: "Could not connect the wallet", body: reason(e) });
    return undefined;
  } finally {
    set({ connecting: false });
  }
}

async function onChain(p: Provider) {
  const hex = "0x" + DEP.chainId.toString(16);
  if ((await p.request({ method: "eth_chainId" })) === hex) return;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hex, chainName: "BNB Smart Chain", nativeCurrency: CHAIN.nativeCurrency, rpcUrls: ["https://bsc-dataseed.binance.org"], blockExplorerUrls: [DEP.explorer] }],
    });
  }
}

/** The contract's own error name when it gave one, otherwise the first line of the message. */
function reason(e: unknown): string {
  if (e instanceof BaseError) {
    const reverted = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) return reverted.data?.errorName ?? reverted.shortMessage;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message.split("\n")[0] : String(e);
}

/**
 * Sends one call to a contract: checks it first with a simulation, asks the wallet to sign,
 * then waits for it to confirm. Resolves true only once it has confirmed.
 */
export async function sendTx(label: string, call: { functionName: string; args?: readonly unknown[]; address?: Address; abi?: Abi }): Promise<boolean> {
  const p = provider();
  const account = state.address ?? (await connect());
  if (!p || !account) return false;
  try {
    await onChain(p);
    const { request } = await pc.simulateContract({
      account, address: call.address ?? DEP.floorlab, abi: (call.abi ?? floorlabAbi) as Abi, functionName: call.functionName, args: call.args as unknown[] | undefined,
    });
    const hash = await createWalletClient({ account, chain: CHAIN, transport: custom(p) }).writeContract(request);
    toast({ kind: "info", title: `${label}: sent`, tx: hash });
    const receipt = await pc.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") { toast({ kind: "err", title: `${label}: failed on chain`, tx: hash }); return false; }
    toast({ kind: "ok", title: `${label}: confirmed`, tx: hash });
    set({ version: state.version + 1 });
    return true;
  } catch (e) {
    toast({ kind: "err", title: `${label}: not sent`, body: reason(e) });
    return false;
  }
}
